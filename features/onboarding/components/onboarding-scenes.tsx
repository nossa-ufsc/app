import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import Animated, {
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { useTranslation } from 'react-i18next';

import { Text } from './preview-text';
import { SubjectCode } from '@/ui/subject-code';
import { useBrand } from '@/theme/brand';
import { useColorScheme } from '@/utils/use-color-scheme';
import { cn } from '@/utils/cn';
import {
  Panel,
  PanelHeader,
  Reveal,
  SCENE_DURATION,
  segment,
  tabular,
  useLoop,
  useSceneProgress,
  useToggleLoop,
} from './scene-kit';
import { useReduceMotion } from '@/utils/reduce-motion';

/**
 * Cenas do onboarding: cada uma é uma prévia animada de uma tela real do app,
 * com dados plausíveis de um semestre na UFSC. Nada de ilustração genérica:
 * o próprio produto conta a história.
 */

export type SceneProps = { active: boolean };

/** Conta de `from` até `to` depois de `delay` ms, enquanto a cena está ativa. */
const useCountUp = (active: boolean, from: number, to: number, delay: number, duration = 700) => {
  const reduceMotion = useReduceMotion();
  const [value, setValue] = useState(from);

  useEffect(() => {
    if (!active) {
      setValue(from);
      return;
    }
    if (reduceMotion) {
      setValue(to);
      return;
    }
    let frame = 0;
    let start = 0;
    const timer = setTimeout(() => {
      const step = (now: number) => {
        if (!start) start = now;
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        setValue(Math.round(from + (to - from) * eased));
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [active, delay, duration, from, reduceMotion, to]);

  return value;
};

/** Duas camadas sobrepostas que trocam conforme `value` vai de 0 a 1. */
const CrossFade = ({
  value,
  a,
  b,
  className,
}: {
  value: SharedValue<number>;
  a: React.ReactNode;
  b: React.ReactNode;
  className?: string;
}) => {
  // Uma camada sai antes da outra entrar, para os textos nunca se sobreporem.
  const aStyle = useAnimatedStyle(() => ({
    opacity: interpolate(value.value, [0, 0.45], [1, 0], 'clamp'),
    transform: [{ translateY: -6 * value.value }],
  }));
  const bStyle = useAnimatedStyle(() => ({
    opacity: interpolate(value.value, [0.55, 1], [0, 1], 'clamp'),
    transform: [{ translateY: 6 * (1 - value.value) }],
  }));
  return (
    <View className={className}>
      <Animated.View style={aStyle}>{a}</Animated.View>
      <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 0 }, bStyle]}>
        {b}
      </Animated.View>
    </View>
  );
};

// ───────────────────────────────────────────────────────────────── 1. Abertura

const IntroChip = ({
  progress,
  at,
  active,
  bobDelay,
  label,
  value,
  icon,
  style,
}: {
  progress: SharedValue<number>;
  at: number;
  active: boolean;
  bobDelay: number;
  label: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
  style: object;
}) => {
  const { colors } = useColorScheme();
  const bob = useLoop(active, 2200, bobDelay);
  const bobStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(bob.value, [0, 1], [0, -6]) }],
  }));

  return (
    <Reveal
      progress={progress}
      at={at}
      span={0.3}
      from="scale"
      style={[{ position: 'absolute' }, style]}>
      <Animated.View style={bobStyle}>
        <Panel className="rounded-2xl px-3.5 py-2.5">
          <View className="flex-row items-center gap-1.5">
            <Ionicons name={icon} size={12} color={colors.grey} />
            <Text className="text-[12px] text-muted-foreground">{label}</Text>
          </View>
          <Text className="mt-0.5 text-[15px] font-semibold" style={tabular}>
            {value}
          </Text>
        </Panel>
      </Animated.View>
    </Reveal>
  );
};

export const IntroScene = ({ active }: SceneProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const progress = useSceneProgress(active);
  const halo = useLoop(active, 2600);

  const haloStyle = useAnimatedStyle(() => ({
    opacity: segment(progress.value, 0, 0.3) * (0.55 + 0.45 * halo.value),
    transform: [{ scale: 0.9 + 0.12 * halo.value }],
  }));

  return (
    <View className="h-[380px] w-full items-center justify-center">
      <Animated.View
        style={[
          {
            position: 'absolute',
            width: 220,
            height: 220,
            borderRadius: 110,
            backgroundColor: brand.tint,
          },
          haloStyle,
        ]}
      />
      <Reveal progress={progress} at={0} span={0.3} from="scale">
        {/* Brasão oficial (identidade.ufsc.br), recortado sem a sigla de baixo. */}
        <Image
          source={require('@/assets/images/brasao-ufsc.png')}
          style={{ height: 128, width: 118 }}
          resizeMode="contain"
          accessibilityLabel="Brasão da UFSC"
        />
      </Reveal>

      <IntroChip
        progress={progress}
        active={active}
        at={0.22}
        bobDelay={0}
        icon="time-outline"
        label={t('onboarding.scenes.intro.nextClass')}
        value="08:20 · CTC 107"
        style={{ top: 18, left: 0 }}
      />
      <IntroChip
        progress={progress}
        active={active}
        at={0.32}
        bobDelay={600}
        icon="restaurant-outline"
        label="RU Trindade"
        value="Strogonoff de frango"
        style={{ top: 58, right: 0 }}
      />
      <IntroChip
        progress={progress}
        active={active}
        at={0.42}
        bobDelay={1200}
        icon="walk-outline"
        label={t('onboarding.scenes.intro.toCtc')}
        value={t('onboarding.scenes.intro.walk')}
        style={{ bottom: 70, left: 4 }}
      />
      <IntroChip
        progress={progress}
        active={active}
        at={0.52}
        bobDelay={300}
        icon="checkmark-circle-outline"
        label={t('onboarding.scenes.intro.absences')}
        value={t('onboarding.scenes.intro.absencesValue')}
        style={{ bottom: 22, right: 6 }}
      />
    </View>
  );
};

