import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import { Campus } from '@/types';
import { useActionSheet } from '@/ui/action-sheet';
import { EmptyState } from '@/ui/empty-state';
import { ErrorState } from '@/ui/error-state';
import { useReduceMotion } from '@/utils/reduce-motion';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';

import { MapCanvas } from '../components/map-canvas';
import { SearchResults } from '../components/search-results';
import { MapSheet } from '../components/sheet/map-sheet';
import type { SheetActions } from '../components/sheet/sheet-content';
import { MapControls } from '../components/top-bar/map-controls';
import { MapTopBar } from '../components/top-bar/map-top-bar';
import { CAMPUS_MAP_UNITS } from '../data/units';
import { useBusNetwork } from '../hooks/use-bus-network';
import { useBusOverlays } from '../hooks/use-bus-overlays';
import { useCameraCommands } from '../hooks/use-camera-commands';
import { useFocusParam } from '../hooks/use-focus-param';
import { useMapBridge } from '../hooks/use-map-bridge';
import { useMapCameraControls } from '../hooks/use-map-camera-controls';
import { useMapLoading } from '../hooks/use-map-loading';
import { useMapNavigation } from '../hooks/use-map-navigation';
import { useMapPrewarmStore } from '../hooks/use-map-prewarm';
import { useMinuteClock } from '../hooks/use-minute-clock';
import { useNextClass } from '../hooks/use-next-class';
import { useSheetCollapse } from '../hooks/use-sheet-collapse';
import { useSheetLayout } from '../hooks/use-sheet-layout';
import { useSheetView } from '../hooks/use-sheet-view';
import { useUserPlace } from '../hooks/use-user-place';
import { useWalkEtas } from '../hooks/use-walk-etas';
import { useRouteRefit, useWalkingRoute } from '../hooks/use-walking-route';
import type { CampusMapUnit, MapFilter } from '../types';
import { searchPlaces } from '../utils/places';

const MAP_BACKGROUND = { dark: '#101318', light: '#E4E7EC' } as const;

/**
 * Aba Mapa: escolhe a unidade do campus e remonta o mapa ao trocar de unidade ou tentar de novo.
 * `hasHeader`: aberto como tela empilhada, com o cabeçalho já descontando a barra de status.
 */
export const MapHome = ({ hasHeader = false }: { hasHeader?: boolean }) => {
  const { t } = useTranslation();
  const markOpened = useMapPrewarmStore((s) => s.markOpened);
  useFocusEffect(markOpened);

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
        subtitle={t('map.unavailable.body', { campus: CAMPUS_LABELS[campus] })}
      />
    );
  }
  return (
    <CampusMapScreen
      key={`${unit.key}-${attempt}`}
      campus={campus}
      unit={unit}
      units={units}
      hasHeader={hasHeader}
      onUnit={setUnitKey}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
};

