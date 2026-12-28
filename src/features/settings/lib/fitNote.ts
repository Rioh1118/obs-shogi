import {
  type ClampedValue,
  type DroppedValue,
  type FittedValues,
  probePathOf,
} from "@/entities/engine-presets";

/** エンジンの情報に合わせて変更したオプションの値と、対象のエンジンのパス */
export type FitNote = Pick<FittedValues, "clamped" | "dropped"> & { enginePath: string };

const DROP_REASON: Record<DroppedValue["reason"], string> = {
  notDeclared: "このエンジンに無い",
  overriddenByBinding: "アプリが決める値。評価関数・定跡の欄か、検討の方針で決まる",
  notInVars: "選択肢に無い",
  invalidType: "型が合わない",
  button: "値を持たない",
};

function rangeOf(c: ClampedValue): string {
  return `${c.min ?? ""}〜${c.max ?? ""}`;
}

/** 変更したオプションの説明を、1件ずつ返す。`note` が別のエンジンの結果の場合は、空の配列を返す。 */
export function fitNoteLines(note: FitNote | null, enginePath: string): string[] {
  if (!note || note.enginePath !== probePathOf(enginePath)) return [];
  return [
    ...note.dropped.map((d) => `${d.name} = ${d.value} を削除しました（${DROP_REASON[d.reason]}）`),
    ...note.clamped.map(
      (c) =>
        `${c.name} を ${c.from} から ${c.value} に丸めました（このエンジンの範囲は ${rangeOf(c)}）`,
    ),
  ];
}
