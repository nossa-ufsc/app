import { useActionSheet } from '@/ui/action-sheet';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppState,
  ActivityIndicator,
  Animated,
  Keyboard,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatDuration } from '@/features/home/hooks/use-home-today';
import { Campus } from '@/types';
import { useSemesterPlan } from '@/features/calendar/hooks/use-semester-plan';
import { EmptyState } from '@/ui/empty-state';
import { ErrorState } from '@/ui/error-state';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useReduceMotion } from '@/utils/reduce-motion';

import { CAMPUS_MAP_UNITS } from '../data/units';
import CampusMap3D, { type CampusMap3DHandle } from '../dom/campus-map-3d';
import { useBusNetwork } from '../hooks/use-bus-network';
import { useMapPrewarmStore } from '../hooks/use-map-prewarm';
import { useMinuteClock } from '../hooks/use-minute-clock';
import { useUserLocation } from '../hooks/use-user-location';
import type { CameraCommand, CampusMapUnit, MapFilter, MapPlace, RouteResult, XY } from '../types';
import { linePolylines, linesByStop, nextArrivals, pontoIdOf, stopsForMap } from '../utils/bus';
import { makeProjection } from '../utils/geo';
import { nextClassToday, placeForClass } from '../utils/next-class';
import {
  BusHomeCard,
  HomeCard,
  InfoNote,
  PeekCard,
  PlaceCard,
  RouteCard,
  StopCard,
  placeTitle,
} from '../components/map-cards';
import {
  FilterChips,
  MapControls,
  SearchField,
  type SearchFieldRef,
} from '../components/map-top-bar';
import { SearchResults, searchPlaces } from '../components/search-results';

const CAMPUS_NAMES: Record<Campus, string> = {
  [Campus.FLORIANOPOLIS]: 'Florianópolis',
  [Campus.JOINVILLE]: 'Joinville',
  [Campus.ARARANGUA]: 'Araranguá',
  [Campus.BLUMENAU]: 'Blumenau',
  [Campus.CURITIBANOS]: 'Curitibanos',
};

// O mapa só re-renderiza quando alguma prop muda de verdade: cada render dele reenvia TODAS as
// props serializadas para a WebView. Por isso as props são pequenas e estáveis (useMemo/useCallback
// e primitivos) e os dados grandes vão pelo ref, ver `CampusMap3DHandle`.
const Map3D = memo(CampusMap3D);

type Mode =
  | { kind: 'home' }
  | { kind: 'place'; place: MapPlace }
  | { kind: 'route'; from: MapPlace | null; to: MapPlace | null };

type Eta = { lengthM: number; minutes: number };
// vazio estável: [] novo a cada render pareceria mudança e reenviaria o desenho das linhas
const NONE: XY[][] = [];
type CameraCommandInput = CameraCommand extends infer C
  ? C extends CameraCommand
    ? Omit<C, 'nonce'>
    : never
  : never;

const MAP_LOAD_TIMEOUT_MS = 30_000;

