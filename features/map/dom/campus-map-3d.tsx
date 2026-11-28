'use dom';

// Mapa 3D do campus como componente DOM do Expo: roda numa WebView com three.js, recebe o
// estado da tela nativa por props e devolve eventos por callbacks (funções viram chamadas
// assíncronas para o lado nativo). Toda a geometria e o roteamento ficam aqui dentro.
//
// Ponte enxuta: o Expo reenvia TODAS as props serializadas a cada mudança de qualquer uma, e do
// lado de cá cada envio chega como objetos novos. Por isso as props são só o estado pequeno
// (tema, filtro, seleção, insets, comandos — ordem entre eles preservada num envio só); os dados
// grandes (pontos, desenho das linhas) chegam por métodos do ref (`CampusMap3DHandle`), uma vez
// por mudança, sem viajar de novo a cada envio de props.

import { useDOMImperativeHandle, type DOMImperativeFactory, type DOMProps } from 'expo/dom';
import { useEffect, useRef, useState, type Ref } from 'react';

import { loadCampusMap } from '../data/loaders';
import type {
  CameraCommand,
  MapFilter,
  MapPlace,
  MapReadyInfo,
  MapStop,
  RouteResult,
  XY,
} from '../types';
import { CampusMapEngine } from './engine/campus-map-engine';

/** Métodos chamados pela tela nativa via ref (cada chamada viaja sozinha para a WebView). */
export interface CampusMap3DHandle {
  /** Pontos oficiais (Convex), em metros locais. */
  setStops: (stops: MapStop[]) => void;
  /** Corredores de todas as linhas (modo ônibus). */
  setCorridors: (lines: XY[][]) => void;
  /** Linhas em destaque do ponto selecionado. */
  setHighlight: (lines: XY[][]) => void;
  /** Rumo da câmera em rad (0 = norte), aplicado na hora (slider de girar). */
  setHeading: (azimuth: number) => void;
}

export interface CampusMap3DProps {
  /** Apenas aquece o processo WebKit e o cache do bundle/JSON, sem criar cena WebGL. */
  warmOnly?: boolean;
  unitKey: string;
  dark: boolean;
  /** "Reduzir movimento" do sistema. */
  reduceMotion: boolean;
  filter: MapFilter;
  selection: string | null;
  route: { from: string; to: string } | null;
  user: XY | null;
  insets: { top: number; bottom: number };
  command: CameraCommand | null;
  etaRequest: { origin: string; ids: string[]; nonce: number } | null;
  /** Sigla do centro onde o aluno tem mais aulas ("CTC"): vista inicial do mapa. */
  homeFocus: string | null;
  /** Aba do mapa em foco e app em primeiro plano: só aí conta o prazo do contexto WebGL. */
  active: boolean;
  onReady: (info: MapReadyInfo) => void;
  onSelect: (place: MapPlace | null) => void;
  onRoute: (route: RouteResult | null) => void;
  onEtas: (etas: Record<string, { lengthM: number; minutes: number }>) => void;
  onError: (message: string) => void;
  /** Falha de que o mapa se recuperou ou vai se recuperar (contexto WebGL, quadro que quebrou). */
  onIssue?: (kind: string, detail: string | null) => void;
  /** Rumo atual da câmera (rad) quando um voo ou gesto termina. */
  onHeading?: (azimuth: number) => void;
  /**
   * O ref já aceita chamadas (também depois de a WebView recarregar): a tela (re)envia os dados
   * grandes. Sem `setStops`, o mapa usa os pontos do OSM que vêm com ele.
   */
  onBridge: () => void;
  ref?: Ref<CampusMap3DHandle>;
  dom?: DOMProps;
}