// ───────────────────────────────────────────────────────────────── 2. Horários

const WEEK_SUBJECTS = {
  poo: { light: '#DCE8F8', dark: '#1E3350', ink: '#0A4FA0', inkDark: '#9CC2F5', label: 'POO I' },
  calc: { light: '#DDF1EA', dark: '#173A30', ink: '#11694F', inkDark: '#8ED9BE', label: 'Cálculo' },
  fis: { light: '#F7EAD6', dark: '#3F2F17', ink: '#8A5A12', inkDark: '#F0C887', label: 'Física' },
  dis: { light: '#EFE3F1', dark: '#352338', ink: '#6E3B78', inkDark: '#DDB2E5', label: 'Discreta' },
  ga: { light: '#F8E1DF', dark: '#3E201E', ink: '#9A3A30', inkDark: '#F2B1A9', label: 'GA' },
} as const;

type WeekKey = keyof typeof WEEK_SUBJECTS;

// Colunas seg–sex, linhas 08:20 / 10:10 / 13:30 / 15:10.
const WEEK_GRID: (WeekKey | null)[][] = [
  ['poo', 'calc', 'poo', 'calc', 'fis'],
  ['calc', 'fis', 'ga', 'dis', null],
  [null, 'dis', 'fis', null, 'ga'],
  ['dis', null, null, 'poo', null],
];
const WEEK_TIMES = ['08:20', '10:10', '13:30', '15:10'];

