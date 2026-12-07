import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * FloorPlan — vista de plano de piso (v2: pantalla completa + plano que llena el espacio).
 * Mismas props que la versión anterior — reemplazo directo, no hay que cambiar App.jsx.
 *
 * props:
 *   floorConfig      { BAR: [...], ROOM1: [...], ... }
 *   statuses         { 'ROOM1-12': 'occ' | 'av', ... }
 *   servers          { 'ROOM1-12': 'MR', ... }   iniciales ya unidas
 *   selectedKeys     Set<string>
 *   selectedColor    string
 *   onTableClick(zoneKey, table)
 *   onClearAll()
 *   toolbarExtra     ReactNode  (Assign / Unassign del padre — sigue visible en full screen)
 *   activeZone / onZoneChange
 *   onPrevDate / onNextDate / dateLabel
 *   liveConnected    bool
 *   zoneLabels       { BAR: 'Bar', ... }
 *   showChairs       bool (default true)
 *   showCapacity     bool (default true)
 *   tableSize        'small' | 'medium' | 'large' (default 'medium') — tamaño base, escala con el espacio
 */

const SIZES = {
  small: { sq: 38, rect: [70, 34] },
  medium: { sq: 46, rect: [84, 40] },
  large: { sq: 54, rect: [98, 46] },
};

const C = {
  cream: 'oklch(89% 0.022 190)',
  creamPanel: 'oklch(94% 0.016 190)',
  creamFloor: 'oklch(91% 0.022 190)',
  creamBtn: 'oklch(95.5% 0.014 190)',
  creamChip: 'oklch(91.5% 0.022 190)',
  line: 'oklch(83% 0.02 190)',
  navy: 'oklch(15% 0.045 295)',
  gold: 'linear-gradient(180deg, oklch(80% 0.14 190), oklch(72% 0.14 190))',
  ink: 'oklch(20% 0.01 90)',
};

const FONT = "'Jost', system-ui, sans-serif";
const SERIF = "'Fraunces', Georgia, serif";
const AR = 1.75;        // proporción de referencia para escalar mesas
const BASE_W = 900;     // ancho de referencia (escala 1)
const PAD = 28;         // margen interior del plano

function chairsFor(t, w, h, s) {
  const cap = t.cap;
  let top = 0, bottom = 0, left = 0, right = 0;
  if (t.shape === 'rect') {
    left = 1; right = 1;
    top = Math.ceil((cap - 2) / 2); bottom = Math.floor((cap - 2) / 2);
  } else if (t.shape === 'circle') {
    if (cap <= 1) return [];
    left = 1; right = 1;
    if (cap > 2) { top = Math.ceil((cap - 2) / 2); bottom = Math.floor((cap - 2) / 2); }
  } else if (cap <= 4) {
    ['top', 'bottom', 'left', 'right'].slice(0, cap).forEach((side) => {
      if (side === 'top') top = 1; if (side === 'bottom') bottom = 1;
      if (side === 'left') left = 1; if (side === 'right') right = 1;
    });
  } else {
    left = 1; right = cap >= 6 ? 1 : 0;
    const rest = cap - left - right;
    top = Math.ceil(rest / 2); bottom = Math.floor(rest / 2);
  }

  const thick = Math.max(6, Math.round(h * 0.16));
  const lenH = Math.min(Math.max(Math.round(w * 0.24), 9), 17 * s);
  const lenV = Math.min(Math.max(Math.round(h * 0.34), 9), 17 * s);
  const gap = 3 * s;
  const out = [];
  const push = (dx, dy, cw, ch) => out.push({ dx, dy, w: cw, h: ch });
  const place = (n, side) => {
    for (let i = 0; i < n; i++) {
      const f = (i + 1) / (n + 1);
      if (side === 'top' || side === 'bottom') {
        push(f * w - w / 2, (side === 'top' ? -1 : 1) * (h / 2 + gap + thick / 2), lenH, thick);
      } else {
        push((side === 'left' ? -1 : 1) * (w / 2 + gap + thick / 2), f * h - h / 2, thick, lenV);
      }
    }
  };
  place(top, 'top'); place(bottom, 'bottom'); place(left, 'left'); place(right, 'right');
  return out;
}

