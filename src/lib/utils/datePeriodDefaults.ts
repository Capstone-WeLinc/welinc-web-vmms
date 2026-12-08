export type DatePeriodDefault = {
  value: string;
  from?: string;
  to?: string;
};

export function readDatePeriodDefault(
  key: string,
  allowedValues: readonly string[],
): DatePeriodDefault | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('value' in parsed) ||
      typeof parsed.value !== 'string' ||
      !allowedValues.includes(parsed.value)
    ) {
      return null;
    }
    const from = 'from' in parsed && typeof parsed.from === 'string'
      ? parsed.from
      : undefined;
    const to = 'to' in parsed && typeof parsed.to === 'string'
      ? parsed.to
      : undefined;
    return {
      value: parsed.value,
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    };
  } catch {
    return null;
  }
}

export function writeDatePeriodDefault(key: string, value: DatePeriodDefault) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Keep period filtering usable when browser storage is disabled or full.
  }
}

import { useCallback, useEffect, useState } from 'react';


export function useDatePeriodDefault(
  key: string,
  allowedValues: readonly string[],
) {
  const allowedSignature = allowedValues.join('|');
  const [savedDefault, setSavedDefault] = useState<DatePeriodDefault | null>(
    () => readDatePeriodDefault(key, allowedValues),
  );

  useEffect(() => {
    // Re-read the persisted default when the report or allowed periods change.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSavedDefault(readDatePeriodDefault(key, allowedSignature.split('|')));
  }, [allowedSignature, key]);

  const saveDefault = useCallback((value: DatePeriodDefault) => {
    writeDatePeriodDefault(key, value);
    setSavedDefault(value);
  }, [key]);

  return { savedDefault, saveDefault };
}
