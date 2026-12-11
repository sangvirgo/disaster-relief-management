const rulePriorities = { CRITICAL: 'P1', HIGH: 'P2', ELEVATED: 'P3', STANDARD: 'P4' } as const;

export function ruleSuggestedPriority(level?: keyof typeof rulePriorities | null) {
  return level ? rulePriorities[level] : undefined;
}

export function reportModeLabel(mode: string): string {
  if (mode === 'SELF') return 'Tự báo';
  if (mode === 'PROXY') return 'Báo hộ người thân';
  return 'Chưa rõ hình thức báo';
}

export function countNeedsReview(reported: number | null | undefined, inferred: unknown): boolean {
  return typeof inferred === 'number' && inferred !== reported && (reported != null || inferred > 0);
}
