import { useCallback, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { useAction, useConvexAuth, useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { usePostHog } from 'posthog-react-native';
import * as Haptics from 'expo-haptics';

import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import { Text } from '@/ui/text';
import { Group, Row } from '@/ui/grouped-list';
import { SectionHeader } from '@/ui/section-header';
import { useActionSheet } from '@/ui/action-sheet';
import { useToast } from '@/ui/toast';
import type { Subject } from '@/types';
import { communityErrorMessage, moderationMessage } from '@/features/community/utils/community';
import { useGuidelinesGate } from '@/features/community/hooks/use-guidelines-gate';
import type { CustomItem } from '../types';
import { weightLabel } from '../utils/format';

const REPORT_REASONS = ['harassment', 'sexual', 'political', 'spam', 'other'] as const;

type SchemeItems = { name: string; weight: number }[];

const SCHEME_ERRORS: Record<string, string> = {
  SCHEME_ITEMS: 'grades.suggestions.errors.items',
  SCHEME_NAME: 'grades.suggestions.errors.name',
  SCHEME_WEIGHT: 'grades.suggestions.errors.weight',
  SCHEME_UNDER_REVIEW: 'grades.suggestions.errors.underReview',
  NOT_ENROLLED: 'grades.suggestions.errors.notEnrolled',
};

const errorMessage = (t: Parameters<typeof communityErrorMessage>[0], error: unknown) => {
  const code = error instanceof ConvexError ? (error.data?.code as string | undefined) : undefined;
  return (code && SCHEME_ERRORS[code] && t(SCHEME_ERRORS[code])) || communityErrorMessage(t, error);
};

const summary = (items: SchemeItems) =>
  items.map((item) => `${item.name} ${weightLabel(item.weight)}`).join(' · ');

const people = (t: TFunction, count: number) =>
  count <= 0 ? t('grades.suggestions.nobodyUses') : t('grades.suggestions.peopleUse', { count });

/** Sugestões da turma (só aparece com sessão e matrícula com turma no semestre atual). */
export const useClassSchemes = (subject: Subject) => {
  const { isAuthenticated } = useConvexAuth();
  return useQuery(
    api.gradeSchemes.listForSubject,
    isAuthenticated && subject.code ? { subjectCode: subject.code } : 'skip'
  );
};

/**
 * Lista das sugestões de pesos da turma, para quem não tem os pesos no Moodle. Usar
 * copia pro plano local (a pessoa muda o que quiser depois).
 */
export const ClassSuggestions = ({
  subject,
  onUse,
}: {
  subject: Subject;
  /** Copia pro plano local; `false` se a pessoa desistiu (ex.: perderia notas). */
  onUse: (items: SchemeItems, schemeId: Id<'gradeSchemes'>) => Promise<boolean>;
}) => {
  const { t } = useTranslation();
  const data = useClassSchemes(subject);
  const adopt = useMutation(api.gradeSchemes.adoptGradeScheme);
  const report = useMutation(api.reports.reportContent);
  const { show: showActionSheet } = useActionSheet();
  const toast = useToast();
  const posthog = usePostHog();

  const use = useCallback(
    async (scheme: { _id: Id<'gradeSchemes'>; items: SchemeItems }) => {
      Haptics.selectionAsync();
      if (!(await onUse(scheme.items, scheme._id))) return;
      posthog.capture('grade_scheme_adopted');
      // Só conta pra ordenar a lista; se falhar, o plano local já está certo.
      adopt({ schemeId: scheme._id }).catch(() => {});
    },
    [adopt, onUse, posthog]
  );

  const open = useCallback(
    (scheme: { _id: Id<'gradeSchemes'>; items: SchemeItems }) =>
      showActionSheet({
        title: t('grades.suggestions.sheetTitle'),
        message: summary(scheme.items),
        primary: { label: t('grades.suggestions.use'), onPress: () => use(scheme) },
        actions: [
          {
            label: t('community.report.action'),
            icon: 'flag-outline',
            destructive: true,
            onPress: () =>
              showActionSheet({
                title: t('community.report.action'),
                actions: REPORT_REASONS.map((reason) => ({
                  label: t(`community.report.reasons.${reason}`),
                  onPress: async () => {
                    try {
                      const res = await report({
                        targetType: 'gradeScheme',
                        targetId: scheme._id,
                        reason,
                      });
                      toast.show({
                        message: res.alreadyReported
                          ? t('community.report.already')
                          : t('community.report.thanksTitle'),
                        icon: 'flag-outline',
                      });
                    } catch (error) {
                      Alert.alert(t('common.error'), errorMessage(t, error));
                    }
                  },
                })),
              }),
          },
        ],
      }),
    [report, showActionSheet, t, toast, use]
  );

  if (!data || data.schemes.length === 0) return null;

  return (
    <View>
      <SectionHeader className="px-1" title={t('grades.suggestions.title')} />
      <Group>
        {data.schemes.map((scheme) => (
          <Row
            key={scheme._id}
            title={summary(scheme.items)}
            subtitle={scheme.adoptedByMe ? t('grades.suggestions.youUse') : people(t, scheme.adoptionsCount)}
            onPress={() => open(scheme)}
            chevron
          />
        ))}
      </Group>
    </View>
  );
};

/** A mesma conta de `normalizeSchemeItems` no servidor, pra saber se a sugestão já é essa. */
const schemeFingerprint = (items: SchemeItems) => {
  const total = items.reduce((acc, item) => acc + item.weight, 0) || 1;
  return items
    .map((item) => {
      const name = item.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
      return `${name}=${(Math.round((item.weight / total) * 1000) / 10).toFixed(1)}`;
    })
    .sort()
    .join('|');
};

/** Sugerir os próprios pesos pra turma, ou tirar a sugestão do ar. */
export const ShareSchemeRow = ({ subject, items }: { subject: Subject; items: CustomItem[] }) => {
  const { t } = useTranslation();
  const data = useClassSchemes(subject);
  const share = useAction(api.gradeSchemes.shareGradeScheme);
  const remove = useMutation(api.gradeSchemes.removeGradeScheme);
  const ensureGuidelines = useGuidelinesGate();
  const { confirm } = useActionSheet();
  const toast = useToast();
  const posthog = usePostHog();
  const [busy, setBusy] = useState(false);
  // Trava síncrona: toque duplo (ou durante o sheet das regras) não envia duas vezes.
  const running = useRef(false);

  // Sem sessão ou sem turma (pós, matéria criada à mão): nada de sugestão.
  if (!data || items.length === 0) return null;
  const mine = data.myScheme?.status === 'active' ? data.myScheme : null;
  const underReview = data.myScheme?.status === 'hidden_by_reports';
  // Usando a sugestão de um colega sem mudar nada: sugerir de novo só repetiria a dele.
  const usingSameAsClass = data.schemes.some(
    (s) =>
      s.adoptedByMe &&
      schemeFingerprint(s.items) === schemeFingerprint(items.filter((i) => i.weight > 0))
  );
  const sameAsMine =
    Boolean(mine) &&
    schemeFingerprint(mine!.items) === schemeFingerprint(items.filter((i) => i.weight > 0));

  const submit = async () => {
    if (running.current) return;
    running.current = true;
    try {
      if (!(await ensureGuidelines())) return;
      setBusy(true);
      const result = await share({
        subjectCode: subject.code,
        // Peso 0 (substitutiva, bônus) não ajuda ninguém a montar a média.
        items: items
          .filter((item) => item.weight > 0)
          // A sugestão aceita nomes de até 40 letras.
          .map((item) => ({ name: item.name.trim().slice(0, 40).trim(), weight: item.weight })),
      });
      if (!result.ok) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert(t('grades.suggestions.shareFailed'), moderationMessage(t, result.moderation));
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      posthog.capture('grade_scheme_shared', { existing: result.existing });
      toast.show({
        message:
          result.existing && result.own
            ? t('grades.suggestions.alreadyYours')
            : result.existing
              ? t('grades.suggestions.alreadySuggested')
              : t('grades.suggestions.shared'),
        icon: 'people-outline',
      });
    } catch (error) {
      Alert.alert(t('common.error'), errorMessage(t, error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const unshare = async () => {
    if (!mine || running.current) return;
    running.current = true;
    try {
      const ok = await confirm({
        title: t('grades.suggestions.removeTitle'),
        message: t('grades.suggestions.removeMessage'),
        confirmLabel: t('grades.suggestions.removeConfirm'),
        destructive: true,
      });
      if (!ok) return;
      await remove({ schemeId: mine._id });
    } catch (error) {
      Alert.alert(t('common.error'), errorMessage(t, error));
    } finally {
      running.current = false;
    }
  };

  if (usingSameAsClass && !mine) return null;

  if (underReview) {
    return (
      <Group>
        <Row
          title={t('grades.suggestions.underReviewTitle')}
          subtitle={t('grades.suggestions.underReviewSubtitle')}
        />
      </Group>
    );
  }

  if (mine && sameAsMine) {
    const others = Math.max(0, mine.adoptionsCount - 1);
    return (
      <Group>
        <Row
          title={t('grades.suggestions.sharedTitle')}
          subtitle={
            others === 0
              ? t('grades.suggestions.nobodyUsed')
              : t('grades.suggestions.peopleUsed', { count: others })
          }
          onPress={unshare}
          accessory={<Text className="text-[15px] text-destructive">{t('grades.suggestions.remove')}</Text>}
        />
      </Group>
    );
  }

  return (
    <Group footer={t('grades.suggestions.privacyFooter')}>
      <Row
        title={
          busy
            ? t('grades.suggestions.sending')
            : mine
              ? t('grades.suggestions.update')
              : t('grades.suggestions.share')
        }
        tint
        onPress={busy ? undefined : submit}
      />
    </Group>
  );
};
