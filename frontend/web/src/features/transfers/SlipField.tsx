import { useEffect, useRef, useState } from 'react';

type Detector = new (opts: { formats: string[] }) => {
  detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
};

export function SlipField({ code, onChange }: { code: string; onChange: (s: string) => void }) {
  return (
    <div className="tr-row">
      <input
        value={code}
        aria-label="Mã phiếu điều chuyển"
        placeholder="Mã phiếu, ví dụ DC-000123"
        maxLength={30}
        onChange={(e) => onChange(e.target.value.toUpperCase().trim())}
      />
      <SlipScanner onChange={onChange} />
    </div>
  );
}

export function SlipScanner({ onChange }: { onChange: (s: string) => void }) {
  const DetectorClass = (window as Window & { BarcodeDetector?: Detector }).BarcodeDetector;
  const video = useRef<HTMLVideoElement>(null);
  const [scan, setScan] = useState(false);
  const [error, setError] = useState('');
  const onRead = useRef(onChange);
  onRead.current = onChange;
  useEffect(() => {
    if (!scan || !DetectorClass) return;
    let live = true,
      stream: MediaStream | undefined,
      timer: number | undefined;
    const fail = () => {
      if (live) {
        setScan(false);
        setError('Không mở được máy quét. Hãy nhập mã in trên phiếu.');
      }
    };
    async function start() {
      const detector = new DetectorClass!({ formats: ['qr_code'] });
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!live || !video.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.current.srcObject = stream;
      await video.current.play();
      async function read() {
        if (!live || !video.current) return;
        const [result] = await detector.detect(video.current);
        if (!live) return;
        if (result && /^DC-\d+$/.test(result.rawValue)) {
          onRead.current(result.rawValue);
          setScan(false);
          return;
        }
        timer = window.setTimeout(() => void read().catch(fail), 250);
      }
      await read();
    }
    void start().catch(fail);
    return () => {
      live = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [scan, DetectorClass]);
  return (
    <>
      {DetectorClass && (
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            setScan(!scan);
            setError('');
          }}
        >
          {scan ? 'Dừng quét' : 'Quét QR'}
        </button>
      )}
      {scan && <video muted playsInline ref={video} width="240" />}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
