import { i18n } from '@/utils/i18n';

import { MOODLE_FALLBACK_NAMES } from '../api/moodle-client';

/** Traduz os nomes que o parser grava quando o Moodle não manda um. */
export const moodleGroupName = (name: string, categoryId: string) => {
  if (categoryId === 'root') {
    return i18n.t('grades.items');
  }
  return name === MOODLE_FALLBACK_NAMES.group ? i18n.t('moodle.gradeGroupFallback') : name;
};

export const moodleSectionTitle = (title: string) =>
  !title || title === MOODLE_FALLBACK_NAMES.section
    ? i18n.t('moodle.materials.generalSection')
    : title;
