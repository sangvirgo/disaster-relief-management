const runtimeErrorNames = new Set([
  'AggregateError', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError',
]);

export function commandFailureMessage(cause: unknown): string {
  if (!(cause instanceof Error) || runtimeErrorNames.has(cause.name) || !cause.message.trim()) {
    return 'Thao tác chưa được xác nhận.';
  }
  return cause.message;
}
