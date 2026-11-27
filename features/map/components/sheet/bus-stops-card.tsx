import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Text } from '@/ui/text';

import type { MapPlace } from '../../types';
import type { NearbyStop } from '../../utils/bus';
import { arrivalLabel, placeTitle } from '../../utils/labels';
import { CardTitle, Eyebrow, Group, GroupRow, LineChip, tabular } from './card-ui';
import { SourceNote } from './notes';

const MAX_LINE_CHIPS = 6;

/** Modo ônibus sem nada selecionado: pontos mais perto com a próxima passagem de cada. */
export const BusStopsCard = ({
  stops,
  nearby,
  onPick,
  sourceDate,
}: {
  stops: NearbyStop[];
  /** Ordenados pela distância a pé (com localização) ou pelo número de linhas. */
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
                {lines.slice(0, MAX_LINE_CHIPS).map((c) => (
                  <LineChip key={c} code={c} size="sm" />
                ))}
                {lines.length > MAX_LINE_CHIPS ? (
                  <Text className="text-[12px] text-muted-foreground">
                    +{lines.length - MAX_LINE_CHIPS}
                  </Text>
                ) : null}
              </View>
            </View>
            <View className="items-end">
              {next ? (
                <Text className="text-[13px] font-semibold" style={tabular}>
                  {next.line} · {arrivalLabel(next.inMinutes, t)}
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
