import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<"button">, "type" | "className"> & { on: boolean };

/** 並べた選択肢の1つ。選択を示す ARIA 属性は、呼び出し側が指定する。 */
export default function SegmentButton({ on, ...button }: Props) {
  return (
    <button
      {...button}
      type="button"
      className={on ? "game-start__seg-item game-start__seg-item--on" : "game-start__seg-item"}
    />
  );
}
