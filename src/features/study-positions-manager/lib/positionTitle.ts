import type { StudyPosition } from "@/entities/study-positions/model/types";

/** 画面に表示するタイトルを返す。 */
export function titleOf(position: StudyPosition): string {
  return position.label || "（タイトルなし）";
}
