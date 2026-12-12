import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * 境界の名乗りの一覧。
 *
 * `label` に直値を書かせない。同じ名乗りを2枚に振ると、どちらが受けたかを画面からもログからも特定できない。
 * 綴りは `docs/spec/screens/app-layout.md` の「失敗の見せ方」の表と揃える。
 * `src/__tests__/errorBoundaryInventory.test.ts` がこの定数と表を突き合わせ、1つの鍵を2箇所で使っていないことも見る。
 */
export const BOUNDARY_LABELS = {
  /** `App` の `.app-root` の内側。最後の砦 */
  root: "アプリ",
  /** `App` の `UpdaterScreen` を包む */
  updater: "更新の知らせ",
  /** `RuntimeShell` の `.app-content` の内側 */
  shell: "作業画面",
  /** `ModalLayerContent` を包む */
  modal: "モーダル",
  /** 盤ペインを包む */
  board: "盤",
  /** `KifuStreamList` を包む */
  kifuStream: "棋譜一覧",
  /** 解析ペインを包む */
  analysis: "検討",
  /** 定跡ビューを包む */
  book: "定跡",
  /** 対局のビューを包む */
  play: "対局",
  /** 推移のビューを包む */
  trend: "推移",
  /** ドックの、どのタブでも出す操作を包む */
  dockActions: "ドックの操作",
  /** どのタブでも出す操作のうち、対局の記号を包む */
  dockGame: "対局の記号",
  /** どのタブでも出す操作のうち、検討と盤の操作を包む */
  dockAnalysis: "検討と盤の操作",
} as const;

export type BoundaryLabel = (typeof BOUNDARY_LABELS)[keyof typeof BOUNDARY_LABELS];

/**
 * 捕まえた例外と、子を描き直す手段。`fallback` に渡すのはこれだけ。
 *
 * 案内、出口、置き方は fallback 側の持ち物で、境界は関与しない。
 * 境界が表示の欄を持つと、増えるたびに fallback への転送を書き足すことになり、書き忘れても赤くならない。
 */
export type ErrorBoundaryView = {
  /** unmount された範囲の名前。`AppErrorBoundary` の `label` と同じもの */
  label: BoundaryLabel;
  /** 投げられた値。`Error` とは限らない */
  error: unknown;
  /** fallback をやめて子を描き直す。原因が境界の外にあるなら効かない */
  reset: () => void;
};

type Props = {
  /**
   * unmount される範囲の名前。**一覧（`BOUNDARY_LABELS`）から選ぶ。**
   *
   * 落ちたときの `console.error` の頭にも付くので、ログだけを見て
   * どの境界が受けたかが分かる。
   */
  label: BoundaryLabel;
  /**
   * これが変わったらfallback をやめて子を描き直す。落ちた原因が境界の外にあるときの唯一の出口。
   *
   * `reset` は `error` を消すだけなので、原因が上位の state に残っていれば同じ行で落ち直す。
   * 逆に原因が消えても（別の棋譜を選んだ、モーダルを閉じた）境界は fallback を出したままになる。
   *
   * 渡すのは「別の局面、別の画面になった」と言い切れる値だけにする。描画ごとに変わる値を渡すと、
   * 落ち続けるものを描き直し続けて**例外がこの境界を素通りする**。
   */
  resetKeys?: readonly unknown[];
  /**
   * unmount した間に描くもの。既定を持たせない。持たせると置き方を選ばずに境界を置けて、選び損ねた事故は落ちるまで出ない。
   *
   * **ここで描くものは境界の内側に居る。** 投げれば同じ境界では捕まらず、1つ外の境界まで抜ける。
   * 落ちたツリーの部品（`TitleBar` など）を再利用すると、同じ例外でこの画面も落ちる。
   */
  fallback: (view: ErrorBoundaryView) => ReactNode;
  children: ReactNode;
};

type State = {
  /**
   * 捕まえたかどうか。投げられた値そのもので判定しない。
   *
   * `throw` される値は falsy もありうる。値を旗に兼ねると falsy な例外で `render` が `children` を描き直し、
   * React はそれを境界の失敗と見なして1つ外へ流す。境界は全部この class なので、入れ子の何枚目でも素通りし、
   * **root ごと unmount する**。
   */
  caught: boolean;
  /** 投げられた値。`caught` が偽のときは見ない */
  error: unknown;
  /** 直前に見た `resetKeys`。`getDerivedStateFromProps` は前の props を受け取れない */
  keys: readonly unknown[];
};

/**
 * レンダ例外を受けて、囲った範囲だけを unmount する。
 *
 * 持つのは「捕まえたか」と「子を描き直す鍵」だけで、何をどう見せるかは `fallback` が決める。
 * どこに何枚あるかは `docs/spec/screens/app-layout.md` の「失敗の見せ方」が持つ。
 */
export class AppErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { caught: false, error: null, keys: props.resetKeys ?? [] };
  }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { caught: true, error };
  }

  /**
   * 鍵が変わったら子を描き直す。
   *
   * **鍵は落ちている間も更新する。** 更新しないと、比較の相手が落ちた時点の鍵に留まったまま
   * 毎レンダ「変わった」と判定され、`error` を消しては子を描き直し続ける。境界は捕まえ直せず、
   * 例外は1つ外の境界（無ければ root）まで抜ける。
   */
  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    const keys = props.resetKeys ?? [];
    const same =
      keys.length === state.keys.length && keys.every((key, at) => Object.is(key, state.keys[at]));
    if (same) return null;
    return { caught: false, error: null, keys };
  }

  // 落ちた原因はここでしか見られない。表示側は詳細を出さない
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
