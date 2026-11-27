import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';

import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';

import type { MapPlace } from '../types';

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Resultados: sem texto, só os lugares em destaque; com texto, tudo que casa com sigla ou nome. */
export function searchPlaces(places: MapPlace[], query: string, extra: MapPlace[] = []) {
  const q = norm(query.trim());
  const pool = [...extra, ...places];
  const list = q
    ? pool.filter((p) => norm(`${p.short ?? ''} ${p.name}`).includes(q))
    : pool.filter((p) => p.kind === 'me' || (p.category && !p.parent));
  return list.slice(0, 40);
}

export const SearchResults = ({
  results,
  onPick,
}: {
  results: MapPlace[];
  onPick: (p: MapPlace) => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const subtitle = (p: MapPlace) =>
    p.kind === 'me'
      ? ''
      : p.kind === 'stop'
        ? t('map.kind.stop')
        : p.category
          ? t(`map.kind.${p.category}`)
          : t(p.campus === false ? 'map.kind.offCampus' : 'map.kind.building');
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
              <Text className="text-[13px] text-muted-foreground">{subtitle(p)}</Text>
            </Pressable>
          ))
        ) : (
          <Text className="p-3.5 text-[15px] text-muted-foreground">{t('map.noResults')}</Text>
        )}
      </ScrollView>
    </View>
  );
};
