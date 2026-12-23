import { RefreshCw, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { AboutPage } from "../../features/help/AboutPage";
import type { HelpTipId } from "../../features/help/helpContent";

export function PageHeaderButton({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`min-h-11 rounded-lg border border-[var(--color-border)] px-4 py-2 text-body font-semibold text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-input-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      {...props}
    />
  );
}

interface PageHeaderRefreshButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  refreshing?: boolean;
}

export function PageHeaderRefreshButton({ refreshing = false, disabled, "aria-label": ariaLabel, ...props }: PageHeaderRefreshButtonProps) {
  return (
    <PageHeaderButton
      {...props}
      disabled={disabled || refreshing}
      aria-label={ariaLabel ?? (refreshing ? "Refreshing" : "Refresh")}
      aria-busy={refreshing}
    >
      <span className="inline-flex items-center gap-2">
        <RefreshCw aria-hidden="true" className={`size-4 ${refreshing ? "animate-spin" : ""}`} />
        {refreshing ? "Refreshing…" : "Refresh"}
      </span>
    </PageHeaderButton>
  );
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  action?: React.ReactNode;
  help?: HelpTipId;
}

export default function PageHeader({
  title,
  subtitle,
  icon: Icon,
  action,
  help,
}: PageHeaderProps) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border)] pb-5">
      <div className="flex min-w-0 flex-[1_1_18rem] items-center gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-secondary)]">
          <Icon aria-hidden="true" size={22} strokeWidth={1.8} />
        </div>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <h1 className="break-words text-heading font-semibold tracking-tight text-[var(--color-text-primary)]">
              {title}
            </h1>
            {help && <AboutPage id={help} />}
          </div>
          {subtitle && (
            <p className="mt-0.5 break-words text-body text-[var(--color-text-secondary)]">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {action && <div className="min-w-0 max-w-full">{action}</div>}
    </header>
  );
}
