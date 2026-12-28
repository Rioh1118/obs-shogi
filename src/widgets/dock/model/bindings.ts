import type { ComponentType } from "react";
import type { DockViewType } from "@/shared/lib/router/useURLParams";
import type { BoundaryLabel } from "@/shared/ui/AppErrorBoundary";

/** ドックの1つのビューを構成するコンポーネントと、エラーバウンダリの設定。 */
export type DockViewBinding = {
  Body: ComponentType;
  /** ドックの見出しに表示する操作。このビューの内容だけに作用する操作を指定する。 */
  Controls?: ComponentType;
  /** 本体に添える表示。ウィンドウの高さが800px以下の場合は、ドックの見出しに表示する。 */
  Meta?: ComponentType;
  /** エラーバウンダリの名前。ビューごとに異なる名前を指定する。 */
  boundary: BoundaryLabel;
  /** エラーバウンダリの代わりの表示に記載する、利用者が次に実行する操作。 */
  fallbackHint: string;
};

export type DockViewBindings = Record<DockViewType, DockViewBinding>;
