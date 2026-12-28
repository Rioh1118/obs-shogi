import type {
  EngineCandidate,
  FileCandidate,
  ProfileCandidate,
} from "@/entities/ai-library/api/aiLibrary";
import type { EnginePreset } from "@/entities/engine-presets";
import { isSelectableEngine } from "@/features/settings/lib/presetEngineOptions";

function pickDefaultEvalFile(profile: ProfileCandidate | null): FileCandidate | null {
  const xs = profile?.eval_files ?? [];
  if (xs.length === 0) return null;
  return xs.find((f) => f.entry === "nn.bin") ?? xs[0];
}

function pickDefaultBook(profile: ProfileCandidate | null): FileCandidate | null {
  const xs = profile?.book_files ?? [];
  if (xs.length === 0) return null;
  return xs[0];
}

/**
 * プリセットの空の項目を、候補から設定する。設定する項目がない場合は、引数と同じ参照を返す。
 *
 * エンジンは、選択できる候補が1つだけの場合に設定する。
 */
export function autofillPreset(
  cur: EnginePreset,
  candidates: {
    profiles: ProfileCandidate[];
    engines: EngineCandidate[];
  },
): EnginePreset {
  const { profiles, engines } = candidates;
  const next = { ...cur };
  let changed = false;

  if (!next.aiName.trim()) {
    const p = profiles.find((x) => x.has_eval_dir) ?? profiles[0] ?? null;
    if (p) {
      next.aiName = p.name;
      changed = true;
    }
  }

  const prof = profiles.find((p) => p.name === next.aiName.trim()) ?? null;

  if (!next.enginePath.trim()) {
    const selectable = engines.filter(isSelectableEngine);
    if (selectable.length === 1) {
      next.enginePath = selectable[0].path;
      changed = true;
    }
  }

  if (!next.evalFilePath.trim()) {
    const defEval = pickDefaultEvalFile(prof);
    const path = defEval ? defEval.path : "";
    if (next.evalFilePath !== path) {
      next.evalFilePath = path;
      changed = true;
    }
  }

  if (next.bookEnabled && !(next.bookFilePath ?? "").trim()) {
    const defBook = pickDefaultBook(prof);
    const path = defBook ? defBook.path : null;
    if (next.bookFilePath !== path) {
      next.bookFilePath = path;
      changed = true;
    }
  }

  return changed ? next : cur;
}