export const ScheduleScene = ({ active }: SceneProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const { isDarkColorScheme, colors } = useColorScheme();
  const progress = useSceneProgress(active);
  const days = t('onboarding.preview.weekDays').split(',');

  const statusProgress = useDerivedValue(() => segment(progress.value, 0.68, 0.78));

  let cellIndex = 0;

  return (
    <View className="w-full gap-3">
      <Panel>
        <PanelHeader
          title={t('onboarding.preview.week')}
          detail={
            <CrossFade
              value={statusProgress}
              a={
                <View className="flex-row items-center gap-1.5">
                  <Ionicons name="sync-outline" size={13} color={colors.grey} />
                  <Text className="text-[13px] text-muted-foreground">
                    {t('onboarding.scenes.schedule.importing')}
                  </Text>
                </View>
              }
              b={
                <View className="flex-row items-center justify-end gap-1.5">
                  <Ionicons name="checkmark-circle" size={14} color={brand.ink} />
                  <Text className="text-[13px] font-medium" style={{ color: brand.ink }}>
                    {t('onboarding.scenes.schedule.imported')}
                  </Text>
                </View>
              }
            />
          }
        />
        <View className="px-3 pb-3 pt-2">
          <View className="mb-1 flex-row pl-11">
            {days.map((d) => (
              <Text key={d} className="flex-1 text-center text-[12px] text-muted-foreground">
                {d}
              </Text>
            ))}
          </View>
          {WEEK_GRID.map((row, rowIdx) => (
            <View key={WEEK_TIMES[rowIdx]} className="flex-row items-center">
              <Text className="w-11 text-[12px] text-muted-foreground" style={tabular}>
                {WEEK_TIMES[rowIdx]}
              </Text>
              {row.map((key, colIdx) => {
                const s = key ? WEEK_SUBJECTS[key] : null;
                const at = s ? 0.06 + cellIndex++ * 0.035 : 0;
                return (
                  <View key={`${rowIdx}-${colIdx}`} className="h-12 flex-1 p-[2px]">
                    {s ? (
                      <Reveal
                        progress={progress}
                        at={at}
                        span={0.16}
                        from="scale"
                        className="flex-1 justify-center rounded-md px-0.5"
                        style={{ backgroundColor: isDarkColorScheme ? s.dark : s.light }}>
                        <Text
                          className="text-center text-[10px] font-semibold"
                          style={{ color: isDarkColorScheme ? s.inkDark : s.ink }}
                          numberOfLines={1}>
                          {s.label}
                        </Text>
                      </Reveal>
                    ) : (
                      <View className="bg-foreground/[0.03] flex-1 rounded-md" />
                    )}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </Panel>

      <Reveal progress={progress} at={0.74} span={0.24}>
        <Panel className="flex-row items-center gap-3 px-4 py-3">
          <View className="w-11">
            <Text className="text-[14px] font-semibold" style={[tabular, { color: brand.ink }]}>
              08:20
            </Text>
            <Text className="text-[12px] text-muted-foreground" style={tabular}>
              10:00
            </Text>
          </View>
          <View className="h-9 w-[3px] rounded-full" style={{ backgroundColor: brand.ink }} />
          <View className="flex-1">
            <Text className="text-[15px] font-medium" numberOfLines={1}>
              Programação Orientada a Objetos I
            </Text>
            <View className="mt-0.5 flex-row items-center gap-2">
              <SubjectCode code="INE5402" />
              <Text className="text-[13px] text-muted-foreground">CTC 107</Text>
            </View>
          </View>
          <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: brand.tint }}>
            <Text className="text-[12px] font-semibold" style={{ color: brand.ink }}>
              {t('onboarding.scenes.schedule.startsIn')}
            </Text>
          </View>
        </Panel>
      </Reveal>
    </View>
  );
};

// ───────────────────────────────────────────────────────────────── 3. Cardápio do RU

type Dish = { name: string; kind?: string; risk?: string; veg?: boolean };

const DishRow = ({ dish, last }: { dish: Dish; last?: boolean }) => {
  const brand = useBrand();
  return (
    <View className={cn('px-4 py-2.5', !last && 'border-b border-border')}>
      <View className="flex-row items-center gap-3">
        <Text className="flex-1 text-[15px]" numberOfLines={1}>
          {dish.name}
        </Text>
        {dish.veg ? (
          <View className="rounded-full px-2 py-0.5" style={{ backgroundColor: brand.tint }}>
            <Text className="text-[11px] font-semibold" style={{ color: brand.ink }}>
              {dish.kind}
            </Text>
          </View>
        ) : dish.kind ? (
          <Text className="text-[13px] text-muted-foreground">{dish.kind}</Text>
        ) : null}
      </View>
      {dish.risk ? (
        <Text className="mt-0.5 text-[12px] text-amber-700 dark:text-amber-400">{dish.risk}</Text>
      ) : null}
    </View>
  );
};

export const MenuScene = ({ active }: SceneProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const progress = useSceneProgress(active);
  const meal = useToggleLoop(active, 2600, SCENE_DURATION + 600);
  const [segmentWidth, setSegmentWidth] = useState(0);

  const k = (key: string) => t(`onboarding.scenes.menu.kinds.${key}`);
  const lunch: Dish[] = [
    { name: 'Arroz branco e integral' },
    { name: 'Feijão preto' },
    { name: 'Strogonoff de frango', kind: k('main'), risk: t('onboarding.scenes.menu.riskDairy') },
    { name: 'Lentilha ao curry', kind: k('veg'), veg: true },
    { name: 'Alface, tomate e cenoura', kind: k('salad') },
    { name: 'Laranja', kind: k('dessert') },
  ];
  const dinner: Dish[] = [
    { name: 'Arroz branco e integral' },
    { name: 'Feijão carioca' },
    { name: 'Carne moída com legumes', kind: k('main') },
    {
      name: 'Grão-de-bico ao molho',
      kind: k('veg'),
      veg: true,
      risk: t('onboarding.scenes.menu.riskGluten'),
    },
    { name: 'Repolho com beterraba', kind: k('salad') },
    { name: 'Banana', kind: k('dessert') },
  ];

  const indicator = useAnimatedStyle(() => ({
    transform: [{ translateX: meal.value * segmentWidth }],
  }));
  const lunchLabel = useAnimatedStyle(() => ({ opacity: 1 - 0.45 * meal.value }));
  const dinnerLabel = useAnimatedStyle(() => ({ opacity: 0.55 + 0.45 * meal.value }));

  return (
    <Panel className="w-full">
      <PanelHeader title="RU Trindade" detail={t('onboarding.scenes.menu.today')} />
      <View className="px-4 pt-3">
        <View
          className="bg-foreground/[0.06] h-9 flex-row rounded-[10px] p-[3px]"
          onLayout={(e) => setSegmentWidth((e.nativeEvent.layout.width - 6) / 2)}>
          <Animated.View
            className="absolute bottom-[3px] left-[3px] top-[3px] rounded-[8px] bg-card"
            style={[
              {
                width: segmentWidth,
                shadowColor: '#000',
                shadowOpacity: 0.1,
                shadowRadius: 4,
                shadowOffset: { width: 0, height: 1 },
              },
              indicator,
            ]}
          />
          <Animated.View className="flex-1 items-center justify-center" style={lunchLabel}>
            <Text className="text-[13px] font-semibold">{t('onboarding.scenes.menu.lunch')}</Text>
          </Animated.View>
          <Animated.View className="flex-1 items-center justify-center" style={dinnerLabel}>
            <Text className="text-[13px] font-semibold">{t('onboarding.scenes.menu.dinner')}</Text>
          </Animated.View>
        </View>
      </View>

      <View className="pt-1">
        <CrossFade
          value={meal}
          a={
            <View>
              {lunch.map((dish, idx) => (
                <Reveal key={dish.name} progress={progress} at={0.12 + idx * 0.08} span={0.22}>
                  <DishRow dish={dish} last={idx === lunch.length - 1} />
                </Reveal>
              ))}
            </View>
          }
          b={
            <View>
              {dinner.map((dish, idx) => (
                <DishRow key={dish.name} dish={dish} last={idx === dinner.length - 1} />
              ))}
            </View>
          }
        />
      </View>
      <View className="flex-row items-center gap-1.5 border-t border-border px-4 py-2.5">
        <Ionicons name="leaf-outline" size={13} color={brand.ink} />
        <Text className="text-[12px] text-muted-foreground">
          {t('onboarding.scenes.menu.footer')}
        </Text>
      </View>
    </Panel>
  );
};

// ───────────────────────────────────────────────────────────────── Widgets

/** Widget com o mesmo jeitão dos de verdade (fundo do card, cantos do iOS). */
const WidgetCard = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <View
    className={cn('rounded-[22px] bg-card p-3.5', className)}
    style={{
      shadowColor: '#000',
      shadowOpacity: 0.08,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      elevation: 2,
    }}>
    {children}
  </View>
);

export const WidgetsScene = ({ active }: SceneProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const { isDarkColorScheme } = useColorScheme();
  const progress = useSceneProgress(active);
  // A primeira aula começa no meio da cena: o horário vira "Agora".
  const started = useDerivedValue(() => segment(progress.value, 0.62, 0.74));

  const wallpaper = isDarkColorScheme ? '#16202E' : '#DCE6F3';
  const classes = [
    { name: 'Programação OO I', time: '08:20–10:00', place: 'CTC 107' },
    { name: 'Cálculo A', time: '10:10–11:50', place: 'EFI 205' },
    { name: 'Física Geral I', time: '13:30–15:10', place: 'CFM 102' },
  ];

  return (
    <View
      className="w-full overflow-hidden rounded-[28px] p-3"
      style={{ backgroundColor: wallpaper }}>
      <Reveal progress={progress} at={0.04} span={0.24} from="scale">
        <WidgetCard className="flex-row gap-4">
          <View className="w-12">
            <Text className="text-[13px] font-semibold" style={{ color: brand.ink }}>
              {t('onboarding.scenes.widgets.weekday')}
            </Text>
            <Text className="text-[32px] font-semibold leading-[38px]" style={tabular}>
              26
            </Text>
          </View>
          <View className="flex-1 gap-2">
            {classes.map((c, idx) => (
              <View key={c.name}>
                <Text className="text-[14px] font-semibold" numberOfLines={1}>
                  {c.name}
                </Text>
                {idx === 0 ? (
                  <CrossFade
                    value={started}
                    a={
                      <Text className="text-[12px] text-muted-foreground" style={tabular}>
                        {`${c.time} · ${c.place}`}
                      </Text>
                    }
                    b={
                      <Text className="text-[12px] font-medium" style={{ color: brand.ink }}>
                        {`${t('onboarding.scenes.widgets.now')} · ${c.place}`}
                      </Text>
                    }
                  />
                ) : (
                  <Text className="text-[12px] text-muted-foreground" style={tabular}>
                    {`${c.time} · ${c.place}`}
                  </Text>
                )}
              </View>
            ))}
          </View>
        </WidgetCard>
      </Reveal>

      {/* Igual ao widget médio do cardápio: a refeição de agora em destaque e a próxima ao lado. */}
      <Reveal progress={progress} at={0.24} span={0.24} from="scale" className="mt-3">
        <WidgetCard>
          <View className="flex-row gap-5">
            <View className="flex-1">
              <Text className="text-[13px] font-medium" style={{ color: brand.ink }}>
                {t('onboarding.scenes.widgets.lunch')}
              </Text>
              <Text className="mt-1 text-[17px] font-semibold leading-[21px]" numberOfLines={2}>
                Strogonoff de frango
              </Text>
              <Text className="mt-1 text-[13px] leading-4 text-muted-foreground" numberOfLines={2}>
                {t('onboarding.scenes.widgets.side')}
              </Text>
            </View>
            <View className="flex-1">
              <Text className="text-[13px] font-medium text-muted-foreground">
                {t('onboarding.scenes.widgets.dinner')}
              </Text>
              <Text className="mt-1 text-[15px] font-medium leading-[19px]" numberOfLines={2}>
                Peixe ao molho de tomate
              </Text>
              <Text className="mt-1 text-[13px] leading-4 text-muted-foreground" numberOfLines={2}>
                {t('onboarding.scenes.widgets.dinnerSide')}
              </Text>
            </View>
          </View>
          <Text className="text-muted-foreground/70 mt-3 text-[11px]">RU Trindade</Text>
        </WidgetCard>
      </Reveal>
    </View>
  );
};

// ───────────────────────────────────────────────────────────────── 4. Mapa do campus

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedG = Animated.createAnimatedComponent(G);

// Rota a pé "você → CTC" sobre os caminhos do mapa (comprimento somado à mão).
const ROUTE = 'M 44 222 L 44 172 L 150 172 L 150 96 L 232 96 L 232 86';
const ROUTE_LENGTH = 50 + 106 + 76 + 82 + 10;

type Building = { key: string; x: number; y: number; w: number; h: number; target?: boolean };
const BUILDINGS: Building[] = [
  { key: 'CTC', x: 196, y: 40, w: 84, h: 46, target: true },
  { key: 'EFI', x: 30, y: 36, w: 74, h: 40 },
  { key: 'CFM', x: 118, y: 28, w: 56, h: 50 },
  { key: 'BU', x: 172, y: 118, w: 66, h: 36 },
  { key: 'RU', x: 64, y: 110, w: 62, h: 44 },
  { key: 'Reitoria', x: 244, y: 186, w: 62, h: 46 },
  { key: 'CCS', x: 86, y: 192, w: 52, h: 40 },
];
const TREES = [
  [258, 132, 9],
  [272, 146, 7],
  [16, 120, 8],
  [180, 210, 9],
  [196, 222, 7],
];

export const MapScene = ({ active }: SceneProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const { colors, isDarkColorScheme } = useColorScheme();
  const progress = useSceneProgress(active);
  const pulse = useLoop(active, 1100);

  const ground = isDarkColorScheme ? '#121214' : '#F4F5F2';
  const walkway = isDarkColorScheme ? '#26262A' : '#FFFFFF';
  const walkwayEdge = isDarkColorScheme ? '#2F2F33' : '#E4E5E1';
  const building = isDarkColorScheme ? '#2A2A2E' : '#E3E4E8';
  const buildingEdge = isDarkColorScheme ? '#3A3A3F' : '#D2D3D8';
  const tree = isDarkColorScheme ? '#1F3328' : '#D7E8D2';

  const routeProps = useAnimatedProps(() => ({
    strokeDashoffset: ROUTE_LENGTH * (1 - segment(progress.value, 0.28, 0.72)),
  }));
  const youRing = useAnimatedProps(() => ({
    r: 7 + 9 * pulse.value,
    opacity: (1 - pulse.value) * 0.45 * segment(progress.value, 0.1, 0.25),
  }));
  const youDot = useAnimatedProps(() => ({ opacity: segment(progress.value, 0.1, 0.25) }));
  const targetGroup = useAnimatedProps(() => ({ opacity: segment(progress.value, 0.66, 0.8) }));

  return (
    <View className="w-full">
      <Panel>
        <View style={{ height: 250, backgroundColor: ground }}>
          <Svg
            width="100%"
            height="100%"
            viewBox="0 0 320 250"
            preserveAspectRatio="xMidYMid slice">
            {/* caminhos */}
            {[
              [0, 172, 320, 172],
              [0, 96, 320, 96],
              [150, 0, 150, 250],
              [44, 96, 44, 250],
            ].map(([x1, y1, x2, y2]) => (
              <G key={`${x1}-${y1}`}>
                <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke={walkwayEdge} strokeWidth={13} />
                <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke={walkway} strokeWidth={10} />
              </G>
            ))}
            {TREES.map(([cx, cy, r]) => (
              <Circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill={tree} />
            ))}
            {BUILDINGS.map((b) => (
              <G key={b.key}>
                <Rect
                  x={b.x}
                  y={b.y}
                  width={b.w}
                  height={b.h}
                  rx={5}
                  fill={b.target ? brand.tint : building}
                  stroke={b.target ? brand.ink : buildingEdge}
                  strokeWidth={b.target ? 1.5 : 1}
                />
                <SvgText
                  x={b.x + b.w / 2}
                  y={b.y + b.h / 2 + 4}
                  fontSize={11}
                  fontWeight={b.target ? '700' : '600'}
                  fill={b.target ? brand.ink : colors.grey}
                  textAnchor="middle">
                  {b.key}
                </SvgText>
              </G>
            ))}

            {/* rota */}
            <AnimatedPath
              d={ROUTE}
              stroke={brand.ink}
              strokeWidth={4}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              strokeDasharray={`${ROUTE_LENGTH} ${ROUTE_LENGTH}`}
              animatedProps={routeProps}
            />

            {/* destino */}
            <AnimatedG animatedProps={targetGroup}>
              <Circle cx={232} cy={86} r={6} fill={brand.ink} />
              <Circle cx={232} cy={86} r={2.5} fill="#FFFFFF" />
            </AnimatedG>

            {/* você */}
            <AnimatedCircle cx={44} cy={222} fill={brand.ink} animatedProps={youRing} />
            <AnimatedCircle
              cx={44}
              cy={222}
              r={6}
              fill={brand.ink}
              stroke="#FFFFFF"
              strokeWidth={2.5}
              animatedProps={youDot}
            />
          </Svg>
        </View>

        <Reveal progress={progress} at={0.72} span={0.26}>
          <View className="flex-row items-center gap-3 border-t border-border px-4 py-3">
            <View
              className="h-9 w-9 items-center justify-center rounded-full"
              style={{ backgroundColor: brand.tint }}>
              <Ionicons name="walk" size={18} color={brand.ink} />
            </View>
            <View className="flex-1">
              <Text className="text-[15px] font-semibold">
                {t('onboarding.scenes.map.destination')}
              </Text>
              <Text className="text-[13px] text-muted-foreground" style={tabular}>
                {t('onboarding.scenes.map.eta')}
              </Text>
            </View>
          </View>
        </Reveal>
        <Reveal progress={progress} at={0.82} span={0.18}>
          <View className="flex-row items-center gap-3 border-t border-border px-4 py-2.5">
            <View className="w-9 items-center">
              <Ionicons name="bus-outline" size={16} color={colors.grey} />
            </View>
            <Text className="flex-1 text-[13px] text-muted-foreground" style={tabular}>
              {t('onboarding.scenes.map.bus')}
            </Text>
          </View>
        </Reveal>
      </Panel>
    </View>
  );
};

// ───────────────────────────────────────────────────────────────── 5. Faltas

const Bar = ({ fill, color }: { fill: SharedValue<number>; color: string }) => {
  const style = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));
  return (
    <View className="bg-foreground/10 mt-2 h-1.5 overflow-hidden rounded-full">
      <Animated.View
        style={[{ height: '100%', borderRadius: 999, backgroundColor: color }, style]}
      />
    </View>
  );
};

export const AbsencesScene = ({ active }: SceneProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const { isDarkColorScheme } = useColorScheme();
  const progress = useSceneProgress(active);
  const warn = isDarkColorScheme ? '#FBBF24' : '#B45309';
  const neutral = isDarkColorScheme ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.45)';

  // Cálculo A recebe a falta nova no meio da cena (+1, 4 → 5).
  const bump = useDerivedValue(() => segment(progress.value, 0.7, 0.85));
  const calcFill = useDerivedValue(
    () => segment(progress.value, 0.2, 0.5) * (4 / 18) + bump.value * (1 / 18)
  );
  const fisFill = useDerivedValue(() => segment(progress.value, 0.3, 0.6) * (12 / 16));
  const pooFill = useDerivedValue(() => segment(progress.value, 0.4, 0.7) * (2 / 18));

  const bubble = useAnimatedStyle(() => {
    const appear = segment(progress.value, 0.66, 0.76);
    const leave = segment(progress.value, 0.9, 1);
    return {
      opacity: appear * (1 - leave),
      transform: [{ translateY: -10 * appear - 8 * leave }, { scale: 0.8 + 0.2 * appear }],
    };
  });

  const rows = [
    {
      name: 'Cálculo A',
      code: 'MTM3101',
      fill: calcFill,
      max: 18,
      color: brand.ink,
      count: (
        <View className="relative">
          <CrossFade
            value={bump}
            a={
              <Text className="text-[15px] font-semibold" style={tabular}>
                4
              </Text>
            }
            b={
              <Text className="text-[15px] font-semibold" style={[tabular, { color: brand.ink }]}>
                5
              </Text>
            }
          />
          <Animated.View
            className="absolute -top-4 right-[-6px] rounded-full px-1.5"
            style={[{ backgroundColor: brand.fill }, bubble]}>
            <Text className="text-[11px] font-bold text-white">+1</Text>
          </Animated.View>
        </View>
      ),
    },
    {
      name: 'Física Geral I',
      code: 'FSC5101',
      fill: fisFill,
      max: 16,
      color: warn,
      count: (
        <Text className="text-[15px] font-semibold" style={[tabular, { color: warn }]}>
          12
        </Text>
      ),
    },
    {
      name: 'Programação Orientada a Objetos I',
      code: 'INE5402',
      fill: pooFill,
      max: 18,
      color: neutral,
      count: (
        <Text className="text-[15px] font-semibold" style={tabular}>
          2
        </Text>
      ),
    },
  ];

  return (
    <View className="w-full gap-3">
      <Panel>
        <PanelHeader title={t('onboarding.scenes.absences.title')} detail="2026.2" />
        {rows.map((row, idx) => (
          <Reveal key={row.code} progress={progress} at={0.04 + idx * 0.1} span={0.2}>
            <View className={cn('px-4 py-3', idx < rows.length - 1 && 'border-b border-border')}>
              <View className="flex-row items-center justify-between">
                <View className="flex-1 pr-3">
                  <Text className="text-[15px] font-medium" numberOfLines={1}>
                    {row.name}
                  </Text>
                  <SubjectCode code={row.code} />
                </View>
                <View className="flex-row items-baseline">
                  {row.count}
                  <Text className="text-[13px] text-muted-foreground" style={tabular}>
                    {` / ${row.max}`}
                  </Text>
                </View>
              </View>
              <Bar fill={row.fill} color={row.color} />
            </View>
          </Reveal>
        ))}
      </Panel>

      <Reveal progress={progress} at={0.8} span={0.2}>
        <Panel className="flex-row items-center gap-3 rounded-2xl px-4 py-3">
          <Ionicons name="notifications-outline" size={18} color={warn} />
          <View className="flex-1">
            <Text className="text-[14px] font-semibold">
              {t('onboarding.scenes.absences.alertTitle')}
            </Text>
            <Text className="text-[13px] text-muted-foreground">
              {t('onboarding.scenes.absences.alertBody')}
            </Text>
          </View>
        </Panel>
      </Reveal>
    </View>
  );
};

// ───────────────────────────────────────────────────────────────── 6. Espaço da turma

const AVATARS = [
  { initials: 'AB', tone: '#C9DBF3' },
  { initials: 'LM', tone: '#D3EDE3' },
  { initials: 'JS', tone: '#F3E2C7' },
  { initials: 'RC', tone: '#E8D6EC' },
];

const AvatarStack = ({ progress, at }: { progress: SharedValue<number>; at: number }) => {
  const { colors } = useColorScheme();
  return (
    <View className="flex-row">
      {AVATARS.map((a, idx) => (
        <Reveal
          key={a.initials}
          progress={progress}
          at={at + idx * 0.04}
          span={0.12}
          from="scale"
          style={{ marginLeft: idx === 0 ? 0 : -7 }}>
          <View
            className="h-6 w-6 items-center justify-center rounded-full"
            style={{ backgroundColor: a.tone, borderWidth: 2, borderColor: colors.card }}>
            <Text className="text-[8px] font-bold text-[#1F2937]">{a.initials}</Text>
          </View>
        </Reveal>
      ))}
    </View>
  );
};

export const ClassroomScene = ({ active }: SceneProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const { colors } = useColorScheme();
  const progress = useSceneProgress(active);
  const confirmations = useCountUp(active, 3, 21, SCENE_DURATION * 0.45, 900);

  return (
    <View className="w-full gap-3">
      <Panel>
        <View className="border-b border-border px-4 py-3">
          <SubjectCode code="INE5402 · 02208B" />
          <Text className="mt-0.5 text-[15px] font-semibold">
            Programação Orientada a Objetos I
          </Text>
          <Text className="text-[13px] text-muted-foreground">
            {t('onboarding.preview.roomMembers')}
          </Text>
        </View>

        <View className="px-4 pb-1 pt-3">
          <Text className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">
            {t('onboarding.scenes.classroom.dates')}
          </Text>
        </View>
        <Reveal progress={progress} at={0.12} span={0.2}>
          <View className="flex-row items-center gap-3 px-4 py-2.5">
            <View
              className="w-11 items-center rounded-lg py-1"
              style={{ backgroundColor: brand.tint }}>
              <Text className="text-[11px] font-semibold uppercase" style={{ color: brand.ink }}>
                {t('onboarding.scenes.classroom.month')}
              </Text>
              <Text
                className="text-[17px] font-bold leading-5"
                style={[tabular, { color: brand.ink }]}>
                5
              </Text>
            </View>
            <View className="flex-1">
              <Text className="text-[15px] font-medium">
                {t('onboarding.scenes.classroom.exam')}
              </Text>
              <View className="mt-1 flex-row items-center gap-2">
                <AvatarStack progress={progress} at={0.3} />
                <Text className="text-[13px] text-muted-foreground" style={tabular}>
                  {t('onboarding.scenes.classroom.confirmed', { count: confirmations })}
                </Text>
              </View>
            </View>
            <Ionicons name="checkmark-circle" size={22} color={brand.ink} />
          </View>
        </Reveal>
        <Reveal progress={progress} at={0.24} span={0.2}>
          <View className="flex-row items-center gap-3 border-b border-border px-4 pb-3 pt-1">
            <View className="bg-foreground/[0.06] w-11 items-center rounded-lg py-1">
              <Text className="text-[11px] font-semibold uppercase text-muted-foreground">
                {t('onboarding.scenes.classroom.month')}
              </Text>
              <Text className="text-[17px] font-bold leading-5" style={tabular}>
                12
              </Text>
            </View>
            <View className="flex-1">
              <Text className="text-[15px] font-medium">
                {t('onboarding.scenes.classroom.assignment')}
              </Text>
              <Text className="text-[13px] text-muted-foreground">
                {t('onboarding.scenes.classroom.assignmentDetail')}
              </Text>
            </View>
            <Ionicons name="ellipse-outline" size={22} color={colors.grey3} />
          </View>
        </Reveal>

        <Reveal progress={progress} at={0.6} span={0.25}>
          <View className="flex-row gap-3 px-4 py-3">
            <View
              className="h-8 w-8 items-center justify-center rounded-full"
              style={{ backgroundColor: '#C9DBF3' }}>
              <Text className="text-[12px] font-semibold text-[#1F2937]">AB</Text>
            </View>
            <View className="flex-1">
              <Text className="text-[13px] text-muted-foreground" numberOfLines={1}>
                <Text className="text-[13px] font-medium text-foreground">Ana Beatriz</Text> ·{' '}
                {t('community.flairs.materiais')}
              </Text>
              <Text className="mt-0.5 text-[15px] leading-5">
                {t('onboarding.scenes.classroom.post')}
              </Text>
              <View className="mt-1.5 flex-row items-center gap-3">
                <View className="flex-row items-center gap-1">
                  <Ionicons name="document-attach-outline" size={14} color={colors.grey} />
                  <Text className="text-[13px] text-muted-foreground">resumo-p1.pdf</Text>
                </View>
                <View className="flex-row items-center gap-1">
                  <Ionicons name="chatbubble-outline" size={13} color={colors.grey} />
                  <Text className="text-[13px] text-muted-foreground" style={tabular}>
                    {t('onboarding.preview.replies', { count: 8 })}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </Reveal>
      </Panel>
    </View>
  );
};

// ───────────────────────────────────────────────────────────────── 7. Comunidade do campus

export const CommunityScene = ({ active }: SceneProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const { colors } = useColorScheme();
  const progress = useSceneProgress(active);
  const votes = useCountUp(active, 9, 47, SCENE_DURATION * 0.55, 1000);

  const flairs = ['duvidas', 'ru-campus', 'achados', 'caronas', 'estagios'] as const;
  const posts = [
    {
      flair: 'achados',
      author: 'Lucas Martins',
      body: t('onboarding.scenes.community.post1'),
      votes,
      replies: 6,
    },
    {
      flair: 'caronas',
      author: 'Júlia Souza',
      body: t('onboarding.scenes.community.post2'),
      votes: 12,
      replies: 3,
    },
  ];

  return (
    <View className="w-full gap-3">
      <View className="flex-row flex-wrap gap-1.5">
        {flairs.map((flair, idx) => (
          <Reveal key={flair} progress={progress} at={idx * 0.05} span={0.18} from="scale">
            <View className="rounded-full border border-border bg-card px-3 py-1.5">
              <Text className="text-[13px] font-medium" numberOfLines={1}>
                {t(`community.flairs.${flair}`)}
              </Text>
            </View>
          </Reveal>
        ))}
      </View>

      <Panel>
        {posts.map((post, idx) => (
          <Reveal key={post.author} progress={progress} at={0.25 + idx * 0.12} span={0.22}>
            <View className={cn('flex-row gap-3 px-4 py-3', idx === 0 && 'border-b border-border')}>
              <View className="w-8 items-center">
                <Ionicons name="arrow-up" size={16} color={idx === 0 ? brand.ink : colors.grey} />
                <Text
                  className="text-[13px] font-semibold"
                  style={[tabular, idx === 0 && { color: brand.ink }]}>
                  {post.votes}
                </Text>
              </View>
              <View className="flex-1">
                <Text className="text-[12px] text-muted-foreground" numberOfLines={1}>
                  {t(`community.flairs.${post.flair}`)} · {post.author}
                </Text>
                <Text className="mt-0.5 text-[15px] leading-5">{post.body}</Text>
                <View className="mt-1.5 flex-row items-center gap-1">
                  <Ionicons name="chatbubble-outline" size={13} color={colors.grey} />
                  <Text className="text-[13px] text-muted-foreground" style={tabular}>
                    {t('onboarding.preview.replies', { count: post.replies })}
                  </Text>
                </View>
              </View>
            </View>
          </Reveal>
        ))}
      </Panel>
    </View>
  );
};

// ───────────────────────────────────────────────────────────────── Festas e eventos

const OverlayChip = ({ icon, label }: { icon?: keyof typeof Ionicons.glyphMap; label: string }) => (
  <View
    className="flex-row items-center gap-1 rounded-lg px-2 py-1"
    style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}>
    {icon ? <Ionicons name={icon} size={13} color="white" /> : null}
    <Text className="text-[13px] font-medium text-white" numberOfLines={1}>
      {label}
    </Text>
  </View>
);

