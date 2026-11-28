import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

import type { MapPlace, WalkEta } from '../../types';
import { formatClockMin, type Arrival } from '../../utils/bus';
import { arrivalLabel, placeTitle } from '../../utils/labels';
import { Eyebrow, Group, GroupRow, LineChip, Muted, tabular } from './card-ui';
import { SourceNote } from './notes';
import { PlaceHeader, RouteActions } from './place-parts';

const MAX_ARRIVALS = 5;

/** Ponto de ônibus: próximas passagens, linhas que param ali e ações de rota. */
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
  eta: WalkEta | undefined;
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
  const { t } = useTranslation();
  const shown = arrivals.filter((a) => !activeLine || a.line === activeLine).slice(0, MAX_ARRIVALS);
  return (
    <View>
      <PlaceHeader
        eyebrow={t('map.kind.stop')}
        title={placeTitle(place, t)}
        eta={eta}
        onClose={onClose}
      />

      {lines.length ? (
        <>
          <Eyebrow className="mt-4">{t('map.bus.next')}</Eyebrow>
          {shown.length ? (
            <Group className="mt-2">
              {shown.map((a, i) => (
                <ArrivalRow key={`${a.line}-${a.at}`} arrival={a} first={i === 0} />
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
          {activeLine ? (
            <Text variant="footnote" className="mt-2 text-muted-foreground">
              {`${activeLine} · ${lineNames[activeLine] ?? ''}`}
            </Text>
          ) : null}
          <SourceNote date={sourceDate} />
        </>
      ) : (
        <Muted className="mt-2">{t('map.bus.noLines')}</Muted>
      )}

      <RouteActions onGo={onGo} onFrom={onFrom} />
    </View>
  );
};

const ArrivalRow = ({ arrival: a, first }: { arrival: Arrival; first: boolean }) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  return (
    <GroupRow first={first}>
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
      <View className="items-end">
        <Text className="text-[15px] font-semibold" style={tabular}>
          {arrivalLabel(a.inMinutes, t)}
        </Text>
        <Text className="text-[12px] text-muted-foreground" style={tabular}>
          {formatClockMin(a.at)}
        </Text>
      </View>
    </GroupRow>
  );
};
