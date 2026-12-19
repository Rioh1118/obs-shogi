import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import {
  COMMANDS,
  type CommandId,
  type CommandIdIn,
  type ElementScope,
  type KeybindingScope,
  type PageScope,
} from "@/entities/keybinding/model/commands";

/**
 * 操作の手の登録。部品が「この操作をしたら何をするか」を置き、`useKeybindingReceiver` が、効いている受ける場所の手を引く。
 *
 * 受ける場所が効いているかは、ここが決める（`docs/spec/features/keybindings.md` の「受ける場所」）。
 */

/** 操作を呼んだ押し方。キーなら押したキーそのもの、メニューの項目なら `repeat` は偽 */
export type CommandPress = { repeat: boolean };

/** 操作の手 */
export type CommandHandler = {
  /** 操作をする。押し続けの間引きに `repeat` を見る */
  run: (press: CommandPress) => void;
  /** できる状態か。偽なら、`useKeybindingReceiver` はキーを受けず `preventDefault()` もしない。省くといつもできる */
  canRun?: () => boolean;
  /** macOS のメニューの項目の語が状態で変わるときの、いまの語（「サイドバーを表示」）。省くとメニューが持つ語のまま */
  menuLabel?: () => string;
};

type HandlersIn<S extends KeybindingScope> = Partial<Record<CommandIdIn<S>, CommandHandler>>;

type Registration = {
  scope: KeybindingScope;
  root: RefObject<Element | null> | null;
  handlers: () => Partial<Record<CommandId, CommandHandler>>;
};

const registrations = new Set<Registration>();
const registrationListeners = new Set<() => void>();

/** 手が置かれるか、置き直されるか、外れるたびに呼ぶ。macOS のメニューの項目の灰色と語を計算し直すのに使う。返す関数で外す */
export function subscribeRegistrations(listener: () => void): () => void {
  registrationListeners.add(listener);
  return () => {
    registrationListeners.delete(listener);
  };
}

function notifyRegistrations(): void {
  registrationListeners.forEach((listener) => listener());
}

/** 開いている間は、作業画面の割り当てを止めるもの。モーダルと、右クリック・分岐・手の操作のメニュー */
const COVERING_WORKSPACE = '[aria-modal="true"], [role="menu"]';

/** 作業画面の上にモーダルもメニューも開いていない */
export function isWorkspaceUncovered(): boolean {
  return document.querySelector(COVERING_WORKSPACE) === null;
}

/**
 * 登録した要素の受ける場所が覆う範囲。要素を含む一番近いダイアログ（付箋かモーダル）。
 * フォーカスは最上位のモーダルに閉じ込められるので、この中にキーの target があれば、そのモーダルが最上位
 */
function scopeElementOf(root: Element): Element {
  return root.closest('[role="dialog"]') ?? root;
}

function isActive(registration: Registration, target: EventTarget | null): boolean {
  if (registration.scope === "app") return true;
  if (registration.scope === "workspace") return isWorkspaceUncovered();
  const root = registration.root?.current;
  return root != null && target instanceof Node && scopeElementOf(root).contains(target);
}

/** その受ける場所で、いま効いている登録の手。効いていなければ空 */
export function activeHandlers(
  scope: KeybindingScope,
  target: EventTarget | null,
): Partial<Record<CommandId, CommandHandler>>[] {
  return [...registrations]
    .filter((r) => r.scope === scope && isActive(r, target))
    .map((r) => r.handlers());
}

/**
 * その操作の手のうち、いまできるもの。受ける場所が効いていて、`canRun` が偽でない最初の手。
 * キーを受けたときもメニューの項目を押したときも、これで決める（`docs/spec/features/keybindings.md` の「macOS のメニュー」）
 */
export function runnableHandler(
  command: CommandId,
  target: EventTarget | null,
): CommandHandler | null {
  const handler = activeHandlers(COMMANDS[command].scope, target)
    .map((h) => h[command])
    .find((h) => h !== undefined);
  return handler && handler.canRun?.() !== false ? handler : null;
}

/**
 * 操作の手を置く。描かれている間だけ効く。
 *
 * アプリ全体の手はいつも効く。作業画面の手は、作業画面の上にモーダルもメニューも無いときに効く。
 * 付箋とモーダルの手は `root` を渡し、`root` を含むダイアログの中にフォーカスがあるときに効く。
 * `root` が描かれていなければ効かない
 */
export function useCommandHandlers<S extends PageScope>(scope: S, handlers: HandlersIn<S>): void;
export function useCommandHandlers<S extends ElementScope>(
  scope: S,
  handlers: HandlersIn<S>,
  root: RefObject<Element | null>,
): void;
export function useCommandHandlers(
  scope: KeybindingScope,
  handlers: Partial<Record<CommandId, CommandHandler>>,
  root?: RefObject<Element | null>,
): void {
  const latest = useRef(handlers);
  // 置き直したら知らせる。DOM が変わらない更新では、ほかに計算し直す合図が無く、メニューの項目が古い手の語と灰色のまま残る。
  // 描いた直後（layout effect）に置き直すのは、Tauri のイベントから来た更新では passive effect が描画の後に回り、
  // DOM の変化で計算したメニューの状態を、1フレームの間、古い手のまま送ってしまうため
  useLayoutEffect(() => {
    latest.current = handlers;
    notifyRegistrations();
  });

  useEffect(() => {
    const registration: Registration = {
      scope,
      root: root ?? null,
      handlers: () => latest.current,
    };
    registrations.add(registration);
    notifyRegistrations();
    return () => {
      registrations.delete(registration);
      notifyRegistrations();
    };
  }, [scope, root]);
}
