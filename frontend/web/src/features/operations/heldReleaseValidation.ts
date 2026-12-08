type ReleaseLine = { item_id?: string; accepted_quantity?: string; held_quantity?: string };

/** Match persisted quantities by identity: the editor sorts outside-drive items last. */
export function heldReleaseErrors(lines: ReleaseLine[], previous: ReleaseLine[]): Record<string, string> {
  const byItem = new Map(previous.map(line => [line.item_id, line]));
  const errors: Record<string, string> = {};
  let increased = false;
  lines.forEach((line, index) => {
    const baseline = byItem.get(line.item_id);
    if (!baseline) return;
    const accepted = Number(line.accepted_quantity || 0);
    const oldAccepted = Number(baseline.accepted_quantity || 0);
    if (accepted < oldAccepted) errors[`${index}.accepted_quantity`] = 'Không được giảm phần đã tiếp nhận ở phiếu đã ghi sổ.';
    if (Number(line.held_quantity || 0) > Number(baseline.held_quantity || 0))
      errors[`${index}.held_quantity`] = 'Chỉ được chuyển phần tạm giữ sang tiếp nhận; không được tăng số tạm giữ.';
    increased ||= accepted > oldAccepted;
  });
  if (!increased) errors.note = 'Cần chuyển ít nhất một phần hàng tạm giữ sang tiếp nhận trước khi gửi duyệt bổ sung.';
  return errors;
}
