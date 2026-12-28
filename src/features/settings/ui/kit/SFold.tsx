import { useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import "@/features/settings/ui/kit/SSection.scss";
import "@/features/settings/ui/kit/SFold.scss";

type Openness =
  | {
      defaultOpen: boolean;
      open?: never;
      onOpenChange?: never;
    }
  | { defaultOpen?: never; open: boolean; onOpenChange: (open: boolean) => void };

type Props = Openness & {
  title: string;
  badge?: ReactNode;
  description?: string;
  /** 閉じている間も配置する、読み上げのための要素。VoiceOver は、文と同時に追加した `role="alert"` の要素を読み上げない */
  liveRegions?: ReactNode;
  children: ReactNode;
};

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
