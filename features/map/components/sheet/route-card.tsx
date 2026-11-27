import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useBrand } from '@/theme/brand';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

import type { MapPlace, RouteField, RouteResult, RouteStep } from '../../types';
import { formatDistance } from '../../utils/geo';
import { placeTitle, stepText } from '../../utils/labels';
import { CloseButton, Eyebrow, Group, GroupRow, Muted, tabular } from './card-ui';

const EARLY_COLOR = '#1E8E3E';
const LATE_COLOR = '#C4320A';

const STEP_ICON: Record<RouteStep['icon'], keyof typeof Ionicons.glyphMap> = {
  straight: 'arrow-up',
  left: 'arrow-undo',
  right: 'arrow-redo',
  stairs: 'trending-up',
};

/** Rota a pé: resumo (tempo, chegada), campos de origem/destino e passo a passo. */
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
  onField: (f: RouteField) => void;
  /** Recolhido: só o resumo, para o percurso aparecer no mapa. */
  collapsed: boolean;
  onToggle: () => void;
}) => {
  const { t } = useTranslation();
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
        <RouteSummary route={route} arriveAt={arriveAt} verdict={verdict} />
      ) : (
        <Muted className="-mt-1">
          {missing ? t('map.route.pickHint') : computing ? '' : t('map.route.none')}
        </Muted>
      )}
      {route && from && to ? <StepsToggle to={to} compact={compact} onToggle={onToggle} /> : null}
      {compact ? null : <RouteFields from={from} to={to} onField={onField} />}
      {route && to && !compact ? <RouteSteps route={route} to={to} /> : null}
    </View>
  );
};

const RouteSummary = ({
  route,
  arriveAt,
  verdict,
}: {
  route: RouteResult;
  arriveAt: string | null;
  verdict: { early: boolean; minutes: number } | null;
}) => {
  const { t, i18n } = useTranslation();
  return (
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
          style={{ color: verdict.early ? EARLY_COLOR : LATE_COLOR }}>
          {verdict.early
            ? t('map.route.early', { minutes: verdict.minutes })
            : t('map.route.late', { minutes: verdict.minutes })}
        </Text>
      ) : (
        <Muted>{route.stairs ? t('map.route.stairs') : t('map.route.noStairs')}</Muted>
      )}
    </>
  );
};

const StepsToggle = ({
  to,
  compact,
  onToggle,
}: {
  to: MapPlace;
  compact: boolean;
  onToggle: () => void;
}) => {
  const { t } = useTranslation();
  const brand = useBrand();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onToggle}
      hitSlop={6}
      className="mt-2.5 flex-row items-center gap-1.5 active:opacity-60">
      <Text numberOfLines={1} className="flex-1 text-[14px] text-muted-foreground">
        {compact ? `→ ${placeTitle(to, t)}` : ''}
      </Text>
      <Text className="text-[14px] font-semibold" style={{ color: brand.ink }}>
        {compact ? t('map.route.showSteps') : t('map.route.hideSteps')}
      </Text>
      <Ionicons name={compact ? 'chevron-up' : 'chevron-down'} size={14} color={brand.ink} />
    </Pressable>
  );
};

const RouteFields = ({
  from,
  to,
  onField,
}: {
  from: MapPlace | null;
  to: MapPlace | null;
  onField: (f: RouteField) => void;
}) => {
  const { t } = useTranslation();
  const brand = useBrand();
  return (
    <Group>
      {(['from', 'to'] as const).map((field, i) => {
        const p = field === 'from' ? from : to;
        return (
          <GroupRow key={field} first={i === 0} onPress={() => onField(field)}>
            <Text className="w-[38px] text-[13px] text-muted-foreground">
              {t(`map.route.${field}`)}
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
  );
};

const RouteSteps = ({ route, to }: { route: RouteResult; to: MapPlace }) => {
  const { t, i18n } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const divider = { borderTopWidth: 0.5, borderTopColor: colors.grey4 };
  return (
    <View className="mt-3">
      {route.steps.map((s, i) => (
        <View key={i} className="flex-row gap-3 py-2.5" style={i ? divider : undefined}>
          <View className="w-[22px] items-center pt-0.5">
            <Ionicons name={STEP_ICON[s.icon]} size={15} color={colors.grey2} />
          </View>
          <View className="flex-1">
            <Text className="text-[14px]">{stepText(s, t)}</Text>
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
      <View className="flex-row gap-3 py-2.5" style={divider}>
        <View className="w-[22px] items-center pt-1">
          <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: brand.ink }} />
        </View>
        <Text className="flex-1 text-[14px]">
          {t('map.route.arrive', { place: to.short ?? placeTitle(to, t) })}
        </Text>
      </View>
    </View>
  );
};
