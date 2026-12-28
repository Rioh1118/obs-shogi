import type { SetOptionValue } from "@/shared/api/wire.gen";
import type { EngineRuntimeConfig } from "@/entities/engine/model/types";

/** 利用者が指定したオプションの値を、Rust に渡す形式に変換する。評価関数と定跡は含まない */
export function toOptionValues(config: EngineRuntimeConfig): SetOptionValue[] {
  return Object.entries(config.values).map(([name, value]) => ({ name, value }));
}
