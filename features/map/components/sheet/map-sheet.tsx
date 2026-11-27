import { ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { useColorScheme } from '@/utils/use-color-scheme';

import type { SheetGesture } from '../../hooks/use-sheet-collapse';
import type { SheetView } from '../../hooks/use-sheet-view';
import { SheetCard, SheetPeek, hasPeek, type SheetActions } from './sheet-content';

/** Card flutuante de baixo do mapa, com alça para recolher quando o estado tem resumo. */
export const MapSheet = ({
  view,
  collapsed,
  actions,
  handleGesture,
  maxHeight,
  onLayout,
}: {
  view: SheetView;
  collapsed: boolean;
  actions: SheetActions;
  handleGesture: SheetGesture;
  maxHeight: number | undefined;
  onLayout: (e: LayoutChangeEvent) => void;
}) => {
  const { colors } = useColorScheme();
  const peekable = hasPeek(view);
  return (
    <View
      className="mx-2 mb-2 overflow-hidden rounded-[22px]"
      style={{
        backgroundColor: colors.card,
        maxHeight,
        shadowColor: '#000',
        shadowOpacity: 0.12,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: -2 },
        elevation: 8,
      }}
      onLayout={onLayout}>
      {peekable ? (
        <GestureDetector gesture={handleGesture}>
          <View className="items-center pt-2 pb-1">
            <View className="h-[5px] w-9 rounded-full" style={{ backgroundColor: colors.grey4 }} />
          </View>
        </GestureDetector>
      ) : (
        <View className="h-2" />
      )}
      <ScrollView
        bounces={false}
        contentContainerClassName="px-4 pt-2.5 pb-4"
        showsVerticalScrollIndicator={false}>
        {collapsed && peekable ? (
          <SheetPeek view={view} actions={actions} />
        ) : (
          <SheetCard view={view} collapsed={collapsed} actions={actions} />
        )}
      </ScrollView>
    </View>
  );
};
