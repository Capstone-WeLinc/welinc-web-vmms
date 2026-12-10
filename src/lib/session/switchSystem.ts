import type { UserRecord } from '../mocks/vmmsMocks';
import { PORTAL_URL } from './session';

export type OtherSystemCode = 'BMS' | 'VRMS';
export type SwitchSystemCode = OtherSystemCode | 'VMMS';
export type SystemCatalog = {
  code: string;
  roles: { code: string; name: string }[];
};

const OTHER_SYSTEMS: readonly {
  code: OtherSystemCode;
  description: string;
}[] = [
  { code: 'BMS', description: 'Bookings, trips and drivers' },
  { code: 'VRMS', description: 'Repair tickets, mechanics and workshop work' },
];

export function canSwitchSystem(
  user: Pick<UserRecord, 'systems' | 'role' | 'systemRoles' | 'suiteAdmin'> | null,
): boolean {
  return Boolean(user && (
    (user.systems?.length ?? 0) >= 2
    || user.role === 'ADMIN'
    || user.suiteAdmin
    || user.systemRoles?.some(({ roles }) => roles.includes('ADMIN'))
  ));
}

export function otherSystemDestinations(
  user: Pick<UserRecord, 'systems'> | null,
): typeof OTHER_SYSTEMS[number][] {
  const heldSystems = new Set(user?.systems ?? []);
  return OTHER_SYSTEMS.filter(({ code }) => heldSystems.has(code));
}

export function switchSystemUrl(portal = PORTAL_URL): string {
  return `${portal.replace(/\/+$/, '')}/?from=VMMS`;
}

export function openSystemUrl(system: OtherSystemCode, portal = PORTAL_URL): string {
  return `${portal.replace(/\/+$/, '')}/?from=VMMS&open=${system}`;
}

export function systemRoleTag(
  user: Pick<UserRecord, 'role' | 'systemRoles'> | null,
  system: SwitchSystemCode,
  catalog: SystemCatalog[],
): string | null {
  const roles = user?.systemRoles?.find((entry) => entry.system === system)?.roles
    ?? (system === 'VMMS' && user?.role ? [user.role] : []);
  if (roles.includes('ADMIN')) return 'Admin';
  const code = roles[0];
  if (!code) return null;
  const roleName = catalog
    .find((entry) => entry.code === system)
    ?.roles.find((entry) => entry.code === code)?.name;
  if (roleName) return roleName;
  return code
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function canOpenSuiteManagement(
  user: Pick<UserRecord, 'role' | 'systemRoles' | 'suiteAdmin'> | null,
): boolean {
  return Boolean(user && (
    user.suiteAdmin
    || user.role === 'ADMIN'
    || user.systemRoles?.some(({ roles }) => roles.includes('ADMIN'))
  ));
}
