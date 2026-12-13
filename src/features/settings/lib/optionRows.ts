import type { UsiOptionDef } from "@/entities/engine";
import {
  type EnginePreset,
  hasCurrentDefinitions,
  MULTIPV_OPTION,
} from "@/entities/engine-presets";

/**
 * 「検討」の節に置く名前。エンジンのオプションとして送るが、利用者から見ると検討の結果の出し方なので、
 * エンジン設定の行には出さない
 */
const ANALYSIS_OPTION_NAMES: ReadonlySet<string> = new Set([MULTIPV_OPTION]);

/** エンジンの設定の行の先頭に置く名前（よく変える） */
const PINNED_OPTION_NAMES: readonly string[] = ["Threads", "USI_Hash"];

/** 値を持てる定義（`button` は値を持たないので欄を作らない） */
export type ValueDef = Exclude<UsiOptionDef, { type: "button" }>;

export type OptionRow = {
  def: ValueDef;
  /** 画面の名前（日本語）。辞書に無ければ `null` で、エンジンの綴りを出す */
  label: string | null;
  /** 保存する値。無ければ初期値（送らない） */
  value: string | null;
  /** 初期値（表示用）。値を決めていないときに効く値で、申告に既定値が無ければ `null` */
  defaultText: string | null;
  /** 値があり、初期値と違う。`fixedValue` があれば偽（保存した値は効かない） */
  changed: boolean;
  /**
   * 評価関数フォルダの `eval_options.txt` が決める値。あればエンジンは送った値をこれで上書きするので、
   * 欄はこの値を出して編集させない。保存した値（`value`）は消さない
   */
  fixedValue: string | null;
};

type OptionRowFilter = {
  /** 画面の名前・エンジンの綴りの部分一致（大小を無視） */
  query?: string;
  /** 初期値と違う値だけ */
  changedOnly?: boolean;
  /** 定跡を使うか。使わないなら定跡の設定（`group: "book"`）を出さない */
  bookUsed: boolean;
  /** 評価関数フォルダの `eval_options.txt` が決める値（`evalOptionsFor`） */
  fixed?: ReadonlyMap<string, string>;
};

/** 同じ名前の申告は最初の1件だけを残す。どちらの行も同じ値を書くので、行を分ける意味が無い */
function firstDeclarations(defs: UsiOptionDef[]): UsiOptionDef[] {
  const seen = new Set<string>();
  return defs.filter((d) => {
    if (seen.has(d.name)) return false;
    seen.add(d.name);
    return true;
  });
}

/**
 * 「エンジン設定」の行。いまのエンジンの定義（`hasCurrentDefinitions`）があるときだけ。
 *
 * - 先頭に `PINNED_OPTION_NAMES`（よく変えるもの）、続けて申告の順
 * - 出さないもの: 値を持たない `button`、アプリが決める名前（`reservedNames`。利用者が変えても送らない）、
 *   「検討」に置く名前（`ANALYSIS_OPTION_NAMES`）、定跡を使わないときの定跡の設定
 */
export function optionRows(
  draft: Pick<
    EnginePreset,
    "enginePath" | "definitions" | "definitionsFor" | "reservedNames" | "options"
  >,
  filter: OptionRowFilter,
): OptionRow[] {
  if (!hasCurrentDefinitions(draft)) return [];
  const reserved = new Set(draft.reservedNames ?? []);
  const q = (filter.query ?? "").trim().toLowerCase();
  const rows = firstDeclarations(draft.definitions ?? [])
    .filter((d): d is ValueDef => d.type !== "button")
    .filter((d) => !reserved.has(d.name) && !ANALYSIS_OPTION_NAMES.has(d.name))
    .filter((d) => filter.bookUsed || d.group !== "book")
    .map((def): OptionRow => {
      const value = draft.options[def.name] ?? null;
      const declaredDefault = def.default == null ? null : String(def.default);
      // 定跡を使う回は、値を決めていなければエンジンの既定値でなくアプリの値が送られる
      const defaultText = (filter.bookUsed && def.sentWithBook) || declaredDefault;
      const fixedValue = filter.fixed?.get(def.name) ?? null;
      return {
        def,
        label: def.label ?? null,
        value,
        defaultText,
        changed: fixedValue == null && value != null && value !== defaultText,
        fixedValue,
      };
    })
    .filter(
      (r) =>
        !q || r.def.name.toLowerCase().includes(q) || (r.label ?? "").toLowerCase().includes(q),
    )
    .filter((r) => !filter.changedOnly || r.changed);
  const pinned = PINNED_OPTION_NAMES.flatMap((name) => rows.filter((r) => r.def.name === name));
  return [...pinned, ...rows.filter((r) => !PINNED_OPTION_NAMES.includes(r.def.name))];
}
