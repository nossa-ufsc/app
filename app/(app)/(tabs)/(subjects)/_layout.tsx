import { getSettingsHeaderItems, getTabHeaderOptions, HeaderButton } from '@/ui/header-button';
import { getHeaderTitleItems, HeaderTitle } from '@/ui/header-title';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';

const openSettings = () => router.push('/modal');
const editSubjects = () => {
  Haptics.selectionAsync();
  router.push('/manage-subjects');
};

export default function SubjectsTabLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
  const { t } = useTranslation();
  const hasSubjects = useEnvironmentStore((state) => !!state.subjects?.length);

  return (
    <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
      <Stack.Screen
        name="subjects"
        options={{
          ...getTabHeaderOptions(colors),
          headerLeft: () => <HeaderTitle title={t('tabs.subjects')} />,
          unstable_headerLeftItems: () => getHeaderTitleItems(t('tabs.subjects')),
          headerRight: () => (
            <View className="flex-row items-center gap-4">
              {hasSubjects ? (
                <Pressable
                  accessibilityLabel={t('subjects.editSubjects')}
                  hitSlop={8}
                  onPress={editSubjects}>
                  <Ionicons name="pencil" size={22} color={colors.primary} />
                </Pressable>
              ) : null}
              <HeaderButton onPress={openSettings} />
            </View>
          ),
          unstable_headerRightItems: () => [
            ...(hasSubjects
              ? [
                  {
                    type: 'button' as const,
                    label: t('subjects.editSubjects'),
                    icon: { type: 'sfSymbol' as const, name: 'pencil' as const },
                    onPress: editSubjects,
                  },
                ]
              : []),
            ...getSettingsHeaderItems(openSettings),
          ],
        }}
      />
    </Stack>
  );
}

const SCREEN_OPTIONS = {
  headerShadowVisible: false,
} as const;
