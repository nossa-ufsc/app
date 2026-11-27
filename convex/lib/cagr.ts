export interface ParsedSubjectTime {
  weekDay: number;
  startTime: string;
  endTime: string;
  center: string;
  room: string;
}

export interface ParsedSubject {
  id: string;
  name: string;
  code: string;
  classGroup: string;
  weeklyClassCount: number;
  absences: [];
  professors: string[];
  schedule: ParsedSubjectTime[];
}

export interface RawCAGRResponse {
  semestre?: number;
  disciplinas?: {
    nome: string;
    codigoDisciplina: string;
    numeroAulas: number;
  }[];
  horarios?: {
    codigoDisciplina: string;
    codigoTurma: string;
    diaSemana: number;
    horario: string;
    localizacaoCentro: string;
    localizacaoEspacoFisico: string;
  }[];
  professores?: {
    codigoDisciplina: string;
    professores: {
      nomeProfessor: string;
    }[];
  }[];
}

const TIME_MAPPING: Record<string, string> = {
  '07:30': '08:20',
  '08:20': '09:10',
  '09:10': '10:00',
  '10:10': '11:00',
  '11:00': '11:50',
  '13:30': '14:20',
  '14:20': '15:10',
  '15:10': '16:00',
  '16:20': '17:10',
  '17:10': '18:00',
  '18:30': '19:20',
  '19:20': '20:10',
  '20:20': '21:10',
  '21:10': '22:00',
};

const NUMERIC_TIME_MAPPING: Record<number, string> = {
  730: '07:30',
  820: '08:20',
  910: '09:10',
  1010: '10:10',
  1100: '11:00',
  1330: '13:30',
  1420: '14:20',
  1510: '15:10',
  1620: '16:20',
  1710: '17:10',
  1830: '18:30',
  1920: '19:20',
  2020: '20:20',
  2110: '21:10',
};

export function parseCAGRSubjects(data: RawCAGRResponse): {
  semester: number | null;
  subjects: ParsedSubject[];
} {
  const semester = typeof data.semestre === 'number' ? data.semestre : null;
  const subjects: ParsedSubject[] = [];

  data.disciplinas?.forEach((subject) => {
    const schedule: ParsedSubjectTime[] =
      data.horarios
        ?.filter((h) => h.codigoDisciplina === subject.codigoDisciplina)
        .map((h) => {
          const numericTime = parseInt(h.horario, 10);
          const startTime = NUMERIC_TIME_MAPPING[numericTime] || numericTime.toString();
          return {
            weekDay: (h.diaSemana - 1) % 7,
            startTime,
            endTime: TIME_MAPPING[startTime] || startTime,
            center: h.localizacaoCentro,
            room: h.localizacaoEspacoFisico,
          };
        }) ?? [];

    const professorData = data.professores?.find(
      (p) => p.codigoDisciplina === subject.codigoDisciplina
    );
    const professors = professorData?.professores.map((p) => p.nomeProfessor) ?? [];
    const classGroup =
      data.horarios
        ?.find((h) => h.codigoDisciplina === subject.codigoDisciplina)
        ?.codigoTurma.trim() ?? '';

    subjects.push({
      id: subject.codigoDisciplina,
      name: subject.nome,
      code: subject.codigoDisciplina,
      classGroup,
      weeklyClassCount: subject.numeroAulas,
      absences: [],
      professors,
      schedule,
    });
  });

  return { semester, subjects };
}

// Horários de início das aulas de 50 min da UFSC.
const UFSC_SLOTS = [
  '07:30',
  '08:20',
  '09:10',
  '10:10',
  '11:00',
  '13:30',
  '14:20',
  '15:10',
  '16:20',
  '17:10',
];

const addMinutes = (time: string, minutes: number) => {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** Expande "N aulas seguidas a partir de X" no formato aula-a-aula que o CAGR devolve. */
function demoBlock(
  weekDay: number,
  start: string,
  count: number,
  center: string,
  room: string
): ParsedSubjectTime[] {
  const first = UFSC_SLOTS.indexOf(start);
  return UFSC_SLOTS.slice(first, first + count).map((startTime) => ({
    weekDay,
    startTime,
    endTime: addMinutes(startTime, 50),
    center,
    room,
  }));
}

function demoSubject(
  code: string,
  name: string,
  classGroup: string,
  professor: string,
  schedule: ParsedSubjectTime[]
): ParsedSubject {
  return {
    id: code,
    code,
    name,
    classGroup,
    weeklyClassCount: schedule.length,
    absences: [],
    professors: [professor],
    schedule,
  };
}

/**
 * Grade de uma 2ª fase de Ciência da Computação, usada no login de revisão
 * das lojas e no "Entrar rápido (Dev)". Ocupa todos os dias úteis para que
 * Início, Agenda e salas tenham conteúdo realista.
 */
export const DEMO_REVIEWER_SUBJECTS: ParsedSubject[] = [
  demoSubject('INE5402', 'Programação Orientada a Objetos I', '02208A', 'Prof. Demo Computação', [
    ...demoBlock(1, '08:20', 2, 'CTC', 'INE 101'),
    ...demoBlock(3, '08:20', 2, 'CTC', 'INE 101'),
    ...demoBlock(5, '10:10', 2, 'CTC', 'LABINE 3'),
  ]),
  demoSubject(
    'INE5403',
    'Fundamentos de Matemática Discreta para Computação',
    '02208A',
    'Profa. Demo Discreta',
    [...demoBlock(2, '08:20', 2, 'CTC', 'CTC 107'), ...demoBlock(4, '08:20', 2, 'CTC', 'CTC 107')]
  ),
  demoSubject('MTM3102', 'Cálculo 2', '02208B', 'Profa. Demo Matemática', [
    ...demoBlock(1, '10:10', 2, 'CFM', 'EFI 204'),
    ...demoBlock(3, '10:10', 2, 'CFM', 'EFI 204'),
  ]),
  demoSubject('FSC5101', 'Física I', '02208', 'Prof. Demo Física', [
    ...demoBlock(2, '13:30', 2, 'CFM', 'FSC 115'),
    ...demoBlock(4, '13:30', 2, 'CFM', 'FSC 115'),
  ]),
  demoSubject('EEL5105', 'Circuitos e Técnicas Digitais', '02208', 'Prof. Demo Elétrica', [
    ...demoBlock(1, '13:30', 3, 'CTC', 'EEL 003'),
    ...demoBlock(5, '08:20', 2, 'CTC', 'LCD 2'),
  ]),
  demoSubject('INE5405', 'Probabilidade e Estatística', '02208A', 'Profa. Demo Estatística', [
    ...demoBlock(3, '13:30', 2, 'CTC', 'INE 102'),
  ]),
];
