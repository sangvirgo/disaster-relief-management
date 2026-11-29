import { useEffect, useState, type ComponentProps } from 'react';
import './media-picker.css';

/** Localized file control; the native input remains keyboard and screen-reader accessible. */
export function MediaPicker(props: Omit<ComponentProps<'input'>, 'type'>) {
  return <span className={`media-picker${props.disabled ? ' is-disabled' : ''}`}>
    <input {...props} type="file" />
    <span className="media-picker__button" aria-hidden="true">Chọn ảnh hoặc video</span>
    <span className="media-picker__hint" aria-hidden="true">JPG, PNG hoặc MP4</span>
  </span>;
}

export function LocalMediaPreview({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!['image/jpeg', 'image/png', 'video/mp4'].includes(file.type)) return;
    const value = URL.createObjectURL(file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);
  if (!url) return null;
  return file.type === 'video/mp4'
    ? <video className="local-media-preview" src={url} controls preload="metadata" aria-label={`Xem trước ${file.name}`} />
    : <img className="local-media-preview" src={url} alt={`Xem trước ${file.name}`} />;
}
