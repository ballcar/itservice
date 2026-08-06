// ปุ่มสลับโหมด สว่าง / มืด / ตามระบบ — เก็บไว้ที่เครื่องของแต่ละคน (localStorage)
// ต่างจาก "สีธีม" ที่เก็บที่เซิร์ฟเวอร์ เพราะความสว่างเป็นความชอบส่วนตัวของแต่ละคน
import { useEffect, useRef, useState } from 'react';
import { getMode, setMode, type ColorMode } from '../lib/theme';

const OPTIONS: { key: ColorMode; icon: string; label: string }[] = [
  { key: 'light', icon: '☀️', label: 'สว่าง' },
  { key: 'dark', icon: '🌙', label: 'มืด' },
  { key: 'system', icon: '🖥️', label: 'ตามระบบ' },
];

export default function ModeToggle() {
  const [mode, setModeState] = useState<ColorMode>(getMode);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // คลิกนอกเมนูแล้วปิด
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  function pick(m: ColorMode) {
    setMode(m);
    setModeState(m);
    setOpen(false);
  }

  const current = OPTIONS.find((o) => o.key === mode) ?? OPTIONS[2];

  return (
    <div className="mode-wrap" ref={wrapRef}>
      <button
        className="icon-btn"
        onClick={() => setOpen((v) => !v)}
        title={`โหมดการแสดงผล: ${current.label}`}
        aria-label="เปลี่ยนโหมดสว่าง/มืด"
      >
        {current.icon}
      </button>
      {open && (
        <div className="mode-menu">
          {OPTIONS.map((o) => (
            <button key={o.key} className={o.key === mode ? 'on' : ''} onClick={() => pick(o.key)}>
              <span>{o.icon}</span>
              <span>{o.label}</span>
              {o.key === mode && <span style={{ marginLeft: 'auto' }}>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
