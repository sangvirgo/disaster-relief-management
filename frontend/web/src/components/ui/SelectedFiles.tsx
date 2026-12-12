import './SelectedFiles.css';
import { LocalMediaPreview } from './MediaPicker';

export function SelectedFiles({ files, onRemove }: { files: File[]; onRemove: (index: number) => void }) {
  if (!files.length) return <small className="selected-files__empty">Chưa chọn tệp</small>;
  return <ul className="selected-files" aria-label="Tệp đã chọn">
    {files.map((file, index) => <li key={`${file.name}-${file.lastModified}-${index}`}>
      <div className="selected-files__preview">
        <LocalMediaPreview file={file} />
        <button type="button" className="selected-files__remove" onClick={() => onRemove(index)} aria-label={`Bỏ tệp ${file.name}`}>×</button>
      </div>
      {file.type !== 'image/jpeg' && file.type !== 'image/png' &&
        <span className="selected-files__name" title={file.name}>{file.name}</span>}
    </li>)}
  </ul>;
}
