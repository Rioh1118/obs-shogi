import Notice, { type NoticeProps } from "@/shared/ui/notification/Notice";
import "@/shared/ui/notification/InlineNotice.scss";

export type InlineNoticeProps = Omit<NoticeProps, "count" | "className" | "onDismiss">;

/** コンポーネントの中に表示する通知。`notify` を使用しない。閉じる操作がなく、呼び出し側が表示を終了する。 */
export default function InlineNotice(props: InlineNoticeProps) {
  return <Notice {...props} className="notice--inline" />;
}
