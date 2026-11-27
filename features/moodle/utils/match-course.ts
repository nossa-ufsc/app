import type { Subject } from '@/types';
import type { MoodleCourse } from '../api/moodle-client';

interface ParsedCourseIdentity {
  code: string;
  classGroups: string[];
  semester: number | null;
}

/**
 * Faz o parse do padrão de nomes dos cursos no Moodle da UFSC:
 * - `INE5643-07238 (20241) - Data Warehouse`
 * - `EGC5018-08238/08304/09318 (20252) - Introdução a Gestão da Inovação`
 */
export const parseMoodleCourseName = (name: string): ParsedCourseIdentity | null => {
  const match = name
    .trim()
    .match(/^([A-Z]{2,5}\d{3,5})-([A-Z0-9/]+)\s*(?:\((\d{5})\))?/i);
  if (!match) return null;

  const code = match[1].toUpperCase();
  const classGroups = match[2]
    .split('/')
    .map((g) => g.trim().toUpperCase())
    .filter(Boolean);
  const semester = match[3] ? Number.parseInt(match[3], 10) : null;

  return { code, classGroups, semester };
};

const normalize = (value: string) => value.trim().toUpperCase();

/**
 * Associa cada `Subject` do CAGR ao curso correspondente no Moodle.
 * Prioridade:
 * 1) código + turma + semestre exatos
 * 2) código + semestre exatos (quando a turma mudou ou foi agrupada)
 * 3) código + turma exatos (mais recente por semestre/id)
 */
export const matchSubjectsToMoodleCourses = (
  subjects: Subject[],
  courses: MoodleCourse[],
  currentSemester: number | null
): Record<string, MoodleCourse> => {
  const parsed = courses
    .map((course) => ({
      course,
      identity:
        parseMoodleCourseName(course.fullname) ?? parseMoodleCourseName(course.shortname),
    }))
    .filter(
      (entry): entry is { course: MoodleCourse; identity: ParsedCourseIdentity } =>
        entry.identity !== null
    );

  const result: Record<string, MoodleCourse> = {};

  for (const subject of subjects) {
    const code = normalize(subject.code);
    const classGroup = normalize(subject.classGroup);
    if (!code) continue;

    const sameCode = parsed.filter((entry) => entry.identity.code === code);
    if (sameCode.length === 0) continue;

    const exact =
      sameCode.find(
        (e) =>
          e.identity.classGroups.includes(classGroup) &&
          (currentSemester === null || e.identity.semester === currentSemester)
      ) ??
      (currentSemester !== null
        ? sameCode.find((e) => e.identity.semester === currentSemester)
        : undefined) ??
      sameCode
        .filter((e) => e.identity.classGroups.includes(classGroup))
        .sort((a, b) => (b.identity.semester ?? 0) - (a.identity.semester ?? 0))[0] ??
      sameCode.sort((a, b) => (b.identity.semester ?? 0) - (a.identity.semester ?? 0))[0];

    if (exact) {
      result[subject.id] = exact.course;
    }
  }

  return result;
};
