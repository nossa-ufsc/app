import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';
import { View, type LayoutChangeEvent } from 'react-native';

import type { MapFilter, RouteField } from '../../types';
import { FilterChips } from './filter-chips';
import { SearchField, type SearchFieldRef } from './search-field';

/** Busca e filtros no topo do mapa. A busca vira "De onde?"/"Para onde?" ao montar uma rota. */
export const MapTopBar = forwardRef<
  SearchFieldRef,
  {
    query: string;
    onQuery: (q: string) => void;
    onSearchFocus: () => void;
    picking: RouteField | null;
    filter: MapFilter;
    onFilter: (f: MapFilter) => void;
    unitLabel?: string;
    onPressUnit: () => void;
    onLayout: (e: LayoutChangeEvent) => void;
  }
>(
  (
    { query, onQuery, onSearchFocus, picking, filter, onFilter, unitLabel, onPressUnit, onLayout },
    ref
  ) => {
    const { t } = useTranslation();
    const placeholder =
      picking === 'from'
        ? t('map.searchFrom')
        : picking === 'to'
          ? t('map.searchTo')
          : t('map.search');
    return (
      <View className="gap-2 px-3 pt-2" pointerEvents="box-none" onLayout={onLayout}>
        <SearchField
          ref={ref}
          value={query}
          onChangeText={onQuery}
          onFocus={onSearchFocus}
          onClear={() => onQuery('')}
          placeholder={placeholder}
        />
        <FilterChips
          value={filter}
          onChange={onFilter}
          unitLabel={unitLabel}
          onPressUnit={onPressUnit}
        />
      </View>
    );
  }
);
MapTopBar.displayName = 'MapTopBar';
