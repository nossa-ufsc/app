import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { MapPlace, WalkEta } from '../../types';
import { placeKindLabel, placeTitle } from '../../utils/labels';
import { ActionButton, Muted } from './card-ui';
import { PlaceHeader, RouteActions } from './place-parts';

/** Prédio, lanchonete ou outro lugar selecionado. */
export const PlaceCard = ({
  place,
  eta,
  onClose,
  onGo,
  onFrom,
  onMenu,
}: {
  place: MapPlace;
  eta: WalkEta | undefined;
  onClose: () => void;
  onGo: () => void;
  onFrom: () => void;
  /** Só no RU: abre o cardápio. */
  onMenu?: () => void;
}) => {
  const { t } = useTranslation();
  const sigla = place.short && place.short !== place.name ? ` · ${place.short}` : '';
  return (
    <View>
      <PlaceHeader
        eyebrow={`${placeKindLabel(place, t)}${sigla}`}
        title={placeTitle(place, t)}
        eta={eta}
        onClose={onClose}
      />
      {place.poi?.where || place.poi?.hours ? (
        <View className="mt-2 gap-0.5">
          {place.poi.where ? <Muted>{place.poi.where}</Muted> : null}
          {place.poi.hours ? <Muted>{place.poi.hours}</Muted> : null}
        </View>
      ) : null}
      <RouteActions onGo={onGo} onFrom={onFrom} />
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
