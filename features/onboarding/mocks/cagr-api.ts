import { User, Subject } from '@/types';
import { DEMO_REVIEWER_SUBJECTS } from '@/convex/lib/cagr';

export const mockFetchUserInformation = async (): Promise<User> => {
  await new Promise((resolve) => setTimeout(resolve, 500));

  return {
    id: '20240001',
    name: 'Maria Silva',
    enrollmentNumber: '20240001',
  };
};

// Mesma grade da conta de revisão do Convex, para o fallback offline do login de dev.
export const mockFetchSubjects = async (): Promise<Subject[]> => {
  await new Promise((resolve) => setTimeout(resolve, 500));
  return DEMO_REVIEWER_SUBJECTS.map((subject) => ({ ...subject, absences: [] }));
};
