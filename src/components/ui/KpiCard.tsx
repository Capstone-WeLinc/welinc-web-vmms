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
  hint,
  onClick,
  size = 'default',
}: KpiCardProps) {
  const sizeClassName = size === 'comfortable'
    ? 'min-h-[124px] p-5'
    : size === 'compact'
      ? 'min-h-[96px] p-4'
      : 'min-h-[108px] p-4';
  const contents = (
    <>
      <div className="min-w-0 text-left">
        <div className="break-words text-[13px] font-medium leading-5 text-[var(--color-text-secondary)]">
          {label}
        </div>
        <div className="mt-1 break-words text-[30px] font-semibold leading-none tabular-nums text-[var(--color-text-primary)]">
          {value}
        </div>
        {hint && (
          <div className="mt-1 break-words text-[13px] leading-5 text-[var(--color-text-secondary)]">
            {hint}
          </div>
        )}
      </div>
    </>
  );
  const cardClassName =
    `flex h-full w-full min-w-0 items-center rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] text-left shadow-sm transition duration-200 hover:border-[var(--color-brand-primary)] hover:shadow-md ${sizeClassName}`;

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
