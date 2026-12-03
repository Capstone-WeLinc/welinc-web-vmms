export type UiNoticeType = 'success' | 'error' | 'warning' | 'info';

export function showUiNotice(type: UiNoticeType, message: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('vmms-ui-notice', { detail: { type, message } }));
}
