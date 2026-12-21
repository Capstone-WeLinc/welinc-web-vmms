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
  onClick,
  color,
  iconBackgroundColor,
  size = 'default',
}: KpiCardProps) {
  const sizeClassName = size === 'comfortable'
    ? 'min-h-[124px] p-5'
    : size === 'compact'
      ? 'min-h-[96px] p-4'
      : 'min-h-[108px] p-4';
  const contents = (
    <>
      <span
        aria-hidden="true"
        className="flex size-11 shrink-0 items-center justify-center rounded-xl [&_svg]:size-6 [&_svg]:shrink-0 [&_svg]:stroke-[1.8]"
        style={{
          color: color ?? 'var(--color-brand-primary)',
          backgroundColor: iconBackgroundColor ?? 'var(--color-input-bg)',
        }}
      >
        {icon}
      </span>
      <div className="min-w-0 text-left">
        <div className="break-words text-label leading-5">
          {label}
        </div>
        <div className="mt-1 break-words text-2xl font-semibold leading-none tabular-nums text-[var(--color-text-primary)]">
          {value}
        </div>
        {hint && (
          <div className="mt-1 break-words text-small leading-5 text-[var(--color-text-secondary)]">
            {hint}
          </div>
        )}
      </div>
    </>
  );
  const cardClassName =
    `flex h-full w-full min-w-0 items-center gap-3 rounded-xl border border-transparent bg-[var(--color-card-bg)] text-left shadow-card transition-colors duration-200 ${sizeClassName}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${cardClassName} transition-colors hover:border-[var(--color-brand-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]`}
      >
        {contents}
      </button>
    );
  }

  return <article className={cardClassName}>{contents}</article>;
}
