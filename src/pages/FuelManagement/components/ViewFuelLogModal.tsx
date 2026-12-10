import type { FuelFillUp } from '../types';
import { Calendar, Gauge, Navigation, User, DollarSign } from 'lucide-react';
import { Modal } from '../../../components/ui';
import { formatFuelEntryDate } from '../fuelReportData';

interface ViewFuelLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  fillUp: FuelFillUp;
}

export default function ViewFuelLogModal({ isOpen, onClose, fillUp }: ViewFuelLogModalProps) {
  if (!isOpen || !fillUp) return null;
  // Layout constants and inline visual styles
    const infoBannerClasses = 'flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)]';
    const cardClasses = 'p-4 rounded-xl space-y-3 border border-[var(--color-border)] bg-[var(--color-card-bg)]';
    const statusBadgeClasses = fillUp.trend === 'above'
      ? 'mt-2 inline-flex items-center px-3 py-1.5 rounded-md font-sans tabular-nums text-lg font-bold bg-[var(--color-brand-success)]/15 text-[var(--color-brand-success)] border border-[var(--color-brand-success)]/20'
      : 'mt-2 inline-flex items-center px-3 py-1.5 rounded-md font-sans tabular-nums text-lg font-bold bg-[var(--color-brand-danger)]/15 text-[var(--color-brand-danger)] border border-[var(--color-brand-danger)]/20';

  return (
    <Modal
      isOpen={isOpen && Boolean(fillUp)}
      title="Fuel Fill-up Details"
      onClose={onClose}
      size="lg"
      className="max-w-2xl"
      closeOnOverlay={false}
    >
        <div className="space-y-6">

          {/* Top Info Banner - Vehicle Primary Stats */}
          <div className={infoBannerClasses}>
            <div>
              <div className="text-xs text-[var(--color-text-secondary)] font-medium uppercase tracking-wider">Vehicle Profile</div>
              <div className="text-lg font-bold text-[var(--color-text-primary)] mt-0.5">{fillUp.vehicleName ?? 'N/A'}</div>
              {fillUp.vehicleModel && <div className="mt-0.5 text-xs text-[var(--color-text-secondary)]">{fillUp.vehicleModel}</div>}
            </div>

              <div className="flex flex-col items-start sm:items-end">
              <span className="text-xs text-[var(--color-text-secondary)] font-medium uppercase tracking-wider">Efficiency Metric</span>
              <div className={statusBadgeClasses}>
                {fillUp.efficiency} km/L
              </div>
            </div>
          </div>

          {/* Grid Layout Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

            {/* Transaction Metrics Card */}
            <div className={cardClasses}>
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wider pb-1 border-b border-[var(--color-border)]">
                <DollarSign size={14} className="text-[var(--color-brand-primary)]" />
                Cost Breakdown
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-xs text-[var(--color-text-secondary)]">Volume Filled</span>
                  <div className="text-sm font-bold text-[var(--color-text-primary)] font-sans tabular-nums mt-0.5">{fillUp.liters}L</div>
                </div>
                <div>
                  <span className="text-xs text-[var(--color-text-secondary)]">Price Per Liter</span>
                  <div className="text-sm font-bold text-[var(--color-text-primary)] font-sans tabular-nums mt-0.5">₱{fillUp.pricePerLiter?.toFixed(2)}</div>
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--color-border)]">
                <span className="text-xs text-[var(--color-text-secondary)]">Total Transaction Cost</span>
                  <div className="text-xl font-bold text-[var(--color-brand-primary)] font-sans tabular-nums mt-0.5">
                  ₱{fillUp.totalCost?.toLocaleString()}
                </div>
              </div>
            </div>

            <div className={cardClasses}>
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-text-secondary)] uppercase tracking-wider pb-1 border-b border-[var(--color-border)]">
                <Gauge size={14} className="text-[var(--color-brand-primary)]" />
                Telemetry Logs
              </div>
                <div>
                <span className="text-xs text-[var(--color-text-secondary)]">Odometer Reading</span>
                <div className="text-sm font-bold text-[var(--color-text-primary)] font-sans tabular-nums mt-0.5">
                  {fillUp.odometer?.toLocaleString()} km
                </div>
              </div>
              <div>
                <span className="text-xs text-[var(--color-text-secondary)]">Performance Status</span>
                <div className="text-xs font-medium mt-1">
                  {fillUp.trend === 'above' ? (
                    <span className="inline-flex items-center px-2 py-1 rounded-md bg-[var(--color-brand-success)]/10 text-[var(--color-brand-success)] font-medium">Optimal / Above Benchmark</span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-1 rounded-md bg-[var(--color-brand-danger)]/10 text-[var(--color-brand-danger)] font-medium">Increased Fuel Consumption</span>
                  )}
                </div>
              </div>
            </div>

          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">

            {/* Date Field */}
            <div className="flex gap-3 items-start">
              <div className="mt-0.5 p-1.5 rounded-lg bg-[var(--color-card-bg)] text-[var(--color-text-secondary)]">
                <Calendar size={14} />
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">Date Logged</div>
                <div className="mt-0.5 text-sm font-medium text-[var(--color-text-primary)]">{formatFuelEntryDate(fillUp.date)}</div>
              </div>
            </div>

            {/* Station Field */}
            <div className="flex gap-3 items-start">
              <div className="mt-0.5 p-1.5 rounded-lg bg-[var(--color-card-bg)] text-[var(--color-text-secondary)]">
                <Navigation size={14} />
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">Fuel Station</div>
                <div className="mt-0.5 text-sm font-medium text-[var(--color-text-primary)]">{fillUp.station ?? 'N/A'}</div>
              </div>
            </div>

            {/* Personnel Field */}
            <div className="flex gap-3 items-start">
              <div className="mt-0.5 p-1.5 rounded-lg bg-[var(--color-card-bg)] text-[var(--color-text-secondary)]">
                <User size={14} />
              </div>
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">Filled By</div>
                <div className="mt-0.5 text-sm font-medium text-[var(--color-text-primary)]">{fillUp.filledBy ?? 'N/A'}</div>
              </div>
            </div>
          </div>
          {(fillUp.poNumber || fillUp.siNumber || fillUp.product) && (
            <div className="grid grid-cols-1 gap-4 border-t border-[var(--color-border)] pt-4 sm:grid-cols-3">
              {fillUp.poNumber && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">PO Number</div>
                  <div className="mt-0.5 break-words text-sm">{fillUp.poNumber}</div>
                </div>
              )}
              {fillUp.siNumber && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">SI Number</div>
                  <div className="mt-0.5 break-words text-sm">{fillUp.siNumber}</div>
                </div>
              )}
              {fillUp.product && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">Product</div>
                  <div className="mt-0.5 break-words text-sm">{fillUp.product}</div>
                </div>
              )}
            </div>
          )}
        </div>

    </Modal>
  );
}
