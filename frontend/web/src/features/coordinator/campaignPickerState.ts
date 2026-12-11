export function campaignCursorForOrigin(cursor: string, previousOrigin: string, nextOrigin: string): string {
  return previousOrigin === nextOrigin ? cursor : '';
}
