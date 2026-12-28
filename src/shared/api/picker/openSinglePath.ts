import { open as dialogOpen, type OpenDialogOptions } from "@tauri-apps/plugin-dialog";

/** OS の選択のダイアログを表示して、選択されたパスを返す。利用者がキャンセルした場合は `null` を返す。 */
export async function openSinglePath(
  options: Omit<OpenDialogOptions, "multiple">,
): Promise<string | null> {
  const selected: string | string[] | null = await dialogOpen({ ...options, multiple: false });
  if (!selected) return null;
  return Array.isArray(selected) ? (selected[0] ?? null) : selected;
}
