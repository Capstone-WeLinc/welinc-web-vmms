import type { LucideIcon } from "lucide-react";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  action?: React.ReactNode;
}

export default function PageHeader({
  title,
  subtitle,
  icon: Icon,
  action,
}: PageHeaderProps) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border)] pb-5">
      <div className="flex min-w-0 flex-[1_1_18rem] items-center gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-card-bg)] text-[var(--color-text-secondary)]">
          <Icon aria-hidden="true" size={22} strokeWidth={1.8} />
        </div>
        <div className="min-w-0">
          <h1 className="break-words text-xl font-semibold tracking-tight text-[var(--color-text-primary)]">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-0.5 break-words text-sm text-[var(--color-text-secondary)]">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {action && <div className="min-w-0 max-w-full">{action}</div>}
    </header>
  );
}
