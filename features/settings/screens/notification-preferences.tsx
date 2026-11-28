import { ScrollView, Switch } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { Container } from '@/ui/container';
import { Text } from '@/ui/text';
import { Group, Row } from '@/ui/grouped-list';
import { useMyProfile } from '@/features/profile/hooks/use-my-profile';
import { useColorScheme } from '@/utils/use-color-scheme';

const PUSH_CATEGORIES = ['replies', 'votes', 'classroom'] as const;

export const NotificationPreferencesScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { profile } = useMyProfile();
  const setPushPref = useMutation(api.users.setPushPref).withOptimisticUpdate(
    (store, { category, enabled }) => {
      const me = store.getQuery(api.users.me, {});
      if (me)
        store.setQuery(
          api.users.me,
          {},
          { ...me, pushPrefs: { ...me.pushPrefs, [category]: enabled } }
        );
    }
  );
  // Só existe no perfil do servidor (convidado e modo offline não têm push da comunidade).
  const pushPrefs = profile && 'pushPrefs' in profile ? profile.pushPrefs : null;

  return (
    <Container>
      <ScrollView
        className="flex-1"
        contentContainerClassName="px-4 pt-5 pb-10"
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="automatic">
        {pushPrefs ? (
          <Group>
            {PUSH_CATEGORIES.map((key) => (
              <Row
                key={key}
                title={t(`settings.communityPush.${key}`)}
                accessory={
                  <Switch
                    value={pushPrefs[key]}
                    onValueChange={(enabled) => {
                      setPushPref({ category: key, enabled }).catch((error) =>
                        console.warn('Failed to update push preference:', error)
                      );
                    }}
                    trackColor={{ false: colors.grey, true: colors.primary }}
                  />
                }>
                {key !== 'replies' && (
                  <Text className="mt-0.5 text-[15px] leading-5 text-muted-foreground">
                    {t(`settings.communityPushHints.${key}`)}
                  </Text>
                )}
              </Row>
            ))}
          </Group>
        ) : null}
      </ScrollView>
    </Container>
  );
};
