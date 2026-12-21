import React from 'react';
import { Pressable, Text } from 'react-native';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { FormFieldError } from '../../../components/common/FormFieldError';
import { SingleChoicePicker } from '../../../components/common/SingleChoicePicker';
import { THEME } from '../../../constants/theme';
import { useIncidentCategories } from '../useIncidentCategories';

type Props = {
  label: string;
  code: string;
  name: string;
  locked: boolean;
  error?: string;
  onChange: (code: string, name: string) => void;
};

export function IncidentField({ label, code, name, locked, error, onChange }: Props) {
  const { items, status, retry } = useIncidentCategories();
  return (
    <>
      <SingleChoicePicker
        label={label}
        value={code}
        options={[...items, { value: 'OTHER', label: 'Nhập loại sự cố khác' }]}
        onChange={next => onChange(next, next === code ? name : '')}
        disabled={locked}
        required
      />
      {status === 'loading' && !items.length && <Text>Đang tải danh mục sự cố…</Text>}
      {status === 'failed' && !locked && (
        <>
          <Text>Chưa tải được danh mục mới nhất. Bạn vẫn có thể chọn “Nhập loại sự cố khác”.</Text>
          <Pressable accessibilityRole="button" onPress={retry}>
            <Text style={{ color: THEME.colors.primary.dark, paddingVertical: 12 }}>Tải lại danh mục</Text>
          </Pressable>
        </>
      )}
      {code === 'OTHER' && (
        <CompactTextInput
          label={`Tên sự cố (${[...name].length}/60)`} required value={name}
          onChangeText={value => onChange(code, value)}
          autoComplete="off" placeholder="Ví dụ: Vỡ đê" editable={!locked}
        />
      )}
      <FormFieldError message={error} />
    </>
  );
}
