import { useState, type ComponentType, type ReactNode } from 'react';
import { Image, Linking, Pressable, useWindowDimensions, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import {
  ONBOARDING_MAX_WIDTH,
  OnboardingFooter,
  PrimaryAction,
} from '../components/primary-action';
import {
  ClassroomScene,
  CommunityScene,
  EventsScene,
  IntroScene,
  MapScene,
  MenuScene,
  MoodleScene,
  OpenSourceScene,
  ProfileScene,
  ScheduleScene,
  WidgetsScene,
  type SceneProps,
} from '../components/onboarding-scenes';
import { useReduceMotion } from '@/utils/reduce-motion';

/**
 * Roteiro: abertura → horários → Moodle → RU → widgets → mapa → perfil → turma → comunidade →
 * eventos → código aberto. Cada página é uma prévia animada da tela de verdade.
 */
const SLIDES: { key: string; Scene: ComponentType<SceneProps> }[] = [
  { key: 'intro', Scene: IntroScene },
  { key: 'schedule', Scene: ScheduleScene },
  { key: 'moodle', Scene: MoodleScene },
  { key: 'menu', Scene: MenuScene },
  { key: 'widgets', Scene: WidgetsScene },
  { key: 'map', Scene: MapScene },
  { key: 'profile', Scene: ProfileScene },
  { key: 'classroom', Scene: ClassroomScene },
  { key: 'community', Scene: CommunityScene },
  { key: 'events', Scene: EventsScene },
  { key: 'openSource', Scene: OpenSourceScene },
];

const GITHUB_REPO_URL = 'https://github.com/nossa-ufsc/app';

export const Wordmark = ({ height = 24 }: { height?: number }) => {
  const brand = useBrand();
  return (
    <Image
      source={require('@/assets/splash-icon.png')}
      style={{ height, width: (height * 573) / 301, tintColor: brand.ink }}
      resizeMode="contain"
      accessibilityLabel="Nossa UFSC"
    />
  );
};

/** Reduz a cena quando a tela é baixa demais (iPhone SE, Android pequeno). */
const FitToHeight = ({ children }: { children: ReactNode }) => {
  const [available, setAvailable] = useState(0);
  const [content, setContent] = useState(0);
  const scale = available && content > available ? available / content : 1;

  return (
    <View
      className="flex-1 items-center justify-center"
      onLayout={(e) => setAvailable(e.nativeEvent.layout.height)}>
      <View
        className="w-full"
        onLayout={(e) => setContent(e.nativeEvent.layout.height)}
        style={{ transform: [{ scale }] }}>
        {children}
      </View>
    </View>
  );
};

const GithubLink = () => {
  const { t } = useTranslation();
  const brand = useBrand();
  return (
    <Pressable
      accessibilityRole="link"
      hitSlop={8}
      onPress={() => {
        Haptics.selectionAsync();
        Linking.openURL(GITHUB_REPO_URL);
      }}
      className="mt-3 flex-row items-center gap-1.5 self-start active:opacity-60">
      <MaterialCommunityIcons name="github" size={17} color={brand.ink} />
      <Text
        className="text-[15px] font-semibold"
        style={{ color: brand.ink }}
        maxFontSizeMultiplier={1.25}>
        {t('onboarding.initial.github')}
      </Text>
    </Pressable>
  );
};

const Page = ({
  index,
  width,
  scrollX,
  active,
  slideKey,
  Scene,
}: {
  index: number;
  width: number;
  scrollX: SharedValue<number>;
  active: boolean;
  slideKey: string;
  Scene: ComponentType<SceneProps>;
}) => {
  const { t } = useTranslation();
  const reduceMotion = useReduceMotion();
  const range = [(index - 1) * width, index * width, (index + 1) * width];

  // Prévia e texto andam um pouco mais rápido que a página (em velocidades diferentes): dá profundidade sem a cena vizinha vazar para a tela atual.
  // Com "reduzir movimento", sem paralaxe: a página só desliza com o dedo e o conteúdo esmaece.
  const sceneStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollX.value, range, [0.2, 1, 0.2], Extrapolation.CLAMP),
    transform: reduceMotion
      ? []
      : [
          { translateX: interpolate(scrollX.value, range, [width * 0.2, 0, -width * 0.2]) },
          { scale: interpolate(scrollX.value, range, [0.92, 1, 0.92], Extrapolation.CLAMP) },
        ],
  }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollX.value, range, [0, 1, 0], Extrapolation.CLAMP),
    transform: reduceMotion
      ? []
      : [{ translateX: interpolate(scrollX.value, range, [width * 0.25, 0, -width * 0.25]) }],
  }));

  return (
    <View style={{ width }} className="flex-1 px-6">
      {/* No iPad o conteúdo fica numa coluna do tamanho de um celular, centralizada. */}
      <View className="w-full flex-1 self-center" style={{ maxWidth: ONBOARDING_MAX_WIDTH }}>
        <Animated.View className="flex-1 py-3" style={sceneStyle}>
          <FitToHeight>
            <Scene active={active} />
          </FitToHeight>
        </Animated.View>
        <Animated.View className="pb-1 pt-3" style={textStyle}>
          <Text className="text-[28px] font-semibold leading-[34px]" maxFontSizeMultiplier={1.25}>
            {t(`onboarding.slides.${slideKey}.title`)}
          </Text>
          <Text
            className="mt-2 text-[17px] leading-6 text-muted-foreground"
            maxFontSizeMultiplier={1.25}>
            {t(`onboarding.slides.${slideKey}.subtitle`)}
          </Text>
          {slideKey === 'openSource' ? <GithubLink /> : null}
        </Animated.View>
      </View>
    </View>
  );
};

