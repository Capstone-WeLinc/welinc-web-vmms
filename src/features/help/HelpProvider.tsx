import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useBackend } from '../../lib/api/httpClient';
import { getHelpProgress, updateHelpProgress, type HelpProgress } from './helpApi';
import { helpIntro, helpSteps, stepForPath, type HelpUser } from './helpContent';
import { HelpContext } from './helpContext';

const EMPTY_PROGRESS: HelpProgress = { welcomeDismissedAt: null, stepsDone: [], tipsSeen: [] };

function pageHasLoaded() {
  const main = document.getElementById('vmms-main');
  if (!main || !main.querySelector('h1')) return false;
  if (main.querySelector('[aria-busy="true"], [aria-label="Loading page"], .animate-pulse')) return false;
  if (main.querySelector('[role="alert"]')) return false;
  return true;
}

export function HelpProvider({ user, children }: { user: HelpUser; children: ReactNode }) {
  const key = `${user?.id ?? 'guest'}:${user?.role ?? ''}`;
  return <HelpSession key={key} user={user}>{children}</HelpSession>;
}

function HelpSession({ user, children }: { user: HelpUser; children: ReactNode }) {
  const { pathname } = useLocation();
  const openedInSession = useRef(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(() => user?.role && useBackend ? 'loading' : 'failed');
  const [progress, setProgress] = useState<HelpProgress>(EMPTY_PROGRESS);
  const [pageReadyPath, setPageReadyPath] = useState<string | null>(null);
  const [dialogBlocked, setDialogBlocked] = useState(false);
  const [manualOpenPath, setManualOpenPath] = useState<string | null>(null);
  const [autoOpenPath, setAutoOpenPath] = useState<string | null>(null);
  const [welcomeDecidedPath, setWelcomeDecidedPath] = useState<string | null>(null);
  const [welcomeOpenedPath, setWelcomeOpenedPath] = useState<string | null>(null);
  const pageReady = pageReadyPath === pathname;
  const welcomeOpen = manualOpenPath === pathname || autoOpenPath === pathname;
  const welcomeDecided = welcomeDecidedPath === pathname;
  const welcomeOpenedThisView = welcomeOpenedPath === pathname;
  const steps = useMemo(() => (user ? helpSteps(user) : []), [user]);
  const intro = useMemo(() => helpIntro(user), [user]);

  useEffect(() => {
    if (!user?.role || !useBackend) return;
    let active = true;
    void getHelpProgress().then((value) => {
      if (!active) return;
      setProgress({
        welcomeDismissedAt: value.welcomeDismissedAt ?? null,
        stepsDone: Array.isArray(value.stepsDone) ? value.stepsDone : [],
        tipsSeen: Array.isArray(value.tipsSeen) ? value.tipsSeen : [],
      });
      setStatus('ready');
    }).catch(() => {
      if (active) setStatus('failed');
    });
    return () => { active = false; };
  }, [user?.role, user?.id]);

  useEffect(() => {
    const main = document.getElementById('vmms-main');
    if (!main) return;
    let frame = 0;
    const check = () => {
      if (pageHasLoaded()) setPageReadyPath(pathname);
      const openDialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
      setDialogBlocked(Array.from(openDialogs).some((dialog) => !dialog.hasAttribute('data-help-tip-dialog')));
    };
    if (typeof window.requestAnimationFrame === 'function') frame = window.requestAnimationFrame(check);
    else check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-busy', 'role'] });
    return () => {
      observer.disconnect();
      if (frame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    };
  }, [pathname]);

  const save = useCallback(async (change: { dismissWelcome: true } | { stepDone: string } | { tipSeen: string }) => {
    if (status !== 'ready') return;
    try {
      const updated = await updateHelpProgress(change);
      setProgress({
        welcomeDismissedAt: updated.welcomeDismissedAt ?? null,
        stepsDone: updated.stepsDone ?? [],
        tipsSeen: updated.tipsSeen ?? [],
      });
    } catch {
      // Help is optional; a failed save must not interrupt the VMMS task.
    }
  }, [status]);

  const markStep = useCallback((id: string) => {
    if (status !== 'ready' || progress.stepsDone.includes(id)) return;
    setProgress((current) => ({ ...current, stepsDone: [...current.stepsDone, id] }));
    void save({ stepDone: id });
  }, [progress.stepsDone, save, status]);

  const markTip = useCallback((id: string) => {
    if (status !== 'ready' || progress.tipsSeen.includes(id)) return;
    setProgress((current) => ({ ...current, tipsSeen: [...current.tipsSeen, id] }));
    void save({ tipSeen: id });
  }, [progress.tipsSeen, save, status]);

  useEffect(() => {
    if (!pageReady) return;
    const stepId = stepForPath(pathname, user);
    if (!stepId) return;
    const timer = window.setTimeout(() => markStep(stepId), 0);
    return () => window.clearTimeout(timer);
  }, [markStep, pageReady, pathname, user]);

  useEffect(() => {
    if (status !== 'ready' || !pageReady || dialogBlocked || welcomeDecided) return;
    const frame = window.requestAnimationFrame(() => {
      setWelcomeDecidedPath(pathname);
      const unfinished = steps.some((step) => !progress.stepsDone.includes(step.id));
      if (progress.welcomeDismissedAt || !unfinished) return;
      let alreadyOpened = openedInSession.current;
      try {
        const key = `welinc:vmms:help:auto:${user?.id ?? 'unknown'}`;
        alreadyOpened = alreadyOpened || window.sessionStorage.getItem(key) === '1';
        if (!alreadyOpened) window.sessionStorage.setItem(key, '1');
      } catch {
        // The ref still limits automatic opens for this mounted session.
      }
      if (alreadyOpened) return;
      openedInSession.current = true;
      setWelcomeOpenedPath(pathname);
      setAutoOpenPath(pathname);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [dialogBlocked, pageReady, pathname, progress.stepsDone, progress.welcomeDismissedAt, status, steps, user?.id, welcomeDecided]);

  const openWelcome = useCallback(() => {
    setWelcomeOpenedPath(pathname);
    setWelcomeDecidedPath(pathname);
    setManualOpenPath(pathname);
  }, [pathname]);
  const closeWelcome = useCallback(() => {
    setManualOpenPath(null);
    setAutoOpenPath(null);
  }, []);
  const dismissWelcome = useCallback(() => {
    setProgress((current) => ({ ...current, welcomeDismissedAt: new Date().toISOString() }));
    setManualOpenPath(null);
    setAutoOpenPath(null);
    void save({ dismissWelcome: true });
  }, [save]);

  const value = useMemo(() => ({
    status,
    user,
    steps,
    progress,
    intro,
    pageReady,
    dialogBlocked,
    welcomeOpen,
    welcomeDecided,
    welcomeOpenedThisView,
    openWelcome,
    closeWelcome,
    dismissWelcome,
    markStep,
    markTip,
  }), [status, user, steps, progress, intro, pageReady, dialogBlocked, welcomeOpen, welcomeDecided, welcomeOpenedThisView, openWelcome, closeWelcome, dismissWelcome, markStep, markTip]);

  return <HelpContext.Provider value={value}>{children}</HelpContext.Provider>;
}