export default function CampusMap3D(props: CampusMap3DProps) {
  const host = useRef<HTMLDivElement>(null);
  // o motor vira estado: quando fica pronto, os efeitos abaixo aplicam todas as props uma vez
  const [engine, setEngine] = useState<CampusMapEngine | null>(null);
  // callbacks mais recentes sem recriar o motor
  const cbs = useRef(props);
  cbs.current = props;
  const engineRef = useRef<CampusMapEngine | null>(null);
  const firstFrameRef = useRef<CampusMapEngine | null>(null);
  // dados que chegaram pelo ref antes de o motor existir: aplicados quando ele fica pronto
  const pending = useRef<{
    stops: MapStop[] | null;
    corridors: XY[][];
    highlight: XY[][];
  }>({ stops: null, corridors: [], highlight: [] });
  // pontos já aplicados ao motor atual (evita montar OSM e trocar logo depois)
  const appliedStops = useRef<{ en: CampusMapEngine | null; stops: MapStop[] | null }>({
    en: null,
    stops: null,
  });
  // último onReady enviado (motor + pontos): a lista de lugares (~25 KB) só volta à tela se mudou
  const announced = useRef<{ en: CampusMapEngine | null; stops: MapStop[] | null }>({
    en: null,
    stops: null,
  });
  const announce = (en: CampusMapEngine) => {
    if (firstFrameRef.current !== en) return;
    const a = announced.current;
    if (a.en === en && a.stops === pending.current.stops) return;
    announced.current = { en, stops: pending.current.stops };
    cbs.current.onReady({ places: en.places });
  };
  const announceRef = useRef(announce);
  announceRef.current = announce;
  // comandos e pedidos de tempo já atendidos (não repetir ao re-renderizar)
  const lastCommand = useRef(0);
  const lastEta = useRef(0);
  // contexto WebGL que não voltou: recria o motor em silêncio; só mostra erro se o recriado
  // também não desenhar
  const [generation, setGeneration] = useState(0);
  const recoveries = useRef(0);

  useDOMImperativeHandle(
    // o tipo do Expo só aceita argumentos JSONValue; os nossos são JSON puro também
    (props.ref ?? null) as Ref<DOMImperativeFactory> | null,
    () => {
      const handle: CampusMap3DHandle = {
        setStops: (stops) => {
          pending.current.stops = stops;
          const en = engineRef.current;
          if (!en) return;
          if (appliedStops.current.en === en && appliedStops.current.stops === stops) return;
          appliedStops.current = { en, stops };
          en.setStops(stops);
          announceRef.current(en);
        },
        setCorridors: (lines) => {
          pending.current.corridors = lines;
          engineRef.current?.setBusOverlay(lines, pending.current.highlight);
        },
        setHighlight: (lines) => {
          pending.current.highlight = lines;
          engineRef.current?.setBusOverlay(pending.current.corridors, lines);
        },
        setHeading: (az) => engineRef.current?.setHeading(az),
      };
      return handle as unknown as DOMImperativeFactory;
    },
    []
  );
  // depois do registro do ref (mesma ordem de mensagens): a tela já pode chamar os métodos
  useEffect(() => {
    if (!cbs.current.warmOnly) cbs.current.onBridge();
  }, []);

  useEffect(() => {
    document.documentElement.style.cssText =
      'margin:0;height:100%;overflow:hidden;background:transparent';
    document.body.style.cssText =
      'margin:0;height:100%;overflow:hidden;background:transparent;overscroll-behavior:none';
    // garante que a pinça nativa da WKWebView não dispute o zoom com o canvas WebGL
    let vp = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!vp) {
      vp = document.createElement('meta');
      vp.name = 'viewport';
      document.head.appendChild(vp);
    }
    vp.content = 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no';
    let cancelled = false;
    let created: CampusMapEngine | null = null;
    (async () => {
      try {
        const data = await loadCampusMap(props.unitKey);
        if (cancelled || props.warmOnly || !host.current) return;
        if (!data) throw new Error(`mapa "${props.unitKey}" não encontrado`);
        const initialStops = pending.current.stops;
        created = new CampusMapEngine(
          host.current,
          data,
          {
            onSelect: (p) => cbs.current.onSelect(p),
            onRoute: (r) => cbs.current.onRoute(r),
            onEtas: (x) => cbs.current.onEtas(x),
            onHeading: (az) => cbs.current.onHeading?.(az),
            onIssue: (kind, detail) => {
              if (!cancelled) cbs.current.onIssue?.(kind, detail ?? null);
            },
            // só o contexto WebGL: a queda da WebView inteira o wrapper do Expo já recarrega
            onContextLost: () => {
              if (cancelled) return;
              if (recoveries.current >= 1) {
                cbs.current.onError('webgl-context-lost');
                return;
              }
              recoveries.current += 1;
              setGeneration((g) => g + 1);
            },
            onFirstFrame: () => {
              if (cancelled || !created) return;
              recoveries.current = 0;
              firstFrameRef.current = created;
              announceRef.current(created);
            },
          },
          {
            dark: cbs.current.dark,
            reduceMotion: cbs.current.reduceMotion,
            homeFocus: cbs.current.homeFocus,
            insets: cbs.current.insets,
            stops: initialStops,
          }
        );
        appliedStops.current = { en: created, stops: initialStops };
        engineRef.current = created;
        setEngine(created);
      } catch (err) {
        if (!props.warmOnly) {
          cbs.current.onError(err instanceof Error ? err.message : String(err));
        }
      }
    })();
    return () => {
      cancelled = true;
      created?.dispose();
      engineRef.current = null;
      firstFrameRef.current = null;
      setEngine(null);
    };
    // o motor só é recriado quando troca a unidade do campus (ou o contexto WebGL não voltou)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.unitKey, props.warmOnly, generation]);

  // dependências primitivas: cada envio do Expo chega com objetos novos, mesmo sem mudança
  const e = engine;
  const [ux, uy] = props.user ?? [null, null];
  const routeFrom = props.route?.from ?? null;
  const routeTo = props.route?.to ?? null;
  useEffect(() => e?.setHomeFocus(props.homeFocus), [e, props.homeFocus]);
  useEffect(() => e?.setActive(props.active), [e, props.active]);
  useEffect(() => e?.setDark(props.dark), [e, props.dark]);
  useEffect(() => e?.setReduceMotion(props.reduceMotion), [e, props.reduceMotion]);
  useEffect(
    () => e?.setInsets(props.insets.top, props.insets.bottom),
    [e, props.insets.top, props.insets.bottom]
  );
  // motor novo: aplica o que já chegou pelo ref antes de montar
  useEffect(() => {
    if (!e) return;
    const p = pending.current;
    if (p.stops && (appliedStops.current.en !== e || appliedStops.current.stops !== p.stops)) {
      appliedStops.current = { en: e, stops: p.stops };
      e.setStops(p.stops);
    }
    if (p.corridors.length || p.highlight.length) e.setBusOverlay(p.corridors, p.highlight);
    announce(e);
  }, [e]);
  useEffect(() => e?.setUser(ux != null && uy != null ? [ux, uy] : null), [e, ux, uy]);
  useEffect(() => e?.setFilter(props.filter), [e, props.filter]);
  useEffect(
    () => e?.setRoute(routeFrom && routeTo ? { from: routeFrom, to: routeTo } : null),
    [e, routeFrom, routeTo]
  );
  useEffect(() => e?.setSelection(props.selection), [e, props.selection]);
  useEffect(() => {
    if (e && props.command && props.command.nonce !== lastCommand.current) {
      lastCommand.current = props.command.nonce;
      e.command(props.command);
    }
  }, [e, props.command]);
  useEffect(() => {
    if (e && props.etaRequest && props.etaRequest.nonce !== lastEta.current) {
      lastEta.current = props.etaRequest.nonce;
      e.computeEtas(props.etaRequest.origin, props.etaRequest.ids);
    }
  }, [e, props.etaRequest]);

  return (
    <div
      ref={host}
      style={{ position: 'fixed', inset: 0, overflow: 'hidden', touchAction: 'none' }}
    />
  );
}
