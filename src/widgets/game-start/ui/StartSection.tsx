import type { ReactNode } from "react";

type Props = {
  headingId: string;
  heading: string;
  children: ReactNode;
};

/** 対局を開始するモーダルの1つのセクション。左に見出し、右に内容を配置する。 */
export default function StartSection({ headingId, heading, children }: Props) {
  return (
    <section className="game-start__section" aria-labelledby={headingId}>
      <h3 className="game-start__heading" id={headingId}>
        {heading}
      </h3>
      <div className="game-start__content">{children}</div>
    </section>
  );
}
