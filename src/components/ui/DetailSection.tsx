import type { ReactNode } from "react";

export function DetailSection({
  title,
  description,
  children,
  className = "",
  headingLevel = 2,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <section className={`rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-5 ${className}`}>
      <Heading className="text-group font-bold text-[var(--color-text-primary)]">{title}</Heading>
      {description && <p className="mt-1 text-body text-[var(--color-text-secondary)]">{description}</p>}
      {children}
    </section>
  );
}

export function DetailGrid({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <dl className={`mx-auto grid w-full max-w-6xl gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3 ${className}`}>{children}</dl>;
}

export function DetailField({
  label,
  value,
  valueClassName = "",
}: {
  label: string;
  value: ReactNode;
  valueClassName?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-body font-medium text-[var(--color-text-secondary)]">{label}</dt>
      <dd className={`mt-1 break-words text-group font-semibold text-[var(--color-text-primary)] ${valueClassName}`}>
        {value == null || value === "" ? "Not recorded" : value}
      </dd>
    </div>
  );
}
