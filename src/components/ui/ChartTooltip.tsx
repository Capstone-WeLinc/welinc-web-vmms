import { useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface ChartTooltipProps {
  title: string;
  detail: string;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/** Hover and keyboard tooltip for individual chart data points. */
export default function ChartTooltip({ title, detail, children, className = "", style }: ChartTooltipProps) {
  const id = useId();
  const triggerRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; below: boolean } | null>(null);

  const show = () => {
    const bounds = triggerRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const below = bounds.top < 92;
    setPosition({
      left: Math.min(Math.max(bounds.left + bounds.width / 2, 156), window.innerWidth - 156),
      top: below ? bounds.bottom + 8 : bounds.top - 8,
      below,
    });
  };

  return (
    <div
      ref={triggerRef}
      className={`relative focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] ${className}`}
      style={style}
      role="img"
      tabIndex={0}
      aria-label={`${title}. ${detail}`}
      aria-describedby={position ? id : undefined}
      onMouseEnter={show}
      onMouseLeave={() => setPosition(null)}
      onFocus={show}
      onBlur={() => setPosition(null)}
    >
      {children}
      {position && typeof document !== "undefined" && createPortal(
        <div
          id={id}
          role="tooltip"
          className="pointer-events-none fixed z-[1000] max-w-[min(18rem,calc(100vw-1.5rem))] rounded-lg border border-white/10 bg-[#070b45] px-3 py-2 text-left text-xs text-white shadow-lg"
          style={{
            left: position.left,
            top: position.top,
            transform: position.below ? "translate(-50%, 0)" : "translate(-50%, -100%)",
          }}
        >
          <span className="block font-semibold">{title}</span>
          <span className="mt-0.5 block text-white/80">{detail}</span>
        </div>,
        document.body,
      )}
    </div>
  );
}
