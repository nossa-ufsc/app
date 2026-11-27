import { Ionicons } from '@expo/vector-icons';
import { forwardRef } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { useColorScheme } from '@/utils/use-color-scheme';

import { floatingShadow as shadow } from './floating-shadow';

export type SearchFieldRef = React.ComponentRef<typeof TextInput>;

export const SearchField = forwardRef<
  SearchFieldRef,
  {
    value: string;
    onChangeText: (s: string) => void;
    placeholder: string;
    onFocus: () => void;
    onClear: () => void;
  }
>(({ value, onChangeText, placeholder, onFocus, onClear }, ref) => {
  const { colors } = useColorScheme();
  return (
    <View
      className="h-10 flex-row items-center gap-2 rounded-xl px-3"
      style={[shadow, { backgroundColor: colors.card }]}>
      <Ionicons name="search" size={16} color={colors.grey2} />
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChangeText}
        onFocus={onFocus}
        placeholder={placeholder}
        placeholderTextColor={colors.grey2}
        returnKeyType="search"
        autoCorrect={false}
        clearButtonMode="never"
        className="flex-1 text-[16px]"
        style={{ color: colors.foreground, paddingVertical: 0 }}
      />
      {value ? (
        <Pressable hitSlop={8} onPress={onClear}>
          <Ionicons name="close-circle" size={17} color={colors.grey2} />
        </Pressable>
      ) : null}
    </View>
  );
});
SearchField.displayName = 'SearchField';
