import type { EnginePreset } from "@/entities/engine-presets/model/types";

export type PresetsLoadNotice =
  | { kind: "migrated"; from: number; backup: string }
  | { kind: "backupFailed"; reason: string }
  | { kind: "migrationFailed"; reason: string }
  | { kind: "recovered"; destination: string }
  | { kind: "notRecovered"; reason: string }
  | { kind: "newerVersion"; version: number }
  | { kind: "unreadable"; reason: string };

export type LoadedPresets = {
  presets: EnginePreset[];
  /** 読み込んだ内容の識別子。`savePresets` に渡す。ファイルがない場合は `null` */
  revision: string | null;
  /** 偽の場合は、Rust が保存を拒否する */
  writable: boolean;
  /** 読み取れなかったプリセットの数。元の値は、保存した後もファイルに残る */
  unreadableCount: number;
  loadNotice: PresetsLoadNotice | null;
};

export type SaveFailureKind = "conflict" | "readOnly" | "io" | "invalid";
