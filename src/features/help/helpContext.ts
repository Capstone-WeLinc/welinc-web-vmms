import { createContext, useContext } from 'react';
import type { HelpProgress } from './helpApi';
import type { HelpStep, HelpUser } from './helpContent';

export interface HelpContextValue {
  status: 'loading' | 'ready' | 'failed';
  user: HelpUser;
  steps: HelpStep[];
  progress: HelpProgress;
  intro: string;
  pageReady: boolean;
  dialogBlocked: boolean;
  welcomeOpen: boolean;
  welcomeDecided: boolean;
  welcomeOpenedThisView: boolean;
  openWelcome: () => void;
  closeWelcome: () => void;
  dismissWelcome: () => void;
  markStep: (id: string) => void;
  markTip: (id: string) => void;
}

export const HelpContext = createContext<HelpContextValue | null>(null);

export function useHelp() {
  return useContext(HelpContext);
}
