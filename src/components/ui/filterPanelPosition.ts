import { useCallback, useLayoutEffect, useState, type RefObject } from "react";

interface FilterPanelPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

interface FilterPanelPositionOptions {
  width?: "panel" | "trigger";
  maxWidth?: number;
  minWidth?: number;
  align?: "left" | "right";
  placement?: "auto" | "bottom";
  gap?: number;
}

export function useFilterPanelPosition(
  open: boolean,
  triggerRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
  options: FilterPanelPositionOptions = {},
): { position: FilterPanelPosition | null; preparePosition: () => void } {
  const [position, setPosition] = useState<FilterPanelPosition | null>(null);
  const { width = "panel", maxWidth = 430, minWidth = 0, align = "right", placement = "auto", gap = 8 } = options;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const triggerRect = trigger.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const margin = 8;
    const availableWidth = Math.max(0, window.innerWidth - margin * 2);
    const panelWidth = width === "trigger"
      ? Math.min(availableWidth, Math.max(triggerRect.width, minWidth), maxWidth)
      : Math.min(availableWidth, window.innerWidth * 0.92, maxWidth);
    const preferredLeft = align === "left" ? triggerRect.left : triggerRect.right - panelWidth;
    const left = Math.min(Math.max(margin, preferredLeft), Math.max(margin, window.innerWidth - panelWidth - margin));
    const panelHeight = Math.min(
      panelRef.current?.scrollHeight || 320,
      viewportHeight - margin * 2,
    );
    const spaceBelow = Math.max(0, viewportHeight - triggerRect.bottom - gap - margin);
    const spaceAbove = Math.max(0, triggerRect.top - gap - margin);
    const placeBelow = placement === "bottom" || panelHeight <= spaceBelow || spaceBelow >= spaceAbove;
    const maxHeight = Math.min(panelHeight, placeBelow ? spaceBelow : spaceAbove);
    const top = placeBelow
      ? triggerRect.bottom + gap
      : triggerRect.top - gap - maxHeight;

    setPosition({ top, left, width: panelWidth, maxHeight });
  }, [align, gap, maxWidth, minWidth, panelRef, placement, triggerRef, width]);

  useLayoutEffect(() => {
    if (!open) return;

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  return { position, preparePosition: updatePosition };
}
