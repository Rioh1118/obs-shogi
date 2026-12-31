import type { EngineRuntimeConfig, UsiOptionDef } from "@/entities/engine";
import type { PresetsLoadNotice, SaveFailureKind } from "@/shared/api/wire.gen";

export type PresetId = string;
export type UsiOptionMap = Record<string, string>;

export type AnalysisDefaults = {
  timeSeconds?: number;
  depth?: number;
  nodes?: number;
  mateSearch: boolean;
};

export type EnginePreset = {
  id: PresetId;
  label: string;

  /** 評価関数と定跡のフォルダの名前。エンジンの起動には使用しない */
  profileName: string;
  enginePath: string;
  /**
   * 評価関数の絶対パス。ファイルとフォルダのどちらも指定できる。空の文字列は、指定しないことを示す
   */
  evalFilePath: string;

  /**
   * 定跡を使用する設定かどうか。`bookFilePath` がない場合もあるので、使用するかどうかは
   * `bookInUse` で判定する
   */
  bookEnabled: boolean;
  bookFilePath: string | null;

  options: UsiOptionMap;
  analysis?: AnalysisDefaults;

  /**
   * エンジンが返したオプションの定義。入力欄の表示だけに使用する。`hasCurrentDefinitions` が真の
   * 場合だけ読み取る
   */
  definitions?: UsiOptionDef[] | null;
  /** アプリが値を決定するオプションの名前。入力欄の表示だけに使用する */
  reservedNames?: string[] | null;
  /** `definitions` を返したエンジンのパス */
  definitionsFor?: string | null;
  /** `definitions` を読み込んだ時刻。ISO 8601 の形式である */
  probedAt?: string | null;
  /** エンジンが `id name` で返した名前 */
  engineName?: string | null;
  /** エンジンが `id author` で返した作者の名前 */
  engineAuthor?: string | null;
};

export type { LoadedPresets } from "@/entities/engine-presets/api/presets";
export type { PresetsLoadNotice, SaveFailureKind } from "@/shared/api/wire.gen";

/** 保存を拒否された理由。`message` は Rust が作成したログ用の文である */
export type SaveFailure = {
  kind: SaveFailureKind | "unknown";
  message: string;
};

/** エンジンを起動できる設定である場合に真を返す。評価関数がない場合も真である */
export function isPresetConfigured(p: EnginePreset): boolean {
  return Boolean(p.enginePath);
}

/** 定跡を使用する設定で、定跡のパスがある場合に真を返す */
export function bookInUse(p: Pick<EnginePreset, "bookEnabled" | "bookFilePath">): boolean {
  return p.bookEnabled && (p.bookFilePath ?? "").trim() !== "";
}

type AsyncStatus = "idle" | "loading" | "ok" | "error";

export type EnginePresetsState = {
  status: AsyncStatus;
  error: string | null;
  presets: EnginePreset[];
  selectedPresetId: PresetId | null;
  /** 偽の場合は、変更の操作が `readOnly` で失敗する */
  writable: boolean;
  /** 読み取れなかったプリセットの数。元の値はファイルに残る */
  unreadableCount: number;
  /** 最後の読み込みの通知 */
  loadNotice: PresetsLoadNotice | null;
  /** 読み込みが成功するたびに 1 を加算する番号 */
  loadSeq: number;
  /** 最後の保存の失敗。次の保存の成功と、読み込みの成功で `null` になる */
  saveFailure: SaveFailure | null;
  /** 最後に選択したプリセットを、設定に保存できなかった理由。次の保存の成功で `null` になる */
  selectionSaveFailure: { reason: string } | null;
};

export type EnginePresetsContextType = {
  state: EnginePresetsState;

  selectedPreset: EnginePreset | null;
  /**
   * 選択しているプリセットの、エンジンの起動の設定。選択していない場合と、エンジンのパスがない
   * 場合は `null`
   */
  runtimeConfig: EngineRuntimeConfig | null;

  reload: () => Promise<void>;

  selectPreset: (id: PresetId | null) => Promise<void>;
  /**
   * プリセットを作成して保存する。保存に成功した後に `state` を変更して、作成したプリセットを返す。
   * 失敗した場合は `state.saveFailure` を設定して `null` を返す。
   */
  createPreset: (partial?: Partial<EnginePreset>) => Promise<EnginePreset | null>;
  /**
   * プリセットを複製して保存した後に、複製したプリセットを選択する。`id` がない場合と、保存に
   * 失敗した場合は `null` を返す。
   */
  duplicatePreset: (id: PresetId) => Promise<EnginePreset | null>;
  /**
   * `patch` のプロパティを変更して保存する。保存に失敗した場合は `state.saveFailure` を設定して偽を
   * 返す
   */
  updatePreset: (id: PresetId, patch: Partial<EnginePreset>) => Promise<boolean>;
  /**
   * プリセットを削除して保存する。選択しているプリセットの場合は、先頭のプリセットを選択する。
   * 保存に失敗した場合は `state.saveFailure` を設定して偽を返す。
   */
  deletePreset: (id: PresetId) => Promise<boolean>;
};
