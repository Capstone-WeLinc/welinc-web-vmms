export default function PlateText({
  plate,
  className = "",
}: {
  plate?: string | null;
  className?: string;
}) {
  const normalizedPlate = plate?.trim().toUpperCase();
  if (!normalizedPlate) return <span className="text-[var(--color-text-secondary)]">{"\u2014"}</span>;

  return (
    <span
      translate="no"
      className={`whitespace-nowrap font-sans text-[13px] font-semibold tracking-[0.01em] tabular-nums text-[var(--color-text-primary)] ${className}`}
    >
      {normalizedPlate}
    </span>
  );
}
