import { fetchJSON } from '../../lib/api/httpClient';

export interface HelpProgress {
  welcomeDismissedAt: string | null;
  stepsDone: string[];
  tipsSeen: string[];
}

export function getHelpProgress() {
  return fetchJSON<HelpProgress>('/help');
}

export function updateHelpProgress(change: { dismissWelcome: true } | { stepDone: string } | { tipSeen: string }) {
  return fetchJSON<HelpProgress>('/help', { method: 'PATCH', body: JSON.stringify(change) });
}