export const OnboardingInitialScreen = ({
  onNext,
  onSkipToLogin,
}: {
  onNext: () => void;
  onSkipToLogin: () => void;
}) => {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollX = useSharedValue(0);
  const reduceMotion = useReduceMotion();
  const [activeIndex, setActiveIndex] = useState(0);

  const isLastSlide = activeIndex === SLIDES.length - 1;

  const onScroll = useAnimatedScrollHandler((event) => {
    scrollX.value = event.contentOffset.x;
  });

  const changeIndex = (next: number) => {
    setActiveIndex(next);
    Haptics.selectionAsync();
  };

  // A página vira "ativa" assim que passa da metade, então a cena já começa a se montar no gesto.
  useAnimatedReaction(
    () => Math.round(scrollX.value / width),
    (next, previous) => {
      if (previous !== null && next !== previous && next >= 0 && next < SLIDES.length) {
        scheduleOnRN(changeIndex, next);
      }
    },
    [width]
  );

  const handlePrimaryPress = () => {
    if (isLastSlide) {
      onNext();
      return;
    }
    scrollRef.current?.scrollTo({ x: (activeIndex + 1) * width, animated: !reduceMotion });
  };

  const skipStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      scrollX.value,
      [(SLIDES.length - 2) * width, (SLIDES.length - 1) * width],
      [1, 0],
      Extrapolation.CLAMP
    ),
  }));

  return (
    <View className="flex-1 bg-background">
      <View className="h-12 flex-row items-center justify-between px-6">
        <Wordmark height={22} />
        <Animated.View style={skipStyle} pointerEvents={isLastSlide ? 'none' : 'auto'}>
          <Pressable
            hitSlop={12}
            onPress={() => {
              Haptics.selectionAsync();
              onSkipToLogin();
            }}>
            <Text className="text-[15px] text-muted-foreground" maxFontSizeMultiplier={1.25}>
              {t('onboarding.skip')}
            </Text>
          </Pressable>
        </Animated.View>
      </View>

      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={{ flex: 1 }}>
        {SLIDES.map(({ key, Scene }, index) => (
          <Page
            key={key}
            index={index}
            width={width}
            scrollX={scrollX}
            active={index === activeIndex}
            slideKey={key}
            Scene={Scene}
          />
        ))}
      </Animated.ScrollView>

      <OnboardingFooter>
        <PrimaryAction
          label={isLastSlide ? t('onboarding.initial.start') : t('onboarding.campus.next')}
          onPress={handlePrimaryPress}
        />
      </OnboardingFooter>
    </View>
  );
};
