// CSS dos rótulos em HTML por cima do canvas e ícone do ponto de ônibus.

export const CSS = `
.cm-root { position: absolute; inset: 0; overflow: hidden; -webkit-user-select: none; user-select: none;
  -webkit-tap-highlight-color: transparent; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; }
.cm-root canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
.cm-labels { position: absolute; inset: 0; pointer-events: none; overflow: hidden; contain: strict; }
.cm-root { --blue: #0A4FA0; --pill: rgba(255,255,255,.94); --ink: #111; --ink2: #3A3A3C; --halo: #fff; }
.cm-root.dark { --blue: #7DB0F2; --pill: rgba(28,30,34,.94); --ink: #F2F2F7; --ink2: #D1D1D6; --halo: #0B0D10; }
.lbl { position: absolute; left: 0; top: 0; pointer-events: auto; white-space: nowrap; display: flex; flex-direction: column;
  align-items: center; color: var(--ink); will-change: transform; contain: layout style; }
.lbl .pill { display: flex; align-items: center; height: 22px; padding: 0 8px; border-radius: 11px; background: var(--pill);
  font-size: 11.5px; font-weight: 600; letter-spacing: -.1px; box-shadow: 0 1px 3px rgba(0,0,0,.18), 0 0 0 .5px rgba(0,0,0,.06); }
.lbl .stem { width: 1px; height: 8px; background: rgba(127,127,127,.45); }
.lbl.servico .pill { background: none; box-shadow: none; height: 18px; padding: 0 2px; font-size: 11px; color: var(--ink2);
  text-shadow: 0 0 3px var(--halo), 0 1px 2px var(--halo); }
.lbl.servico .stem { display: none; }
.lbl.sel .pill { background: var(--blue) !important; color: #fff !important; text-shadow: none !important; height: 22px; padding: 0 8px;
  border-radius: 11px; box-shadow: 0 1px 3px rgba(0,0,0,.18); }
.cm-root.dark .lbl.sel .pill { color: #0B0D10 !important; }
.stop { position: absolute; left: 0; top: 0; display: flex; align-items: center; gap: 5px; pointer-events: auto; white-space: nowrap;
  will-change: transform; contain: layout style; }
.stop .ic { width: 18px; height: 18px; border-radius: 6px; background: var(--pill); display: grid; place-items: center; flex: none;
  box-shadow: 0 1px 3px rgba(0,0,0,.2), 0 0 0 .5px rgba(0,0,0,.08); transition: width .2s, height .2s, background .2s; }
.stop svg { width: 12px; height: 12px; transition: width .2s, height .2s; }
.stop path { fill: var(--blue); }
.stop .cap { display: none; align-items: center; gap: 6px; height: 22px; padding: 0 8px; border-radius: 11px; background: var(--pill);
  font-size: 11.5px; font-weight: 600; color: var(--ink); box-shadow: 0 1px 3px rgba(0,0,0,.16), 0 0 0 .5px rgba(0,0,0,.06); }
.stop .cap b { color: var(--blue); font-weight: 700; font-variant-numeric: tabular-nums; }
.stop.sel .ic { background: var(--blue); } .stop.sel path { fill: #fff; }
.busfocus .stop .ic { width: 26px; height: 26px; border-radius: 8px; background: var(--blue); box-shadow: 0 2px 6px rgba(10,79,160,.45), 0 0 0 2px var(--pill); }
.busfocus .stop svg { width: 16px; height: 16px; } .busfocus .stop path { fill: #fff; }
.cm-root.dark.busfocus .stop path { fill: #0B0D10; }
.busfocus .stop .cap { display: flex; }
.busfocus .stop.nocap .cap { display: none; }
.busfocus .stop.sel .ic { box-shadow: 0 0 0 3px var(--pill), 0 0 0 5.5px var(--blue); }
.me { position: absolute; left: 0; top: 0; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 50%; background: #2F7CF6;
  border: 3px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.3); }
.me::after { content: ""; position: absolute; inset: -12px; border-radius: 50%; background: rgba(47,124,246,.18); animation: cm-pulse 2s infinite; }
@keyframes cm-pulse { 0% { transform: scale(.4); opacity: 1 } 100% { transform: scale(1.4); opacity: 0 } }
.cm-root.still .me::after { animation: none; opacity: 0; }
.cm-root.still, .cm-root.still * { transition: none !important; }
.door { position: absolute; left: 0; top: 0; height: 12px; margin: -6px 0 0 -4px; display: flex; align-items: center; gap: 4px;
  font-size: 10.5px; font-weight: 500; color: var(--ink2); white-space: nowrap; pointer-events: none; will-change: transform;
  text-shadow: 0 0 3px var(--halo), 0 1px 2px var(--halo); }
.door i { width: 8px; height: 8px; box-sizing: border-box; border-radius: 50%; background: var(--halo); border: 2px solid var(--blue); flex: none; }
.pin { position: absolute; left: 0; top: 0; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; background: #fff;
  border: 4px solid var(--blue); box-shadow: 0 1px 4px rgba(0,0,0,.3); }
.cm-hidden { display: none !important; }
`;

export const BUS_SVG =
  '<svg viewBox="0 0 12 12"><path d="M3 1h6a1.5 1.5 0 0 1 1.5 1.5V9a1 1 0 0 1-.5.87V11h-1.5v-.9h-5v.9H2V9.87A1 1 0 0 1 1.5 9V2.5A1.5 1.5 0 0 1 3 1zm-.1 2v2.6h6.2V3H2.9zm.6 4.2a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4zm5 0a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4z"/></svg>';

export function escapeHtml(s: string) {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
}
