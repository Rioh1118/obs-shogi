import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "@/features/settings/ui/tabs/EngineTab.scss";

import { Plus, RefreshCcw } from "lucide-react";

import Button from "@/shared/ui/Button/Button";
import ConfirmDialog from "@/shared/ui/ConfirmDialog";
import Spinner from "@/shared/ui/Spinner";
import SSection from "@/features/settings/ui/kit/SSection";

import EngineFolderSections from "@/features/settings/ui/ai-library-tab/EngineFolderSections";
import EnginePresetEditDialogPanel from "@/features/settings/ui/engine-preset-dialog/EnginePresetEditDialogPanel";
import MateSearchSection from "@/features/settings/ui/engine-tab/MateSearchSection";
import PresetRow, { type RowMoveKey } from "@/features/settings/ui/engine-tab/PresetRow";
import { ROWS_PER_CHUNK, useNearChunks } from "@/features/settings/ui/engine-tab/useNearChunks";
import {
  type EnginePreset,
  MULTIPV_OPTION,
  type PresetId,
  useEnginePresets,
} from "@/entities/engine-presets";
import { savedInt } from "@/features/settings/lib/presetOptionValues";
import { useScrollMore } from "@/shared/lib/useScrollMore";

/** 適用中を先頭にして、残りは名前順に並べる */
function sortForList(presets: EnginePreset[], selectedId: PresetId | null) {
  return [...presets].sort((a, b) => {
    if (a.id === selectedId) return -1;
    if (b.id === selectedId) return 1;
    return a.label.localeCompare(b.label);
  });
}

function drawnRow(table: HTMLElement | null, id: PresetId): HTMLElement | undefined {
  const rows = table?.querySelectorAll<HTMLElement>("[data-preset-id]") ?? [];
  return [...rows].find((el) => el.dataset.presetId === id);
}

