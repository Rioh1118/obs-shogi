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

/**
 * いまの割り当ての置き場。`keybindings.json` を読んだ結果を1つ持ち、OS ごとの割り当てはそこから作る。
 *
 * 読むのは `useKeybindingReceiver`、macOS のメニュー、ボタンの説明と下の行の案内、通知の橋、設定のタブ。
 * 書くのは設定のタブと、知らせの「ファイルから削除」で、どちらも [`editKeybindingsFile`] を通す。
 * `useKeybindingReceiver` は Provider の外（`AppWide`）にあるので、手の登録（`commandHandlers.ts`）と同じくモジュールに置く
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
 * ファイルを見張らない。**ページのルートで1回だけ使う。** 外れたら読んだ結果を捨てる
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

/** 変更を書いた結果 */
export type KeybindingsEditResult =
  /** 書いた（書き換えが要らなかったときも）。`takenBack` は「初期値に戻す」で別の操作から外したキー */
  | { kind: "saved"; takenBack: KeybindingsEditPlan["takenBack"] }
  /** 編集を止める状態だった。何も書いていない。読んだ結果は置いてある */
  | { kind: "blocked" }
  /** 書けなかった。割り当ては変えていない */
  | { kind: "failed" };

/** 計画をやり直す回数の上限。外で書き換えが続くと、そのたびに読み直す */
const MAX_ATTEMPTS = 3;

/** アプリが書いてよい状態か。無いか、版が 1 までの読めたファイル（仕様の「失敗の見せ方」の編集を止める状態の外） */
function isEditable(read: KeybindingsFileRead): boolean {
  return read.stage === "missing" || (read.stage === "read" && read.version <= 1);
}

/**
 * 変更を `keybindings.json` に書く。**書く前に読み直し**、読んだ件に変更を当てた書き換えを渡す。
 * Rust が書く直前に件を比べ、外で書き換えられていれば、読み直した件に当て直す（仕様の「ファイル」の「書く」）。
 * 書けたら書いた後の中身を置く。書けなければ何も置かない（割り当ては変えない）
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