const toolBtn = (color) => ({
  height: 44, padding: '0 14px', border: `1px solid ${C.line}`, background: 'oklch(97% 0.01 190)',
  borderRadius: 10, color, fontFamily: FONT, fontSize: 10.5, fontWeight: 500,
  letterSpacing: 1.1, textTransform: 'uppercase', cursor: 'pointer', whiteSpace: 'nowrap',
  display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0,
});

const chip = {
  fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', color: 'oklch(32% 0.02 190)',
  background: C.creamChip, border: `1px solid ${C.line}`, borderRadius: 20,
  padding: '5px 12px', whiteSpace: 'nowrap',
};

const legendItem = {
  display: 'flex', alignItems: 'center', gap: 7, fontSize: 10.5, letterSpacing: 1.1,
  textTransform: 'uppercase', color: 'oklch(45% 0.02 190)', whiteSpace: 'nowrap',
};

const tabStyle = (active) => ({
  height: 42, padding: '0 14px', border: 'none', borderRadius: 9, fontFamily: FONT,
  fontSize: 11, letterSpacing: 1.1, textTransform: 'uppercase', cursor: 'pointer',
  whiteSpace: 'nowrap', transition: 'background .15s ease', display: 'flex', alignItems: 'center', gap: 8,
  fontWeight: active ? 600 : 500,
  background: active ? C.gold : 'transparent',
  color: active ? 'oklch(18% 0.02 190)' : 'oklch(45% 0.01 90)',
  boxShadow: active ? '0 3px 9px -4px oklch(72% 0.14 190)' : 'none',
  flexShrink: 0,
});

const countStyle = (active) => ({
  minWidth: 20, height: 18, padding: '0 6px', borderRadius: 9, fontSize: 10, fontWeight: 600, letterSpacing: 0,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: active ? 'oklch(18% 0.02 190 / .14)' : 'oklch(85% 0.02 190)',
  color: active ? 'oklch(18% 0.02 190)' : 'oklch(38% 0.02 190)',
});

const IconExpand = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" /></svg>
);
const IconCollapse = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4" /></svg>
);

