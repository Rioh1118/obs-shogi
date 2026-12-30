import type { ReactNode } from "react";

type Props = {
  headingId: string;
  heading: string;
  /** 見出しの行の右端に表示する操作 */
  action?: ReactNode;
  children: ReactNode;
};

/** 対局を開始するパネルの、2つ以上の入力欄がある1つのセクション。 */
export default function StartSection({ headingId, heading, action, children }: Props) {
  return (
    <section className="game-start__section" aria-labelledby={headingId}>
      <div className="game-start__heading-row">
        <h3 className="game-start__heading" id={headingId}>
          {heading}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}
