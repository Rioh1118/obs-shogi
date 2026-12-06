import { useEffect, useRef, type RefObject } from "react";
import type { CommandId, CommandIdIn, ElementScope, KeybindingScope } from "./commands";

/**
 * 操作の手の登録。部品が「この操作をしたら何をするか」を置き、`useKeybindingReceiver` が、効いている受ける場所の手を引く。
 *
 * 受ける場所が効いているかは、ここが決める（`docs/spec/features/keybindings.md` の「受ける場所」）。
 */

/** 操作の手 */
export type CommandHandler = {
  /** 操作をする。押したキーを受け取る（押し続けの間引きに `repeat` を見る） */
  run: (event: KeyboardEvent) => void;
  /** できる状態か。偽なら、`useKeybindingReceiver` はキーを受けず `preventDefault()` もしない。省くといつもできる */
  canRun?: () => boolean;
};

type HandlersIn<S extends KeybindingScope> = Partial<Record<CommandIdIn<S>, CommandHandler>>;

type Registration = {
  scope: KeybindingScope;
  root: RefObject<Element | null> | null;
  handlers: () => Partial<Record<CommandId, CommandHandler>>;
};

const registrations = new Set<Registration>();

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
 * 操作の手を置く。描かれている間だけ効く。
 *
 * 作業画面の手は、作業画面の上にモーダルもメニューも無いときに効く。
 * 付箋とモーダルの手は `root` を渡し、`root` を含むダイアログの中にフォーカスがあるときに効く。
 * `root` が描かれていなければ効かない
 */
export function useCommandHandlers(scope: "workspace", handlers: HandlersIn<"workspace">): void;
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
  useEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    const registration: Registration = {
      scope,
      root: root ?? null,
      handlers: () => latest.current,
    };
    registrations.add(registration);
    return () => {
      registrations.delete(registration);
    };
  }, [scope, root]);
}
