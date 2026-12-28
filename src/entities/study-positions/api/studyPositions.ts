import { invoke } from "@tauri-apps/api/core";
import type { StudyPositionsFile } from "@/entities/study-positions/model/types";
import { trackFileWrite } from "@/shared/lib/pendingWork";

/**
 * 保存した課題局面を読み込む。ファイルがない場合は空の一覧を返す。ファイルの内容を読み取れない
 * 場合は失敗する。
 */
export async function loadStudyPositions(): Promise<StudyPositionsFile> {
  return await invoke<StudyPositionsFile>("load_study_positions");
}

/**
 * 課題局面のファイルの全体を、`input` で置き換える。`input` に含まれない課題局面は
 * ファイルからなくなる。
 */
export async function saveStudyPositions(input: StudyPositionsFile): Promise<void> {
  await trackFileWrite(invoke("save_study_positions", { input }));
}
