import { useId, type ReactNode } from "react";
import "@/features/settings/ui/kit/SSection.scss";

type Props = {
  title?: ReactNode;
  count?: ReactNode;
  badge?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
};

export default function SSection({ title, count, badge, description, actions, children }: Props) {
  const titleId = useId();

  return (
    <section className="sui-section" aria-labelledby={title ? titleId : undefined}>
      {(title || actions) && (
        <header className="sui-section__head">
          {title && (
            <div className="sui-section__titles">
              <h3 className="sui-section__title" id={titleId}>
                {title}
              </h3>
              {count !== undefined && <span className="sui-section__count">{count}</span>}
              {badge}
            </div>
          )}
          {actions && <div className="sui-section__actions">{actions}</div>}
          {description && <p className="sui-section__desc">{description}</p>}
        </header>
      )}

      <div className="sui-section__body">{children}</div>
    </section>
  );
}
