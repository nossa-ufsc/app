// Conteúdo do card de baixo do mapa, um componente por estado da tela.

import { Ionicons } from '@expo/vector-icons';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { formatDuration } from '@/features/home/hooks/use-home-today';
import type { Subject } from '@/types';
import { useBrand } from '@/theme/brand';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

import type { MapPlace, RouteResult, RouteStep } from '../types';
import { formatClockMin, type Arrival } from '../utils/bus';
import { formatDistance } from '../utils/geo';
import {
  ActionButton,
  CardTitle,
  CloseButton,
  Eyebrow,
  Group,
  GroupRow,
  LineChip,
  Muted,
  tabular,
} from './card-ui';

type Eta = { lengthM: number; minutes: number } | undefined;

const kindLabel = (t: TFunction, p: MapPlace) =>
  p.kind === 'stop'
    ? t('map.kind.stop')
    : p.kind === 'me'
      ? t('map.kind.me')
      : p.category
        ? t(`map.kind.${p.category}`)
        : t(p.campus === false ? 'map.kind.offCampus' : 'map.kind.building');

const shortStop = (n: string) =>
  n
    .replace(/^Avenida /, 'Av. ')
    .replace(/^Rua /, '')
    .replace(/ \(\d+\)$/, '')
    .replace('Professora ', 'Prof.ª ')
    .replace('Engenheiro Agrônomo ', 'Eng. ')
    .replace('Deputado ', 'Dep. ')
    .replace('Desembargador ', 'Des. ')
    .replace('Capitão ', 'Cap. ');

export const placeTitle = (p: MapPlace, t: TFunction) =>
  p.kind === 'stop'
    ? shortStop(p.name)
    : p.kind === 'me'
      ? t('map.kind.me')
      : p.name || t('map.unnamedBuilding');

// ---------------------------------------------------------------------------

export const HomeCard = ({
  next,
  target,
  eta,
  onGo,
  campusName,
}: {
  next: {
    subject: Subject;
    start: string;
    end: string;
    room: string;
    center: string;
    ongoing: boolean;
  } | null;
  target: MapPlace | null;
  eta: Eta;
  onGo: () => void;
  campusName: string;
}) => {
  const { t } = useTranslation();
  const brand = useBrand();
  if (!next) {
    return (
      <View>
        <Eyebrow>Campus</Eyebrow>
        <CardTitle>{campusName}</CardTitle>
      </View>
    );
  }
  const where = [next.center, next.room].filter(Boolean).join(' · ');
  return (
    <View>
      <Eyebrow>
        {next.ongoing
          ? t('map.classNow', { time: next.end })
          : t('map.nextClass', { time: next.start })}
      </Eyebrow>
      <Text
        className="mt-0.5 text-[20px] font-bold leading-7 tracking-tight"
        style={[tabular, { color: brand.ink }]}>
        {next.subject.code}
      </Text>
      <Text variant="subhead" numberOfLines={1} className="text-muted-foreground">
        {next.subject.name}
      </Text>
      <Muted className="mt-0.5">
        {where}
        {eta ? ` · ${t('map.walkShort', { minutes: eta.minutes })}` : ''}
      </Muted>
      {target ? (
        <View className="mt-3.5 flex-row">
          <ActionButton title={t('map.howToGet')} onPress={onGo} />
        </View>
      ) : null}
    </View>
  );
};

// ---------------------------------------------------------------------------

export const PlaceCard = ({
  place,
  eta,
  onClose,
  onGo,
  onFrom,
  onMenu,
}: {
  place: MapPlace;
  eta: Eta;
  onClose: () => void;
  onGo: () => void;
  onFrom: () => void;
  onMenu?: () => void;
}) => {
  const { t, i18n } = useTranslation();
  return (
    <View>
      <View className="flex-row items-start gap-3">
        <View className="min-w-0 flex-1">
          <Eyebrow>
            {kindLabel(t, place)}
            {place.short && place.short !== place.name ? ` · ${place.short}` : ''}
          </Eyebrow>
          <CardTitle>{placeTitle(place, t)}</CardTitle>
          {eta ? (
            <Muted>
              {t('map.walk', {
                minutes: eta.minutes,
                distance: formatDistance(eta.lengthM, i18n.language),
              })}
            </Muted>
          ) : null}
        </View>
        <CloseButton onPress={onClose} />
      </View>
      <View className="mt-3.5 flex-row gap-2.5">
        <ActionButton title={t('map.goHere')} onPress={onGo} />
        <ActionButton title={t('map.leaveFrom')} tone="tonal" onPress={onFrom} />
      </View>
      {onMenu ? (
        <View className="mt-2.5 flex-row">
          <ActionButton
            title={t('map.seeMenu')}
            tone="tonal"
            icon="restaurant-outline"
            onPress={onMenu}
          />
        </View>
      ) : null}
    </View>
  );
};

