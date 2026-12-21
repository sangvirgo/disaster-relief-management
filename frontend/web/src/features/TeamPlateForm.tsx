import { CommandForm } from '../components/CommandForm';

export function TeamPlateForm({ team, version, refresh }: {
  team: { id: string; vehicle_plate?: string | null };
  version: number;
  refresh: () => void;
}) {
  return <CommandForm key={`${team.id}-${version}`} spec={{
    title: 'Cập nhật biển số xe', successMessage: 'Đã cập nhật biển số xe của đội.',
    service: 'response', path: `/teams/${team.id}`, method: 'PATCH', version,
    fields: [{
      name: 'vehicle_plate', label: 'Biển số xe', initialValue: team.vehicle_plate ?? '', maxLength: 20,
      hintFor: () => 'Ví dụ 43A-123.45. Để trống để gỡ biển số.',
    }],
    build: (values) => ({ vehicle_plate: values.vehicle_plate?.trim().toUpperCase() || null }),
  }} onSuccess={refresh} onStale={refresh} />;
}
