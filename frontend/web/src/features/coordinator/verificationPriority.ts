type RequestState = { status: string; version: number };
type Send = <T>(path: string, body?: Record<string, unknown>, stage?: string) => Promise<T>;

/** One human completion action settles the SOS and closes its case through the existing guarded command. */
export async function closeResolvedRequest(send: Send, id: string) {
  const path = `/requests/${id}`;
  const current = await send<RequestState>(path);
  if (current.status === 'CLOSED') return;
  if (current.status !== 'RESOLVED') throw new Error('SOS chưa xử lý xong nên chưa thể đóng hồ sơ.');
  try {
    await send(`${path}/close`, { expected_version: current.version }, 'close');
  } catch (error) {
    // The completion dialog and background recovery can observe the same finished operation.
    if ((await send<RequestState>(path)).status !== 'CLOSED') throw error;
  }
}

export async function verifyRequest(send: Send, id: string, verification: Record<string, unknown>) {
  const path = `/requests/${id}`;
  let current = await send<RequestState>(path);
  if (current.status === 'SUBMITTED') {
    await send(`${path}/start-verification`, { expected_version: current.version }, 'start');
    current = await send<RequestState>(path);
  }
  if (current.status === 'VERIFYING') {
    await send(`${path}/verify`, { ...verification, expected_version: current.version }, 'verify');
    current = await send<RequestState>(path);
  }
  if (current.status !== 'VERIFIED') throw new Error('Hồ sơ đã đổi trạng thái. Hãy đóng cửa sổ và kiểm tra lại trước khi quyết định ưu tiên.');
  return current;
}

/** The person supplies verification evidence before the priority command can run. */
export async function verifyAndPrioritize(send: Send, id: string, verification: Record<string, unknown>, triage: Record<string, unknown>) {
  const current = await verifyRequest(send, id, verification);
  await send(`/requests/${id}/triage`, { ...triage, expected_version: current.version }, 'triage');
}
