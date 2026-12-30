import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import {
  COMMANDS,
  type CommandId,
  type CommandIdIn,
  type ElementScope,
  type KeybindingScope,
  type PageScope,
} from "@/entities/keybinding/model/commands";
import { HOLDS_WORKSPACE_SELECTOR } from "@/shared/ui/side-panel/focusInPanel";

/** 操作を実行した入力。`repeat` は、キーを押し続けた繰り返しの入力であることを示す */
export type CommandPress = { repeat: boolean };

export type CommandHandler = {
  run: (press: CommandPress) => void;
  /**
   * 操作を実行できる場合に真を返す。偽の場合は、キーを受け付けない。指定しない場合は、常に
   * 実行できる
   */
  canRun?: () => boolean;
  /** macOS のメニューの項目の文言を返す。指定しない場合は、Rust が定義した文言を使用する */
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

export function subscribeRegistrations(listener: () => void): () => void {
  registrationListeners.add(listener);
  return () => {
    registrationListeners.delete(listener);
  };
}

function notifyRegistrations(): void {
  registrationListeners.forEach((listener) => listener());
}

const COVERING_WORKSPACE = `[aria-modal="true"], [role="menu"], ${HOLDS_WORKSPACE_SELECTOR}`;

/** モーダル、メニュー、作業画面を操作できなくするパネルを表示していない場合に真を返す */
export function isWorkspaceUncovered(): boolean {
  return document.querySelector(COVERING_WORKSPACE) === null;
}

function scopeElementOf(root: Element): Element {
  return root.closest('[role="dialog"]') ?? root;
}

function isActive(registration: Registration, target: EventTarget | null): boolean {
  if (registration.scope === "app") return true;
  if (registration.scope === "workspace") return isWorkspaceUncovered();
  const root = registration.root?.current;
  return root != null && target instanceof Node && scopeElementOf(root).contains(target);
}

export function activeHandlers(
  scope: KeybindingScope,
  target: EventTarget | null,
): Partial<Record<CommandId, CommandHandler>>[] {
  return [...registrations]
    .filter((r) => r.scope === scope && isActive(r, target))
    .map((r) => r.handlers());
}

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
 * `scope` の操作の処理を、コンポーネントをマウントしている間だけ登録する。`root` を渡す範囲では、
 * `root` を含むダイアログの中にフォーカスがある場合だけ、キーを受け付ける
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
  // React は、Tauri のイベントによる更新では、`useEffect` を描画の後に実行する。メニューには、
  // 描画の前に、更新した処理を反映する必要がある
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
