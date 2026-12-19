import { invoke } from "@tauri-apps/api/core";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { KifuFormat } from "@/entities/kifu/model/kifu";
import { trackFileWrite } from "@/shared/lib/pendingWork";

type WriteKifuRequest = {
  jkf: JKFData;
  file_path: string;
  format: string;
};

type WriteKifuResponse = {
  success: boolean;
  error?: string | null;
};

/**
 * JKFデータを指定された形式でファイルに書き込む
 */
export async function writeKifuToFile(
  jkf: JKFData,
  filePath: string,
  format: KifuFormat,
): Promise<WriteKifuResponse> {
  const request: WriteKifuRequest = {
    jkf,
    file_path: filePath,
    format,
  };

  return await trackFileWrite(invoke("write_kifu_to_file", { request }));
}