export default function FloorPlan({
  floorConfig,
  statuses,
  servers = {},
  selectedKeys,
  selectedColor = 'oklch(65% 0.15 145)',
  onTableClick,
  onClearAll,
  toolbarExtra,
  activeZone,
  onZoneChange,
  onPrevDate,
  onNextDate,
  dateLabel = '',
  liveConnected = true,
  zoneLabels = { BAR: 'Bar', ROOM1: 'Room 1', ROOM2: 'Room 2', ROOM3: 'Room 3' },
  showChairs = true,
  showCapacity = true,
  tableSize = 'medium',
}) {
  const zoneKeys = Object.keys(floorConfig);
  const zone = activeZone && floorConfig[activeZone] ? activeZone : zoneKeys[0];
  const base = SIZES[tableSize] || SIZES.medium;
  const zoneTables = floorConfig[zone] || [];
  const selected = selectedKeys || new Set();

  const [fs, setFs] = useState(false);
  const [box, setBox] = useState({ w: 900, h: 520 });
  const floorRef = useRef(null);

  // Mide el área del plano; se vuelve a medir al cambiar de vista (normal ↔ pantalla completa)
  useEffect(() => {
    const el = floorRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (!window.ResizeObserver) { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure); }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fs]);

  // Esc para salir + bloquear scroll del body en full screen
  useEffect(() => {
    if (!fs) return;
    const onKey = (e) => { if (e.key === 'Escape') setFs(false); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [fs]);

  // Mantiene la pantalla encendida mientras esté en full screen
  useEffect(() => {
    if (!fs || !('wakeLock' in navigator)) return;
    let sentinel = null;
    let active = true;
    const request = async () => {
      try { sentinel = await navigator.wakeLock.request('screen'); } catch { /* sin permiso o batería baja */ }
    };
    request();
    const onVis = () => { if (document.visibilityState === 'visible' && active) request(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      if (sentinel) sentinel.release().catch(() => {});
    };
  }, [fs]);

  // Swipe izquierda/derecha para cambiar de cuarto en pantalla completa (los tabs siguen funcionando igual)
  const dragRef = useRef({ x: 0, y: 0, active: false, swiping: false });
  const suppressClickRef = useRef(false);
  const [enterDir, setEnterDir] = useState(0); // -1 | 0 | 1, para la transición de entrada del nuevo cuarto
  const prevZoneRef = useRef(zone);

  useEffect(() => {
    if (prevZoneRef.current !== zone) {
      const oldIdx = zoneKeys.indexOf(prevZoneRef.current);
      const newIdx = zoneKeys.indexOf(zone);
      prevZoneRef.current = zone;
      if (oldIdx !== -1 && newIdx !== -1 && oldIdx !== newIdx) setEnterDir(newIdx > oldIdx ? 1 : -1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone]);

  useEffect(() => {
    if (!enterDir) return;
    let raf2;
    const raf1 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => setEnterDir(0)); });
    return () => { cancelAnimationFrame(raf1); if (raf2) cancelAnimationFrame(raf2); };
  }, [enterDir]);

  const goToZone = (delta) => {
    const idx = zoneKeys.indexOf(zone);
    const next = idx + delta;
    if (next < 0 || next >= zoneKeys.length) return;
    onZoneChange?.(zoneKeys[next]);
  };

  const SWIPE_START = 12;
  const SWIPE_COMMIT = 70;
  const onFloorPointerDown = (e) => {
    if (!fs) return;
    dragRef.current = { x: e.clientX, y: e.clientY, active: true, swiping: false };
  };
  const onFloorPointerMove = (e) => {
    if (!fs || !dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    if (!dragRef.current.swiping && Math.abs(dx) > SWIPE_START && Math.abs(dx) > Math.abs(dy)) {
      dragRef.current.swiping = true;
    }
    if (dragRef.current.swiping) e.preventDefault();
  };
  const onFloorPointerUp = (e) => {
    if (!fs || !dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.x;
    const wasSwipe = dragRef.current.swiping;
    dragRef.current = { x: 0, y: 0, active: false, swiping: false };
    if (wasSwipe) {
      suppressClickRef.current = true;
      if (Math.abs(dx) > SWIPE_COMMIT) goToZone(dx < 0 ? 1 : -1);
    }
  };
  const onFloorPointerCancel = () => { dragRef.current = { x: 0, y: 0, active: false, swiping: false }; };
  const onFloorClickCapture = (e) => {
    if (suppressClickRef.current) { e.stopPropagation(); e.preventDefault(); suppressClickRef.current = false; }
  };

  const statusOf = (zk, t) => statuses?.[`${zk}-${t.id}`] ?? t.status ?? 'av';

  const cw = Math.round(Math.max(200, box.w - PAD * 2));
  const ch = Math.round(Math.max(140, box.h - PAD * 2));
  const s = Math.max(0.75, Math.min(cw / BASE_W, (ch * AR) / BASE_W, 1.5));
  const sizeOf = (t) => (t.shape === 'rect' ? [base.rect[0] * s, base.rect[1] * s] : [base.sq * s, base.sq * s]);

  const chairs = useMemo(() => {
    if (!showChairs) return [];
    return zoneTables.flatMap((t) => {
      const [w, h] = sizeOf(t);
      const x = PAD + (parseFloat(t.left) / 100) * cw;
      const y = PAD + (parseFloat(t.top) / 100) * ch;
      return chairsFor(t, w, h, s).map((c) => ({ x: x + c.dx, y: y + c.dy, w: c.w, h: c.h }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneTables, showChairs, cw, ch, s, tableSize]);

  const free = zoneTables.filter((t) => statusOf(zone, t) === 'av').length;
  const covers = zoneTables.reduce((n, t) => n + (statusOf(zone, t) === 'occ' ? t.cap : 0), 0);

  const panel = (
    <div style={{
      ...(fs
        ? { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100dvh', zIndex: 1000, borderRadius: 0, border: 'none' }
        : { position: 'relative', flex: 1, minWidth: 0, borderRadius: 16, border: `1px solid ${C.line}` }),
      display: 'flex', flexDirection: 'column', background: C.creamPanel,
      boxShadow: fs ? 'none' : '0 14px 34px -22px rgba(0,0,0,.4)', overflow: 'hidden',
    }}>
      {/* Toolbar: siempre visible, también en full screen */}
      <div style={{
        flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
        padding: fs ? 'max(12px, env(safe-area-inset-top)) 18px 12px' : '10px 14px',
        borderBottom: '1px solid oklch(85% 0.02 190)', background: C.creamBtn,
        borderRadius: fs ? 0 : '16px 16px 0 0', position: 'relative', zIndex: 20,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 3, background: C.creamChip, border: `1px solid ${C.line}`, borderRadius: 11, padding: 3, maxWidth: '100%', overflowX: 'auto' }}>
          {zoneKeys.map((k) => {
            const open = (floorConfig[k] || []).filter((t) => statusOf(k, t) === 'av').length;
            return (
              <button key={k} style={tabStyle(k === zone)} onClick={() => onZoneChange?.(k)}>
                <span>{zoneLabels[k] || k}</span>
                <span style={countStyle(k === zone)}>{open}</span>
              </button>
            );
          })}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button style={toolBtn('oklch(50% 0.14 28)')} onClick={onClearAll}>Clear all</button>
          {toolbarExtra}
          <div style={{ width: 1, height: 28, background: C.line, margin: '0 2px' }} />
          <button
            onClick={() => setFs((v) => !v)}
            title={fs ? 'Exit full screen' : 'Full screen'}
            style={{ ...toolBtn(fs ? '#fff' : 'oklch(30% 0.02 190)'), fontWeight: 600, background: fs ? C.navy : 'oklch(97% 0.01 190)' }}
          >
            {fs ? <IconCollapse /> : <IconExpand />}
            {fs ? 'Exit full screen' : 'Full screen'}
          </button>
        </div>
      </div>

      {/* Zona + leyenda + stats */}
      <div style={{ flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 18px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <span style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600 }}>{zoneLabels[zone] || zone}</span>
          {fs && (
            <span style={{ fontSize: 12, color: 'oklch(45% 0.02 190)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: liveConnected ? 'oklch(65% 0.15 145)' : 'oklch(62% 0.16 28)' }} />
              {dateLabel}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div style={legendItem}><span style={{ width: 9, height: 9, borderRadius: 3, background: 'oklch(58% 0.12 152)' }} />Available</div>
          <div style={legendItem}><span style={{ width: 9, height: 9, borderRadius: 3, background: 'oklch(56% 0.16 28)' }} />Occupied</div>
          <div style={legendItem}><span style={{ padding: '1px 5px', borderRadius: 4, background: 'oklch(55% 0.12 250)', color: '#fff', fontSize: 8.5, letterSpacing: 0.4 }}>ML</span>Server</div>
          <div style={{ width: 1, height: 16, background: 'oklch(82% 0.02 190)' }} />
          <span style={chip}><b style={{ fontWeight: 600 }}>{free}</b>/{zoneTables.length} open</span>
          <span style={chip}><b style={{ fontWeight: 600 }}>{covers}</b> covers</span>
        </div>
      </div>

      {/* Plano — llena todo el espacio disponible */}
      <div
        ref={floorRef}
        onPointerDown={onFloorPointerDown}
        onPointerMove={onFloorPointerMove}
        onPointerUp={onFloorPointerUp}
        onPointerCancel={onFloorPointerCancel}
        onClickCapture={onFloorClickCapture}
        style={{
          flex: 1, minHeight: 0, position: 'relative', margin: '0 14px 14px', borderRadius: 12,
          border: '1px solid oklch(84% 0.02 190)', background: C.creamFloor, overflow: 'hidden',
          backgroundImage: 'linear-gradient(oklch(45% 0.03 190 / .07) 1px, transparent 1px), linear-gradient(90deg, oklch(45% 0.03 190 / .07) 1px, transparent 1px)',
          backgroundSize: `${Math.round(34 * s)}px ${Math.round(34 * s)}px`,
          touchAction: fs ? 'pan-y' : 'auto',
        }}
      >
        <div style={{
          position: 'absolute', inset: 0,
          transform: enterDir ? `translateX(${enterDir * 28}px)` : 'translateX(0)',
          opacity: enterDir ? 0 : 1,
          transition: enterDir ? 'none' : 'transform 180ms ease, opacity 180ms ease',
        }}>
        {chairs.map((c, i) => (
          <span key={`c${i}`} style={{
            position: 'absolute', left: c.x, top: c.y, width: c.w, height: c.h, borderRadius: 3, zIndex: 3,
            transform: 'translate(-50%, -50%)',
            background: 'oklch(95% 0.02 148)', border: '1px solid oklch(66% 0.07 150)',
          }} />
        ))}

        {zoneTables.map((t) => {
          const key = `${zone}-${t.id}`;
          const occ = statusOf(zone, t) === 'occ';
          const initials = servers[key];
          const isSelected = selected.has(key);
          const [w, h] = sizeOf(t);
          return (
            <button
              key={key}
              onClick={() => onTableClick?.(zone, t)}
              style={{
                position: 'absolute',
                left: PAD + (parseFloat(t.left) / 100) * cw,
                top: PAD + (parseFloat(t.top) / 100) * ch,
                transform: 'translate(-50%, -50%)',
                width: w, height: h,
                borderRadius: t.shape === 'circle' ? '50%' : 8 * s,
                background: occ ? 'oklch(88% 0.075 28)' : 'oklch(92% 0.055 148)',
                border: occ ? '1.5px solid oklch(55% 0.16 28)' : '1.5px solid oklch(58% 0.10 152)',
                outline: isSelected ? `3px solid ${selectedColor}` : 'none',
                outlineOffset: 3,
                color: occ ? 'oklch(38% 0.14 28)' : 'oklch(32% 0.07 152)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                gap: 2, padding: 0, cursor: 'pointer', fontFamily: FONT, zIndex: 5,
                transition: 'transform .15s ease, filter .15s ease',
              }}
            >
              <span style={{ fontFamily: SERIF, fontSize: (t.shape === 'circle' && t.cap === 1 ? 13 : 15) * s, fontWeight: 600, lineHeight: 1 }}>{t.id}</span>
              {showCapacity && <span style={{ fontSize: 9.5 * s, fontWeight: 500, letterSpacing: 0.5, lineHeight: 1, opacity: 0.85 }}>{t.cap}p</span>}
              {initials && (
                <span style={{
                  position: 'absolute', bottom: -11, left: '50%', transform: 'translateX(-50%)',
                  background: 'oklch(55% 0.12 250)', color: '#fff', fontSize: Math.max(9, 9 * s), fontWeight: 600,
                  letterSpacing: 0.4, borderRadius: 4, padding: '2px 6px', lineHeight: 1.2,
                  whiteSpace: 'nowrap', boxShadow: '0 2px 5px rgba(0,0,0,.35)',
                }}>{initials}</span>
              )}
            </button>
          );
        })}
        </div>
      </div>
    </div>
  );

  if (fs) return createPortal(panel, document.body);

  return (
    <div style={{
      width: '100%', maxWidth: 1194, height: 834, margin: '0 auto', display: 'flex', flexDirection: 'column',
      background: C.cream, fontFamily: FONT, color: C.ink,
    }}>
      <header style={{
        flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 16, padding: '18px 26px', background: C.creamPanel, borderBottom: `1px solid ${C.line}`,
      }}>
        <h2 style={{ margin: 0, fontFamily: SERIF, fontSize: 25, fontWeight: 600, letterSpacing: -0.2 }}>Floor Plan</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2, border: `1px solid ${C.line}`, borderRadius: 10, padding: 3, background: C.creamBtn }}>
            <button onClick={onPrevDate} style={{ width: 44, height: 40, border: 'none', background: 'transparent', borderRadius: 7, color: 'oklch(38% 0.02 190)', fontSize: 18, cursor: 'pointer' }}>‹</button>
            <span style={{ minWidth: 120, textAlign: 'center', fontFamily: SERIF, fontSize: 14, fontWeight: 600 }}>{dateLabel}</span>
            <button onClick={onNextDate} style={{ width: 44, height: 40, border: 'none', background: 'transparent', borderRadius: 7, color: 'oklch(38% 0.02 190)', fontSize: 18, cursor: 'pointer' }}>›</button>
          </div>
          <div style={{ ...toolBtn('oklch(36% 0.02 190)'), height: 46, background: C.creamBtn, cursor: 'default' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: liveConnected ? 'oklch(65% 0.15 145)' : 'oklch(62% 0.16 28)', boxShadow: liveConnected ? '0 0 0 3px oklch(65% 0.15 145 / .18)' : '0 0 0 3px oklch(62% 0.16 28 / .18)' }} />
            {liveConnected ? 'Live' : 'Offline'}
          </div>
        </div>
      </header>

      <div style={{ flex: 1, minHeight: 0, display: 'flex', padding: '16px 22px 22px' }}>
        {panel}
      </div>
    </div>
  );
}