export const EventsScene = ({ active }: SceneProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const { colors } = useColorScheme();
  const progress = useSceneProgress(active);
  // O lote vira no meio da cena, como acontece ao vivo no cartão (preço vem da Cheers).
  const nextLot = useDerivedValue(() => segment(progress.value, 0.7, 0.82));

  return (
    <View className="w-full gap-3">
      <Reveal progress={progress} at={0.02} span={0.26}>
        <Panel>
          <View style={{ aspectRatio: 16 / 9 }}>
            <Image
              source={require('@/assets/images/onboarding-party.jpg')}
              style={{ width: '100%', height: '100%' }}
              resizeMode="cover"
            />
            <View className="absolute right-3 top-3">
              <OverlayChip label={t('events.categories.festa')} />
            </View>
            <Reveal
              progress={progress}
              at={0.3}
              span={0.2}
              from="left"
              className="absolute bottom-3 left-3">
              <CrossFade
                value={nextLot}
                a={
                  <OverlayChip
                    icon="ticket-outline"
                    label={`${t('events.lotNumber', { number: 1 })} · R$ 25`}
                  />
                }
                b={
                  <OverlayChip
                    icon="ticket-outline"
                    label={`${t('events.lotNumber', { number: 2 })} · R$ 35`}
                  />
                }
              />
            </Reveal>
          </View>
          <View className="gap-0.5 px-4 pb-3.5 pt-3">
            <Text className="text-[13px] font-semibold" style={{ color: brand.ink }}>
              {t('onboarding.scenes.events.partyWhen')}
            </Text>
            <Text className="text-[17px] font-semibold leading-6" numberOfLines={1}>
              {t('onboarding.scenes.events.partyTitle')}
            </Text>
            <View className="flex-row items-center gap-1">
              <Ionicons name="location-outline" size={14} color={colors.grey} />
              <Text className="flex-1 text-[15px] text-muted-foreground" numberOfLines={1}>
                {t('onboarding.scenes.events.partyPlace')}
              </Text>
            </View>
          </View>
        </Panel>
      </Reveal>

      {[
        {
          when: 'talkWhen',
          title: 'talkTitle',
          place: 'talkPlace',
          category: 'palestra',
          day: '27',
        },
        {
          when: 'sportWhen',
          title: 'sportTitle',
          place: 'sportPlace',
          category: 'esporte',
          day: '29',
        },
      ].map((item, idx) => (
        <Reveal key={item.title} progress={progress} at={0.4 + idx * 0.12} span={0.22}>
          <Panel className="flex-row items-center gap-3 rounded-2xl px-4 py-3">
            <View className="bg-foreground/[0.06] w-11 items-center rounded-lg py-1">
              <Text className="text-[11px] font-semibold uppercase text-muted-foreground">
                {t('onboarding.scenes.events.month')}
              </Text>
              <Text className="text-[17px] font-bold leading-5" style={tabular}>
                {item.day}
              </Text>
            </View>
            <View className="flex-1">
              <Text className="text-[12px] text-muted-foreground" numberOfLines={1}>
                {`${t(`events.categories.${item.category}`)} · ${t(`onboarding.scenes.events.${item.when}`)}`}
              </Text>
              <Text className="text-[15px] font-semibold" numberOfLines={1}>
                {t(`onboarding.scenes.events.${item.title}`)}
              </Text>
              <Text className="text-[13px] text-muted-foreground" numberOfLines={1}>
                {t(`onboarding.scenes.events.${item.place}`)}
              </Text>
            </View>
          </Panel>
        </Reveal>
      ))}
    </View>
  );
};

