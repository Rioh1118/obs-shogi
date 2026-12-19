import { useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import "@/features/settings/ui/kit/SSection.scss";
import "@/features/settings/ui/kit/SFold.scss";

/**
 * 開閉を誰が持つか
 *
 * - 自分で持つ: `defaultOpen` だけを渡す。押すまでは既定に従い、押したら押した側に従う
 * - 外が持つ: `open` と `onOpenChange` を渡す。外から開く（「名前を入力」で開いて欄へ運ぶ）ときに使う
 */
type Openness =
  | {
      /** 押すまでの開閉。**やり残しがあるときだけ開く** */
      defaultOpen: boolean;
      open?: never;
      onOpenChange?: never;
    }
  | { defaultOpen?: never; open: boolean; onOpenChange: (open: boolean) => void };

type Props = Openness & {
  title: string;
  /** 題に添える1語（`SettingsBadge`）。閉じていても見える */
  badge?: ReactNode;
  description?: string;
  /**
   * 閉じていても置いておく読み上げの領域（`role="alert"` など）。本文の中に置くと、節が開くのと同じ描画で
   * 領域と中身が一緒に入り、読まれるかが実装依存になる。見えないものだけを渡す
   */
  liveRegions?: ReactNode;
  children: ReactNode;
};

/** 済んだら閉じておく節。一度押したら、押した側の開閉に従う */
export default function SFold({
  title,
  badge,
  description,
  liveRegions,
  defaultOpen,
  open,
  onOpenChange,
  children,
}: Props) {
  const titleId = useId();
  const bodyId = useId();
  const [pressed, setPressed] = useState<boolean | null>(null);
  const isOpen = open ?? pressed ?? defaultOpen ?? false;
  const toggle = () => (onOpenChange ? onOpenChange(!isOpen) : setPressed(!isOpen));

  return (
    <section className="sui-section sui-fold" aria-labelledby={titleId}>
      <h3 className="sui-fold__head">
        <button
          type="button"
          className="sui-fold__button"
          aria-expanded={isOpen}
          aria-controls={bodyId}
          onClick={toggle}
        >
          {isOpen ? (
            <ChevronDown size={14} aria-hidden="true" />
          ) : (
            <ChevronRight size={14} aria-hidden="true" />
          )}
          <span className="sui-fold__title" id={titleId}>
            {title}
          </span>
          {badge}
          {description && <span className="sui-fold__desc">{description}</span>}
        </button>
      </h3>

      {isOpen && (
        <div className="sui-section__body" id={bodyId}>
          {children}
        </div>
      )}
      {liveRegions}
    </section>
  );
}
