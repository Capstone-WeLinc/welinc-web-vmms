import type { ReactNode } from "react";

interface KpiCardProps {
  label: string;
  value: string | number;
  icon: ReactNode;
  hint?: string;
  color?: string;
  iconBackgroundColor?: string;
  onClick?: () => void;
  size?: 'default' | 'comfortable' | 'compact';
}

export default function KpiCard({
  label,
  value,
  icon,
  hint,
  color = "#1a1f6e",
  iconBackgroundColor = `${color}16`,
  onClick,
  size = 'default',
}: KpiCardProps) {
  const comfortable = size === 'comfortable';
  const compact = size === 'compact';
  const contents = (
    <>
      <div className={`flex min-w-0 ${comfortable ? 'min-h-10' : compact ? 'min-h-8 gap-1.5' : 'min-h-9 gap-2'} items-center justify-start`}>
        <div
          className={`flex shrink-0 items-center justify-center rounded-lg ${comfortable ? 'h-10 w-10' : compact ? 'h-8 w-8' : 'h-9 w-9'}`}
          style={{ color, backgroundColor: iconBackgroundColor }}
          aria-hidden="true"
        >
          {icon}
        </div>
        <div className={`min-w-0 break-words text-left font-bold leading-7 tabular-nums text-[var(--color-text-primary)] ${comfortable ? 'text-2xl sm:text-[1.7rem]' : compact ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'}`}>
          {value}
        </div>
      </div>
      <div className={`mt-2 min-w-0 [overflow-wrap:anywhere] font-bold uppercase tracking-wide text-[var(--color-text-secondary)] ${comfortable ? 'min-h-10 text-sm leading-5' : 'min-h-8 text-xs leading-4'}`}>
        {label}
      </div>
      {hint ? (
        <div className={`mt-auto pt-1 text-[var(--color-text-secondary)] ${comfortable ? 'min-h-8 text-sm leading-5' : compact ? 'min-h-7 text-[11px] leading-4' : 'min-h-8 text-xs leading-4'}`}>{hint}</div>
      ) : (
        <div className={`mt-auto pt-1 ${compact ? 'min-h-7' : 'min-h-8'}`} aria-hidden="true" />
      )}
    </>
  );
  const cardClassName =
    `flex h-full w-full flex-col rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] text-left ${comfortable ? 'min-h-[156px] p-5 sm:p-6' : compact ? 'min-h-[124px] min-w-0 p-3 xl:min-w-[128px] xl:flex-1' : 'min-h-[140px] p-4 sm:p-5'}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${cardClassName} transition hover:-translate-y-0.5 hover:border-[var(--color-brand-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]`}
      >
        {contents}
      </button>
    );
  }

  return <article className={cardClassName}>{contents}</article>;
}
