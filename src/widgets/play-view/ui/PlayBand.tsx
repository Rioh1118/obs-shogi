import type { ReactNode } from "react";

type Props = { tone: "danger" | "info"; children: ReactNode };

export default function PlayBand({ tone, children }: Props) {
  return (
    <div
      className={`play-view__band play-view__band--${tone}`}
      role={tone === "danger" ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
