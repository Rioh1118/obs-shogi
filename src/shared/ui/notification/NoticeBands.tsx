import { useRef, useState } from "react";
import type { Notification } from "@/shared/lib/notification/types";
import NoticeBand from "@/shared/ui/notification/NoticeBand";
import { noticePropsOf } from "@/shared/ui/notification/noticeProps";
import { usePublishedHeight } from "@/shared/ui/notification/usePublishedHeight";

const SHOWN_BANDS = 2;

type Props = {
  /** 閉じるまで表示する通知。新しい順である */
  lasting: readonly Notification[];
  /** タイトルバーの中に入らない、自動で閉じる通知 */
  passing: Notification | undefined;
  onDismiss: (id: string) => void;
};

/**
 * タイトルバーの下の、通知のバー。高さを `--notice-bands-h` に設定する。
 *
 * 「ほか N 件」を開いた状態を、通知がなくなった後も保持する。そのために、通知がない間もマウントしておく。
 */
export function NoticeBands({ lasting, passing, onDismiss }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [isAllShown, setIsAllShown] = useState(false);
  const isShown = lasting.length > 0 || passing !== undefined;
  usePublishedHeight(ref, "--notice-bands-h", isShown);

  if (!isShown) return null;

  const hiddenCount = lasting.length - SHOWN_BANDS;
  const toggleAll = hiddenCount > 0 && (
    <button
      type="button"
      className="notice-band__action"
      aria-expanded={isAllShown}
      onClick={() => setIsAllShown((v) => !v)}
    >
      {isAllShown ? "ほかを隠す" : `ほか ${hiddenCount} 件`}
    </button>
  );

  return (
    <div className="notice-layer__bands" ref={ref}>
      {passing && (
        <NoticeBand
          key={passing.id}
          tier={passing.tier}
          title={passing.title}
          text={passing.body}
          count={noticePropsOf(passing).count}
          onDismiss={() => onDismiss(passing.id)}
        />
      )}
      {(isAllShown ? lasting : lasting.slice(0, SHOWN_BANDS)).map((n, at) => (
        <NoticeBand
          key={n.id}
          {...noticePropsOf(n)}
          onDismiss={() => onDismiss(n.id)}
          extra={at === SHOWN_BANDS - 1 && toggleAll}
        />
      ))}
    </div>
  );
}
