type FuelStatus = 'Normal' | 'Below Avg' | 'Anomaly';

interface FuelStatusBadgeProps {
  status: FuelStatus;
  size?: 'sm' | 'md';
}

export default function FuelStatusBadge({ status, size = 'md' }: FuelStatusBadgeProps) {
  const baseClasses = 'inline-flex h-6 items-center rounded-pill px-2 font-semibold';

  const sizeClasses: Record<string, string> = {
    sm: 'text-caption',
    md: 'text-caption',
  };

  const statusClasses: Record<FuelStatus, string> = {
    Normal: 'bg-[var(--color-success-bg)] text-[var(--color-brand-success)]',
    'Below Avg': 'bg-[var(--color-warning-bg)] text-[var(--color-brand-warning)]',
    Anomaly: 'bg-[var(--color-error-bg)] text-[var(--color-brand-danger)]',
  };

  return (
    <span className={`${baseClasses} ${sizeClasses[size]} ${statusClasses[status]}`}>
      {status}
    </span>
  );
}
