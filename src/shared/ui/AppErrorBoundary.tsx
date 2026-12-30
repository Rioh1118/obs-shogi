import { Component, type ErrorInfo, type ReactNode } from "react";

/** `AppErrorBoundary` ごとの名前。画面と、`console.error` のメッセージに表示する */
export const BOUNDARY_LABELS = {
  root: "アプリ",
  updater: "更新の知らせ",
  shell: "作業画面",
  modal: "モーダル",
  sidePanel: "作業画面の隣のパネル",
  board: "盤",
  kifuStream: "棋譜一覧",
  analysis: "検討",
  book: "定跡",
  play: "対局",
  trend: "推移",
  dockActions: "ドックの操作",
  dockGame: "対局の記号",
  dockAnalysis: "検討と盤の操作",
} as const;

export type BoundaryLabel = (typeof BOUNDARY_LABELS)[keyof typeof BOUNDARY_LABELS];

export type ErrorBoundaryView = {
  label: BoundaryLabel;
  /** 発生した例外の値。`Error` ではない場合がある */
  error: unknown;
  /** 子を再レンダリングする。例外の原因が境界の外にある場合は、同じ例外が発生する */
  reset: () => void;
};

type Props = {
  label: BoundaryLabel;
  /**
   * 値が変わった場合に、子を再レンダリングする。
   *
   * レンダリングのたびに変わる値を渡すと、発生した例外を、この境界が処理しないで、外側の境界に渡す。
   */
  resetKeys?: readonly unknown[];
  /** 例外が発生した後に表示する内容。この内容のレンダリングで発生した例外は、外側の境界が処理する */
  fallback: (view: ErrorBoundaryView) => ReactNode;
  children: ReactNode;
};

type State = {
  caught: boolean;
  error: unknown;
  keys: readonly unknown[];
};

/** 子のレンダリングで発生した例外を処理して、子の代わりに `fallback` の内容を表示する。 */
export class AppErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { caught: false, error: null, keys: props.resetKeys ?? [] };
  }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { caught: true, error };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    const keys = props.resetKeys ?? [];
    const same =
      keys.length === state.keys.length && keys.every((key, at) => Object.is(key, state.keys[at]));
    if (same) return null;
    return { caught: false, error: null, keys };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(
      `[AppErrorBoundary:${this.props.label}] Uncaught error:`,
      error,
      info.componentStack,
    );
  }

  reset = () => {
    this.setState({ caught: false, error: null });
  };

  render() {
    if (!this.state.caught) return this.props.children;
    return this.props.fallback({
      label: this.props.label,
      error: this.state.error,
      reset: this.reset,
    });
  }
}
