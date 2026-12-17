type Need = 'rescue' | 'relief';

// Stages are milestones, not an estimate of time or percentage of work completed.
function branch(status: string, need: Need) {
  const rescue = need === 'rescue';
  const step = (stage: number, label: string) => ({ status, stage, label });
  switch (status) {
    case 'SUBMITTED': return step(1, 'Đã tiếp nhận');
    case 'VERIFYING': return step(2, 'Đang xác minh');
    case 'VERIFIED': return step(3, 'Đã xác minh');
    case 'TRIAGED': return step(3, rescue ? 'Chờ phân công đội cứu hộ' : 'Chờ phân công đội giao hàng');
    case 'DISPATCHED': return step(4, rescue ? 'Đã phân công đội cứu hộ' : 'Đã phân công đội giao hàng');
    case 'IN_PROGRESS': return step(4, rescue ? 'Đang cứu hộ' : 'Đang giao hàng cứu trợ');
    case 'RESOLVING': return step(4, 'Đang xác nhận kết quả');
    case 'RESOLVED':
    case 'CLOSED': return step(5, rescue ? 'Đã cứu hộ xong' : 'Đã cứu trợ xong');
    case 'CANCELLED': return step(0, 'Đã hủy');
    case 'REJECTED': return step(0, 'Đã từ chối');
    case 'DUPLICATE': return step(0, 'Trùng yêu cầu');
    default: return step(0, 'Chưa có thông tin');
  }
}

export function branchProgress(rescueStatus: string, reliefStatus: string) {
  const rescue = branch(rescueStatus, 'rescue');
  const relief = branch(reliefStatus, 'relief');
  const complete = rescue.stage === 5 && relief.stage === 5;
  let summary = 'Đang xử lý';
  if (complete) summary = 'Hoàn thành';
  else if (!rescue.stage || !relief.stage) {
    if (rescue.stage === 5 || relief.stage === 5) summary = 'Đã hỗ trợ một phần';
    else if (!rescue.stage && !relief.stage) summary = rescueStatus === reliefStatus ? rescue.label : 'Đã dừng xử lý';
  } else if (rescue.stage === 5) summary = 'Còn cứu trợ';
  else if (relief.stage === 5) summary = 'Còn cứu hộ';
  else if (rescue.label === relief.label) summary = rescue.label;
  return { rescue, relief, complete, summary };
}
