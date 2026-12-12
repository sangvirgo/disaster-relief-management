// Only drafts created by this page lifetime may produce a route toast.
// Persisted unread notices remain accessible in the notice inbox.
const draftIds = new Set<string>();

export function rememberRouteDraft(id: string): void {
  draftIds.add(id);
}

export function isSessionRouteDraft(id: string | undefined): boolean {
  return Boolean(id && draftIds.has(id));
}
