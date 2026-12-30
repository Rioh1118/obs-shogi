import type { ReactNode } from "react";

/** 対局または記録の失敗の文。 */
export function PlayProblem({ children }: { children: ReactNode }) {
  return (
    <p className="play-view__problem" role="alert">
      {children}
    </p>
  );
}

export function RulingFailureNote({ reason }: { reason: string | null }) {
  return reason !== null && <PlayProblem>アプリが裁定を返せませんでした（{reason}）</PlayProblem>;
}
