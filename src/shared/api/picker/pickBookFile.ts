import { openSinglePath } from "@/shared/api/picker/openSinglePath";

/**
 * 定跡のファイルを選択するダイアログを表示する。利用者がキャンセルした場合は `null` を返す。
 *
 * アプリが読み取れない形式の拡張子も選択できる。読み取れるかどうかは、Rust が判定する。
 */
export async function pickBookFile(): Promise<string | null> {
  return openSinglePath({
    directory: false,
    title: "定跡ファイルを選択してください",
    filters: [{ name: "定跡", extensions: ["db", "bin", "sbk", "ybb"] }],
  });
}
