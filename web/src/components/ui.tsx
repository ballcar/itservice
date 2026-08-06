import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

/* ---------------- Toast ---------------- */

type Toast = { id: number; text: string; kind: 'ok' | 'err' | 'info' };
type ToastFn = (text: string, kind?: Toast['kind']) => void;

const ToastCtx = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);

  const push = useCallback<ToastFn>((text, kind = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s, { id, text, kind }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 4000);
  }, []);

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** เรียก async แล้วเด้ง toast ถ้าพัง — ใช้ครอบ handler ทุกที่ */
export function useAsync() {
  const toast = useToast();
  return useCallback(
    async (fn: () => Promise<unknown>, okText?: string) => {
      try {
        await fn();
        if (okText) toast(okText, 'ok');
        return true;
      } catch (e) {
        toast((e as Error).message, 'err');
        return false;
      }
    },
    [toast],
  );
}

/* ---------------- Modal ---------------- */

export function Modal({
  title, children, onClose, footer, wide,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal${wide ? ' wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span>{title}</span>
          <span className="spacer" />
          <button className="icon-btn" onClick={onClose} aria-label="ปิด">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function confirmDelete(what: string): boolean {
  return window.confirm(`ต้องการลบ "${what}" ใช่หรือไม่?\nการลบไม่สามารถย้อนกลับได้`);
}

/* ---------------- ฟิลด์ฟอร์ม ---------------- */

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

/* ---------------- กราฟ (SVG ล้วน ไม่พึ่งไลบรารีภายนอก) ---------------- */

export function BarChart({ data, color = '#c62828' }: { data: { name: string; value: number }[]; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <div className="empty">ยังไม่มีข้อมูล</div>;
  return (
    <div className="bar-chart">
      {data.map((d) => (
        <div className="bar-row" key={d.name}>
          <div className="name" title={d.name}>{d.name}</div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${(d.value / max) * 100}%`, background: color }} />
          </div>
          <div className="num">{d.value}</div>
        </div>
      ))}
    </div>
  );
}

export function Donut({ data, size = 170 }: { data: { name: string; value: number; color: string }[]; size?: number }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = size / 2 - 16;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="donut-wrap">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {total === 0 ? (
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e5e7eb" strokeWidth={26} />
          ) : (
            data.map((d) => {
              const len = (d.value / total) * c;
              const el = (
                <circle
                  key={d.name}
                  cx={size / 2} cy={size / 2} r={r}
                  fill="none" stroke={d.color} strokeWidth={26}
                  strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset}
                />
              );
              offset += len;
              return el;
            })
          )}
        </g>
      </svg>
      <div className="legend">
        {data.map((d) => (
          <div className="item" key={d.name}>
            <span className="dot" style={{ background: d.color }} />
            <span>{d.name} <b>{d.value}</b></span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- ป้ายสถานะ ---------------- */

export function Badge({ text, tone = 'gray', color }: { text: string; tone?: 'green' | 'amber' | 'red' | 'blue' | 'gray'; color?: string }) {
  if (color) {
    return <span className="badge" style={{ background: `${color}22`, color }}>{text}</span>;
  }
  return <span className={`badge ${tone}`}>{text}</span>;
}

/** ป้ายจำนวนวันคงเหลือของ MA/PM — สีตามความเร่งด่วน */
export function DaysBadge({ days }: { days: number | null | undefined }) {
  if (days == null) return <span className="muted">-</span>;
  if (days < 0) return <Badge text="หมดอายุ" tone="red" />;
  if (days <= 30) return <Badge text={`${days} วัน`} tone="amber" />;
  if (days <= 90) return <Badge text={`${days} วัน`} tone="blue" />;
  return <Badge text={`${days} วัน`} tone="green" />;
}
