import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { isHandoverCode, type Transfer } from './model';

type Secret = {
  stage: NonNullable<Transfer['can_reveal']>;
  handover_code: string;
  qr_path: string;
};

export function HandoverReveal({ slip, busy }: { slip: Transfer; busy: boolean }) {
  const [show, setShow] = useState(() => Boolean(slip.can_reveal) && !document.hidden);
  const [secret, setSecret] = useState<Secret>();
  const [error, setError] = useState('');
  const pickup = slip.can_reveal === 'PICKUP';
  useEffect(() => {
    if (!show || !slip.can_reveal || busy || document.hidden) {
      setSecret(undefined);
      setShow(false);
      return;
    }
    let live = true;
    const hide = () => {
      live = false;
      setShow(false);
      setSecret(undefined);
    };
    const visibility = () => {
      if (document.hidden) hide();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    let timer: number | undefined;
    const base = '/transfers/' + slip.id;
    api<Secret>('logistics', base + '/handover-code')
      .then((result) => {
        if (!live) return;
        if (
          document.hidden ||
          result.stage !== slip.can_reveal ||
          !isHandoverCode(result.handover_code) ||
          !result.qr_path
        )
          throw new Error();
        setSecret(result);
        timer = window.setTimeout(hide, 45000);
      })
      .catch(() => {
        if (live) {
          hide();
          setError('Không thể hiển thị mã. Hãy kiểm tra lại trạng thái phiếu.');
        }
      });
    const check = window.setInterval(() => {
      if (!live) return;
      void api<Transfer>('logistics', base)
        .then((current) => {
          if (live && (current.version !== slip.version || current.can_reveal !== slip.can_reveal))
            hide();
        })
        .catch(hide);
    }, 5000);
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.clearInterval(check);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
    };
  }, [show, slip.id, slip.version, slip.can_reveal, busy]);
  if (!slip.can_reveal) return null;
  return (
    <div className="tr-secret">
      <strong>{pickup ? 'Mã nhận hàng' : 'Mã giao hàng'}</strong>
      {show && !busy && secret ? (
        <>
          <svg
            role="img"
            aria-label="Mã QR bàn giao"
            width="145"
            height="145"
            viewBox="0 0 29 29"
            shapeRendering="crispEdges"
          >
            <rect width="29" height="29" fill="white" />
            <path fill="black" d={secret.qr_path} />
          </svg>
          <output aria-live="off">{secret.handover_code}</output>
        </>
      ) : (
        <span aria-hidden="true">{show ? 'Đang tải…' : '••••••'}</span>
      )}
      {!show && !busy && (
        <button type="button" className="button secondary" onClick={() => {
          setError('');
          setShow(true);
        }}>
          {error ? 'Thử lại' : 'Xem lại mã'}
        </button>
      )}
      <small>
        {pickup ? 'Chỉ đưa cho đội nhận hàng.' : 'Chỉ đưa cho thủ kho nhận.'} Mã tự ẩn sau 45 giây.
      </small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
