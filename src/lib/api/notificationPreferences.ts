import { fetchJSON } from './httpClient';

export interface VmmsNotificationPreferences {
  inApp: true;
  delivery: { emailAvailable: boolean };
  optional: {
    odometerReminder: { email: boolean };
    scheduledReport: { email: boolean };
    systemAnnouncement: { email: boolean };
    webReview: { email: boolean };
  };
}

export type OptionalNotificationPreferenceKey =
  | 'odometerReminderEmail'
  | 'scheduledReportEmail'
  | 'systemAnnouncementEmail'
  | 'webReviewEmail';

export function getVmmsNotificationPreferences() {
  return fetchJSON<VmmsNotificationPreferences>('/notifications/preferences');
}

export function updateVmmsNotificationPreferences(
  preference: Partial<Record<OptionalNotificationPreferenceKey, boolean>>,
) {
  return fetchJSON<VmmsNotificationPreferences>('/notifications/preferences', {
    method: 'PATCH',
    body: JSON.stringify(preference),
  });
}
