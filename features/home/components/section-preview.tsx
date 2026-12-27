import { useMemo } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';

import type { HomeLayouts, HomeSection } from '@/types';
import {
  getSampleClassDay,
  getSampleClassWeek,
  getSampleEvents,
  getSampleMenu,
  getSamplePosts,
  SAMPLE_SUBJECTS,
} from '../utils/home-samples';
import { ClassList, NextClass } from './class-list';
import { ClassWeek } from './class-week';
import { PostList } from './sections/community-section';
import { EventPreviews } from './sections/events-section';
import { MenuContent } from './sections/menu-section';
import { useLargeText } from './sections/use-large-text';

/**
 * Prévia de um layout com os componentes da própria tela inicial e dados de exemplo: nas férias,
 * no fim de semana ou com o RU fechado, os dados reais deixariam as opções vazias.
 */
export const SectionPreview = <S extends HomeSection>({
  section,
  layout,
}: {
  section: S;
  layout: HomeLayouts[S];
}) => {
  switch (section) {
    case 'classes':
      return <ClassesPreview layout={layout as HomeLayouts['classes']} />;
    case 'menu':
      return <MenuPreview layout={layout as HomeLayouts['menu']} />;
    case 'events':
      return <EventsPreview layout={layout as HomeLayouts['events']} />;
    default:
      return <CommunityPreview layout={layout as HomeLayouts['community']} />;
  }
};

const ClassesPreview = ({ layout }: { layout: HomeLayouts['classes'] }) => {
  const largeText = useLargeText();
  return (
    <View className="px-5">
      {layout === 'week' && !largeText ? (
        <ClassWeek days={getSampleClassWeek()} subjects={SAMPLE_SUBJECTS} />
      ) : layout === 'next' ? (
        <NextClass data={getSampleClassDay()} subjects={SAMPLE_SUBJECTS} />
      ) : (
        <ClassList data={getSampleClassDay()} subjects={SAMPLE_SUBJECTS} />
      )}
    </View>
  );
};

const MenuPreview = ({ layout }: { layout: HomeLayouts['menu'] }) => (
  <View className="px-5">
    <MenuContent {...getSampleMenu()} layout={layout} />
  </View>
);

const EventsPreview = ({ layout }: { layout: HomeLayouts['events'] }) => {
  const { t } = useTranslation();
  const events = useMemo(() => getSampleEvents(t, new Date()), [t]);
  return <EventPreviews events={events} isLoading={false} layout={layout} />;
};

const CommunityPreview = ({ layout }: { layout: HomeLayouts['community'] }) => {
  const { t } = useTranslation();
  const posts = useMemo(() => getSamplePosts(t, Date.now()), [t]);
  return (
    <View className="px-5">
      <PostList posts={posts} isLoading={false} titlesOnly={layout === 'titles'} />
    </View>
  );
};
