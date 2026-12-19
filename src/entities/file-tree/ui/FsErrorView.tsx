import type { ReactNode } from "react";
import { describeFsError, fsErrorTier, type FsError } from "@/entities/file-tree/api/error";
import SoftBreakText from "@/shared/ui/SoftBreakText";
import "@/entities/file-tree/ui/FsErrorView.scss";

type Props = {
  error: FsError;
  /**
   * 何を出すかは失敗ごとに違うので、呼び出し側が決める。
   * 読み直しても直らない失敗に「もう一度読み込む」を出すと、押しても何も起きない。
   */
  actions?: ReactNode;
};

/**
 * `FsError` を利用者に見せる。ファイル操作の失敗も棋譜の読み込み失敗も同じ形で出す。
 *
 * 利用者に見せる文は `describeFsError` が `code` から作る。`message` は開発者向けの
 * ログなので、`cause` と一緒に折りたたんだ中へ置く。
 *
 * TODO(#277): tier と動作は `shared/ui/notification` の `Notice` と同じものを描いている。
 * **そのままでは寄せられない**——ここは `FsError` 固有の詳細（`code` / `message` /
 * `cause`）を `details` で出すが、`Notice` には本文以外の差し込み欄が無い。
 * 欄を足してから寄せること。
 */
export default function FsErrorView({ error, actions }: Props) {
  const tier = fsErrorTier(error.code);
  const detail = [error.code, error.message, error.cause].filter(Boolean).join("\n");

  return (
    <div className={`fsError fsError--${tier}`}>
      {/*
        読み上げるのは何が起きたかだけ。ボタンと折りたたんだログまで包むと、
        読み直し中にボタンの文言が変わるたびに全文が読み上げ直される
      */}
      <div className="fsError__message" role="alert">
        <p className="fsError__lead">{describeFsError(error.code)}</p>
        {/* 区切りの後で折る。どこでも折ると、最後の1字だけが次の行に落ちる */}
        {error.path && (
          <p className="fsError__path">
            <SoftBreakText text={error.path} />
          </p>
        )}
      </div>

      <details className="fsError__detail">
        <summary>技術的な詳細</summary>
        <pre className="fsError__raw">{detail}</pre>
      </details>

      {actions && <div className="fsError__actions">{actions}</div>}
    </div>
  );
}
