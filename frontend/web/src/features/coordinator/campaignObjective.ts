export function campaignObjective(value: string | undefined): string | null {
  return value?.trim() || null;
}
