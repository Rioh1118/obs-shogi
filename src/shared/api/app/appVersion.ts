import { getVersion } from "@tauri-apps/api/app";

/**
 * `tauri.conf.json` の `version` を返す。
 *
 * リポジトリの値は開発用である。リリースのビルドだけが、リリースのタグの値に書き換える。
 */
export async function getAppVersion(): Promise<string> {
  return getVersion();
}
