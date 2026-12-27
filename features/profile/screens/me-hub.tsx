import { useMemo } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';

import { Container } from '@/ui/container';
import { Text } from '@/ui/text';
import { Group, Row } from '@/ui/grouped-list';
import { SectionHeader } from '@/ui/section-header';
import { useSubjectTones } from '@/ui/subject-tones';
import { formatSubjectLabel } from '@/utils/subjects';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import { summarizeSchedule } from '@/features/subjects/utils/schedule-summary';
import type { Campus, Subject } from '@/types';
import { useMyProfile } from '../hooks/use-my-profile';
import { UserAvatar } from '../components/user-avatar';

/**
 * Tela que abre pelo avatar da Home: o perfil numa linha e, logo abaixo, todas
 * as matérias do semestre. As matérias ficam aqui (e não no perfil público)
 * porque são dado do aparelho: ninguém mais vê a grade de quem abre o perfil.
 *
 * `subjectsOnly` é a aba Matérias: o cabeçalho dela já tem o título e o botão de editar.
 */
export const MeHubScreen = ({ subjectsOnly = false }: { subjectsOnly?: boolean }) => {
  const { t } = useTranslation();
  const { profile } = useMyProfile();
  const subjects = useEnvironmentStore((state) => state.subjects);

  const { active, hidden } = useMemo(() => {
    const all = subjects ?? [];
    return { active: all.filter((s) => !s.ignored), hidden: all.filter((s) => s.ignored) };
  }, [subjects]);

  const meta = profile
    ? [profile.course, profile.campus ? CAMPUS_LABELS[profile.campus as Campus] : null]
        .filter(Boolean)
        .join(' · ')
    : '';

  const push = (href: Parameters<typeof router.push>[0]) => {
    Haptics.selectionAsync();
    router.push(href);
  };

  return (
    <Container scrollable className="px-4" contentClassName="gap-8 pt-2 pb-10">
      {profile && !subjectsOnly ? (
        <Group>
          <Row
            title={profile.displayName}
            subtitle={meta || t('profile.viewProfile')}
            leading={
              <UserAvatar
                name={profile.displayName}
                avatarUrl={profile.avatarUrl}
                size={48}
                verified={profile.badges.includes('verified_ufsc')}
              />
            }
            chevron
            onPress={() => push('/profile/me')}
          />
        </Group>
      ) : null}

      <View>
        {subjectsOnly ? null : (
          <SectionHeader
            className="mb-2 px-4"
            title={t('profile.hub.subjects')}
            action={active.length + hidden.length > 0 ? t('profile.edit') : undefined}
            onAction={() => push('/manage-subjects')}
          />
        )}
        {active.length > 0 ? (
          <Group>
            {active.map((subject) => (
              <SubjectRow key={subject.id} subject={subject} />
            ))}
          </Group>
        ) : (
          <Group footer={hidden.length === 0 ? t('subjects.emptySubtitle') : undefined}>
            <Row title={t('subjects.addSubject')} tint onPress={() => push('/add-subject')} />
          </Group>
        )}
      </View>

      {hidden.length > 0 ? (
        <View>
          <SectionHeader className="mb-2 px-4" title={t('profile.hub.hiddenSubjects')} />
          <Group>
            {hidden.map((subject) => (
              <SubjectRow key={subject.id} subject={subject} />
            ))}
          </Group>
        </View>
      ) : null}
    </Container>
  );
};

/** Fio na cor da matéria (a mesma da Home e da grade), nome, código/turma e os dias de aula. */
const SubjectRow = ({ subject }: { subject: Subject }) => {
  const { t } = useTranslation();
  const tones = useSubjectTones();
  const needsClassGroup = !!subject.pendingClassGroupOptions?.length;
  const weekdays = t('common.weekdaysAbbr', { returnObjects: true }) as string[];
  const schedule = summarizeSchedule(subject.schedule, weekdays);

  return (
    <Row
      title={subject.name || subject.code}
      subtitle={
        needsClassGroup ? t('subjects.pickClassGroupShort') : formatSubjectLabel(subject, t)
      }
      leading={
        <View
          className="w-[3px] self-stretch rounded-full"
          style={{ backgroundColor: subject.ignored ? 'transparent' : tones(subject.id).ink }}
        />
      }
      chevron
      onPress={() => {
        Haptics.selectionAsync();
        if (needsClassGroup) {
          router.push({
            pathname: '/add-subject',
            params: { code: subject.code, replaceId: subject.id },
          });
        } else {
          router.push({ pathname: '/subject/[id]', params: { id: subject.id } });
        }
      }}>
      {schedule && !needsClassGroup ? (
        <Text
          className="mt-0.5 text-[13px] leading-[18px] text-muted-foreground"
          style={{ fontVariant: ['tabular-nums'] }}
          numberOfLines={1}>
          {schedule}
        </Text>
      ) : null}
    </Row>
  );
};
