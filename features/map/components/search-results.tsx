import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';

import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

import type { MapPlace } from '../types';
import { placeKindLabel } from '../utils/labels';

/** Lista da busca, logo abaixo da barra de cima. */
export const SearchResults = ({
  results,
  onPick,
}: {
  results: MapPlace[];
  onPick: (p: MapPlace) => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  return (
    <View
      className="max-h-[340px] overflow-hidden rounded-xl"
      style={{
        backgroundColor: colors.card,
        shadowColor: '#000',
        shadowOpacity: 0.14,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
        elevation: 6,
      }}>
      <ScrollView keyboardShouldPersistTaps="handled">
        {results.length ? (
          results.map((p, i) => (
            <Pressable
              key={p.id}
              onPress={() => onPick(p)}
              className="flex-row items-baseline gap-2.5 px-3.5 py-2.5 active:opacity-60"
              style={i ? { borderTopWidth: 0.5, borderTopColor: colors.grey4 } : undefined}>
              <Text numberOfLines={1} className="flex-1 text-[15px] font-semibold">
                {p.short && p.short !== p.name ? `${p.short} · ${p.name}` : p.name}
              </Text>
              <Text className="text-[13px] text-muted-foreground">
                {p.kind === 'me' ? '' : placeKindLabel(p, t)}
              </Text>
            </Pressable>
          ))
        ) : (
          <Text className="p-3.5 text-[15px] text-muted-foreground">{t('map.noResults')}</Text>
        )}
      </ScrollView>
    </View>
  );
};