// ───────────────────────────────────────────────────────────────── 8. Código aberto

const GRID_COLS = 20;
const GRID_ROWS = 7;
// Níveis 0–4 de atividade, fixos (pseudoaleatórios) para a cena ser sempre igual.
const LEVELS = Array.from({ length: GRID_COLS * GRID_ROWS }, (_, i) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  const r = x - Math.floor(x);
  const col = Math.floor(i / GRID_ROWS);
  const bias = col / GRID_COLS; // mais atividade nas semanas recentes
  const v = r * 0.75 + bias * 0.45;
  return v > 0.95 ? 4 : v > 0.78 ? 3 : v > 0.6 ? 2 : v > 0.42 ? 1 : 0;
});

const ContributionCell = ({
  progress,
  col,
  level,
}: {
  progress: SharedValue<number>;
  col: number;
  level: number;
}) => {
  const { isDarkColorScheme } = useColorScheme();
  const brand = useBrand();
  const empty = isDarkColorScheme ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)';
  const opacities = [0, 0.3, 0.5, 0.75, 1];
  const style = useAnimatedStyle(() => {
    const t = segment(progress.value, 0.1 + col * 0.022, 0.25 + col * 0.022);
    return { opacity: t * opacities[level], transform: [{ scale: 0.5 + 0.5 * t }] };
  });

  return (
    <View style={{ width: '100%', aspectRatio: 1, borderRadius: 2.5, backgroundColor: empty }}>
      {level > 0 ? (
        <Animated.View
          style={[
            { position: 'absolute', inset: 0, borderRadius: 2.5, backgroundColor: brand.ink },
            style,
          ]}
        />
      ) : null}
    </View>
  );
};

