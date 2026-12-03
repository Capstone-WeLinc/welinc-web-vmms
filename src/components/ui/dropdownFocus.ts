import type { KeyboardEvent } from "react";

const FOCUSABLE_SELECTOR =
  'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]';

function getFocusableElements(container: ParentNode): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.hasAttribute("disabled") &&
      !element.closest('[aria-hidden="true"], [inert]') &&
      element.getClientRects().length > 0,
  );
}

export function focusAdjacentToTrigger(
  trigger: HTMLElement | null,
  excludedPanel: HTMLElement | null,
  direction: -1 | 1,
) {
  if (!trigger) return;
  const focusable = getFocusableElements(document).filter(
    (element) => !excludedPanel?.contains(element),
  );
  const triggerIndex = focusable.indexOf(trigger);
  if (triggerIndex < 0) return;
  focusable[triggerIndex + direction]?.focus();
}

export function moveTabOutOfPopover(
  event: KeyboardEvent<HTMLElement>,
  trigger: HTMLElement | null,
  panel: HTMLElement | null,
) {
  if (event.key !== "Tab" || !panel) return false;
  const focusableInPanel = getFocusableElements(panel);
  const activeIndex = focusableInPanel.indexOf(document.activeElement as HTMLElement);
  const leavingForward = !event.shiftKey && activeIndex === focusableInPanel.length - 1;
  const leavingBackward = event.shiftKey && activeIndex === 0;
  const onlyProgrammaticFocus = focusableInPanel.length === 0;
  if (!leavingForward && !leavingBackward && !onlyProgrammaticFocus) return false;
  event.preventDefault();
  focusAdjacentToTrigger(trigger, panel, event.shiftKey ? -1 : 1);
  return true;
}

