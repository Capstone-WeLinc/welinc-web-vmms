import { CircleHelp } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { HELP_TIPS, type HelpTipId } from './helpContent';
import { useHelp } from './helpContext';

export function AboutPage({ id }: { id: HelpTipId }) {
  const help = useHelp();
  const [manualOpen, setManualOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);
  const tip = HELP_TIPS[id];
  const markTip = help?.markTip;
  const seen = help?.progress.tipsSeen.includes(id) ?? true;
  const autoOpened = !!help && help.status === 'ready' && help.pageReady && !help.dialogBlocked && !seen && !help.welcomeOpen && help.welcomeDecided && !help.welcomeOpenedThisView;
  const open = manualOpen || autoOpened;
  const close = useCallback(() => {
    setManualOpen(false);
    markTip?.(id);
  }, [id, markTip]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [close, open]);

  return (
    <span ref={containerRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        aria-label="About this page"
        aria-expanded={open}
        onClick={() => {
          if (open) close();
          else setManualOpen(true);
        }}
        className="inline-flex size-8 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-input-bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]"
      >
        <CircleHelp aria-hidden="true" className="size-4" />
      </button>
      <span aria-live="polite" className="sr-only">{autoOpened ? `${tip.title}. ${tip.text}` : ''}</span>
      {open && (
        <span role="dialog" data-help-tip-dialog aria-label={`About ${tip.title}`} className="absolute left-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--color-border)] bg-[var(--color-card-bg)] p-4 text-left shadow-lg">
          <span className="block text-body font-semibold text-[var(--color-text-primary)]">{tip.title}</span>
          <span className="mt-1 block text-small text-[var(--color-text-secondary)]">{tip.text}</span>
          <button type="button" onClick={close} className="mt-2 min-h-8 text-small font-semibold text-[var(--color-brand-primary)] underline-offset-2 hover:underline">Got it</button>
        </span>
      )}
    </span>
  );
}
