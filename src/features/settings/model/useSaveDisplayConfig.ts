import { useState } from "react";
import { useAppConfig, type DisplayConfigPatch } from "@/entities/app-config";

/** 保存に成功したかどうかを返す。 */
export type SaveDisplayConfig = (patch: DisplayConfigPatch) => Promise<boolean>;

/** 表示の設定を保存する関数と、最後の保存が失敗した理由を返す。最後の保存が成功した場合は、`error` は `null` である。 */
export function useSaveDisplayConfig() {
  const { setDisplayConfig } = useAppConfig();
  const [error, setError] = useState<string | null>(null);

  const save: SaveDisplayConfig = async (patch) => {
    const result = await setDisplayConfig(patch);
    setError(result.success ? null : result.error);
    return result.success;
  };

  return { save, error };
}
