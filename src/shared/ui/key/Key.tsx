import "@/shared/ui/key/Key.scss";

type Props = {
  /** 画面に表示する形式のキー（例: `⌘,`） */
  children: string;
};

export function Key({ children }: Props) {
  return <kbd className="key">{children}</kbd>;
}
