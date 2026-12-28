import { useMemo } from "react";
import { AlertTriangle } from "lucide-react";

import { SSection, SStats } from "@/features/settings/ui/kit";
import Button from "@/shared/ui/Button/Button";
import SoftBreakText from "@/shared/ui/SoftBreakText";

import { indexHealth, pickWarns, usePositionSearch } from "@/entities/search";
import { useFileTree } from "@/entities/file-tree";
import type { IndexHealth, IndexUiState, IndexWarnPayload } from "@/entities/search";

type IndexWord = {
  tone: "warn" | "work" | "plain";
  label: string;
};

const STAGE_LABEL: Record<IndexUiState["state"], { label: string }> = {
  Restoring: { label: "復元中" },
  Building: { label: "作成中" },
  Updating: { label: "更新中" },
  Empty: { label: "未作成" },
  Ready: { label: "準備完了" },
};

const WATCH_LOST_WORD: IndexWord = {
  tone: "warn",
  label: "アプリ外の変更を自動で反映できていません",
};

const WARN_SLOTS = 5;

function percent(done: number, total: number) {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

function wordForIndex(idx: IndexUiState, health: IndexHealth): IndexWord {
  switch (health) {
    case "notRefreshed":
      return { tone: "warn", label: "更新できていません" };
    case "buildFailed":
      return { tone: "warn", label: "作成できませんでした" };
    case "partiallyUnreadable":
      return { tone: "warn", label: "一部を読めていません" };
    case "partiallyIndexed":
      return { tone: "warn", label: "一部を索引に入れられていません" };
    case "notRefreshedAndPartiallyIndexed":
      return { tone: "warn", label: "更新できず、入れられなかった棋譜もあります" };
    case "partiallyUnreadableAndIndexed":
      return { tone: "warn", label: "読めない場所と、入れられなかった棋譜があります" };
    case "notStarted":
      return { tone: "plain", label: "未作成" };
    case "building":
      return { tone: "work", label: STAGE_LABEL[idx.state].label };
    case "ok":
      return { tone: "plain", label: "準備完了" };
    default: {
      const never: never = health;
      return never;
    }
  }
}

function IndexProgress({ idx }: { idx: IndexUiState }) {
  const total = idx.state === "Updating" ? idx.dirtyCount : idx.totalFiles;
  if (total <= 0) return null;

  const pct = percent(idx.doneFiles, total);

  return (
    <div className="wsTab__progress">
      <div className="wsTab__bar">
        <div className="wsTab__barFill" style={{ width: `${pct}%` }} />
      </div>

      <div className="wsTab__progressMeta">
        <span className="wsTab__progressLeft">
          {idx.doneFiles.toLocaleString()} / {total.toLocaleString()} files
          <span className="wsTab__pct">{pct}%</span>
        </span>

        {idx.currentPath && (
          <span className="wsTab__progressPath" title={idx.currentPath}>
            {idx.currentPath}
          </span>
        )}
      </div>
    </div>
  );
}

function IndexWarnings({ warns }: { warns: IndexWarnPayload[] }) {
  const shownWarns = useMemo(() => pickWarns(warns, WARN_SLOTS), [warns]);

  return (
    <div className="wsTab__warns">
      <h4 className="wsTab__warnTitle">読み取り警告</h4>

      {warns.length > shownWarns.length && (
        <p className="wsTab__warnMore">
          {`ほか ${(warns.length - shownWarns.length).toLocaleString()} 件（読めなかった場所を先に、${shownWarns.length} 件だけ表示しています）`}
        </p>
      )}

      <ul className="wsTab__warnList">
        {shownWarns.map((w) => (
          <li key={`${w.kind}:${w.path}:${w.message}`} className="wsTab__warnItem">
            <span className="wsTab__warnMsg">{w.message}</span>
            <span className="wsTab__warnPath">
              <SoftBreakText text={w.path} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function IndexStatusSection() {
  const { state: search, clearWarns } = usePositionSearch();
  const { watchStatus } = useFileTree();

  const idx = search.index;
  const warns = search.warns;

  const health = indexHealth(idx);
  const watchLost = watchStatus === "lost";
  const words =
    health === "ok" && watchLost
      ? [WATCH_LOST_WORD]
      : [wordForIndex(idx, health), ...(watchLost ? [WATCH_LOST_WORD] : [])];

  return (
    <SSection
      title="状態"
      description="局面検索インデックスの準備状況を表示します。"
      actions={
        warns.length > 0 && (
          <Button size="sm" onClick={clearWarns}>
            警告をクリア
          </Button>
        )
      }
    >
      {words.map((word) => (
        <p key={word.label} className={`wsTab__word wsTab__word--${word.tone}`}>
          {word.tone === "warn" && <AlertTriangle size={14} aria-hidden="true" />}
          {word.tone === "work" && <span className="wsTab__spin" aria-hidden="true" />}
          {word.label}
        </p>
      ))}

      <SStats
        items={[
          { label: "対象ファイル", value: idx.totalFiles.toLocaleString() },
          {
            label: "未同期",
            value: idx.scanFailed ? "確認できていません" : idx.dirtyCount.toLocaleString(),
          },
          {
            label: "索引済み",
            value: `${idx.indexedFiles.toLocaleString()} / ${idx.totalFiles.toLocaleString()}`,
          },
          { label: "警告", value: warns.length.toLocaleString() },
        ]}
      />

      {health === "building" && <IndexProgress idx={idx} />}
      {warns.length > 0 && <IndexWarnings warns={warns} />}
    </SSection>
  );
}
