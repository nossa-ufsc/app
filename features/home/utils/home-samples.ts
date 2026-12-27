import { Image } from 'react-native';
import type { TFunction } from 'i18next';

import { Campus, type Event, type MenuDish, type Subject } from '@/types';
import { timeToMinutes } from '@/utils/time-mapping';
import type { ClassListData } from '../components/class-list';
import type { HomePost } from '../components/sections/community-section';
import type { ClassWeekDay, GroupedClassSlot, RuToday } from '../hooks/use-home-today';

// Dados de exemplo das prévias em Personalizar tela inicial. Matérias, salas e pratos ficam em
// português em qualquer idioma, como vêm do CAGR e do site do RU.

const subject = (code: string, name: string): Subject => ({
  id: code,
  name,
  code,
  classGroup: '',
  weeklyClassCount: 4,
  absences: [],
  professors: [],
  schedule: [],
});

const CALCULUS = subject('MTM3110', 'Cálculo 1');
const DATA_STRUCTURES = subject('INE5408', 'Estruturas de Dados');
const PHYSICS = subject('FSC5101', 'Física I');

export const SAMPLE_SUBJECTS = [CALCULUS, DATA_STRUCTURES, PHYSICS];

const slot = (
  item: Subject,
  startTime: string,
  endTime: string,
  center: string,
  room: string
): GroupedClassSlot => ({
  subject: item,
  classCount: 2,
  consecutiveClasses: 1,
  time: { startTime, endTime, center, room },
});

const TODAY = [
  slot(CALCULUS, '10:10', '11:50', 'EFI', '205'),
  slot(DATA_STRUCTURES, '13:30', '15:10', 'CTC', '107'),
  slot(PHYSICS, '16:20', '18:00', 'CFM', '012'),
];
const FEATURED = 1;
const NOW_MINUTES = 13 * 60 + 5;

/** Uma terça às 13:05: uma aula já foi, a próxima é em 25 min e ainda tem outra depois. */
export const getSampleClassDay = (): ClassListData => ({
  classes: TODAY,
  showNext: false,
  plan: {
    state: 'upcoming',
    featured: TODAY[FEATURED],
    featuredIndex: FEATURED,
    minutesUntil: timeToMinutes(TODAY[FEATURED].time.startTime) - NOW_MINUTES,
    nowMinutes: NOW_MINUTES,
  },
});

export const getSampleClassWeek = (): ClassWeekDay[] => {
  const week = [
    [slot(DATA_STRUCTURES, '08:20', '10:00', 'CTC', '107')],
    TODAY,
    [slot(PHYSICS, '10:10', '11:50', 'CFM', '012')],
    [
      slot(CALCULUS, '08:20', '10:00', 'EFI', '205'),
      slot(DATA_STRUCTURES, '13:30', '15:10', 'CTC', '107'),
    ],
    [slot(PHYSICS, '14:20', '16:00', 'CFM', '012')],
  ];
  return week.map((classes, index) => ({
    // 5 de janeiro de 2026 foi uma segunda; só o dia da semana aparece.
    date: new Date(2026, 0, 5 + index),
    isToday: index === 1,
    classes: classes.map((item) => ({
      slot: item,
      past: index < 1 || (index === 1 && timeToMinutes(item.time.endTime) <= NOW_MINUTES),
    })),
  }));
};

const DISHES: MenuDish[] = [
  { nome: 'Iscas de frango aceboladas', categoria: 'carne' },
  { nome: 'Lentilha refogada', categoria: 'guarnicao' },
  { nome: 'Arroz parboilizado', categoria: 'base' },
  { nome: 'Feijão carioca', categoria: 'base' },
  { nome: 'Acelga', categoria: 'salada' },
  { nome: 'Banana', categoria: 'sobremesa' },
];

const day = (main: string): RuToday['upcoming'][number]['menu'] => ({
  status: 'dishes',
  main,
  dishes: [],
});

export const getSampleMenu = (): Pick<RuToday, 'today' | 'upcoming'> => ({
  today: {
    status: 'dishes',
    main: 'Iscas de frango aceboladas',
    side: 'Lentilha refogada',
    dishes: DISHES,
  },
  upcoming: [
    { date: new Date(2026, 0, 7), menu: day('Filé de peixe à portuguesa') },
    { date: new Date(2026, 0, 8), menu: day('Carne ensopada com cenoura') },
    { date: new Date(2026, 0, 9), menu: day('Strogonoff de frango') },
  ],
});

const PARTY_COVER = Image.resolveAssetSource(require('@/assets/images/onboarding-party.jpg'))?.uri;

export const getSampleEvents = (t: TFunction, now: Date): Event[] => {
  const at = (days: number, hour: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour).toISOString();
  const event = (
    id: string,
    name: string,
    location: string,
    start: [days: number, hour: number],
    cover = ''
  ): Event => ({
    id,
    created_at: now.toISOString(),
    name,
    start_date: at(...start),
    end_date: at(start[0], start[1] + 3),
    location,
    image_url: cover,
    campus: Campus.FLORIANOPOLIS,
    created_by: { name: '', enrollmentNumber: '' },
  });
  return [
    event('party', t('homeCustomize.samples.party'), 'Célula Showcase', [1, 23], PARTY_COVER),
    event('talk', t('homeCustomize.samples.talk'), 'Auditório da Reitoria', [3, 14]),
    event('fair', t('homeCustomize.samples.fair'), 'Praça da Cidadania', [6, 10]),
  ];
};

export const getSamplePosts = (t: TFunction, now: number): HomePost[] => {
  const hour = 60 * 60 * 1000;
  return [
    {
      _id: 'bottle',
      title: t('homeCustomize.samples.bottle'),
      flair: 'achados',
      subjectCode: null,
      createdAt: now - 2 * hour,
      upvotesCount: 18,
      commentsCount: 4,
      author: { displayName: 'Marina Costa', avatarUrl: null },
    },
    {
      _id: 'ride',
      title: t('homeCustomize.samples.ride'),
      flair: 'caronas',
      subjectCode: null,
      createdAt: now - 5 * hour,
      upvotesCount: 9,
      commentsCount: 12,
      author: { displayName: 'Pedro Lima', avatarUrl: null },
    },
  ];
};
