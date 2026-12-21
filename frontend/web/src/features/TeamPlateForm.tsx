import { CommandForm } from '../components/CommandForm';

export function splitPlates(value = '') {
  return value.split(/[,\n]/).map(plate => plate.trim().toUpperCase()).filter(Boolean);
}

export function TeamPlateForm({ team, version, refresh }: {
  team: { id: string; vehicle_plates?: string[]; vehicle_plate?: string | null };
  version: number;
  refresh: () => void;
}) {
  return <CommandForm key={`${team.id}-${version}`} spec={{
    title: 'Cập nhật biển số xe', successMessage: 'Đã cập nhật biển số xe của đội.',
    service: 'response', path: `/teams/${team.id}`, method: 'PATCH', version,
    fields: [{
      name: 'vehicle_plates', type: 'textarea', label: 'Danh sách biển số xe',
      initialValue: team.vehicle_plates?.join('\n') ?? team.vehicle_plate ?? '', maxLength: 1100,
      hintFor: () => 'Mỗi dòng một biển số. Thêm dòng để thêm xe, xóa dòng để gỡ xe.',
    }],
    build: (values) => ({ vehicle_plates: splitPlates(values.vehicle_plates) }),
  }} onSuccess={refresh} onStale={refresh} />;
}
