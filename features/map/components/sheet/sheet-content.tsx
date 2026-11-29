// Liga cada estado do card (`SheetView`) ao seu componente, aberto e recolhido.

import { useTranslation } from 'react-i18next';

import type { SheetView } from '../../hooks/use-sheet-view';
import type { MapPlace, RouteField } from '../../types';
import { arrivalLabel, placeKindLabel, placeTitle } from '../../utils/labels';
import { BusStopsCard } from './bus-stops-card';
import { NextClassCard } from './next-class-card';
import { InfoNote } from './notes';
import { PeekCard } from './peek-card';
import { PlaceCard } from './place-card';
import { RouteCard } from './route-card';
import { StopCard } from './stop-card';

export interface SheetActions {
  close: () => void;
  pick: (place: MapPlace) => void;
  /** Rota de "você" até o lugar. */
  goTo: (place: MapPlace) => void;
  /** Rota saindo do lugar (o destino fica para escolher). */
  leaveFrom: (place: MapPlace) => void;
  editRouteField: (field: RouteField) => void;
  toggleLine: (code: string) => void;
  openMenu: () => void;
  expand: () => void;
  toggleCollapsed: () => void;
}

/** A rota recolhe dentro do próprio card; os outros estados têm um resumo de uma linha. */
export const hasPeek = (view: SheetView) => view.kind !== 'route';

export const SheetCard = ({
  view,
  collapsed,
  actions: a,
}: {
  view: SheetView;
  collapsed: boolean;
  actions: SheetActions;
}) => {
  const { t } = useTranslation();
  switch (view.kind) {
    case 'route':
      return (
        <>
          <RouteCard
            from={view.from}
            to={view.to}
            route={view.route}
            computing={view.computing}
            arriveAt={view.arriveAt}
            verdict={view.verdict}
            collapsed={collapsed}
            onToggle={a.toggleCollapsed}
            onClose={a.close}
            onField={a.editRouteField}
          />
          {view.originNote ? (
            <InfoNote
              text={t(view.originNote === 'locationOff' ? 'map.locationOff' : 'map.outsideCampus')}
            />
          ) : null}
        </>
      );
    case 'stop':
      return (
        <StopCard
          place={view.place}
          eta={view.eta}
          departures={view.departures}
          activeLine={view.activeLine}
          onLine={a.toggleLine}
          sourceDate={view.sourceDate}
          onClose={a.close}
          onGo={() => a.goTo(view.place)}
          onFrom={() => a.leaveFrom(view.place)}
        />
      );
    case 'place':
      return (
        <PlaceCard
          place={view.place}
          eta={view.eta}
          onClose={a.close}
          onGo={() => a.goTo(view.place)}
          onFrom={() => a.leaveFrom(view.place)}
          onMenu={view.hasMenu ? a.openMenu : undefined}
        />
      );
    case 'busStops':
      return (
        <BusStopsCard
          stops={view.stops}
          nearby={view.nearby}
          onPick={a.pick}
          sourceDate={view.sourceDate}
        />
      );
    case 'nextClass': {
      const { target } = view;
      return (
        <NextClassCard
          next={view.next}
          eta={view.eta}
          onGo={target ? () => a.goTo(target) : null}
        />
      );
    }
  }
};

export const SheetPeek = ({ view, actions: a }: { view: SheetView; actions: SheetActions }) => {
  const { t } = useTranslation();
  switch (view.kind) {
    case 'route':
      return null;
    case 'stop': {
      // com uma linha escolhida, o resumo é dela (o card recolhe para o trajeto aparecer no mapa)
      const row = view.activeLine
        ? view.departures.find((d) => d.line === view.activeLine)
        : view.departures.find((d) => d.arrivals.length);
      const first = row?.arrivals[0];
      const detail = row
        ? [
            row.line,
            view.activeLine ? row.lineName : null,
            first ? arrivalLabel(first.inMinutes, t) : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : null;
      return (
        <PeekCard
          eyebrow={t('map.kind.stop')}
          title={placeTitle(view.place, t)}
          detail={detail}
          onExpand={a.expand}
          onClose={a.close}
        />
      );
    }
    case 'place':
      return (
        <PeekCard
          eyebrow={
            view.place.poi
              ? placeKindLabel(view.place, t)
              : (view.place.short ?? t('map.kind.building'))
          }
          title={placeTitle(view.place, t)}
          detail={view.eta ? t('map.walkShort', { minutes: view.eta.minutes }) : null}
          onExpand={a.expand}
          onClose={a.close}
        />
      );
    case 'busStops': {
      const { soonest } = view;
      return (
        <PeekCard
          eyebrow={t('map.bus.title')}
          title={view.nearby ? t('map.bus.nearby') : t('map.bus.stops')}
          detail={
            soonest?.next
              ? `${soonest.next.line} · ${arrivalLabel(soonest.next.inMinutes, t)} · ${placeTitle(soonest.place, t)}`
              : null
          }
          onExpand={a.expand}
        />
      );
    }
    case 'nextClass': {
      const { slot, ongoing } = view.next;
      return (
        <PeekCard
          eyebrow={
            ongoing
              ? t('map.classNow', { time: slot.time.endTime })
              : t('map.nextClass', { time: slot.time.startTime })
          }
          title={[slot.subject.code, slot.time.center].filter(Boolean).join(' · ')}
          detail={slot.subject.name}
          onExpand={a.expand}
        />
      );
    }
  }
};