const CampusMapScreen = ({
  campus,
  unit,
  units,
  hasHeader,
  onUnit,
  onRetry,
}: {
  campus: Campus;
  unit: CampusMapUnit;
  units: CampusMapUnit[];
  hasHeader: boolean;
  onUnit: (key: string) => void;
  onRetry: () => void;
}) => {
  const { t } = useTranslation();
  const { colorScheme } = useColorScheme();
  const { show: showActionSheet } = useActionSheet();
  const reduceMotion = useReduceMotion();
  const now = useMinuteClock();
  const network = useBusNetwork(campus);

  // ---- mapa: ponte, câmera e carregamento
  const bridge = useMapBridge();
  const { command, send: sendCamera } = useCameraCommands();
  const loading = useMapLoading();
  const { places, ready } = loading;
  const stopPlaces = useMemo(() => places.filter((p) => p.kind === 'stop'), [places]);

  // ---- contexto do aluno
  const { userXY, me, locationDenied } = useUserPlace(unit.bbox);
  const nextClass = useNextClass(places, now);

  // ---- o que está aberto na tela
  const [filter, setFilter] = useState<MapFilter>('all');
  const backCamera = useCallback(() => sendCamera({ type: 'back' }), [sendCamera]);
  const nav = useMapNavigation({ me, onHome: backCamera });
  const { mode } = nav;
  const selection = mode.kind === 'place' ? mode.place.id : null;
  useFocusParam({ ready, places, onPick: nav.pick });

  const bus = useBusOverlays({
    network,
    bbox: unit.bbox,
    filter,
    selectedStopId: mode.kind === 'place' && mode.place.kind === 'stop' ? selection : null,
    activeLine: nav.activeLine,
    map: bridge.ref,
    bridgeVersion: bridge.version,
  });
  const walkingRoute = useWalkingRoute(mode);

  // ---- tempos a pé: lugar aberto, prédio da próxima aula e, no modo ônibus, todos os pontos
  const etaIds = useMemo(() => {
    const ids = new Set<string>();
    if (selection) ids.add(selection);
    if (nextClass.target) ids.add(nextClass.target.id);
    if (filter === 'stop') stopPlaces.forEach((s) => ids.add(s.id));
    return [...ids].sort();
  }, [selection, nextClass.target, filter, stopPlaces]);
  const walk = useWalkEtas({ me, ids: etaIds, ready });

  // ---- card de baixo: conteúdo, medidas (viram os recortes do mapa) e recolher
  const view = useSheetView({
    mode,
    filter,
    route: walkingRoute.route,
    computingRoute: walkingRoute.computing,
    etas: walk.etas,
    next: nextClass.next,
    nextTarget: nextClass.target,
    me,
    locationDenied,
    stopPlaces,
    network,
    stopLines: bus.stopLines,
    lineNames: bus.lineNames,
    activeLine: nav.activeLine,
    sourceDate: bus.sourceDate,
    now,
  });
  const layout = useSheetLayout(!!view);
  useRouteRefit(!!walkingRoute.route, layout.insets.bottom, sendCamera);
  const { request: routeRequest } = walkingRoute;
  // rota nova e ponto de ônibus abrem recolhidos (o mapa fica à vista); o resto abre completo
  const sheet = useSheetCollapse(
    `${mode.kind}|${selection ?? ''}|${routeRequest ? `${routeRequest.from}>${routeRequest.to}` : ''}|${filter}`,
    (mode.kind === 'route' && !!routeRequest) ||
      (mode.kind === 'place' && mode.place.kind === 'stop')
  );
  const controls = useMapCameraControls({ map: bridge.ref, sendCamera, me });

  const sheetActions = useMemo<SheetActions>(
    () => ({
      close: nav.goHome,
      pick: nav.pick,
      goTo: (place) => nav.startRoute(place),
      leaveFrom: (place) => nav.startRoute(null, place),
      editRouteField: nav.editRouteField,
      // escolher uma linha recolhe o card para o trajeto dela aparecer no mapa
      toggleLine: (code) => {
        if (nav.activeLine !== code) sheet.set(true);
        nav.toggleLine(code);
      },
      openMenu: () => router.push('/menu'),
      expand: sheet.expand,
      toggleCollapsed: sheet.toggle,
    }),
    [
      nav.goHome,
      nav.pick,
      nav.startRoute,
      nav.editRouteField,
      nav.toggleLine,
      nav.activeLine,
      sheet.expand,
      sheet.set,
      sheet.toggle,
    ]
  );

  const changeFilter = (f: MapFilter) => {
    setFilter(f);
    // centros e serviços escondem os pontos: o ponto aberto fecha junto (senão o card, o pino e
    // o trajeto da linha continuavam na tela com outro filtro marcado) e a câmera volta
    if ((f === 'centro' || f === 'servico') && mode.kind === 'place' && mode.place.kind === 'stop')
      nav.goHome();
    if (f === 'stop' && mode.kind === 'home') sendCamera({ type: 'overview' });
  };
  const chooseUnit = () =>
    showActionSheet({
      title: t('map.units'),
      actions: units.map((u) => ({
        label: u.shortName,
        selected: u.key === unit.key,
        onPress: () => onUnit(u.key),
      })),
    });

  if (loading.error) {
    const timeout = loading.error === 'timeout';
    return (
      <ErrorState
        title={t(timeout ? 'map.timeoutTitle' : 'map.error')}
        subtitle={t('map.errorHint')}
        onRetry={onRetry}
      />
    );
  }

  const searchResults = nav.searchOpen
    ? searchPlaces(places, nav.query, nav.picking === 'from' && me ? [me] : [])
    : null;

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: MAP_BACKGROUND[colorScheme === 'dark' ? 'dark' : 'light'],
      }}
      onLayout={layout.onRootLayout}>
      <MapCanvas
        ref={bridge.ref}
        ready={ready}
        focused={loading.focused}
        unitKey={unit.key}
        dark={colorScheme === 'dark'}
        reduceMotion={reduceMotion}
        filter={filter}
        selection={selection}
        route={routeRequest}
        user={userXY}
        insets={layout.insets}
        command={command}
        etaRequest={walk.request}
        homeFocus={nextClass.homeFocus}
        active={loading.active}
        onReady={loading.onReady}
        onSelect={nav.pick}
        onRoute={walkingRoute.onRoute}
        onEtas={walk.onEtas}
        onError={loading.onError}
        onIssue={loading.onIssue}
        onBridge={bridge.onBridge}
        onHeading={controls.onHeading}
      />

      <SafeAreaView
        edges={hasHeader ? ['bottom'] : ['top', 'bottom']}
        style={StyleSheet.absoluteFill}
        pointerEvents="box-none">
        <MapTopBar
          ref={nav.searchRef}
          query={nav.query}
          onQuery={nav.setQuery}
          onSearchFocus={nav.openSearch}
          picking={nav.picking}
          filter={filter}
          onFilter={changeFilter}
          unitLabel={units.length > 1 ? unit.shortName : undefined}
          onPressUnit={chooseUnit}
          onLayout={layout.onTopBarLayout}
        />

        {searchResults ? (
          <View className="px-3 pt-2" pointerEvents="box-none">
            <SearchResults results={searchResults} onPick={nav.pick} />
          </View>
        ) : (
          <View
            className="absolute right-3"
            style={{ top: layout.topBarBottom + 10 }}
            pointerEvents="box-none">
            <MapControls
              flat={controls.flat}
              onTilt={controls.toggleTilt}
              heading={controls.heading}
              onHeadingChange={controls.rotate}
              onNorth={controls.north}
              onLocate={controls.locate}
              locateEnabled={controls.canLocate}
            />
          </View>
        )}

        <View className="flex-1" pointerEvents="box-none" />

        {/* com a busca aberta o card sai do caminho do teclado (depois da 1ª medida da tela) */}
        {view && (!nav.searchOpen || !layout.measured) ? (
          <MapSheet
            view={view}
            contentKey={sheet.resetKey}
            collapsed={sheet.collapsed}
            onCollapsedChange={sheet.set}
            actions={sheetActions}
            maxHeight={layout.sheetMaxHeight}
            onFrame={layout.onSheetLayout}
          />
        ) : null}
      </SafeAreaView>
    </View>
  );
};
