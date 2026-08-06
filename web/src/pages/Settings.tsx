import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ChannelMeta } from '../lib/types';
import { Field, useAsync, useToast } from '../components/ui';
import { DEFAULT_THEME, THEME_PRESETS, applyTheme, buildPalette, isValidHex, readableOn, rememberThemeColor } from '../lib/theme';

type ChannelState = {
  id: number | null;
  name: string;
  enabled: boolean;
  config: Record<string, unknown>;
  notifyLogin: boolean;
  /** ฟิลด์ลับไหนมีค่าเก็บไว้แล้วบ้าง (ใช้แสดงข้อความบอกผู้ใช้ว่าเว้นว่างได้) */
  hasSecret?: Record<string, boolean>;
};

type Setup = {
  general: Record<string, string>;
  channels: Record<string, ChannelState>;
  channelTypes: ChannelMeta[];
};

const ICON: Record<string, string> = {
  teams: '🟣',
  line: '🟢',
  telegram: '✈️',
  whatsapp: '🟩',
  discord: '💬',
  email: '📧',
};

// สลับเปิด/ปิด แบบสวิตช์ (แทน checkbox ธรรมดา)
function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      className={`toggle${on ? ' on' : ''}`}
      onClick={() => onChange(!on)}
      role="switch"
      aria-checked={on}
      aria-label={label ?? 'เปิด/ปิด'}
    >
      <span className="knob" />
    </button>
  );
}

const PALETTE = buildPalette();

