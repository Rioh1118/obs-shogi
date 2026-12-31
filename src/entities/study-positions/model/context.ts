import { createContext } from "react";
import type {
  CreateStudyPositionInput,
  StudyPosition,
  StudyPositionsState,
  UpdateStudyPositionInput,
} from "@/entities/study-positions/model/types";

/**
 * 課題局面の一覧と操作。
 *
 * `addPosition`、`updatePosition`、`deletePosition` は、呼び出した順に1つずつ実行する。次の場合は
 * 失敗して、一覧は操作の前の内容になる。
 *
 * - 課題局面のファイルを読み込めない場合。ファイルには書き込まない
 * - `sfen` の項目が4つより少ない場合
 * - 同じ局面の課題局面がすでにある場合。手数は比較しない
 * - 更新する課題局面がない場合
 * - 保存に失敗した場合
 *
 * `sfen` を変更しない更新では、`sfen` の項目の数と、同じ局面の課題局面を検査しない。
 *
 * `deletePosition` は、指定した課題局面がない場合に、何も実行しないで成功する。
 *
 * `findBySfen` は、手数を除いて同じ局面の課題局面を返す。該当する課題局面がない場合は `null` を
 * 返す。
 */
export type StudyPositionsContextType = {
  state: StudyPositionsState;

  addPosition: (input: CreateStudyPositionInput) => Promise<StudyPosition>;
  updatePosition: (input: UpdateStudyPositionInput) => Promise<StudyPosition>;
  deletePosition: (id: string) => Promise<void>;

  findBySfen: (sfen: string | null | undefined) => StudyPosition | null;
};

export const StudyPositionsContext = createContext<StudyPositionsContextType | null>(null);
