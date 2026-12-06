import { useEffect, useSyncExternalStore } from "react";
import { loadKeybindingsFile, type KeybindingsFileRead } from "../api/keybindingsFile";
import type { Platform } from "../lib/keySequence";
import { currentPlatform } from "../lib/platform";
import { resolveKeybindings, type ResolvedKeybindings } from "../lib/resolveKeybindings";
import { defaultKeybindingsFor } from "./defaultKeybindings";

/**
 * いまの割り当ての置き場。`keybindings.json` を読んだ結果を1つ持ち、OS ごとの割り当てはそこから作る。
 *
 * 読むのは `useKeybindingReceiver`、macOS のメニュー、ボタンの説明と下の行の案内、通知の橋。
 * `useKeybindingReceiver` は Provider の外（`AppRouter`）にあるので、手の登録（`commandHandlers.ts`）と同じくモジュールに置く
 */

/** 読んだ結果。`null` はまだ読んでいない（起動の途中。受けない条件2） */
let fileRead: KeybindingsFileRead | null = null;
/** 読んだ結果を文字列にしたもの。同じ中身を読み直したときに何もしないために比べる */
let fileReadText = "";
const resolvedByPlatform = new Map<Platform, ResolvedKeybindings>();
const listeners = new Set<() => void>();

function changed(): void {
  resolvedByPlatform.clear();
  listeners.forEach((listener) => listener());
}

/**
 * 読んだ結果を置く。前と同じ中身なら何もせず `false`（仕様の「ファイルが変わっていなければ何もしない」）。
 * 変わったら割り当てを作り直し、購読者に知らせる。作り直した割り当ては別のオブジェクトになるので、
 * 読み手は同じかどうかで「新しく読んだ中身か」を見分けられる
 */
export function adoptKeybindingsFile(read: KeybindingsFileRead): boolean {
  const text = JSON.stringify(read);
  if (fileRead !== null && text === fileReadText) return false;
  fileRead = read;
  fileReadText = text;
  changed();
  return true;
}

/** 読んだ結果を捨て、読む前に戻す。読み手（`useKeybindingsFileLoader`）が外れたとき */
export function forgetKeybindingsFile(): void {
  if (fileRead === null) return;
  fileRead = null;
  fileReadText = "";
  changed();
}

/** 割り当てが変わるたびに呼ぶ。返す関数で外す */
export function subscribeKeybindings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** その OS のいまの割り当てとファイルの状態。まだ読んでいなければ `null` */
export function resolvedKeybindingsFor(platform: Platform): ResolvedKeybindings | null {
  if (fileRead === null) return null;
  let resolved = resolvedByPlatform.get(platform);
  if (!resolved) {
    resolved = resolveKeybindings(fileRead, defaultKeybindingsFor(platform), platform);
    resolvedByPlatform.set(platform, resolved);
  }
  return resolved;
}

/** いま動いている OS の割り当てとファイルの状態。まだ読んでいなければ `null` */
export function useResolvedKeybindings(): ResolvedKeybindings | null {
  return useSyncExternalStore(subscribeKeybindings, () =>
    resolvedKeybindingsFor(currentPlatform()),
  );
}

/**
 * 読む。読めなかったら（コマンドが失敗したら）「読めない」として置く。既定で動く。
 * 読み終えたときに読み手が外れていたら置かない（置くと、捨てた結果が戻る）
 */
async function readKeybindingsFile(isLive: () => boolean): Promise<void> {
  let read: KeybindingsFileRead;
  try {
    read = await loadKeybindingsFile();
  } catch (error: unknown) {
    console.error("[keybindings] キーの割り当てのファイルを読めなかった:", error);
    read = { stage: "unreadable", reason: String(error) };
  }
  // 読めない理由（Rust の入出力のエラー）は利用者の言葉ではないので、画面に出さずログへ回す
  if (read.stage === "unreadable") console.warn("[keybindings] ファイルを読めない:", read.reason);
  if (isLive()) adoptKeybindingsFile(read);
}

/**
 * `keybindings.json` を、起動のときとウィンドウにフォーカスが戻ったときに読む（仕様の判断 K19）。
 * ファイルを見張らない。**ページの根で1回だけ使う。** 外れたら読んだ結果を捨てる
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