export default function Settings() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [showPalette, setShowPalette] = useState(false);
  const call = useAsync();
  const toast = useToast();

  // ค่าลับที่เซิร์ฟเวอร์ซ่อนไว้ — ล้างออกให้ช่องว่าง จะได้ไม่เผลอพิมพ์ต่อท้ายจุดไข่ปลา
  const SECRET_MASK = '••••••••';

  const load = useCallback(() => {
    api
      .get<Setup>('/api/notify/setup')
      .then((s) => {
        for (const meta of s.channelTypes) {
          const c = s.channels[meta.type];
          if (!c) continue;
          for (const f of meta.fields) {
            if (f.type === 'password' && c.config[f.key] === SECRET_MASK) {
              c.config[f.key] = '';
              c.hasSecret = { ...c.hasSecret, [f.key]: true };
            }
          }
        }
        setSetup(s);
      })
      .catch((e) => toast(e.message, 'err'));
  }, [toast]);

  useEffect(load, [load]);

  if (!setup) return <div className="empty">กำลังโหลด...</div>;

  const setGeneral = (k: string, v: string) => setSetup((s) => (s ? { ...s, general: { ...s.general, [k]: v } } : s));

  // เลือกสีแล้วเห็นผลทันที (ยังไม่บันทึกจนกว่าจะกด "บันทึกทั้งหมด")
  const pickTheme = (color: string) => {
    setGeneral('themeColor', color);
    rememberThemeColor(color);
    applyTheme(color);
  };

  const themeColor = setup.general.themeColor || DEFAULT_THEME;

  const setChannel = (type: string, patch: Partial<ChannelState>) =>
    setSetup((s) => (s ? { ...s, channels: { ...s.channels, [type]: { ...s.channels[type], ...patch } } } : s));

  const setConfig = (type: string, key: string, v: unknown) =>
    setSetup((s) =>
      s ? { ...s, channels: { ...s.channels, [type]: { ...s.channels[type], config: { ...s.channels[type].config, [key]: v } } } } : s,
    );

  async function saveAll() {
    if (!setup) return;
    const body = {
      general: setup.general,
      channels: Object.fromEntries(
        Object.entries(setup.channels).map(([t, c]) => [t, { enabled: c.enabled, config: c.config, notifyLogin: c.notifyLogin }]),
      ),
    };
    if (await call(() => api.put('/api/notify/setup', body), 'บันทึกการตั้งค่าเรียบร้อย')) load();
  }

  async function testSend(type: string, label: string) {
    await call(() => api.post(`/api/notify/setup/test/${type}`), `ส่งข้อความทดสอบไป ${label} แล้ว — ลองเช็คที่ปลายทาง`);
  }

  function renderChannel(meta: ChannelMeta) {
    const t = meta.type;
    const c = setup!.channels[t];
    if (!c) return null;

    return (
      <div className="card" key={t}>
        <div className="card-head">
          <span>{ICON[t] ?? '📨'} {meta.label}</span>
          <span className="spacer" />
          <Toggle on={c.enabled} onChange={(v) => setChannel(t, { enabled: v })} label={`เปิด/ปิด ${meta.label}`} />
        </div>
        <div className="card-body">
          <div className={meta.fields.length > 3 ? 'field-row' : ''}>
            {meta.fields.map((f) => (
              <Field key={f.key} label={f.label} hint={f.hint}>
                {f.type === 'checkbox' ? (
                  <label className="check">
                    <input type="checkbox" checked={!!c.config[f.key]} onChange={(e) => setConfig(t, f.key, e.target.checked)} />
                    เปิดใช้งาน
                  </label>
                ) : (
                  <input
                    type={f.type === 'password' ? 'password' : f.type === 'number' ? 'number' : 'text'}
                    value={String(c.config[f.key] ?? '')}
                    placeholder={
                      f.type === 'password' && c.hasSecret?.[f.key]
                        ? '••••• (บันทึกไว้แล้ว — เว้นว่างถ้าไม่เปลี่ยน)'
                        : f.hint
                    }
                    onChange={(e) => setConfig(t, f.key, e.target.value)}
                  />
                )}
              </Field>
            ))}
          </div>

          <button className="btn sm" onClick={() => testSend(t, meta.label)} disabled={!c.id}>
            {/* ตัดเฉพาะวงเล็บท้ายชื่อออก ไม่ตัดที่ช่องว่าง (ไม่งั้น "Microsoft Teams" เหลือ "Microsoft") */}
            🧪 ทดสอบส่ง {meta.label.replace(/\s*\([^)]*\)\s*$/, '')}
          </button>

          {meta.note && <div className="hint" style={{ marginTop: 10 }}>{meta.note}</div>}

          <div className="switch-row">
            <span>🔐 แจ้งเตือนเมื่อมีคนเข้าสู่ระบบ</span>
            <span className="spacer" />
            <Toggle on={c.notifyLogin} onChange={(v) => setChannel(t, { notifyLogin: v })} label="แจ้งเตือนเมื่อมีคนเข้าสู่ระบบ" />
          </div>
        </div>
      </div>
    );
  }

  // จัด 2 คอลัมน์สลับฟันปลา: คอลัมน์ซ้ายมีการ์ด "ทั่วไป" อยู่บนสุดแล้ว จึงรับช่องทางลำดับคี่
  const types = setup.channelTypes;
  const left = types.filter((_, i) => i % 2 === 1);
  const right = types.filter((_, i) => i % 2 === 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ตั้งค่าระบบ &amp; การแจ้งเตือน</h1>
          <div className="sub">กำหนด LINE Messaging API / Telegram Bot / WhatsApp / Discord / Email (SMTP) และค่าทั่วไป</div>
        </div>
        <div className="spacer" />
        <button className="btn primary" onClick={saveAll}>💾 บันทึกทั้งหมด</button>
      </div>

      <div className="grid cols-2">
        <div className="stack">
          <div className="card">
            <div className="card-head">🏢 ทั่วไป</div>
            <div className="card-body">
              <Field label="ชื่อระบบ">
                <input type="text" value={setup.general.systemName ?? ''} onChange={(e) => setGeneral('systemName', e.target.value)} />
              </Field>
              <div className="field-row">
                <Field label="ชื่อองค์กร">
                  <input type="text" value={setup.general.orgName ?? ''} onChange={(e) => setGeneral('orgName', e.target.value)} />
                </Field>
                <Field label="เลขที่ฟอร์ม">
                  <input type="text" value={setup.general.formNo ?? ''} onChange={(e) => setGeneral('formNo', e.target.value)} placeholder="FM-ITD-23 Rev.01" />
                </Field>
              </div>
              <div className="field-row">
                <Field label="แจ้งเตือน MA ก่อน (วัน)" hint="ใส่ได้หลายจุด คั่นด้วยจุลภาค เช่น 90,60,30,7">
                  <input type="text" value={setup.general.maLeadDays ?? ''} onChange={(e) => setGeneral('maLeadDays', e.target.value)} />
                </Field>
                <Field label="เวลาส่งแจ้งเตือนรายวัน" hint="ระบบจะสแกน MA / PM / KPI ตามเวลานี้ทุกวัน">
                  <input type="time" value={setup.general.dailyNotifyTime ?? '08:30'} onChange={(e) => setGeneral('dailyNotifyTime', e.target.value)} />
                </Field>
              </div>
              <Field label="เส้นตายเช็คลิสต์ประจำวัน" hint="เลยเวลานี้แล้วยังไม่มีใครบันทึก ระบบจะแจ้งเตือน">
                <input type="time" value={setup.general.checklistDeadline ?? '17:00'} onChange={(e) => setGeneral('checklistDeadline', e.target.value)} />
              </Field>
            </div>
          </div>

          {/* ---------- ธีมสี ---------- */}
          <div className="card">
            <div className="card-head">🎨 ธีมสีของระบบ</div>
            <div className="card-body">
              <div className="muted" style={{ marginBottom: 12 }}>
                เลือกสีหลักสีเดียว ระบบคำนวณสีเมนู / ปุ่ม / ตัวอักษรให้เอง ·
                <b> เก็บที่เซิร์ฟเวอร์ — ตั้งครั้งเดียวทุกคนเห็นเหมือนกัน</b>
              </div>

              <Field label="สีสำเร็จรูป">
                <div className="theme-presets">
                  {THEME_PRESETS.map((p) => (
                    <button
                      key={p.color}
                      type="button"
                      className={`theme-chip${themeColor.toLowerCase() === p.color.toLowerCase() ? ' on' : ''}`}
                      style={{ background: p.color, color: readableOn(p.color) }}
                      onClick={() => pickTheme(p.color)}
                      title={p.color}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </Field>

              <div className="field-row">
                <Field label="สีที่ใช้อยู่">
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <input
                      type="color"
                      value={isValidHex(themeColor) ? themeColor : DEFAULT_THEME}
                      onChange={(e) => pickTheme(e.target.value)}
                      style={{ width: 56, height: 38, padding: 2, cursor: 'pointer' }}
                      title="เลือกสีเอง"
                    />
                    <input
                      type="text"
                      value={themeColor}
                      onChange={(e) => {
                        setGeneral('themeColor', e.target.value);
                        if (isValidHex(e.target.value)) { rememberThemeColor(e.target.value); applyTheme(e.target.value); }
                      }}
                      placeholder="#c62828"
                      style={{ fontFamily: 'Consolas, monospace' }}
                    />
                  </div>
                </Field>
                <Field label=" ">
                  <div className="row">
                    <button type="button" className="btn" onClick={() => setShowPalette((v) => !v)}>
                      {showPalette ? '▲ ซ่อนจานสี' : '▼ เลือกจากจานสี'}
                    </button>
                    <button type="button" className="btn" onClick={() => pickTheme(DEFAULT_THEME)}>↩ ค่าเริ่มต้น</button>
                  </div>
                </Field>
              </div>

              {showPalette && (
                <div className="palette">
                  <div className="palette-row">
                    {PALETTE.grays.map((c) => (
                      <button key={c} type="button" className="swatch" style={{ background: c }} title={c} onClick={() => pickTheme(c)} />
                    ))}
                  </div>
                  {PALETTE.rows.map((row, i) => (
                    <div className="palette-row" key={i}>
                      {row.map((c) => (
                        <button key={c} type="button" className="swatch" style={{ background: c }} title={c} onClick={() => pickTheme(c)} />
                      ))}
                    </div>
                  ))}
                </div>
              )}

              <div className="theme-preview">
                <div className="pv-side">เมนู</div>
                <div className="pv-body">
                  <button type="button" className="btn primary sm">ปุ่มหลัก</button>
                  <button type="button" className="btn danger sm">ปุ่มลบ</button>
                  <span className="badge green">ผ่าน</span>
                  <span className="badge amber">เตือน</span>
                  <span className="badge red">ผิดพลาด</span>
                </div>
              </div>
              <div className="hint">ตัวอย่างด้านบนเปลี่ยนตามสีที่เลือกทันที · กด "บันทึกทั้งหมด" เพื่อให้มีผลกับทุกคน</div>
            </div>
          </div>
          {left.map(renderChannel)}
        </div>

        <div className="stack">{right.map(renderChannel)}</div>
      </div>

      <div className="card mt">
        <div className="card-body">
          <b>ℹ️ ค่ารหัสผ่าน / Token</b>
          <div className="muted" style={{ marginTop: 6 }}>
            ค่าที่บันทึกไว้แล้วจะไม่ถูกส่งกลับมาแสดง (เห็นเป็นจุดไข่ปลา) — เว้นช่องว่างไว้เมื่อบันทึกจะใช้ค่าเดิมต่อ
            ถ้าต้องการเปลี่ยนค่อยพิมพ์ค่าใหม่ทับ
          </div>
          <div className="muted" style={{ marginTop: 6 }}>
            ต้องการเงื่อนไขละเอียดกว่านี้ (เตือนล่วงหน้ารายเหตุการณ์ · กรองความรุนแรง · ช่วงห้ามรบกวน · แก้ข้อความเอง)
            ไปที่เมนู <b>ตั้งค่าแจ้งเตือน</b>
          </div>
        </div>
      </div>

      <div className="row mt">
        <button className="btn primary" onClick={saveAll}>💾 บันทึกทั้งหมด</button>
      </div>
    </>
  );
}