export default function EngineTab() {
  const { state, reload, selectPreset, createPreset, duplicatePreset, deletePreset } =
    useEnginePresets();

  const [editingId, setEditingId] = useState<PresetId | null>(null);

  const selectedId = state.selectedPresetId;
  const presets = state.presets;

  const sorted = useMemo(() => sortForList(presets, selectedId), [presets, selectedId]);

  // 書けないファイル（新しい版、読めない、移せなかった）では変更の操作を押せなくする。
  // 理由は帯が出す（`PresetsFileBridge`）
  const readOnly = !state.writable;

  const canDelete = !readOnly && presets.length > 1;

  // 確認の相手は id で持ち、描くたびに一覧から引く。開いている間に一覧が読み直されて
  // 相手が消えた・最後の1件になった・書けなくなったときは、確認ごと閉じる
  const [pendingDeleteId, setPendingDeleteId] = useState<PresetId | null>(null);
  const [deletingId, setDeletingId] = useState<PresetId | null>(null);
  const pendingDelete = canDelete ? (presets.find((p) => p.id === pendingDeleteId) ?? null) : null;
  const askDelete = useCallback((preset: EnginePreset) => setPendingDeleteId(preset.id), []);
  const handleConfirmDelete = useCallback(async () => {
    if (!pendingDelete) return;
    const id = pendingDelete.id;
    setDeletingId(id);
    try {
      await deletePreset(id);
    } finally {
      // 実行中に閉じて別の行の確認を開いていたら、そちらには触れない
      setDeletingId((current) => (current === id ? null : current));
      setPendingDeleteId((current) => (current === id ? null : current));
    }
  }, [pendingDelete, deletePreset]);
  const handleSelect = useCallback((id: PresetId) => void selectPreset(id), [selectPreset]);
  const handleDuplicate = useCallback(
    (id: PresetId) => void duplicatePreset(id),
    [duplicatePreset],
  );

  const listRef = useScrollMore<HTMLDivElement>();
  // エンジンのフォルダの節を開いている間は、一覧でなくタブが送る箱になる（`EngineTab.scss`）
  const tabRef = useScrollMore<HTMLDivElement>();

  // 表（grid）には Tab で1度だけ入り、行の間は矢印で動く。止まるのは最後に触れた行で、
  // まだどの行にも触れていなければ先頭（適用中）。全部の行を Tab の順に並べると、grid を名乗る意味が無い
  const tableRef = useRef<HTMLDivElement | null>(null);
  const [focusId, setFocusId] = useState<PresetId | null>(null);
  const tabStopId = sorted.some((p) => p.id === focusId) ? focusId : (sorted[0]?.id ?? null);
  const sortedRef = useRef(sorted);
  useLayoutEffect(() => {
    sortedRef.current = sorted;
  });
  // 動く先の行は、まだ描いていない固まりにあるかもしれない。そのときは描いた後にフォーカスを渡す
  const focusAfterRenderRef = useRef<PresetId | null>(null);
  const moveFocus = useCallback((from: PresetId, key: RowMoveKey) => {
    const rows = sortedRef.current;
    const at = rows.findIndex((p) => p.id === from);
    const last = rows.length - 1;
    const step = key === "ArrowDown" ? 1 : -1;
    const next = key === "Home" ? 0 : key === "End" ? last : Math.min(last, Math.max(0, at + step));
    const id = rows[next]?.id;
    if (id === undefined) return;
    setFocusId(id);
    const row = drawnRow(tableRef.current, id);
    focusAfterRenderRef.current = row ? null : id;
    row?.focus();
  }, []);
  useEffect(() => {
    const id = focusAfterRenderRef.current;
    if (id === null) return;
    focusAfterRenderRef.current = null;
    drawnRow(tableRef.current, id)?.focus();
  });

  const chunks = useMemo(() => {
    const out: EnginePreset[][] = [];
    for (let i = 0; i < sorted.length; i += ROWS_PER_CHUNK) {
      out.push(sorted.slice(i, i + ROWS_PER_CHUNK));
    }
    return out;
  }, [sorted]);
  const chunkSizes = useMemo(() => chunks.map((rows) => rows.length), [chunks]);
  const { near, markerRef, heightOf } = useNearChunks(chunkSizes);
  // Tab で止まる行（矢印で動いた先もこれになる）は、見えていなくても描く。描かないと Tab で表に入れない

  const hasMany = presets.some((p) => (savedInt(p.options, MULTIPV_OPTION) ?? 1) >= 2);

  return (
    <div className="engineTab" ref={tabRef}>
      {/* 数の決まった設定を上、増える一覧を下に置く。送り方は EngineTab.scss */}
      <EngineFolderSections />
      <MateSearchSection presets={presets} />

      <SSection
        title="検討プリセット"
        count={presets.length}
        description="エンジンの起動設定・検討の基本設定をプリセットとして管理します。保存時に必要なら自動でエンジンが再起動されます。"
        actions={
          <>
            {/* 一覧が空の間は一覧の場所で回す。同じ待ちに輪を2つ出さない */}
            <Button
              size="sm"
              onClick={() => reload()}
              isLoading={state.status === "loading" && presets.length > 0}
              disabled={state.status === "loading"}
            >
              <RefreshCcw size={13} aria-hidden="true" />
              もう一度読み込む
            </Button>
            <Button
              tone="accent"
              size="sm"
              onClick={() => createPreset({ label: "新規プリセット" })}
              disabled={state.status === "loading" || readOnly}
            >
              <Plus size={13} aria-hidden="true" />
              追加
            </Button>
          </>
        }
      >
        {state.status === "error" && (
          <p className="engineTab__error" role="alert">
            {state.error}
          </p>
        )}

        {state.status === "loading" && presets.length === 0 ? (
          <div className="engineTab__loading">
            <Spinner label="プリセットを読み込み中…" />
          </div>
        ) : (
          <div className="presetList" ref={listRef}>
            <div
              className="presetList__table"
              role="grid"
              aria-label="検討プリセット"
              aria-rowcount={sorted.length + 1}
              ref={tableRef}
            >
              <div className="presetList__head" role="row" aria-rowindex={1}>
                <span role="columnheader">名前</span>
                <span role="columnheader">エンジン</span>
                <span className="presetList__evalHead" role="columnheader">
                  評価関数
                </span>
                <span role="columnheader">定跡</span>
                <span className="presetList__numHead" role="columnheader">
                  候補手の数
                </span>
                <span className="presetList__numHead" role="columnheader">
                  Threads
                </span>
                <span className="presetList__numHead" role="columnheader">
                  Hash
                </span>
                <span role="columnheader" aria-label="操作" />
              </div>

              {chunks.flatMap((rows, index) => {
                const drawn = near.has(index) || rows.some((p) => p.id === tabStopId);
                return [
                  <div
                    key={`marker-${index}`}
                    aria-hidden="true"
                    ref={markerRef(index)}
                    style={drawn ? undefined : { height: heightOf(index, rows.length) }}
                  />,
                  ...(drawn
                    ? rows.map((p, at) => (
                        <PresetRow
                          key={p.id}
                          preset={p}
                          rowIndex={index * ROWS_PER_CHUNK + at + 2}
                          isSelected={p.id === selectedId}
                          isTabStop={p.id === tabStopId}
                          onMove={moveFocus}
                          onFocusRow={setFocusId}
                          canChange={!readOnly}
                          canDelete={canDelete}
                          onSelect={handleSelect}
                          onEdit={setEditingId}
                          onDuplicate={handleDuplicate}
                          onDelete={askDelete}
                        />
                      ))
                    : []),
                ];
              })}
              <div aria-hidden="true" ref={markerRef(chunks.length)} />
            </div>

            {hasMany && (
              <p className="engineTab__note">
                候補手の数を増やすと 1手あたりの読みが浅くなります（研究向けの “幅 vs 深さ”
                トレードオフ）。
              </p>
            )}
          </div>
        )}
      </SSection>

      {pendingDelete && (
        <ConfirmDialog
          title={
            pendingDelete.label.trim()
              ? `「${pendingDelete.label.trim()}」を削除しますか？`
              : "このプリセットを削除しますか？"
          }
          subtitle="この操作は取り消せません。"
          isLoading={deletingId === pendingDelete.id}
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setPendingDeleteId(null)}
        />
      )}
      {editingId && (
        <EnginePresetEditDialogPanel presetId={editingId} onClose={() => setEditingId(null)} />
      )}
    </div>
  );
}
