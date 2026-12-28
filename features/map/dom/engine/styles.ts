// CSS dos rótulos em HTML por cima do canvas e ícones do ponto de ônibus e dos pontos de interesse.

import type { PoiType } from '../../types';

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
.poi { position: absolute; left: 0; top: 0; display: flex; align-items: center; gap: 4px; pointer-events: auto; white-space: nowrap;
  will-change: transform; contain: layout style; }
.poi .ic { width: 18px; height: 18px; border-radius: 50%; background: var(--pill); display: grid; place-items: center; flex: none;
  box-shadow: 0 1px 3px rgba(0,0,0,.2), 0 0 0 .5px rgba(0,0,0,.08); }
.poi svg { width: 11px; height: 11px; }
.poi path { fill: var(--blue); }
.poi .cap { font-size: 11px; font-weight: 600; color: var(--ink2); text-shadow: 0 0 3px var(--halo), 0 1px 2px var(--halo); }
.poi.nocap .cap { display: none; }
.poi.sel .ic { background: var(--blue); box-shadow: 0 0 0 2px var(--pill); } .poi.sel path { fill: #fff; }
.cm-root.dark .poi.sel path { fill: #0B0D10; }
.poi.sel .cap { color: var(--ink); }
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

/** Ícones 12×12 dos pontos de interesse, por tipo. */
const FOOD =
  '<svg viewBox="0 0 12 12"><path d="M2.6 1h.9v3.2h.6V1h.9v3.2h.6V1h.9v3.6c0 .8-.6 1.4-1.3 1.5V11H4V6.1c-.8-.1-1.4-.7-1.4-1.5zM8.4 1C9.6 1 10.4 2.4 10.4 4.2c0 1.2-.5 2.1-1.1 2.4V11H8V1.1z"/></svg>';
const CUP =
  '<svg viewBox="0 0 12 12"><path d="M1.5 3.5h7v1h.6a1.9 1.9 0 0 1 0 3.8h-.8A3.5 3.5 0 0 1 5 10.5 3.5 3.5 0 0 1 1.5 7zm7 2v1.8h.6a.9.9 0 0 0 0-1.8zM1 11h8v.8H1z"/></svg>';
const TRUCK =
  '<svg viewBox="0 0 12 12"><path d="M.5 2.5h7v2h2.2L11.5 7v2.5h-1a1.5 1.5 0 0 1-3 0h-3a1.5 1.5 0 0 1-3 0h-1zm7.8 3v1.6h2l-1-1.6zM3 9a.6.6 0 1 0 0 1.2A.6.6 0 0 0 3 9zm6 0a.6.6 0 1 0 0 1.2A.6.6 0 0 0 9 9z"/></svg>';
const BANK =
  '<svg viewBox="0 0 12 12"><path d="M6 .8 11.2 3.5v1H.8v-1zM1.8 5.3h1.5v4H1.8zm3.45 0h1.5v4h-1.5zm3.45 0h1.5v4H8.7zM.8 10h10.4v1.2H.8z"/></svg>';
const BAG =
  '<svg viewBox="0 0 12 12"><path d="M4 3.2V3a2 2 0 0 1 4 0v.2h2l.6 8H1.4l.6-8zm1 0h2V3a1 1 0 0 0-2 0zM4 4.2v1.2h1V4.2zm3 0v1.2h1V4.2z"/></svg>';

const STORE =
  '<svg viewBox="0 0 12 12"><path d="M1.6 1.2h8.8l1 3.1a1.6 1.6 0 0 1-1 1.5v5H1.6v-5a1.6 1.6 0 0 1-1-1.5zm1 4.7v4h2.3V7.4h2.2v2.5h2.3v-4a1.7 1.7 0 0 1-1.7-.6 1.7 1.7 0 0 1-1.7.7 1.7 1.7 0 0 1-1.7-.7 1.7 1.7 0 0 1-1.7.6z"/></svg>';
const TREE =
  '<svg viewBox="0 0 12 12"><path d="M6 .6a3.3 3.3 0 0 1 3.2 2.6A2.9 2.9 0 0 1 8.4 8.9H6.6V11h-1.2V8.9H3.6a2.9 2.9 0 0 1-.8-5.7A3.3 3.3 0 0 1 6 .6z"/></svg>';
const BALL =
  '<svg viewBox="0 0 12 12"><path d="M6 .8a5.2 5.2 0 1 1 0 10.4A5.2 5.2 0 0 1 6 .8zm0 2.6L3.9 4.9l.8 2.5h2.6l.8-2.5zm-1-1.3a4 4 0 0 0-2.5 1.7l.4 1.3L5 3.6zm2 0v1.5l2.1 1.5.4-1.3A4 4 0 0 0 7 2.1zM2 6.3a4 4 0 0 0 .9 2.4h1.3l-.8-2.4zm8 0-1.4-.2-.8 2.4h1.3a4 4 0 0 0 .9-2.2zM4.8 8.6l-.6 1.6a4 4 0 0 0 3.6 0l-.6-1.6z"/></svg>';

export const POI_SVG: Record<PoiType, string> = {
  lanchonete: FOOD,
  restaurante: FOOD,
  cafe: CUP,
  foodtruck: TRUCK,
  banco: BANK,
  loja: BAG,
  shopping: STORE,
  praca: TREE,
  esporte: BALL,
};

export function escapeHtml(s: string) {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
}
