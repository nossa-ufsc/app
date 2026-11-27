import { Platform, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { withUniwind } from 'uniwind';

const StyledSafeAreaView = withUniwind(SafeAreaView);
const isAndroid = Platform.OS === 'android';

/** `label` é o que o leitor de tela fala (o botão só tem o ícone "+"). */
export const Fab = ({ onPress, label }: { onPress: () => void; label: string }) => {
  return (
    // Anchored to the bottom-right corner only — a full-screen overlay with
    // pointerEvents="box-none" blocks scrolling on Android.
    <StyledSafeAreaView
      edges={isAndroid ? [] : ['bottom']}
      pointerEvents="box-none"
      className="absolute right-0 bottom-0">
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        className="m-6 h-14 w-14 items-center justify-center rounded-full bg-primary shadow-lg shadow-primary/20">
        <Ionicons name="add" size={24} color="white" />
      </Pressable>
    </StyledSafeAreaView>
  );
};