// ---------------------------------------------------------------------------

const ArrivalTime = ({ a }: { a: Arrival }) => {
  const { t } = useTranslation();
  return (
    <View className="items-end">
      <Text className="text-[15px] font-semibold" style={tabular}>
        {a.inMinutes === 0
          ? t('map.bus.now')
          : t('map.bus.inTime', { time: formatDuration(a.inMinutes) })}
      </Text>
      <Text className="text-[12px] text-muted-foreground" style={tabular}>
        {formatClockMin(a.at)}
      </Text>
    </View>
  );
};

export const SourceNote = ({ date }: { date: string | null }) => {
  const { t, i18n } = useTranslation();
  if (!date) return null;
  const d = new Date(date).toLocaleDateString(i18n.language, { day: '2-digit', month: '2-digit' });
  return (
    <Text variant="caption1" className="mt-2.5 text-muted-foreground">
      {t('map.bus.source', { date: d })}
    </Text>
  );
};

export const StopCard = ({
  place,
  eta,
  arrivals,
  lines,
  lineNames,
  activeLine,
  onLine,
  sourceDate,
  onClose,
  onGo,
  onFrom,
}: {
  place: MapPlace;
  eta: Eta;
  arrivals: Arrival[];
  lines: string[];
  lineNames: Record<string, string>;
  activeLine: string | null;
  onLine: (code: string) => void;
  sourceDate: string | null;
  onClose: () => void;
  onGo: () => void;
  onFrom: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const { colors } = useColorScheme();
  const shown = arrivals.filter((a) => !activeLine || a.line === activeLine).slice(0, 5);
  return (
    <View>
      <View className="flex-row items-start gap-3">
        <View className="min-w-0 flex-1">
          <Eyebrow>{t('map.kind.stop')}</Eyebrow>
          <CardTitle>{placeTitle(place, t)}</CardTitle>
          {eta ? (
            <Muted>
              {t('map.walk', {
                minutes: eta.minutes,
                distance: formatDistance(eta.lengthM, i18n.language),
              })}
            </Muted>
          ) : null}
        </View>
        <CloseButton onPress={onClose} />
      </View>

      {lines.length ? (
        <>
          <Eyebrow className="mt-4">{t('map.bus.next')}</Eyebrow>
          {shown.length ? (
            <Group className="mt-2">
              {shown.map((a, i) => (
                <GroupRow key={`${a.line}-${a.at}`} first={i === 0}>
                  <LineChip code={a.line} />
                  <View className="min-w-0 flex-1">
                    <Text numberOfLines={1} className="text-[14px]">
                      {a.lineName}
                    </Text>
                    <View className="flex-row items-center gap-1">
                      <Text numberOfLines={1} className="text-[12px] text-muted-foreground">
                        {t('map.bus.from', { origin: a.origin.split(' - ')[0] })}
                      </Text>
                      {a.accessible ? (
                        <Ionicons
                          name="accessibility"
                          size={11}
                          color={colors.grey2}
                          accessibilityLabel={t('map.bus.accessible')}
                        />
                      ) : null}
                    </View>
                  </View>
                  <ArrivalTime a={a} />
                </GroupRow>
              ))}
            </Group>
          ) : (
            <Muted className="mt-1.5">{t('map.bus.noneSoon')}</Muted>
          )}
          <Eyebrow className="mt-4">{t('map.bus.linesHere')}</Eyebrow>
          <View className="mt-2 flex-row flex-wrap gap-1.5">
            {lines.map((code) => (
              <LineChip
                key={code}
                code={code}
                muted={!!activeLine && activeLine !== code}
                onPress={() => onLine(code)}
              />
            ))}
          </View>
          <Text variant="footnote" className="mt-2 text-muted-foreground">
            {activeLine ? `${activeLine} · ${lineNames[activeLine] ?? ''}` : t('map.bus.tapLine')}
          </Text>
          <SourceNote date={sourceDate} />
        </>
      ) : (
        <Muted className="mt-2">{t('map.bus.noLines')}</Muted>
      )}

      <View className="mt-3.5 flex-row gap-2.5">
        <ActionButton title={t('map.goHere')} onPress={onGo} />
        <ActionButton title={t('map.leaveFrom')} tone="tonal" onPress={onFrom} />
      </View>
    </View>
  );
};

// ---------------------------------------------------------------------------

export const BusHomeCard = ({
  stops,
  nearby,
  onPick,
  sourceDate,
}: {
  stops: { place: MapPlace; lines: string[]; eta: Eta; next: Arrival | null }[];
  nearby: boolean;
  onPick: (p: MapPlace) => void;
  sourceDate: string | null;
}) => {
  const { t } = useTranslation();
  return (
    <View>
      <Eyebrow>{t('map.bus.title')}</Eyebrow>
      <CardTitle>{nearby ? t('map.bus.nearby') : t('map.bus.stops')}</CardTitle>
      <Group>
        {stops.map(({ place, lines, eta, next }, i) => (
          <GroupRow key={place.id} first={i === 0} onPress={() => onPick(place)}>
            <View className="min-w-0 flex-1">
              <Text numberOfLines={1} className="text-[15px] font-medium">
                {placeTitle(place, t)}
              </Text>
              <View className="mt-1 flex-row flex-wrap gap-[3px]">
                {lines.slice(0, 6).map((c) => (
                  <LineChip key={c} code={c} size="sm" />
                ))}
                {lines.length > 6 ? (
                  <Text className="text-[12px] text-muted-foreground">+{lines.length - 6}</Text>
                ) : null}
              </View>
            </View>
            <View className="items-end">
              {next ? (
                <Text className="text-[13px] font-semibold" style={tabular}>
                  {next.line} ·{' '}
                  {next.inMinutes === 0
                    ? t('map.bus.now')
                    : t('map.bus.inTime', { time: formatDuration(next.inMinutes) })}
                </Text>
              ) : null}
              {eta ? (
                <Text className="text-[12px] text-muted-foreground" style={tabular}>
                  {t('map.walkShort', { minutes: eta.minutes })}
                </Text>
              ) : null}
            </View>
          </GroupRow>
        ))}
      </Group>
      <SourceNote date={sourceDate} />
    </View>
  );
};

// ---------------------------------------------------------------------------

const FEM = /^(Rua|Avenida|Av\.|Travessa|Servidão|Rodovia|Alameda|Estrada)/;

export function stepText(t: TFunction, s: RouteStep) {
  if (s.turn === 'stairs') return t('map.steps.stairs');
  const kind = s.turn === 'start' ? 'start' : s.turn;
  if (!s.way) return t(`map.steps.${kind}_path`);
  return t(`map.steps.${kind}_${FEM.test(s.way) ? 'f' : 'm'}`, { way: s.way });
}

const STEP_ICON: Record<RouteStep['icon'], keyof typeof Ionicons.glyphMap> = {
  straight: 'arrow-up',
  left: 'arrow-undo',
  right: 'arrow-redo',
  stairs: 'trending-up',
};

export const RouteCard = ({
  from,
  to,
  route,
  computing,
  arriveAt,
  verdict,
  onClose,
  onField,
  collapsed,
  onToggle,
}: {
  from: MapPlace | null;
  to: MapPlace | null;
  route: RouteResult | null;
  computing: boolean;
  arriveAt: string | null;
  verdict: { early: boolean; minutes: number } | null;
  onClose: () => void;
  onField: (f: 'from' | 'to') => void;
  /** Recolhido: só o resumo, para o percurso aparecer no mapa. */
  collapsed: boolean;
  onToggle: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const missing = !from || !to;
  // sem rota ainda (escolhendo origem/destino) o card fica sempre aberto
  const compact = collapsed && !!route && !missing;
  return (
    <View>
      <View className="flex-row items-center">
        <Eyebrow className="flex-1">{t('map.route.walking')}</Eyebrow>
        <CloseButton onPress={onClose} />
      </View>
      {route ? (
        <>
          <View className="-mt-1 flex-row items-baseline gap-2">
            <Text className="text-[34px] leading-[40px] font-bold tracking-tight" style={tabular}>
              {route.minutes} min
            </Text>
            <Muted>
              {t('map.route.arrives', {
                distance: formatDistance(route.lengthM, i18n.language),
                time: arriveAt ?? '',
              })}
            </Muted>
          </View>
          {verdict ? (
            <Text
              className="text-[14px] font-semibold"
              style={{ color: verdict.early ? '#1E8E3E' : '#C4320A' }}>
              {verdict.early
                ? t('map.route.early', { minutes: verdict.minutes })
                : t('map.route.late', { minutes: verdict.minutes })}
            </Text>
          ) : (
            <Muted>{route.stairs ? t('map.route.stairs') : t('map.route.noStairs')}</Muted>
          )}
        </>
      ) : (
        <Muted className="-mt-1">
          {missing ? t('map.route.pickHint') : computing ? '' : t('map.route.none')}
        </Muted>
      )}
      {route && !missing ? (
        <Pressable
          accessibilityRole="button"
          onPress={onToggle}
          hitSlop={6}
          className="mt-2.5 flex-row items-center gap-1.5 active:opacity-60">
          <Text numberOfLines={1} className="flex-1 text-[14px] text-muted-foreground">
            {compact ? `→ ${placeTitle(to!, t)}` : ''}
          </Text>
          <Text className="text-[14px] font-semibold" style={{ color: brand.ink }}>
            {compact ? t('map.route.showSteps') : t('map.route.hideSteps')}
          </Text>
          <Ionicons name={compact ? 'chevron-up' : 'chevron-down'} size={14} color={brand.ink} />
        </Pressable>
      ) : null}
      {compact ? null : (
        <Group>
          {(['from', 'to'] as const).map((f, i) => {
            const p = f === 'from' ? from : to;
            return (
              <GroupRow key={f} first={i === 0} onPress={() => onField(f)}>
                <Text className="w-[38px] text-[13px] text-muted-foreground">
                  {t(`map.route.${f}`)}
                </Text>
                <Text
                  numberOfLines={1}
                  className="flex-1 text-[15px] font-medium"
                  style={p ? undefined : { color: brand.ink }}>
                  {p ? placeTitle(p, t) : t('map.route.choose')}
                </Text>
              </GroupRow>
            );
          })}
        </Group>
      )}
      {route && to && !compact ? (
        <View className="mt-3">
          {route.steps.map((s, i) => (
            <View
              key={i}
              className="flex-row gap-3 py-2.5"
              style={i ? { borderTopWidth: 0.5, borderTopColor: colors.grey4 } : undefined}>
              <View className="w-[22px] items-center pt-0.5">
                <Ionicons name={STEP_ICON[s.icon]} size={15} color={colors.grey2} />
              </View>
              <View className="flex-1">
                <Text className="text-[14px]">{stepText(t, s)}</Text>
                {s.landmark ? (
                  <Text className="text-[13px] text-muted-foreground">
                    {t('map.route.landmark', { place: s.landmark })}
                  </Text>
                ) : null}
              </View>
              <Text className="text-[14px] text-muted-foreground" style={tabular}>
                {formatDistance(s.lengthM, i18n.language)}
              </Text>
            </View>
          ))}
          <View
            className="flex-row gap-3 py-2.5"
            style={{ borderTopWidth: 0.5, borderTopColor: colors.grey4 }}>
            <View className="w-[22px] items-center pt-1">
              <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: brand.ink }} />
            </View>
            <Text className="flex-1 text-[14px]">
              {t('map.route.arrive', { place: to.short ?? placeTitle(to, t) })}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
};

/** Card recolhido: uma linha de resumo; tocar abre de novo. */
export const PeekCard = ({
  eyebrow,
  title,
  detail,
  onExpand,
  onClose,
}: {
  eyebrow: string;
  title: string;
  detail?: string | null;
  onExpand: () => void;
  onClose?: () => void;
}) => {
  const brand = useBrand();
  return (
    <View className="flex-row items-center gap-3">
      <Pressable
        accessibilityRole="button"
        onPress={onExpand}
        className="min-w-0 flex-1 active:opacity-60">
        <Eyebrow>{eyebrow}</Eyebrow>
        <Text numberOfLines={1} className="mt-0.5 text-[17px] font-semibold">
          {title}
        </Text>
        {detail ? (
          <Text numberOfLines={1} variant="subhead" className="text-muted-foreground">
            {detail}
          </Text>
        ) : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={onExpand}
        hitSlop={10}
        className="active:opacity-60">
        <Ionicons name="chevron-up" size={18} color={brand.ink} />
      </Pressable>
      {onClose ? <CloseButton onPress={onClose} /> : null}
    </View>
  );
};

export const InfoNote = ({ text, onPress }: { text: string; onPress?: () => void }) => {
  const { colors } = useColorScheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      className="mt-3 flex-row items-center gap-2 rounded-xl px-3 py-2.5"
      style={{ backgroundColor: colors.grey6 }}>
      <Ionicons name="information-circle-outline" size={16} color={colors.grey2} />
      <Text className="flex-1 text-[13px] text-muted-foreground">{text}</Text>
    </Pressable>
  );
};
