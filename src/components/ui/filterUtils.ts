export interface ActiveFilterGroup {
  value: string | readonly string[];
  defaultValue?: string;
  allValues?: readonly string[];
}

/** Counts active filter groups consistently; selecting every value means the group is unfiltered. */
export function countActiveFilterGroups(groups: readonly ActiveFilterGroup[]): number {
  return groups.reduce((count, group) => {
    if (typeof group.value !== "string") {
      const selected = group.value.length;
      return count + Number(selected > 0 && (!group.allValues || selected < group.allValues.length));
    }
    return count + Number(group.defaultValue !== undefined && group.value !== group.defaultValue);
  }, 0);
}
