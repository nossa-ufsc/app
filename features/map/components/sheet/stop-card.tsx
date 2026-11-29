import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useBrand } from '@/theme/brand';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

import type { MapPlace, WalkEta } from '../../types';
import { formatClockMin, type LineDepartures } from '../../utils/bus';
import { arrivalLabel, placeTitle } from '../../utils/labels';
import { Group, GroupRow, LineChip, Muted, tabular } from './card-ui';
import { SourceNote } from './notes';
import { PlaceHeader, RouteActions } from './place-parts';

/** Linhas visíveis antes de "mais linhas": o card abre baixo e o mapa continua à vista. */
const VISIBLE_LINES = 3;

/**
 * Ponto de ônibus como um quadro de partidas: uma linha por linha de ônibus com a próxima passagem
 * e a seguinte. Tocar numa linha mostra o trajeto dela no mapa; tocar de novo tira.
 */
export const StopCard = ({
  place,
  eta,
  departures,
  activeLine,
  onLine,
  sourceDate,
  onClose,
  onGo,
  onFrom,
}: {
  place: MapPlace;
  eta: WalkEta | undefined;
  departures: LineDepartures[];
  activeLine: string | null;
  onLine: (code: string) => void;
  sourceDate: string | null;
  onClose: () => void;
  onGo: () => void;
  onFrom: () => void;
}) => {
  const { t } = useTranslation();
  const [showAll, setShowAll] = useState(false);
  const hidden = departures.length - VISIBLE_LINES;
  // a linha escolhida fica sempre à vista, mesmo se estiver entre as escondidas
  const shown =
    showAll || hidden <= 0
      ? departures
      : departures.filter((d, i) => i < VISIBLE_LINES || d.line === activeLine);

  return (
    <View>
      <PlaceHeader
        eyebrow={t('map.kind.stop')}
        title={placeTitle(place, t)}
        eta={eta}
        onClose={onClose}
      />
      <RouteActions onGo={onGo} onFrom={onFrom} />

      {departures.length ? (
        <>
          <Group className="mt-4">
            {shown.map((d, i) => (
              <DepartureRow
                key={d.line}
                departures={d}
                first={i === 0}
                active={activeLine === d.line}
                onPress={() => onLine(d.line)}
              />
            ))}
          </Group>
          {hidden > 0 ? (
            <MoreButton
              label={showAll ? t('map.bus.fewerLines') : t('map.bus.moreLines', { count: hidden })}
              open={showAll}
              onPress={() => setShowAll((v) => !v)}
            />
          ) : null}
          <SourceNote date={sourceDate} />
        </>
      ) : (
        <Muted className="mt-3">{t('map.bus.noLines')}</Muted>
      )}
    </View>
  );
};

const DepartureRow = ({
  departures: { line, lineName, arrivals },
  first,
  active,
  onPress,
}: {
  departures: LineDepartures;
  first: boolean;
  active: boolean;
  onPress: () => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const [next, after] = arrivals;
  // nome em cima com a largura toda (os nomes das linhas são longos) e as passagens embaixo
  return (
    <GroupRow
      first={first}
      onPress={onPress}
      className="items-start py-3"
      style={active ? { backgroundColor: brand.tint } : undefined}>
      <LineChip code={line} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={2} className="text-[15px] leading-5">
          {lineName}
        </Text>
        <View className="mt-0.5 flex-row items-center gap-1">
          {next ? (
            <Text numberOfLines={1} className="text-[13px] text-muted-foreground" style={tabular}>
              <Text className="text-[13px] font-semibold text-foreground" style={tabular}>
                {arrivalLabel(next.inMinutes, t)}
              </Text>
              {` · ${formatClockMin(next.at)}${after ? ` · ${formatClockMin(after.at)}` : ''}`}
            </Text>
          ) : (
            <Text className="text-[13px] text-muted-foreground">{t('map.bus.noneSoonShort')}</Text>
          )}
          {next?.accessible ? (
            <Ionicons
              name="accessibility"
              size={12}
              color={colors.grey2}
              accessibilityLabel={t('map.bus.accessible')}
            />
          ) : null}
        </View>
      </View>
    </GroupRow>
  );
};

const MoreButton = ({
  label,
  open,
  onPress,
}: {
  label: string;
  open: boolean;
  onPress: () => void;
}) => {
  const brand = useBrand();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={6}
      className="mt-2 flex-row items-center gap-1 self-start py-1 active:opacity-60">
      <Text className="text-[14px] font-medium" style={{ color: brand.ink }}>
        {label}
      </Text>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={brand.ink} />
    </Pressable>
  );
};
