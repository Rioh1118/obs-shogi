import { invoke } from "@tauri-apps/api/core";
import type { StudyPositionsFile } from "@/entities/study-positions/model/types";
import { trackFileWrite } from "@/shared/lib/pendingWork";

export async function loadStudyPositions(): Promise<StudyPositionsFile> {
  return await invoke<StudyPositionsFile>("load_study_positions");
}

export async function saveStudyPositions(input: StudyPositionsFile): Promise<void> {
  await trackFileWrite(invoke("save_study_positions", { input }));
}
