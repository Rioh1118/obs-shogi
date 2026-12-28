import type { FsKind, ProfileCandidate } from "@/entities/ai-library/api/aiLibrary";

type FileChoice = {
  value: string;
  label: string;
  disabled?: boolean;
  folder: string | null;
};

export function isFileKind(kind: FsKind): boolean {
  return kind === "file" || kind === "symlink";
}

/** パスを画面に表示する短い名前にする。`eval/` と `book/` の中のファイルは、フォルダの名前を付ける。 */
export function fileLabel(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  const file = parts[parts.length - 1] ?? path;
  const kind = parts[parts.length - 2];
  const folder = parts[parts.length - 3];
  return (kind === "eval" || kind === "book") && folder ? `${folder} / ${file}` : file;
}

function keepCurrent(choices: FileChoice[], current: string | null): FileChoice[] {
  const cur = (current ?? "").trim();
  if (!cur || choices.some((c) => c.value === cur)) return choices;
  return [{ value: cur, label: `${fileLabel(cur)}（現在の選択）`, folder: null }, ...choices];
}

/** 評価関数の型の名前を返す。候補にないファイルと、型を判定できないファイルの場合は `null` を返す。 */
export function evalTypeOf(profiles: ProfileCandidate[], path: string): string | null {
  for (const p of profiles) {
    const found = p.eval_files.find((f) => f.path === path);
    if (found) return found.eval_type ?? null;
  }
  return null;
}

/** 評価関数の選択肢を返す。`current` が候補にない場合は、現在の選択として追加する。 */
export function evalChoices(profiles: ProfileCandidate[], current: string): FileChoice[] {
  const files = profiles.flatMap((p) =>
    [...p.eval_files]
      .sort((a, b) => Number(b.entry === "nn.bin") - Number(a.entry === "nn.bin"))
      .map((f) => ({
        value: f.path,
        label: `${p.name} / ${f.entry}`,
        disabled: !isFileKind(f.kind),
        folder: p.name,
      })),
  );
  return [{ value: "", label: "指定しない", folder: null }, ...keepCurrent(files, current)];
}

function splitExt(entry: string): [string, string] {
  const dot = entry.lastIndexOf(".");
  return dot <= 0 ? [entry, ""] : [entry.slice(0, dot), entry.slice(dot + 1).toLowerCase()];
}

function isShadowedByDb(entry: string, siblings: string[]): boolean {
  const [stem, ext] = splitExt(entry);
  if (ext !== "ybb") return false;
  return siblings.some((other) => {
    const [otherStem, otherExt] = splitExt(other);
    return otherExt === "db" && otherStem.toLowerCase() === stem.toLowerCase();
  });
}

/** 選択した `.ybb` の定跡の代わりに、同じ名前の `.db` を YaneuraOu が読み込むかどうかを返す。 */
export function bookReadAsDb(profiles: ProfileCandidate[], path: string | null): boolean {
  if (!path) return false;
  return profiles.some((p) => {
    const entries = p.book_files.map((f) => f.entry);
    return p.book_files.some((f) => f.path === path && isShadowedByDb(f.entry, entries));
  });
}

/** 定跡の選択肢を返す。`current` が候補にない場合は、現在の選択として追加する。 */
export function bookChoices(profiles: ProfileCandidate[], current: string | null): FileChoice[] {
  const files = profiles.flatMap((p) => {
    const entries = p.book_files.map((f) => f.entry);
    return p.book_files.map((f) => ({
      value: f.path,
      label: `${p.name} / ${f.entry}${isShadowedByDb(f.entry, entries) ? "（.db が読まれる）" : ""}`,
      disabled: !isFileKind(f.kind),
      folder: p.name,
    }));
  });
  return [{ value: "", label: "使わない", folder: null }, ...keepCurrent(files, current)];
}
