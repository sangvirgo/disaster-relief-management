type LeaveGuard = () => boolean | Promise<boolean>;
const guards = new Set<LeaveGuard>();

/** Page-owned transient work is checked before an explicit in-app navigation. */
export function registerNavigationGuard(guard: LeaveGuard) {
  guards.add(guard);
  return () => { guards.delete(guard); };
}

export async function canNavigateAway() {
  for (const guard of guards) {
    if (!(await guard())) return false;
  }
  return true;
}
