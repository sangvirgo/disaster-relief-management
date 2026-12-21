import { useEffect, useRef, useState } from 'react';

type Detector = new (opts: { formats: string[] }) => {
  detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
};

export function SlipField({
  code,
  onChange,
  secretLabel,
}: {
  code: string;
  onChange: (s: string) => void;
  secretLabel: string;
}) {
  return (
    <div className="tr-row">
      <input
        value={code}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        required
        aria-label={secretLabel}
        placeholder="6 chữ số"
        maxLength={6}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
      />
      <SlipScanner secretLabel={secretLabel} onChange={onChange} />
    </div>
  );
}

export function SlipScanner({
  onChange,
  secretLabel,
}: {
  onChange: (s: string) => void;
  secretLabel?: string;
}) {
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
        setError('Không mở được máy quét. Hãy nhập mã bằng tay.');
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
        if (result) {
          if ((secretLabel ? /^\d{6}$/ : /^DC-\d+$/).test(result.rawValue))
            onRead.current(result.rawValue);
          else {
            onRead.current('');
            setError(
              secretLabel
                ? 'Hãy quét mã bàn giao gồm 6 chữ số.'
                : 'Hãy quét mã phiếu bắt đầu bằng DC-.'
            );
          }
          setScan(false);
          return;
        }
        timer = window.setTimeout(() => void read().catch(fail), 250);
      }
      await read();
    }
    const stop = () => {
      if (document.hidden) {
        live = false;
        setScan(false);
      }
    };
    document.addEventListener('visibilitychange', stop);
    void start().catch(fail);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', stop);
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [scan, DetectorClass, secretLabel]);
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
