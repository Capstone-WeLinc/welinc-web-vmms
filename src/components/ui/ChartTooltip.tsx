import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface ChartTooltipProps {
  title: string;
  detail: string;
  indicatorColor: string;
  value?: string;
  badge?: string;
  metrics?: { label: string; value: string }[];
  comparison?: { label: string; percent: number };
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  svg?: boolean;
}

/** Hover and keyboard tooltip for individual chart data points. */
export default function ChartTooltip({ title, detail, indicatorColor, value, badge, metrics, comparison, children, className = "", style, svg = false }: ChartTooltipProps) {
  const id = useId();
  const triggerRef = useRef<HTMLDivElement>(null);
  const svgTriggerRef = useRef<SVGGElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; below: boolean; maxHeight: number } | null>(null);

  const show = () => {
    const bounds = (svg ? svgTriggerRef.current : triggerRef.current)?.getBoundingClientRect();
    if (!bounds) return;
    setPosition({
      left: bounds.left + bounds.width / 2,
      top: bounds.top - 8,
      below: false,
      maxHeight: Math.max(80, window.innerHeight - 24),
    });
  };

  useLayoutEffect(() => {
    if (!position) return;

    const updatePosition = () => {
      const trigger = (svg ? svgTriggerRef.current : triggerRef.current)?.getBoundingClientRect();
      const tooltipBounds = tooltipRef.current?.getBoundingClientRect();
      if (!trigger || !tooltipBounds) return;

      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight = window.innerHeight;
      const margin = 12;
      const gap = 8;
      const maxHeight = Math.max(80, viewportHeight - margin * 2);
      const tooltipHeight = Math.min(tooltipBounds.height, maxHeight);
      const aboveSpace = Math.max(0, trigger.top - margin - gap);
      const belowSpace = Math.max(0, viewportHeight - trigger.bottom - margin - gap);
      const below = aboveSpace < tooltipHeight && belowSpace > aboveSpace;
      const availableHeight = Math.max(80, Math.min(maxHeight, below ? belowSpace : aboveSpace));
      const halfWidth = tooltipBounds.width / 2;
      const left = Math.min(
        Math.max(trigger.left + trigger.width / 2, halfWidth + margin),
        viewportWidth - halfWidth - margin,
      );
      const top = below
        ? Math.min(trigger.bottom + gap, viewportHeight - margin - Math.min(tooltipHeight, availableHeight))
        : Math.max(margin, trigger.top - gap);

      setPosition((current) => {
        if (!current) return current;
        if (
          Math.abs(current.left - left) < 1 &&
          Math.abs(current.top - top) < 1 &&
          current.below === below &&
          current.maxHeight === availableHeight
        ) return current;
        return { left, top, below, maxHeight: availableHeight };
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    window.visualViewport?.addEventListener("resize", updatePosition);
    window.visualViewport?.addEventListener("scroll", updatePosition);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      window.visualViewport?.removeEventListener("resize", updatePosition);
      window.visualViewport?.removeEventListener("scroll", updatePosition);
    };
  }, [position, svg]);

  const tooltip = position && typeof document !== "undefined" && createPortal(
    <div
      id={id}
      ref={tooltipRef}
      role="tooltip"
      className="pointer-events-none fixed z-[1000] w-[min(21rem,calc(100vw-1.5rem))] animate-in fade-in duration-150 overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] text-left text-[var(--color-text-primary)] shadow-pop motion-reduce:animate-none"
      style={{
        left: position.left,
        top: position.top,
        maxHeight: position.maxHeight,
        transform: position.below ? "translate(-50%, 0)" : "translate(-50%, -100%)",
      }}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--color-divider)] bg-[var(--color-page-bg)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: indicatorColor }} aria-hidden="true" />
          <span className="truncate text-body font-bold text-[var(--color-text-primary)]">{title}</span>
        </div>
        {badge && <span className="inline-flex h-6 shrink-0 items-center rounded-pill bg-[var(--color-warning-bg)] px-2 text-caption font-semibold text-[var(--color-brand-warning)]">{badge}</span>}
      </div>
      <div className="space-y-3 px-4 py-3.5">
        {value && <div className="font-sans text-title font-bold leading-none tracking-tight tabular-nums text-[var(--color-brand-primary)]">{value}</div>}
        {metrics && metrics.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {metrics.map((metric) => (
              <div key={metric.label} className="rounded-lg bg-[var(--color-page-bg)] px-3 py-2">
                <div className="text-small font-medium text-[var(--color-text-secondary)]">{metric.label}</div>
                <div className="mt-0.5 text-body font-semibold tabular-nums text-[var(--color-text-primary)]">{metric.value}</div>
              </div>
            ))}
          </div>
        )}
        {detail && <p className="text-small leading-relaxed text-[var(--color-text-secondary)]">{detail}</p>}
        {comparison && (
          <div className="border-t border-[var(--color-divider)] pt-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-3 text-small">
              <span className="font-medium text-[var(--color-text-secondary)]">{comparison.label}</span>
              <span className="font-bold tabular-nums text-[var(--color-brand-primary)]">{Math.round(comparison.percent)}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--color-page-bg)]">
              <div className="h-full rounded-full bg-[var(--color-brand-primary)] transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${Math.max(0, Math.min(100, comparison.percent))}%` }} />
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );

  const interactionProps = {
    role: "img" as const,
    tabIndex: 0,
    "aria-label": [
      title,
      badge,
      value,
      ...(metrics ?? []).flatMap((metric) => [metric.label, metric.value]),
      detail,
      comparison && `${comparison.label} ${Math.round(comparison.percent)} percent`,
    ].filter(Boolean).join(". "),
    "aria-describedby": position ? id : undefined,
    onMouseEnter: show,
    onMouseLeave: () => setPosition(null),
    onFocus: show,
    onBlur: () => setPosition(null),
  };

  return (
    <>
      {svg ? (
        <g
          ref={svgTriggerRef}
          className={className}
          style={style}
          {...interactionProps}
        >
          {children}
        </g>
      ) : (
        <div
          ref={triggerRef}
          className={`relative focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] ${className}`}
          style={style}
          {...interactionProps}
        >
          {children}
        </div>
      )}
      {tooltip}
    </>
  );
}
