import "@/shared/ui/key/Key.scss";

type Props = {
  /** 画面に出す形のキー（`⌘,`、`Space F F`）。並べ方は呼ぶ側が決め、この部品は渡された字をそのまま出す */
  children: string;
};

/**
 * キーボードのキーを1つ見せる。修飾キーと続けて打つキーを含めた1つの割り当てを1つのキーとして出す。
 *
 * 規則は `design-system/design_system/components/key.md`。押せないので、フォーカスもホバーも持たない。
 * 文の中のキーとボタンの説明（`title`）には使わない（ふつうの字で書く）
 */
export function Key({ children }: Props) {
  return <kbd className="key">{children}</kbd>;
}
