import { useMemo, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { Group, Row } from '@/ui/grouped-list';
import { SectionHeader } from '@/ui/section-header';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useMoodleStore } from '../hooks/use-moodle-store';
import { moodleSectionTitle } from '../utils/display-names';
import { openMoodleMaterial } from '../utils/open-moodle-material';

const formatFileSize = (bytes?: number) => {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
};

const KIND_KEY = {
  file: 'moodle.materials.file',
  url: 'moodle.materials.link',
  page: 'moodle.materials.page',
} as const;

export function MoodleMaterialsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const [query, setQuery] = useState('');

  const subject = useEnvironmentStore((s) => s.subjects?.find((item) => item.id === id));
  const topics = useMoodleStore((s) => (id ? s.materialsBySubjectId[id] : undefined)) ?? [];

  const filteredTopics = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return topics;
    return topics
      .map((topic) => ({
        ...topic,
        items: topic.items.filter(
          (item) => item.name.toLowerCase().includes(q) || topic.title.toLowerCase().includes(q)
        ),
      }))
      .filter((topic) => topic.items.length > 0);
  }, [topics, query]);

  const totalFiles = useMemo(
    () => topics.reduce((sum, topic) => sum + topic.items.length, 0),
    [topics]
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: subject
            ? t('moodle.materials.titleWithCode', { code: subject.code })
            : t('moodle.materials.title'),
        }}
      />
      <ScrollView
        className="flex-1 bg-background"
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        contentContainerClassName="px-4 pt-3 pb-24">
        <View className="mb-5 flex-row items-center gap-2 rounded-xl bg-card px-3 py-2.5">
          <Ionicons name="search" size={18} color={colors.grey} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('moodle.materials.searchPlaceholder', { count: totalFiles })}
            placeholderTextColor={colors.grey}
            clearButtonMode="while-editing"
            style={{ flex: 1, fontSize: 16, color: colors.foreground }}
          />
        </View>

        {filteredTopics.length === 0 ? (
          <View className="items-center py-12">
            <Text className="text-[15px] text-muted-foreground">
              {query.trim() ? t('moodle.materials.noResults') : t('moodle.materials.empty')}
            </Text>
          </View>
        ) : (
          <View className="gap-7">
            {filteredTopics.map((topic) => (
              <View key={topic.sectionId}>
                <SectionHeader
                  className="px-1"
                  title={moodleSectionTitle(topic.title)}
                  detail={`${topic.items.length}`}
                />
                <Group>
                  {topic.items.map((item) => {
                    const size = formatFileSize(item.sizeBytes);
                    const subtitle = [t(KIND_KEY[item.kind]), size].filter(Boolean).join(' · ');
                    return (
                      <Row
                        key={item.id}
                        title={item.name}
                        subtitle={subtitle}
                        chevron
                        onPress={() => {
                          Haptics.selectionAsync();
                          openMoodleMaterial(item).catch(() => {});
                        }}
                      />
                    );
                  })}
                </Group>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </>
  );
}
