import { useEffect, useSyncExternalStore } from "react";
import {
  loadKeybindingsFile,
  saveKeybindingsFile,
  type KeybindingsFileRead,
  type KeybindingsSaveOutcome,
} from "@/entities/keybinding/api/keybindingsFile";
import {
  planKeybindingsEdit,
  type KeybindingsEditIntent,
  type KeybindingsEditPlan,
} from "@/entities/keybinding/lib/fileEdit";
import {
  resolveKeybindings,
  type ResolvedKeybindings,
} from "@/entities/keybinding/lib/resolveKeybindings";
import { defaultKeybindingsFor } from "@/entities/keybinding/model/defaultKeybindings";
import { type Platform, currentPlatform } from "@/shared/lib/platform";

let fileRead: KeybindingsFileRead | null = null;
let fileReadText = "";
const resolvedByPlatform = new Map<Platform, ResolvedKeybindings>();
const listeners = new Set<() => void>();

function changed(): void {
  resolvedByPlatform.clear();
  listeners.forEach((listener) => listener());
}

/**
 * 割り当てのファイルの内容を、アプリの全体の割り当てに反映する。保持している内容と同じ場合は、何も
 * 変更しないで偽を返す
 */
export function adoptKeybindingsFile(read: KeybindingsFileRead): boolean {
  const text = JSON.stringify(read);
  if (fileRead !== null && text === fileReadText) return false;
  fileRead = read;
  fileReadText = text;
  changed();
  return true;
}

/** 保持している割り当てのファイルの内容を破棄して、読み込んでいない状態に戻す */
export function forgetKeybindingsFile(): void {
  if (fileRead === null) return;
  fileRead = null;
  fileReadText = "";
  changed();
}

export function subscribeKeybindings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resolvedKeybindingsFor(platform: Platform): ResolvedKeybindings | null {
  if (fileRead === null) return null;
  let resolved = resolvedByPlatform.get(platform);
  if (!resolved) {
    resolved = resolveKeybindings(fileRead, defaultKeybindingsFor(platform), platform);
    resolvedByPlatform.set(platform, resolved);
  }
  return resolved;
}

/**
 * 実行している OS の割り当てと、割り当てのファイルの状態を返す。ファイルの読み込みが完了するまでは
 * `null` を返す
 */
export function useResolvedKeybindings(): ResolvedKeybindings | null {
  return useSyncExternalStore(subscribeKeybindings, () =>
    resolvedKeybindingsFor(currentPlatform()),
  );
}

async function readKeybindingsFile(isLive: () => boolean): Promise<void> {
  let read: KeybindingsFileRead;
  try {
    read = await loadKeybindingsFile();
  } catch (error: unknown) {
    console.error("[keybindings] キーの割り当てのファイルを読めなかった:", error);
    read = { stage: "unreadable", reason: String(error) };
  }
  if (read.stage === "unreadable") console.warn("[keybindings] ファイルを読めない:", read.reason);
  if (isLive()) adoptKeybindingsFile(read);
}

/**
 * 割り当てのファイルを、マウントした時点と、ウィンドウにフォーカスが戻った時点で読み込む。
 * アンマウントすると、読み込んだ内容を破棄する。アプリの全体で1か所だけで使用する
 */
export function useKeybindingsFileLoader(): void {
  useEffect(() => {
    let live = true;
    const isLive = () => live;
    void readKeybindingsFile(isLive);
    const onFocus = () => void readKeybindingsFile(isLive);
    window.addEventListener("focus", onFocus);
    return () => {
      live = false;
      window.removeEventListener("focus", onFocus);
      forgetKeybindingsFile();
    };
  }, []);
}

/**
 * 割り当ての変更の結果。
 * - `saved`: 書き込んだか、書き込む変更がなかった。`takenBack` は、`reset` で別の操作から削除した
 *   キーである
 * - `blocked`: 編集できない状態のファイルなので、書き込んでいない
 * - `failed`: 書き込みに失敗した。割り当ては変わっていない
 */
export type KeybindingsEditResult =
  | { kind: "saved"; takenBack: KeybindingsEditPlan["takenBack"] }
  | { kind: "blocked" }
  | { kind: "failed" };

const MAX_ATTEMPTS = 3;

function isEditable(read: KeybindingsFileRead): boolean {
  return read.stage === "missing" || (read.stage === "read" && read.version <= 1);
}

/**
 * 割り当てのファイルを読み込み直して、`intent` の変更を書き込む。成功した場合は、アプリの
 * 割り当てにも反映する。失敗した場合も reject しない
 */
export async function editKeybindingsFile(
  intent: KeybindingsEditIntent,
): Promise<KeybindingsEditResult> {
  const platform = currentPlatform();
  const defaults = defaultKeybindingsFor(platform);
  try {
    let read = await loadKeybindingsFile();
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      if (!isEditable(read)) {
        adoptKeybindingsFile(read);
        return { kind: "blocked" };
      }
      const entries = read.stage === "read" ? read.entries : [];
      const plan = planKeybindingsEdit(entries, intent, defaults, platform);
      if (plan.edit.remove.length === 0 && plan.edit.append.length === 0) {
        adoptKeybindingsFile(read);
        return { kind: "saved", takenBack: plan.takenBack };
      }
      const saved: KeybindingsSaveOutcome = await saveKeybindingsFile({
        expected: read.stage === "read" ? read.entries : null,
        ...plan.edit,
      });
      if (saved.outcome === "conflict") {
        read = saved.file;
        continue;
      }
      adoptKeybindingsFile(saved.file);
      return saved.outcome === "saved"
        ? { kind: "saved", takenBack: plan.takenBack }
        : { kind: "blocked" };
    }
    console.error("[keybindings] 書く間に、外でファイルが書き換えられ続けた");
    return { kind: "failed" };
  } catch (error: unknown) {
    console.error("[keybindings] キーの割り当てのファイルに書けなかった:", error);
    return { kind: "failed" };
  }
}