export const OpenSourceScene = ({ active }: SceneProps) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const { colors } = useColorScheme();
  const progress = useSceneProgress(active);

  const points = [
    { icon: 'heart-outline', label: t('onboarding.scenes.openSource.point1') },
    { icon: 'code-slash-outline', label: t('onboarding.scenes.openSource.point2') },
    { icon: 'bug-outline', label: t('onboarding.scenes.openSource.point3') },
  ] as const;

  return (
    <Panel className="w-full">
      <View className="flex-row items-center gap-2.5 border-b border-border px-4 py-3">
        <MaterialCommunityIcons name="github" size={20} color={colors.foreground} />
        <Text className="flex-1 text-[15px] font-semibold">nossa-ufsc/mobile</Text>
        <View className="rounded-full border border-border px-2 py-0.5">
          <Text className="text-[11px] font-medium text-muted-foreground">
            {t('onboarding.scenes.openSource.public')}
          </Text>
        </View>
      </View>

      <View className="px-4 pb-2 pt-3">
        <View className="flex-row gap-[3px]">
          {Array.from({ length: GRID_COLS }, (_, col) => (
            <View key={col} className="flex-1 gap-[3px]">
              {Array.from({ length: GRID_ROWS }, (_, row) => (
                <ContributionCell
                  key={row}
                  progress={progress}
                  col={col}
                  level={LEVELS[col * GRID_ROWS + row]}
                />
              ))}
            </View>
          ))}
        </View>
        <View className="mt-2 flex-row items-center justify-between">
          <Text className="text-[12px] text-muted-foreground">
            {t('onboarding.scenes.openSource.activity')}
          </Text>
          <View className="flex-row items-center gap-1">
            <Ionicons name="star-outline" size={12} color={colors.grey} />
            <Ionicons name="git-branch-outline" size={12} color={colors.grey} />
            <Ionicons name="git-pull-request-outline" size={12} color={brand.ink} />
          </View>
        </View>
      </View>

      {points.map((point, idx) => (
        <Reveal key={point.icon} progress={progress} at={0.55 + idx * 0.1} span={0.22}>
          <View className="flex-row items-center gap-3 border-t border-border px-4 py-3">
            <Ionicons name={point.icon} size={18} color={idx === 0 ? brand.ink : colors.grey} />
            <Text className="flex-1 text-[15px] leading-5">{point.label}</Text>
          </View>
        </Reveal>
      ))}
    </Panel>
  );
};
