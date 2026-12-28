import { readKindedFailure } from "@/shared/lib/kindedFailure";
import type { SaveFailureKind } from "@/entities/engine-presets/api/rust-types";
import type { SaveFailure } from "@/entities/engine-presets/model/types";

const SAVE_FAILURE_KINDS = {
  conflict: true,
  readOnly: true,
  io: true,
  invalid: true,
} satisfies Record<SaveFailureKind, true>;

/** `savePresets` の reject の値を変換する。種類を判定できない場合は `unknown` にする */
export function asSaveFailure(error: unknown): SaveFailure {
  return readKindedFailure(error, SAVE_FAILURE_KINDS);
}
