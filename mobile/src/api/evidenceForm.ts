import { Platform } from 'react-native';

type EvidenceFile = { uri: string; name: string; type: string };

export async function evidenceForm(file: EvidenceFile): Promise<FormData> {
  const form = new FormData();
  if (Platform.OS === 'web') {
    const response = await fetch(file.uri);
    if (!response.ok) throw new Error('Không thể đọc tệp minh chứng đã chọn.');
    const blob = await response.blob();
    form.append('file', new File([blob], file.name, { type: file.type }));
  } else {
    // React Native's multipart implementation resolves this URI when sending the request.
    form.append('file', file as unknown as Blob);
  }
  return form;
}
