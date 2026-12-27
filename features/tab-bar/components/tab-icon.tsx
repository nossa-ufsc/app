import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import type { AppTab } from '@/types';
import { ExpoImage } from '@/ui/image';
import { TAB_ICONS } from '../utils/tab-icons';

/** O mesmo ícone que a barra de verdade usa em cada sistema: SF Symbol no iOS, Ionicons no Android. */
export const TabIcon = ({
  tab,
  size,
  color,
  selected = false,
}: {
  tab: AppTab;
  size: number;
  color: string;
  /** No iOS, a versão preenchida da aba aberta. */
  selected?: boolean;
}) => {
  const { sf, ionicon } = TAB_ICONS[tab];
  if (Platform.OS !== 'ios') return <Ionicons name={ionicon} size={size} color={color} />;

  const name = typeof sf === 'string' ? sf : selected ? sf.selected : sf.default;
  return (
    <ExpoImage
      source={`sf:${name}`}
      tintColor={color}
      // `center` desenha no tamanho da fonte, como a barra: os símbolos têm larguras diferentes.
      contentFit="none"
      style={{
        width: Math.round(size * 1.6),
        height: Math.round(size * 1.3),
        fontSize: size,
        fontWeight: '500',
      }}
    />
  );
};
