type Operation = { state: string };

/** Acknowledged intent is not a completed SOS. Never report success before the server settles it. */
export async function waitForResolution(read: () => Promise<Operation>, pause: () => Promise<void>, signal: AbortSignal, attempts = 30) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (signal.aborted) throw new Error('Đã dừng theo dõi thao tác.');
    const operation = await read();
    if (['COMPLETED', 'ABORTED'].includes(operation.state)) return operation.state;
    await pause();
  }
  throw new Error('Máy chủ chưa hoàn tất xử lý SOS. Yêu cầu đang được giữ nguyên; hệ thống chưa xác nhận hoàn tất.');
}
