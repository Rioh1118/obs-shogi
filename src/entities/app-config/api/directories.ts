import { backupBrokenConfig, loadConfig, saveConfig } from "@/entities/app-config/api/config";
import type { AppConfig, ChooseOpts } from "@/entities/app-config/model/types";
import { pickDirectory } from "@/shared/api/picker/pickDirectory";

type DirectoryField = "root_dir" | "engine_root";

const LABELS: Record<DirectoryField, string> = {
  root_dir: "ワークスペース",
  engine_root: "エンジンのフォルダ",
};

/** `app.json` を読み込めない場合は `null` を返す */
function readableConfig(): Promise<AppConfig | null> {
  return loadConfig().catch(() => null);
}

/** `config` は `readableConfig` が返した値である。`null` の場合は、バックアップしてから保存する */
async function saveDirectory(
  config: AppConfig | null,
  field: DirectoryField,
  directory: string,
): Promise<void> {
  if (directory.trim() === "") throw new Error(`不正な${LABELS[field]}です`);

  // TODO(#277): バックアップに失敗したことを、呼び出し側に返す。現在は、フォルダを選択し直す操作を
  // 失敗させないために、無視している
  if (!config) await backupBrokenConfig().catch(() => null);
  await saveConfig({ ...(config ?? { root_dir: null, engine_root: null }), [field]: directory });
}

async function chooseDirectory(
  field: DirectoryField,
  { force = false }: ChooseOpts,
): Promise<string | null> {
  const config = await readableConfig();
  const current = config?.[field];
  if (!force && current) return current;

  const picked = await pickDirectory(`${LABELS[field]}を選択してください`);
  if (!picked) return null;

  await saveDirectory(config, field, picked);
  return picked;
}

/**
 * ワークスペースのフォルダを選択するダイアログを表示して、選択したパスを設定に保存して返す。
 * 取り消された場合は `null` を返して、設定を変更しない。`force` が真でない場合は、設定にある
 * パスを、ダイアログを表示しないで返す。
 *
 * 設定を読み込めない場合は、`app.json` をバックアップしてから保存する。バックアップに失敗した場合も
 * 保存する。
 */
export function chooseRootDir(opts: ChooseOpts = {}): Promise<string | null> {
  return chooseDirectory("root_dir", opts);
}

/**
 * エンジンのフォルダを選択するダイアログを表示して、選択したパスを設定に保存して返す。返す値、
 * `force` の意味、設定を読み込めない場合の動作は `chooseRootDir` と同じである。
 */
export function chooseEngineRoot(opts: ChooseOpts = {}): Promise<string | null> {
  return chooseDirectory("engine_root", opts);
}

/**
 * ワークスペースのパスを設定に保存する。パスが空の場合は例外になる。設定を読み込めない場合の動作は
 * `chooseRootDir` と同じである。
 */
export async function setRootDir(rootDir: string): Promise<void> {
  await saveDirectory(await readableConfig(), "root_dir", rootDir);
}
