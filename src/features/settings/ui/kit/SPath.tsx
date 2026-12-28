import SoftBreakText from "@/shared/ui/SoftBreakText";
import { cx } from "@/features/settings/lib/cx";
import "@/features/settings/ui/kit/SPath.scss";

type Props = {
  path: string;
  /** `path` が空の場合に表示する文 */
  placeholder?: string;
};

export default function SPath({ path, placeholder = "" }: Props) {
  return (
    <div className={cx("sui-path", !path && "sui-path--none")} title={path || undefined}>
      {path ? <SoftBreakText text={path} /> : placeholder}
    </div>
  );
}
