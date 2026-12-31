import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  loadStudyPositions,
  saveStudyPositions,
} from "@/entities/study-positions/api/studyPositions";
import { causeOf } from "@/entities/study-positions/lib/causeOf";
import { sfenToPositionKey } from "@/entities/study-positions/lib/sfenToPositionKey";
import { StudyPositionsContext } from "@/entities/study-positions/model/context";
import type { StudyPositionsContextType } from "@/entities/study-positions/model/context";
import { createSerialQueue } from "@/shared/lib/serialQueue";
import type {
  CreateStudyPositionInput,
  StudyPosition,
  StudyPositionsFile,
  StudyPositionsState,
  UpdateStudyPositionInput,
} from "@/entities/study-positions/model/types";

function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const tag of tags) {
    const v = tag.trim();
    if (!v) continue;
    if (seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }

  return out;
}

function normalizeStoredPosition(position: StudyPosition): StudyPosition {
  return {
    ...position,
    id: position.id || crypto.randomUUID(),
    sfen: position.sfen.trim(),
    label: position.label.trim(),
    description: position.description.trim(),
    tags: normalizeTags(position.tags),
  };
}

function requirePositionKey(sfen: string): string {
  const key = sfenToPositionKey(sfen);
  if (!key) {
    throw new Error("局面を読み取れません");
  }
  return key;
}

function findByPositionKey(positions: StudyPosition[], key: string): StudyPosition | undefined {
  return positions.find((p) => sfenToPositionKey(p.sfen) === key);
}

/**
 * 課題局面の一覧を保持して、{@link useStudyPositions} に提供する。マウントした時点で、ファイルから
 * 読み込む。
 */
export function StudyPositionsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StudyPositionsState>({
    positions: [],
    isLoaded: false,
    error: null,
  });
  const [enqueue] = useState(createSerialQueue);

  const positionsRef = useRef<StudyPosition[]>([]);

  const loadingRef = useRef<Promise<void> | null>(null);

  const isLoadedRef = useRef(false);

  const unknownFieldsRef = useRef<Omit<StudyPositionsFile, "positions">>({});

  const replacePositions = useCallback(
    (positions: StudyPosition[], error: string | null = null) => {
      positionsRef.current = positions;
      setState({ positions, isLoaded: isLoadedRef.current, error });
    },
    [],
  );

  const readPositions = useCallback(async () => {
    try {
      const { positions, ...unknownFields } = await loadStudyPositions();
      unknownFieldsRef.current = unknownFields;
      isLoadedRef.current = true;
      replacePositions(positions.map(normalizeStoredPosition));
    } catch (e) {
      const message = causeOf(e);
      replacePositions(positionsRef.current, message);
      throw new Error(`課題局面を読み込めないので、書き込みません（${message}）`);
    }
  }, [replacePositions]);

  const ensureLoaded = useCallback(() => {
    loadingRef.current ??= readPositions().catch((e: unknown) => {
      loadingRef.current = null;
      throw e;
    });
    return loadingRef.current;
  }, [readPositions]);

  const commitPositions = useCallback(
    async (next: StudyPosition[]) => {
      const previous = positionsRef.current;
      replacePositions(next);
      try {
        await saveStudyPositions({ ...unknownFieldsRef.current, positions: next });
      } catch (e) {
        replacePositions(previous, causeOf(e));
        throw e;
      }
    },
    [replacePositions],
  );

  const findBySfen = useCallback((sfen: string | null | undefined): StudyPosition | null => {
    if (!sfen) return null;

    const key = sfenToPositionKey(sfen);
    if (!key) return null;

    return findByPositionKey(positionsRef.current, key) ?? null;
  }, []);

  const addPosition = useCallback(
    (input: CreateStudyPositionInput): Promise<StudyPosition> =>
      enqueue(async () => {
        await ensureLoaded();

        const key = requirePositionKey(input.sfen);
        if (findByPositionKey(positionsRef.current, key)) {
          throw new Error("この局面はもう保存されています。開き直すと編集できます");
        }

        const now = new Date().toISOString();
        const position = normalizeStoredPosition({
          id: crypto.randomUUID(),
          ...input,
          createdAt: now,
          updatedAt: now,
        });

        await commitPositions([position, ...positionsRef.current]);
        return position;
      }),
    [commitPositions, enqueue, ensureLoaded],
  );

  const updatePosition = useCallback(
    (input: UpdateStudyPositionInput): Promise<StudyPosition> =>
      enqueue(async () => {
        await ensureLoaded();

        const current = positionsRef.current.find((p) => p.id === input.id);
        if (!current) {
          throw new Error("この課題局面は、もう削除されています");
        }

        const updated = normalizeStoredPosition({
          ...current,
          sfen: input.sfen ?? current.sfen,
          label: input.label ?? current.label,
          description: input.description ?? current.description,
          state: input.state ?? current.state,
          tags: input.tags ?? current.tags,
          updatedAt: new Date().toISOString(),
        });

        if (updated.sfen !== current.sfen) {
          const key = requirePositionKey(updated.sfen);
          const others = positionsRef.current.filter((p) => p.id !== updated.id);
          if (findByPositionKey(others, key)) {
            throw new Error("同じ局面が、もう保存されています");
          }
        }

        await commitPositions(positionsRef.current.map((p) => (p.id === updated.id ? updated : p)));
        return updated;
      }),
    [commitPositions, enqueue, ensureLoaded],
  );

  const deletePosition = useCallback(
    (id: string): Promise<void> =>
      enqueue(async () => {
        await ensureLoaded();

        if (!positionsRef.current.some((p) => p.id === id)) return;

        await commitPositions(positionsRef.current.filter((p) => p.id !== id));
      }),
    [commitPositions, enqueue, ensureLoaded],
  );

  useEffect(() => {
    ensureLoaded().catch((e: unknown) => {
      console.error("[StudyPositions] load failed:", e);
    });
  }, [ensureLoaded]);

  const value = useMemo<StudyPositionsContextType>(
    () => ({ state, addPosition, updatePosition, deletePosition, findBySfen }),
    [state, addPosition, updatePosition, deletePosition, findBySfen],
  );

  return <StudyPositionsContext.Provider value={value}>{children}</StudyPositionsContext.Provider>;
}
