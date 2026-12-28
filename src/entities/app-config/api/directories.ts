import { backupBrokenConfig, loadConfig, saveConfig } from "@/entities/app-config/api/config";
import type { AppConfig, ChooseOpts } from "@/entities/app-config/model/types";
import { pickDirectory } from "@/shared/api/picker/pickDirectory";

async function currentConfig(): Promise<{ config: AppConfig; loaded: boolean }> {
  try {
    return { config: await loadConfig(), loaded: true };
  } catch {
    return { config: { root_dir: null, engine_root: null }, loaded: false };
  }
}

// TODO(#277): バックアップに失敗したことを、呼び出し側に返す
async function saveOver(config: AppConfig, loaded: boolean): Promise<void> {
  if (!loaded) {
    try {
      await backupBrokenConfig();
    } catch {
      // バックアップの失敗を無視する。フォルダを選択し直す操作を、失敗させないためである
    }
  }
  await saveConfig(config);
}

function ensureNonEmpty(label: string, value: string | null): string {
  if (!value || value.trim().length === 0) {
    throw new Error(`不正な${label}です`);
  }
  return value;
}

type DirectoryField = "root_dir" | "engine_root";

async function chooseDirectory(
  field: DirectoryField,
  label: string,
  { force = false }: ChooseOpts,
): Promise<string | null> {
  const { config, loaded } = await currentConfig();

  const current = config[field];
  if (!force && current) return current;

  const picked = await pickDirectory(`${label}を選択してください`);
  if (!picked) return null;

  const directory = ensureNonEmpty(label, picked);
  await saveOver({ ...config, [field]: directory }, loaded);
  return directory;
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
  return chooseDirectory("root_dir", "ワークスペース", opts);
}

/**
 * エンジンのフォルダを選択するダイアログを表示して、選択したパスを設定に保存して返す。返す値、
 * `force` の意味、設定を読み込めない場合の動作は `chooseRootDir` と同じである。
 */
export function chooseEngineRoot(opts: ChooseOpts = {}): Promise<string | null> {
  return chooseDirectory("engine_root", "エンジンのフォルダ", opts);
}

/**
 * ワークスペースのパスを設定に保存する。パスが空の場合は例外になる。設定を読み込めない場合の動作は
 * `chooseRootDir` と同じである。
 */
export async function setRootDir(rootDir: string): Promise<void> {
  const { config, loaded } = await currentConfig();
  const next = ensureNonEmpty("ワークスペース", rootDir);
  await saveOver({ ...config, root_dir: next }, loaded);
}
