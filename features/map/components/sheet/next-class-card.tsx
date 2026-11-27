import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useBrand } from '@/theme/brand';
import { Text } from '@/ui/text';

import type { WalkEta } from '../../types';
import type { NextClass } from '../../utils/next-class';
import { ActionButton, Eyebrow, Muted, tabular } from './card-ui';

/** Sem nada selecionado: a aula de agora (ou a próxima de hoje) e como chegar nela. */
export const NextClassCard = ({
  next,
  eta,
  onGo,
}: {
  next: NextClass;
  eta: WalkEta | undefined;
  /** Sem prédio encontrado no mapa não há rota. */
  onGo: (() => void) | null;
}) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const { subject, time } = next.slot;
  const where = [time.center, time.room].filter(Boolean).join(' · ');
  return (
    <View>
      <Eyebrow>
        {next.ongoing
          ? t('map.classNow', { time: time.endTime })
          : t('map.nextClass', { time: time.startTime })}
      </Eyebrow>
      <Text
        className="mt-0.5 text-[20px] leading-7 font-bold tracking-tight"
        style={[tabular, { color: brand.ink }]}>
        {subject.code}
      </Text>
      <Text variant="subhead" numberOfLines={1} className="text-muted-foreground">
        {subject.name}
      </Text>
      <Muted className="mt-0.5">
        {where}
        {eta ? ` · ${t('map.walkShort', { minutes: eta.minutes })}` : ''}
      </Muted>
      {onGo ? (
        <View className="mt-3.5 flex-row">
          <ActionButton title={t('map.howToGet')} onPress={onGo} />
        </View>
      ) : null}
    </View>
  );
};
