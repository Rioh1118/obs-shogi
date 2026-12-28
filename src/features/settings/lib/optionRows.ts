import type { UsiOptionDef } from "@/entities/engine";
import {
  type EnginePreset,
  hasCurrentDefinitions,
  MULTIPV_OPTION,
} from "@/entities/engine-presets";

const ANALYSIS_OPTION_NAMES: ReadonlySet<string> = new Set([MULTIPV_OPTION]);

const PINNED_OPTION_NAMES: readonly string[] = ["Threads", "USI_Hash"];

export type ValueDef = Exclude<UsiOptionDef, { type: "button" }>;

export type OptionRow = {
  def: ValueDef;
  /** 日本語の名前。ない場合は `null` */
  label: string | null;
  /** プリセットに保存した値。保存していない場合は `null` */
  value: string | null;
  /** 値を保存していない場合に、エンジンが使用する値。初期値が分からない場合は `null` */
  defaultText: string | null;
  changed: boolean;
  /** `eval_options.txt` で決定される値。`null` ではない場合は、`value` は使用されない */
  fixedValue: string | null;
};

type OptionRowFilter = {
  query?: string;
  changedOnly?: boolean;
  bookUsed: boolean;
  fixed?: ReadonlyMap<string, string>;
};

function firstDeclarations(defs: UsiOptionDef[]): UsiOptionDef[] {
  const seen = new Set<string>();
  return defs.filter((d) => {
    if (seen.has(d.name)) return false;
    seen.add(d.name);
    return true;
  });
}

/**
 * エンジン設定の一覧の行を返す。エンジンの情報が現在のエンジンのものではない場合は、空の配列を返す。
 *
 * アプリが値を決定するオプション、「検討」の節で設定するオプション、値がない `button` は含まない。`bookUsed` が偽の場合は、定跡のオプションも
 * 含まない。`Threads` と `USI_Hash` を先頭に配置する。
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
