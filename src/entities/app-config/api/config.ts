import { invoke } from "@tauri-apps/api/core";
import type { AppConfig } from "@/entities/app-config/model/types";
import { trackFileWrite } from "@/shared/lib/pendingWork";

/** `app.json` を読み込む。`engine_root` が文字列ではない場合は、`null` に変更して返す */
export async function loadConfig(): Promise<AppConfig> {
  const config = await invoke<AppConfig>("load_config");
  const isUsable = config.engine_root == null || typeof config.engine_root === "string";
  return isUsable ? config : { ...config, engine_root: null };
}

/** `app.json` の全体を `config` で上書きする。`config` にないプロパティは失われる */
export async function saveConfig(config: AppConfig): Promise<void> {
  await trackFileWrite(invoke("save_config", { config }));
}

/**
 * 現在の `app.json` を別の名前に変更して、変更した後のパスを返す。`app.json` がない場合は `null` を
 * 返す
 */
export async function backupBrokenConfig(): Promise<string | null> {
  return trackFileWrite(invoke<string | null>("backup_broken_config"));
}