export const MapHome = () => {
  const { t } = useTranslation();
  const markOpened = useMapPrewarmStore((s) => s.markOpened);
  useFocusEffect(
    useCallback(() => {
      markOpened();
    }, [markOpened])
  );
  const campus = useEnvironmentStore((s) => s.campus) ?? Campus.FLORIANOPOLIS;
  const units = useMemo(() => CAMPUS_MAP_UNITS.filter((u) => u.campus === campus), [campus]);
  const [unitKey, setUnitKey] = useState<string | null>(null);
  // "Tentar de novo" remonta o mapa (WebView nova) depois de um erro ou demora.
  const [attempt, setAttempt] = useState(0);
  const unit = units.find((u) => u.key === unitKey) ?? units[0];
  if (!unit) {
    return (
      <EmptyState
        title={t('map.unavailable.title')}
        subtitle={t('map.unavailable.body', { campus: CAMPUS_NAMES[campus] })}
      />
    );
  }
  return (
    <CampusMapScreen
      key={`${unit.key}-${attempt}`}
      campus={campus}
      unit={unit}
      units={units}
      onUnit={setUnitKey}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
};

const CampusMapScreen = ({
  campus,
  unit,
  units,
  onUnit,
  onRetry,
}: {
  campus: Campus;
  unit: CampusMapUnit;
  units: CampusMapUnit[];
  onUnit: (key: string) => void;
  onRetry: () => void;
}) => {
  const { t } = useTranslation();
  const { colors, colorScheme } = useColorScheme();
  const { show: showActionSheet } = useActionSheet();
  const subjects = useEnvironmentStore((s) => s.subjects);
  const now = useMinuteClock();
  const network = useBusNetwork(campus);
  const { location, denied } = useUserLocation();
  const projection = useMemo(() => makeProjection(unit.bbox), [unit.bbox]);

  // ---------------------------------------------------------------- estado
  const [places, setPlaces] = useState<MapPlace[]>([]);
  const [ready, setReady] = useState(false);
  const [focused, setFocused] = useState(false);
  const [loaderGone, setLoaderGone] = useState(false);
  const mapOpacity = useRef(new Animated.Value(0)).current;
  const loaderOpacity = useRef(new Animated.Value(0)).current;
  const [error, setError] = useState<string | null>(null);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );
  const [filter, setFilter] = useState<MapFilter>('all');
  const [flat, setFlat] = useState(false);
  // rumo da câmera (rad, 0 = norte): o motor avisa depois de cada voo
  const [heading, setHeading] = useState(0);
  const [command, setCommand] = useState<CameraCommand | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'home' });
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [activeLine, setActiveLine] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [etas, setEtas] = useState<Record<string, Eta>>({});
  const [layout, setLayout] = useState({ rootH: 0, topBottom: 120, cardTop: 0 });
  const searchRef = useRef<SearchFieldRef>(null);
  const mapRef = useRef<CampusMap3DHandle>(null);
  const reduceMotion = useReduceMotion();
  // muda quando o mapa (re)registra o ref (montou ou a WebView recarregou): reenvia os dados grandes
  const [bridge, setBridge] = useState(0);
  const nonce = useRef(0);
  const cmd = (c: CameraCommandInput) =>
    setCommand({ ...c, nonce: ++nonce.current } as CameraCommand);

  // ---------------------------------------------------------------- localização
  // arredondado a 2 m e memoizado pelos números: GPS que mexe menos que isso não reenvia nada ao mapa
  const [ux, uy] = useMemo(() => {
    if (!location) return [null, null];
    const [x, y] = projection.toLocal(location.lat, location.lon);
    return [Math.round(x / 2) * 2, Math.round(y / 2) * 2];
  }, [location, projection]);
  const userXY = useMemo<XY | null>(() => (ux != null && uy != null ? [ux, uy] : null), [ux, uy]);
  const onCampus =
    !!userXY &&
    Math.abs(userXY[0]) < projection.half[0] + 150 &&
    Math.abs(userXY[1]) < projection.half[1] + 150;
  const me = useMemo<MapPlace | null>(
    () => (onCampus && userXY ? { id: 'me', kind: 'me', name: t('map.kind.me'), p: userXY } : null),
    [onCampus, userXY, t]
  );

  // ---------------------------------------------------------------- ônibus
  const stops = useMemo(
    () => (network ? stopsForMap(network, unit.bbox) : null),
    [network, unit.bbox]
  );
  const stopLines = useMemo(
    () => (network ? linesByStop(network) : new Map<string, string[]>()),
    [network]
  );
  const lineNames = useMemo(
    () => Object.fromEntries((network?.linhas ?? []).map((l) => [l.codigo, l.nome])),
    [network]
  );
  const corridors = useMemo(
    () => (filter === 'stop' && network ? linePolylines(network, unit.bbox) : NONE),
    [filter, network, unit.bbox]
  );
  const selectedStop = mode.kind === 'place' && mode.place.kind === 'stop' ? mode.place : null;
  // pelo id: o mesmo ponto re-selecionado (objeto novo) não redesenha nem reenvia as linhas
  const selectedStopId = selectedStop?.id ?? null;
  const highlight = useMemo(() => {
    if (!selectedStopId || !network) return NONE;
    const codes = activeLine ? [activeLine] : (stopLines.get(pontoIdOf(selectedStopId)) ?? []);
    return codes.length ? linePolylines(network, unit.bbox, codes) : NONE;
  }, [selectedStopId, network, activeLine, stopLines, unit.bbox]);

  // dados grandes pelo ref: cada um viaja só quando muda (não a cada envio de props)
  useEffect(() => {
    if (bridge && stops) mapRef.current?.setStops?.(stops);
  }, [bridge, stops]);
  useEffect(() => {
    if (bridge) mapRef.current?.setCorridors?.(corridors);
  }, [bridge, corridors]);
  useEffect(() => {
    if (bridge) mapRef.current?.setHighlight?.(highlight);
  }, [bridge, highlight]);

  // ---------------------------------------------------------------- próxima aula
  const semesterPlan = useSemesterPlan();
  const next = useMemo(
    () => nextClassToday(subjects, now, semesterPlan),
    [subjects, now, semesterPlan]
  );
  const nextTarget = useMemo(
    () => (next ? placeForClass(places, next.slot.time.center, next.slot.time.room) : null),
    [next, places]
  );

  // centro onde o aluno tem mais aulas (ex.: engenharia → CTC): vista inicial do mapa
  const homeFocus = useMemo(() => {
    const count = new Map<string, number>();
    for (const s of subjects ?? []) {
      if (s.ignored) continue;
      for (const sc of s.schedule ?? []) {
        const c = (sc.center || '').trim().toUpperCase();
        if (c) count.set(c, (count.get(c) ?? 0) + (sc.classCount ?? 1));
      }
    }
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }, [subjects]);

  // ---------------------------------------------------------------- tempos a pé (calculados no mapa)
  const stopPlaces = useMemo(() => places.filter((p) => p.kind === 'stop'), [places]);
  const etaIds = useMemo(() => {
    const ids = new Set<string>();
    if (mode.kind === 'place') ids.add(mode.place.id);
    if (nextTarget) ids.add(nextTarget.id);
    if (filter === 'stop') stopPlaces.forEach((s) => ids.add(s.id));
    return [...ids].sort();
  }, [mode, nextTarget, filter, stopPlaces]);
  const etaKey = `${me ? `${Math.round(me.p[0] / 10)},${Math.round(me.p[1] / 10)}` : '-'}|${etaIds.join(',')}`;
  const etaRequest = useMemo(
    () =>
      me && etaIds.length && ready ? { origin: 'me', ids: etaIds, nonce: ++nonce.current } : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [etaKey, ready]
  );

  // ---------------------------------------------------------------- props do mapa
  const routeReq = useMemo(
    () =>
      mode.kind === 'route' && mode.from && mode.to ? { from: mode.from.id, to: mode.to.id } : null,
    [mode]
  );
  useEffect(() => {
    if (!routeReq) setRoute(null);
  }, [routeReq]);
  const selection = mode.kind === 'place' ? mode.place.id : null;
  // card recolhido: rota nova abre recolhida (percurso visível no mapa); o resto abre completo
  const cardKey = `${mode.kind}|${selection ?? ''}|${routeReq ? `${routeReq.from}>${routeReq.to}` : ''}|${filter}`;
  useEffect(() => {
    setCollapsed(mode.kind === 'route' && !!routeReq);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardKey]);
  const insets = useMemo(
    () => ({
      top: layout.topBottom + 6,
      bottom: layout.rootH && layout.cardTop ? layout.rootH - layout.cardTop : 240,
    }),
    [layout]
  );

  // card mudou de altura com rota aberta (recolheu/expandiu): reenquadra o percurso no espaço livre
  const hasRoute = !!route;
  useEffect(() => {
    if (hasRoute) cmd({ type: 'refit' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insets.bottom, hasRoute]);

  // ---------------------------------------------------------------- ações
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setQuery('');
    Keyboard.dismiss();
  }, []);

  const pick = useCallback(
    (place: MapPlace | null) => {
      closeSearch();
      if (picking) {
        if (!place) return;
        setMode((m) =>
          m.kind === 'route'
            ? { ...m, [picking]: place }
            : { kind: 'route', from: null, to: null, [picking]: place }
        );
        setPicking(null);
        return;
      }
      setActiveLine(null);
      if (!place) {
        setMode((m) => (m.kind === 'place' ? { kind: 'home' } : m));
        return;
      }
      Haptics.selectionAsync();
      setMode({ kind: 'place', place });
    },
    [picking, closeSearch]
  );

  const startRoute = useCallback(
    (to: MapPlace | null, from: MapPlace | null = me) => {
      setMode({ kind: 'route', from, to });
      const missing = !from ? 'from' : !to ? 'to' : null;
      setPicking(missing);
      if (missing) {
        setSearchOpen(true);
        setTimeout(() => searchRef.current?.focus(), 50);
      }
    },
    [me]
  );

  const goHome = useCallback(() => {
    closeSearch();
    setPicking(null);
    setActiveLine(null);
    setMode({ kind: 'home' });
    cmd({ type: 'back' });
  }, [closeSearch]);

  const chooseUnit = () => {
    showActionSheet({
      title: t('map.units'),
      actions: units.map((u) => ({
        label: u.shortName,
        selected: u.key === unit.key,
        onPress: () => onUnit(u.key),
      })),
    });
  };

  // Aberto de fora (ex.: detalhes da matéria) com `?center=CTC&room=INE 101`: seleciona o prédio.
  // `k` muda a cada abertura, para o mesmo destino funcionar de novo.
  const focus = useLocalSearchParams<{ center?: string; room?: string; k?: string }>();
  const handledFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !focus.center || handledFocus.current === focus.k) return;
    handledFocus.current = focus.k ?? focus.center;
    const place = placeForClass(places, focus.center, focus.room);
    if (place) pick(place);
  }, [ready, places, focus.center, focus.room, focus.k, pick]);

  // entrada suave: atrasa o spinner 150 ms após o foco (evita piscar quando abre rápido) e faz fade-in no 3D
  useEffect(() => {
    if (ready) {
      Animated.parallel([
        Animated.timing(mapOpacity, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.timing(loaderOpacity, {
          toValue: 0,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) setLoaderGone(true);
      });
      return;
    }
    if (!focused) return;
    const timer = setTimeout(() => {
      Animated.timing(loaderOpacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }).start();
    }, 150);
    return () => clearTimeout(timer);
  }, [ready, focused, mapOpacity, loaderOpacity]);

  // callbacks estáveis para o componente DOM
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const onReady = useCallback((info: { places: MapPlace[] }) => {
    setPlaces(info.places);
    setReady(true);
  }, []);
  const onSelect = useCallback((p: MapPlace | null) => pickRef.current(p), []);
  const onRoute = useCallback((r: RouteResult | null) => setRoute(r), []);
  const onEtas = useCallback((e: Record<string, Eta>) => setEtas(e), []);
  const onError = useCallback((m: string) => {
    console.warn('[map] engine error:', m);
    setError(m);
  }, []);
  // Se a WebView nunca disser "pronto" nem "erro" depois de a aba ficar visível, evita spinner eterno.
  // Só conta tempo com o app em primeiro plano: diálogo do sistema (permissão de
  // localização) pausa o app e antes estourava o prazo com o mapa quase pronto.
  useEffect(() => {
    if (!focused || ready || error) return;
    let elapsed = 0;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      elapsed += 1000;
      if (elapsed >= MAP_LOAD_TIMEOUT_MS) setError('timeout');
    }, 1000);
    return () => clearInterval(timer);
  }, [focused, ready, error]);
  const onBridge = useCallback(() => setBridge((n) => n + 1), []);
  const onHeading = useCallback((az: number) => setHeading(az), []);
  const domProps = useMemo(
    () => ({
      style: { flex: 1, backgroundColor: 'transparent' },
      // react-native-webview em vez do @expo/dom-webview: o do Expo injeta props com uma chamada
      // assíncrona que rejeita sem tratamento quando a view nativa some (troca de aba/remontagem),
      // e o aviso vermelho "Unable to find the 'DomWebView' view" fica preso na tela
      useExpoDOMWebView: false,
      scrollEnabled: false,
      bounces: false,
      overScrollMode: 'never' as const,
      showsVerticalScrollIndicator: false,
      showsHorizontalScrollIndicator: false,
      contentInsetAdjustmentBehavior: 'never' as const,
    }),
    []
  );

  // arrastar a alça: para cima abre o card, para baixo recolhe (o mapa fica livre)
  const handleDrag = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .activeOffsetY([-12, 12])
        .onEnd((e) => {
          if (Math.abs(e.translationY) < 20 && Math.abs(e.velocityY) < 300) return;
          const up = e.translationY < 0;
          setCollapsed((c) => {
            if (c === !up) return c;
            Haptics.selectionAsync();
            return !up;
          });
        }),
    []
  );

  const handleTap = useMemo(
    () =>
      Gesture.Tap()
        .runOnJS(true)
        .onEnd(() => {
          Haptics.selectionAsync();
          setCollapsed((c) => !c);
        }),
    []
  );

  // ---------------------------------------------------------------- card
  // lista do modo ônibus memoizada: digitar na busca ou mexer na alça não refaz a consulta de
  // horários de todos os pontos
  const showBusList = filter === 'stop' && mode.kind === 'home' && stopPlaces.length > 0;
  const busList = useMemo(() => {
    if (!showBusList) return null;
    const seen = new Set<string>();
    const list = stopPlaces
      .map((place) => {
        const pid = pontoIdOf(place.id);
        return {
          place,
          lines: stopLines.get(pid) ?? [],
          eta: etas[place.id],
          next: network ? (nextArrivals(network, pid, now, 1)[0] ?? null) : null,
        };
      })
      .filter((x) => x.lines.length || !network)
      .sort((a, b) =>
        a.eta && b.eta ? a.eta.lengthM - b.eta.lengthM : b.lines.length - a.lines.length
      )
      .filter((x) => !seen.has(x.place.name) && !!seen.add(x.place.name))
      .slice(0, 5);
    const soonest = list.filter((x) => x.next).sort((a, b) => a.next!.at - b.next!.at)[0];
    return { list, soonest };
  }, [showBusList, stopPlaces, stopLines, etas, network, now]);
  const handleGesture = useMemo(() => Gesture.Race(handleDrag, handleTap), [handleDrag, handleTap]);

  const minuteNow = now.getHours() * 60 + now.getMinutes();
  const clock = (add: number) => {
    const m = Math.round(minuteNow + add) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };
  const sourceDate = network?.coletadoEm ?? null;

  const toggleCollapsed = () => {
    Haptics.selectionAsync();
    setCollapsed((c) => !c);
  };
  const expand = () => {
    Haptics.selectionAsync();
    setCollapsed(false);
  };
  const inTime = (m: number) =>
    m === 0 ? t('map.bus.now') : t('map.bus.inTime', { time: formatDuration(m) });

  let card: React.ReactNode;
  let peek: React.ReactNode = null;
  if (mode.kind === 'route') {
    const toClass =
      !!next &&
      !next.ongoing &&
      !!nextTarget &&
      mode.to?.id === nextTarget.id &&
      mode.from?.id === 'me';
    const slack = route && toClass && next ? next.startMin - (minuteNow + route.minutes) : null;
    card = (
      <>
        <RouteCard
          from={mode.from}
          to={mode.to}
          route={route}
          computing={!!routeReq && !route}
          arriveAt={route ? clock(route.minutes) : null}
          verdict={slack === null ? null : { early: slack >= 0, minutes: Math.abs(slack) }}
          onClose={goHome}
          collapsed={collapsed}
          onToggle={toggleCollapsed}
          onField={(f) => {
            setPicking(f);
            setSearchOpen(true);
            setTimeout(() => searchRef.current?.focus(), 50);
          }}
        />
        {!mode.from && !me ? (
          <InfoNote text={denied ? t('map.locationOff') : t('map.outsideCampus')} />
        ) : null}
      </>
    );
  } else if (mode.kind === 'place' && mode.place.kind === 'stop') {
    const pid = pontoIdOf(mode.place.id);
    const first = network ? nextArrivals(network, pid, now, 1)[0] : undefined;
    peek = (
      <PeekCard
        eyebrow={t('map.kind.stop')}
        title={placeTitle(mode.place, t)}
        detail={first ? `${first.line} · ${inTime(first.inMinutes)}` : null}
        onExpand={expand}
        onClose={goHome}
      />
    );
    card = (
      <StopCard
        place={mode.place}
        eta={etas[mode.place.id]}
        arrivals={network ? nextArrivals(network, pid, now, 2) : []}
        lines={stopLines.get(pid) ?? []}
        lineNames={lineNames}
        activeLine={activeLine}
        onLine={(c) => setActiveLine((a) => (a === c ? null : c))}
        sourceDate={sourceDate}
        onClose={goHome}
        onGo={() => startRoute(mode.place)}
        onFrom={() => startRoute(null, mode.place)}
      />
    );
  } else if (mode.kind === 'place') {
    const eta = etas[mode.place.id];
    peek = (
      <PeekCard
        eyebrow={mode.place.short ?? t('map.kind.building')}
        title={placeTitle(mode.place, t)}
        detail={eta ? t('map.walkShort', { minutes: eta.minutes }) : null}
        onExpand={expand}
        onClose={goHome}
      />
    );
    card = (
      <PlaceCard
        place={mode.place}
        eta={etas[mode.place.id]}
        onClose={goHome}
        onGo={() => startRoute(mode.place)}
        onFrom={() => startRoute(null, mode.place)}
        onMenu={mode.place.short === 'RU' ? () => router.push('/menu') : undefined}
      />
    );
  } else if (filter === 'stop' && busList) {
    const { list, soonest } = busList;
    peek = (
      <PeekCard
        eyebrow={t('map.bus.title')}
        title={me ? t('map.bus.nearby') : t('map.bus.stops')}
        detail={
          soonest
            ? `${soonest.next!.line} · ${inTime(soonest.next!.inMinutes)} · ${placeTitle(soonest.place, t)}`
            : null
        }
        onExpand={expand}
      />
    );
    card = <BusHomeCard stops={list} nearby={!!me} onPick={pick} sourceDate={sourceDate} />;
  } else {
    peek = next ? (
      <PeekCard
        eyebrow={
          next.ongoing
            ? t('map.classNow', { time: next.slot.time.endTime })
            : t('map.nextClass', { time: next.slot.time.startTime })
        }
        title={[next.slot.subject.code, next.slot.time.center].filter(Boolean).join(' · ')}
        detail={next.slot.subject.name}
        onExpand={expand}
      />
    ) : null; // sem aula o card já é só o nome do campus: recolher não mudaria nada
    card = (
      <HomeCard
        next={
          next
            ? {
                subject: next.slot.subject,
                start: next.slot.time.startTime,
                end: next.slot.time.endTime,
                room: next.slot.time.room,
                center: next.slot.time.center,
                ongoing: next.ongoing,
              }
            : null
        }
        target={nextTarget}
        eta={nextTarget ? etas[nextTarget.id] : undefined}
        onGo={() => nextTarget && startRoute(nextTarget)}
        campusName={unit.shortName}
      />
    );
  }

  const results = searchOpen
    ? searchPlaces(places, query, picking === 'from' && me ? [me] : [])
    : [];
  const mapBg = colorScheme === 'dark' ? '#101318' : '#E4E7EC';

  if (error) {
    return (
      <ErrorState
        title={t(error === 'timeout' ? 'map.timeoutTitle' : 'map.error')}
        subtitle={t(error === 'timeout' ? 'map.timeoutHint' : 'map.errorHint')}
        onRetry={onRetry}
      />
    );
  }

  return (
    <View
      style={{ flex: 1, backgroundColor: mapBg }}
      onLayout={(e) => {
        const rootH = e.nativeEvent.layout.height;
        setLayout((l) => (l.rootH === rootH ? l : { ...l, rootH }));
      }}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: mapOpacity }]}>
        <Map3D
          unitKey={unit.key}
          dark={colorScheme === 'dark'}
          reduceMotion={reduceMotion}
          filter={filter}
          selection={selection}
          route={routeReq}
          user={userXY}
          insets={insets}
          command={command}
          etaRequest={etaRequest}
          homeFocus={homeFocus}
          active={focused && appActive}
          onReady={onReady}
          onSelect={onSelect}
          onRoute={onRoute}
          onEtas={onEtas}
          onError={onError}
          onBridge={onBridge}
          onHeading={onHeading}
          ref={mapRef}
          dom={domProps}
        />
      </Animated.View>

      {!loaderGone ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { opacity: loaderOpacity }]}
          className="items-center justify-center">
          <ActivityIndicator color={colors.grey2} />
          <Text variant="footnote" className="mt-2 text-muted-foreground">
            {t('map.loading')}
          </Text>
        </Animated.View>
      ) : null}

      <SafeAreaView
        edges={['top', 'bottom']}
        style={StyleSheet.absoluteFill}
        pointerEvents="box-none">
        <View
          className="gap-2 px-3 pt-2"
          pointerEvents="box-none"
          onLayout={(e) => {
            const { y, height } = e.nativeEvent.layout;
            const topBottom = y + height;
            setLayout((l) => (l.topBottom === topBottom ? l : { ...l, topBottom }));
          }}>
          <SearchField
            ref={searchRef}
            value={query}
            onChangeText={setQuery}
            onFocus={() => setSearchOpen(true)}
            onClear={() => setQuery('')}
            placeholder={
              picking === 'from'
                ? t('map.searchFrom')
                : picking === 'to'
                  ? t('map.searchTo')
                  : t('map.search')
            }
          />
          <FilterChips
            value={filter}
            onChange={(f) => {
              setFilter(f);
              if (f === 'stop' && mode.kind === 'home') cmd({ type: 'overview' });
            }}
            unitLabel={units.length > 1 ? unit.shortName : undefined}
            onPressUnit={chooseUnit}
          />
        </View>

        {searchOpen ? (
          <View className="px-3 pt-2" pointerEvents="box-none">
            <SearchResults results={results} onPick={pick} />
          </View>
        ) : (
          <View
            className="absolute right-3"
            style={{ top: layout.topBottom + 10 }}
            pointerEvents="box-none">
            <MapControls
              flat={flat}
              onTilt={() => {
                setFlat((f) => !f);
                cmd({ type: 'tilt', flat: !flat });
              }}
              heading={heading}
              onHeadingChange={(az) => {
                setHeading(az);
                mapRef.current?.setHeading?.(az);
              }}
              onNorth={() => cmd({ type: 'north' })}
              onLocate={() => me && cmd({ type: 'focus', p: me.p })}
              locateEnabled={!!me}
            />
          </View>
        )}

        <View className="flex-1" pointerEvents="box-none" />

        {!searchOpen || !layout.rootH ? (
          <View
            className="mx-2 mb-2 overflow-hidden rounded-[22px]"
            style={{
              backgroundColor: colors.card,
              maxHeight: layout.rootH ? layout.rootH * 0.58 : undefined,
              shadowColor: '#000',
              shadowOpacity: 0.12,
              shadowRadius: 24,
              shadowOffset: { width: 0, height: -2 },
              elevation: 8,
            }}
            onLayout={(e) => {
              const cardTop = e.nativeEvent.layout.y;
              setLayout((l) => (Math.abs(l.cardTop - cardTop) < 1 ? l : { ...l, cardTop }));
            }}>
            {peek ? (
              <GestureDetector gesture={handleGesture}>
                <View className="items-center pb-1 pt-2">
                  <View
                    className="h-[5px] w-9 rounded-full"
                    style={{ backgroundColor: colors.grey4 }}
                  />
                </View>
              </GestureDetector>
            ) : (
              <View className="h-2" />
            )}
            <ScrollView
              bounces={false}
              contentContainerClassName="px-4 pb-4 pt-2.5"
              showsVerticalScrollIndicator={false}>
              {collapsed && peek ? peek : card}
            </ScrollView>
          </View>
        ) : null}
      </SafeAreaView>
    </View>
  );
};
