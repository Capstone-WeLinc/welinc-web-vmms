import { fetchJSON } from './httpClient';

export interface VmmsNotificationPreferences {
  inApp: true;
  required: { email: true; push: true };
  delivery: { emailAvailable: boolean; pushDeviceRegistered: boolean };
  optional: {
    odometerReminder: { email: boolean; push: boolean };
    scheduledReport: { email: boolean; push: boolean };
    systemAnnouncement: { email: boolean; push: boolean };
  };
}

export type OptionalNotificationPreferenceKey =
  | 'odometerReminderEmail'
  | 'odometerReminderPush'
  | 'scheduledReportEmail'
  | 'scheduledReportPush'
  | 'systemAnnouncementEmail'
  | 'systemAnnouncementPush';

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
