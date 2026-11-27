// Partes comuns aos cards de um lugar (prédio ou ponto): cabeçalho e ações de rota.

import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { WalkEta } from '../../types';
import { formatDistance } from '../../utils/geo';
import { ActionButton, CardTitle, CloseButton, Eyebrow, Muted } from './card-ui';

export const PlaceHeader = ({
  eyebrow,
  title,
  eta,
  onClose,
}: {
  eyebrow: string;
  title: string;
  eta: WalkEta | undefined;
  onClose: () => void;
}) => {
  const { t, i18n } = useTranslation();
  return (
    <View className="flex-row items-start gap-3">
      <View className="min-w-0 flex-1">
        <Eyebrow>{eyebrow}</Eyebrow>
        <CardTitle>{title}</CardTitle>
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
  );
};

/** "Ir para cá" e "Sair daqui". */
export const RouteActions = ({ onGo, onFrom }: { onGo: () => void; onFrom: () => void }) => {
  const { t } = useTranslation();
  return (
    <View className="mt-3.5 flex-row gap-2.5">
      <ActionButton title={t('map.goHere')} onPress={onGo} />
      <ActionButton title={t('map.leaveFrom')} tone="tonal" onPress={onFrom} />
    </View>
  );
};
