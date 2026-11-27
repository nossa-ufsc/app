import type { AcademicCalendar, Campus } from '@/types';
import { convex, isConvexConfigured } from '@/utils/convex';
import { api } from '@/convex/_generated/api';

// Separado de academic-calendar.ts para que a lógica pura (plano do semestre, contagem
// de aulas) não arraste o cliente Convex/MMKV.

/** Busca no Convex; null quando não existe registro para o semestre × campus. */
export const fetchAcademicCalendar = async (
  semesterKey: string,
  campus: Campus
): Promise<AcademicCalendar | null> => {
  if (!isConvexConfigured) return null;

  const data = await convex.query(api.academicCalendars.getBySemesterAndCampus, {
    semester: semesterKey,
    campus,
  });

  return (data as AcademicCalendar | null) ?? null;
};
