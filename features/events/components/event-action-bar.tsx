import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  cancelAnimation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from '@/ui/text';
import { useBrand } from '@/theme/brand';
import { useReduceMotion } from '@/utils/reduce-motion';

export const CTA_HEIGHT = 48;

const GAP = 12;

/** Curva fluida sem bounce: desaceleração contínua e precisa estilo iOS. */
const EASE_FLUID = Easing.bezier(0.32, 0.72, 0, 1);
const EASE_OUT = Easing.out(Easing.quad);

const PILL_CLASS = 'overflow-hidden rounded-xl';
const LABEL_CLASS = 'text-[17px] font-semibold';
const BORDER_CURVE = { borderCurve: 'continuous' as const };

type AttendanceProps = {
  attending: boolean;
  celebrating: boolean;
  disabled: boolean;
  onPress: () => void;
};

type TicketsProps = {
  label: string;
  onPress: () => void;
};

type Mode = 'idle' | 'celebrating' | 'attending';

const getMode = (attendance: AttendanceProps): Mode =>
  attendance.celebrating ? 'celebrating' : attendance.attending ? 'attending' : 'idle';

/** Resposta tátil curta e limpa no toque, sem efeito elástico. */
const usePressFeedback = (enabled: boolean) => {
  const pressed = useSharedValue(0);

  useEffect(() => {
    if (!enabled) {
      pressed.value = 0;
    }
  }, [enabled, pressed]);

  const onPressIn = () => {
    if (!enabled) return;
    pressed.value = withTiming(1, { duration: 80, easing: EASE_OUT });
  };

  const onPressOut = () => {
    pressed.value = withTiming(0, { duration: 150, easing: EASE_OUT });
  };

  return { pressed, onPressIn, onPressOut };
};

const PillText = ({ children, color }: { children: string; color: string }) => (
  <Text className={LABEL_CLASS} style={{ color }} maxFontSizeMultiplier={1.25} numberOfLines={1}>
    {children}
  </Text>
);

const targetGeometry = (
  mode: Mode,
  barWidth: number,
  ticketsCompact: number,
  attendCompact: number
) => {
  if (mode === 'celebrating') {
    return { left: 0, width: barWidth, attendTone: 0, ticketsSide: 0, ticketsTone: 1 };
  }
  if (mode === 'attending') {
    return { left: 0, width: attendCompact, attendTone: 1, ticketsSide: 1, ticketsTone: 0 };
  }
  return {
    left: ticketsCompact + GAP,
    width: Math.max(0, barWidth - ticketsCompact - GAP),
    attendTone: 0,
    ticketsSide: 0,
    ticketsTone: 1,
  };
};

/**
 * Barra com presença e ingressos lado a lado.
 * Controla posição, largura e cor diretamente por valores compartilhados para que
 * o botão confirmado expanda até ocupar a barra inteira e depois ceda espaço aos
 * ingressos em sincronia exata, sem sobreposição, salto de texto ou bounce.
 */
const DualActionBar = ({
  attendance,
  tickets,
}: {
  attendance: AttendanceProps;
  tickets: TicketsProps;
}) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const reduceMotion = useReduceMotion();
  const mode = getMode(attendance);

  const confirmLabel = t('attendance.confirm');
  const confirmedLabel = t('attendance.confirmed');
  const shortLabel = t('attendance.confirmedShort');

  const [barWidth, setBarWidth] = useState(0);
  const [ticketsCompactRaw, setTicketsCompactRaw] = useState(0);
  const [attendCompactRaw, setAttendCompactRaw] = useState(0);

  const ready = barWidth > 0 && ticketsCompactRaw > 0 && attendCompactRaw > 0;
  const maxCompact = Math.max(0, Math.floor((barWidth - GAP) * 0.48));
  const ticketsCompact = Math.min(ticketsCompactRaw, maxCompact);
  const attendCompact = Math.min(attendCompactRaw, maxCompact);

  const initializedRef = useRef(false);
  const prevModeRef = useRef<Mode>(mode);

  // Dimensões sincronizadas na thread de UI para manter o gap fixo em cada quadro.
  const barW = useSharedValue(0);
  const ticketsCompactV = useSharedValue(0);
  const attendCompactV = useSharedValue(0);

  // Geometria e tom das duas pílulas.
  const attendLeft = useSharedValue(0);
  const attendWidth = useSharedValue(0);
  const attendTone = useSharedValue(mode === 'attending' ? 1 : 0);
  const ticketsSide = useSharedValue(mode === 'attending' ? 1 : 0);
  const ticketsTone = useSharedValue(mode === 'attending' ? 0 : 1);

  // Cross-settle discreto usado apenas quando os dois lados invertem diretamente (ex.: cancelar).
  const swapOpacity = useSharedValue(1);
  const swapScale = useSharedValue(1);

  // Camadas de rótulo do botão de presença (absolutas, sem empilhar verticalmente).
  const idleOpacity = useSharedValue(mode === 'idle' ? 1 : 0);
  const idleY = useSharedValue(0);
  const celebrateOpacity = useSharedValue(mode === 'celebrating' ? 1 : 0);
  const celebrateY = useSharedValue(0);
  const checkScale = useSharedValue(1);
  const attendingOpacity = useSharedValue(mode === 'attending' ? 1 : 0);
  const attendingY = useSharedValue(0);

  const attendDimmed = mode === 'idle' && attendance.disabled;
  const attendInteractive = mode !== 'celebrating' && !attendDimmed;
  const ticketsInteractive = mode !== 'celebrating';

  const attendDimOpacity = useSharedValue(attendDimmed ? 0.55 : 1);
  useEffect(() => {
    attendDimOpacity.value = withTiming(attendDimmed ? 0.55 : 1, {
      duration: 160,
      easing: EASE_OUT,
    });
  }, [attendDimmed, attendDimOpacity]);

  const attendPress = usePressFeedback(attendInteractive);
  const ticketsPress = usePressFeedback(ticketsInteractive);

  useEffect(() => {
    if (!ready) return;

    barW.value = barWidth;
    ticketsCompactV.value = ticketsCompact;
    attendCompactV.value = attendCompact;

    const snapTo = (targetMode: Mode) => {
      const target = targetGeometry(targetMode, barWidth, ticketsCompact, attendCompact);
      cancelAnimation(swapOpacity);
      cancelAnimation(swapScale);
      swapOpacity.value = 1;
      swapScale.value = 1;
      attendLeft.value = target.left;
      attendWidth.value = target.width;
      attendTone.value = target.attendTone;
      ticketsSide.value = target.ticketsSide;
      ticketsTone.value = target.ticketsTone;
      idleOpacity.value = targetMode === 'idle' ? 1 : 0;
      idleY.value = 0;
      celebrateOpacity.value = targetMode === 'celebrating' ? 1 : 0;
      celebrateY.value = 0;
      checkScale.value = 1;
      attendingOpacity.value = targetMode === 'attending' ? 1 : 0;
      attendingY.value = 0;
    };

    if (!initializedRef.current) {
      initializedRef.current = true;
      prevModeRef.current = mode;
      snapTo(mode);
      return;
    }

    const from = prevModeRef.current;
    if (from === mode) {
      const target = targetGeometry(mode, barWidth, ticketsCompact, attendCompact);
      attendLeft.value = target.left;
      attendWidth.value = target.width;
      return;
    }

    prevModeRef.current = mode;

    if (reduceMotion) {
      snapTo(mode);
      return;
    }

    cancelAnimation(swapOpacity);
    cancelAnimation(swapScale);

    if (from === 'idle' && mode === 'celebrating') {
      swapOpacity.value = 1;
      swapScale.value = 1;
      ticketsSide.value = 0;
      ticketsTone.value = 1;

      attendLeft.value = withTiming(0, { duration: 320, easing: EASE_FLUID });
      attendWidth.value = withTiming(barWidth, { duration: 320, easing: EASE_FLUID });
      attendTone.value = withTiming(0, { duration: 240, easing: EASE_FLUID });

      idleOpacity.value = withTiming(0, { duration: 100, easing: EASE_OUT });
      idleY.value = withTiming(-3, { duration: 100, easing: EASE_OUT });
      attendingOpacity.value = 0;

      celebrateY.value = 4;
      celebrateY.value = withDelay(75, withTiming(0, { duration: 240, easing: EASE_FLUID }));
      celebrateOpacity.value = withDelay(75, withTiming(1, { duration: 200, easing: EASE_OUT }));
      checkScale.value = 0.84;
      checkScale.value = withDelay(80, withTiming(1, { duration: 240, easing: EASE_FLUID }));
      return;
    }

    if (from === 'celebrating' && mode === 'attending') {
      swapOpacity.value = 1;
      swapScale.value = 1;
      // Ingressos está com largura 0 e opacidade 0: reposiciona à direita antes de abrir.
      ticketsSide.value = 1;
      ticketsTone.value = 0;

      attendLeft.value = withTiming(0, { duration: 380, easing: EASE_FLUID });
      attendWidth.value = withTiming(attendCompact, { duration: 380, easing: EASE_FLUID });
      attendTone.value = withTiming(1, { duration: 340, easing: EASE_FLUID });

      celebrateOpacity.value = withTiming(0, { duration: 105, easing: EASE_OUT });
      celebrateY.value = withTiming(-2, { duration: 105, easing: EASE_OUT });
      idleOpacity.value = 0;

      attendingY.value = 3;
      attendingY.value = withDelay(150, withTiming(0, { duration: 220, easing: EASE_FLUID }));
      attendingOpacity.value = withDelay(150, withTiming(1, { duration: 200, easing: EASE_OUT }));
      return;
    }

    if (from === 'celebrating' && mode === 'idle') {
      swapOpacity.value = 1;
      swapScale.value = 1;
      ticketsSide.value = 0;
      ticketsTone.value = 1;

      attendLeft.value = withTiming(ticketsCompact + GAP, { duration: 320, easing: EASE_FLUID });
      attendWidth.value = withTiming(Math.max(0, barWidth - ticketsCompact - GAP), {
        duration: 320,
        easing: EASE_FLUID,
      });
      attendTone.value = withTiming(0, { duration: 240, easing: EASE_FLUID });

      celebrateOpacity.value = withTiming(0, { duration: 100, easing: EASE_OUT });
      celebrateY.value = withTiming(-2, { duration: 100, easing: EASE_OUT });
      attendingOpacity.value = 0;

      idleY.value = 3;
      idleY.value = withDelay(90, withTiming(0, { duration: 220, easing: EASE_FLUID }));
      idleOpacity.value = withDelay(90, withTiming(1, { duration: 200, easing: EASE_OUT }));
      return;
    }

    if (from === 'attending' && mode === 'celebrating') {
      swapOpacity.value = 1;
      swapScale.value = 1;
      ticketsSide.value = 1;

      attendLeft.value = withTiming(0, { duration: 320, easing: EASE_FLUID });
      attendWidth.value = withTiming(barWidth, { duration: 320, easing: EASE_FLUID });
      attendTone.value = withTiming(0, { duration: 280, easing: EASE_FLUID });

      attendingOpacity.value = withTiming(0, { duration: 100, easing: EASE_OUT });
      idleOpacity.value = 0;

      celebrateY.value = 4;
      celebrateY.value = withDelay(80, withTiming(0, { duration: 240, easing: EASE_FLUID }));
      celebrateOpacity.value = withDelay(80, withTiming(1, { duration: 200, easing: EASE_OUT }));
      checkScale.value = 0.84;
      checkScale.value = withDelay(85, withTiming(1, { duration: 240, easing: EASE_FLUID }));
      return;
    }

    // Troca direta entre attending <-> idle (ex.: cancelar presença ou carga inicial):
    // fade curto e troca atômica na thread de UI para evitar os botões se cruzarem.
    const target = targetGeometry(mode, barWidth, ticketsCompact, attendCompact);
    const nextIsAttending = mode === 'attending';
    swapScale.value = withTiming(0.985, { duration: 115, easing: EASE_OUT });
    swapOpacity.value = withTiming(0, { duration: 115, easing: EASE_OUT }, (finished) => {
      'worklet';
      if (!finished) return;
      attendLeft.value = target.left;
      attendWidth.value = target.width;
      attendTone.value = target.attendTone;
      ticketsSide.value = target.ticketsSide;
      ticketsTone.value = target.ticketsTone;
      idleOpacity.value = nextIsAttending ? 0 : 1;
      idleY.value = 0;
      celebrateOpacity.value = 0;
      celebrateY.value = 0;
      checkScale.value = 1;
      attendingOpacity.value = nextIsAttending ? 1 : 0;
      attendingY.value = 0;
      swapScale.value = withTiming(1, { duration: 200, easing: EASE_FLUID });
      swapOpacity.value = withTiming(1, { duration: 200, easing: EASE_FLUID });
    });
  }, [
    ready,
    mode,
    barWidth,
    ticketsCompact,
    attendCompact,
    reduceMotion,
    barW,
    ticketsCompactV,
    attendCompactV,
    attendLeft,
    attendWidth,
    attendTone,
    ticketsSide,
    ticketsTone,
    swapOpacity,
    swapScale,
    idleOpacity,
    idleY,
    celebrateOpacity,
    celebrateY,
    checkScale,
    attendingOpacity,
    attendingY,
  ]);

  const fill = brand.fill;
  const tint = brand.tint;

  const attendPillStyle = useAnimatedStyle(() => {
    const pressScale = interpolate(attendPress.pressed.value, [0, 1], [1, 0.985]);
    const pressOpacity = interpolate(attendPress.pressed.value, [0, 1], [1, 0.84]);
    return {
      left: attendLeft.value,
      width: attendWidth.value,
      opacity: swapOpacity.value * pressOpacity * attendDimOpacity.value,
      backgroundColor: interpolateColor(attendTone.value, [0, 1], [fill, tint]),
      transform: [{ scale: swapScale.value * pressScale }],
    };
  }, [fill, tint]);

  const ticketsPillStyle = useAnimatedStyle(() => {
    const onRight = ticketsSide.value > 0.5;
    const rawWidth = onRight
      ? barW.value - (attendLeft.value + attendWidth.value) - GAP
      : attendLeft.value - GAP;
    const width = Math.max(0, rawWidth);
    const left = onRight ? attendLeft.value + attendWidth.value + GAP : 0;

    const targetW = onRight ? barW.value - attendCompactV.value - GAP : ticketsCompactV.value;
    const ratio = targetW > 0 ? Math.min(1, width / targetW) : 0;
    const openOpacity = interpolate(ratio, [0.06, 0.42], [0, 1], Extrapolation.CLAMP);

    const pressScale = interpolate(ticketsPress.pressed.value, [0, 1], [1, 0.985]);
    const pressOpacity = interpolate(ticketsPress.pressed.value, [0, 1], [1, 0.84]);

    return {
      left,
      width,
      opacity: openOpacity * swapOpacity.value * pressOpacity,
      backgroundColor: interpolateColor(ticketsTone.value, [0, 1], [fill, tint]),
      transform: [{ scale: swapScale.value * pressScale }],
    };
  }, [fill, tint]);

  const ticketsContentStyle = useAnimatedStyle(() => {
    const onRight = ticketsSide.value > 0.5;
    const rawWidth = onRight
      ? barW.value - (attendLeft.value + attendWidth.value) - GAP
      : attendLeft.value - GAP;
    const width = Math.max(0, rawWidth);
    const targetW = onRight ? barW.value - attendCompactV.value - GAP : ticketsCompactV.value;
    const ratio = targetW > 0 ? Math.min(1, width / targetW) : 0;
    const opacity = interpolate(ratio, [0.5, 0.9], [0, 1], Extrapolation.CLAMP);
    const shift = onRight
      ? interpolate(ratio, [0.5, 1], [6, 0], Extrapolation.CLAMP)
      : interpolate(ratio, [0.5, 1], [-6, 0], Extrapolation.CLAMP);

    return {
      opacity,
      transform: [{ translateX: shift }],
    };
  });

  const ticketsWhiteTextStyle = useAnimatedStyle(() => ({
    opacity: 1 - ticketsTone.value,
  }));

  const ticketsInkTextStyle = useAnimatedStyle(() => ({
    opacity: ticketsTone.value,
  }));

  const idleLabelStyle = useAnimatedStyle(() => ({
    opacity: idleOpacity.value,
    transform: [{ translateY: idleY.value }],
  }));

  const celebrateLabelStyle = useAnimatedStyle(() => ({
    opacity: celebrateOpacity.value,
    transform: [{ translateY: celebrateY.value }],
  }));

  const checkIconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
  }));

  const attendingLabelStyle = useAnimatedStyle(() => ({
    opacity: attendingOpacity.value,
    transform: [{ translateY: attendingY.value }],
  }));

  const attendAccessibilityLabel =
    mode === 'celebrating' ? confirmedLabel : mode === 'attending' ? shortLabel : confirmLabel;

  const idleLabelWidth = Math.max(0, barWidth - ticketsCompact - GAP);

  return (
    <View
      style={{ height: CTA_HEIGHT }}
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width);
        if (w > 0 && w !== barWidth) setBarWidth(w);
      }}>
      {/* Medidores invisíveis para capturar a largura real dos rótulos compactos (inclui escala de fonte). */}
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ position: 'absolute', left: 0, top: 0, opacity: 0, alignItems: 'flex-start' }}>
        <View
          className="flex-row items-center px-5"
          style={{ height: CTA_HEIGHT, alignSelf: 'flex-start' }}
          onLayout={(e) => {
            const w = Math.ceil(e.nativeEvent.layout.width);
            if (w > 0 && w !== ticketsCompactRaw) setTicketsCompactRaw(w);
          }}>
          <PillText color="#FFFFFF">{tickets.label}</PillText>
        </View>
        <View
          className="flex-row items-center gap-1.5 px-5"
          style={{ height: CTA_HEIGHT, alignSelf: 'flex-start' }}
          onLayout={(e) => {
            const w = Math.ceil(e.nativeEvent.layout.width);
            if (w > 0 && w !== attendCompactRaw) setAttendCompactRaw(w);
          }}>
          <Ionicons name="checkmark-circle" size={18} color={brand.ink} />
          <PillText color={brand.ink}>{shortLabel}</PillText>
        </View>
      </View>

      {ready ? (
        <View className="flex-1">
          <Animated.View
            pointerEvents={ticketsInteractive ? 'auto' : 'none'}
            accessibilityElementsHidden={!ticketsInteractive}
            importantForAccessibility={ticketsInteractive ? 'auto' : 'no-hide-descendants'}
            className={PILL_CLASS}
            style={[
              BORDER_CURVE,
              { position: 'absolute', top: 0, height: CTA_HEIGHT },
              ticketsPillStyle,
            ]}>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={tickets.label}
              onPress={tickets.onPress}
              onPressIn={ticketsPress.onPressIn}
              onPressOut={ticketsPress.onPressOut}
              className="flex-1 items-center justify-center">
              <Animated.View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[{ width: ticketsCompact, height: CTA_HEIGHT }, ticketsContentStyle]}>
                <Animated.View
                  style={[StyleSheet.absoluteFill, ticketsWhiteTextStyle]}
                  className="items-center justify-center px-4">
                  <PillText color="#FFFFFF">{tickets.label}</PillText>
                </Animated.View>
                <Animated.View
                  style={[StyleSheet.absoluteFill, ticketsInkTextStyle]}
                  className="items-center justify-center px-4">
                  <PillText color={brand.ink}>{tickets.label}</PillText>
                </Animated.View>
              </Animated.View>
            </Pressable>
          </Animated.View>

          <Animated.View
            className={PILL_CLASS}
            style={[
              BORDER_CURVE,
              { position: 'absolute', top: 0, height: CTA_HEIGHT },
              attendPillStyle,
            ]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={attendAccessibilityLabel}
              accessibilityState={{ disabled: attendDimmed }}
              disabled={!attendInteractive}
              onPress={attendance.onPress}
              onPressIn={attendPress.onPressIn}
              onPressOut={attendPress.onPressOut}
              className="flex-1 items-center justify-center">
              <Animated.View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[StyleSheet.absoluteFill, idleLabelStyle]}
                className="items-center justify-center">
                <View style={{ width: idleLabelWidth }} className="items-center px-4">
                  <PillText color="#FFFFFF">{confirmLabel}</PillText>
                </View>
              </Animated.View>

              <Animated.View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[StyleSheet.absoluteFill, celebrateLabelStyle]}
                className="items-center justify-center">
                <View
                  style={{ width: barWidth }}
                  className="flex-row items-center justify-center gap-1.5 px-4">
                  <Animated.View style={checkIconStyle}>
                    <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
                  </Animated.View>
                  <PillText color="#FFFFFF">{confirmedLabel}</PillText>
                </View>
              </Animated.View>

              <Animated.View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[StyleSheet.absoluteFill, attendingLabelStyle]}
                className="items-center justify-center">
                <View
                  style={{ width: attendCompact }}
                  className="flex-row items-center justify-center gap-1.5 px-4">
                  <Ionicons name="checkmark-circle" size={18} color={brand.ink} />
                  <PillText color={brand.ink}>{shortLabel}</PillText>
                </View>
              </Animated.View>
            </Pressable>
          </Animated.View>
        </View>
      ) : (
        /* Primeiro quadro antes do onLayout: mesma aparência exata, sem atraso nem piscar. */
        <View className="flex-1 flex-row gap-3">
          {mode === 'attending' ? (
            <>
              <View
                className={PILL_CLASS}
                style={[BORDER_CURVE, { height: CTA_HEIGHT, backgroundColor: brand.tint }]}>
                <View className="flex-1 flex-row items-center justify-center gap-1.5 px-5">
                  <Ionicons name="checkmark-circle" size={18} color={brand.ink} />
                  <PillText color={brand.ink}>{shortLabel}</PillText>
                </View>
              </View>
              <View
                className={PILL_CLASS}
                style={[
                  BORDER_CURVE,
                  { flex: 1, height: CTA_HEIGHT, backgroundColor: brand.fill },
                ]}>
                <View className="flex-1 items-center justify-center px-5">
                  <PillText color="#FFFFFF">{tickets.label}</PillText>
                </View>
              </View>
            </>
          ) : mode === 'celebrating' ? (
            <View
              className={PILL_CLASS}
              style={[BORDER_CURVE, { flex: 1, height: CTA_HEIGHT, backgroundColor: brand.fill }]}>
              <View className="flex-1 flex-row items-center justify-center gap-1.5 px-5">
                <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
                <PillText color="#FFFFFF">{confirmedLabel}</PillText>
              </View>
            </View>
          ) : (
            <>
              <View
                className={PILL_CLASS}
                style={[BORDER_CURVE, { height: CTA_HEIGHT, backgroundColor: brand.tint }]}>
                <View className="flex-1 items-center justify-center px-5">
                  <PillText color={brand.ink}>{tickets.label}</PillText>
                </View>
              </View>
              <View
                className={PILL_CLASS}
                style={[
                  BORDER_CURVE,
                  {
                    flex: 1,
                    height: CTA_HEIGHT,
                    backgroundColor: brand.fill,
                    opacity: attendDimmed ? 0.55 : 1,
                  },
                ]}>
                <View className="flex-1 items-center justify-center px-5">
                  <PillText color="#FFFFFF">{confirmLabel}</PillText>
                </View>
              </View>
            </>
          )}
        </View>
      )}
    </View>
  );
};

/** Barra apenas com presença (sem link de ingressos): transição suave de cor e texto no lugar. */
const SingleAttendBar = ({ attendance }: { attendance: AttendanceProps }) => {
  const { t } = useTranslation();
  const brand = useBrand();
  const reduceMotion = useReduceMotion();
  const mode = getMode(attendance);

  const confirmLabel = t('attendance.confirm');
  const confirmedLabel = t('attendance.confirmed');

  const prevModeRef = useRef<Mode>(mode);
  const tone = useSharedValue(mode === 'attending' ? 1 : 0);
  const idleOpacity = useSharedValue(mode === 'idle' ? 1 : 0);
  const idleY = useSharedValue(0);
  const celebrateOpacity = useSharedValue(mode === 'celebrating' ? 1 : 0);
  const celebrateY = useSharedValue(0);
  const checkScale = useSharedValue(1);
  const attendingOpacity = useSharedValue(mode === 'attending' ? 1 : 0);

  const dimmed = mode === 'idle' && attendance.disabled;
  const interactive = mode !== 'celebrating' && !dimmed;
  const dimOpacity = useSharedValue(dimmed ? 0.55 : 1);
  useEffect(() => {
    dimOpacity.value = withTiming(dimmed ? 0.55 : 1, { duration: 160, easing: EASE_OUT });
  }, [dimmed, dimOpacity]);
  const press = usePressFeedback(interactive);

  useEffect(() => {
    const from = prevModeRef.current;
    if (from === mode) return;
    prevModeRef.current = mode;

    if (reduceMotion) {
      tone.value = mode === 'attending' ? 1 : 0;
      idleOpacity.value = mode === 'idle' ? 1 : 0;
      idleY.value = 0;
      celebrateOpacity.value = mode === 'celebrating' ? 1 : 0;
      celebrateY.value = 0;
      checkScale.value = 1;
      attendingOpacity.value = mode === 'attending' ? 1 : 0;
      return;
    }

    if (mode === 'celebrating') {
      tone.value = withTiming(0, { duration: 240, easing: EASE_FLUID });
      idleOpacity.value = withTiming(0, { duration: 100, easing: EASE_OUT });
      idleY.value = withTiming(-3, { duration: 100, easing: EASE_OUT });
      attendingOpacity.value = withTiming(0, { duration: 100, easing: EASE_OUT });

      celebrateY.value = 4;
      celebrateY.value = withDelay(70, withTiming(0, { duration: 240, easing: EASE_FLUID }));
      celebrateOpacity.value = withDelay(70, withTiming(1, { duration: 200, easing: EASE_OUT }));
      checkScale.value = 0.84;
      checkScale.value = withDelay(75, withTiming(1, { duration: 240, easing: EASE_FLUID }));
      return;
    }

    if (mode === 'attending') {
      tone.value = withTiming(1, { duration: 320, easing: EASE_FLUID });
      idleOpacity.value = withTiming(0, { duration: 120, easing: EASE_OUT });
      if (from === 'celebrating') {
        // Mesmo texto no mesmo lugar: só transforma branco -> cor da marca junto do fundo.
        celebrateOpacity.value = withTiming(0, { duration: 300, easing: EASE_FLUID });
        attendingOpacity.value = withTiming(1, { duration: 300, easing: EASE_FLUID });
      } else {
        celebrateOpacity.value = 0;
        attendingOpacity.value = withDelay(70, withTiming(1, { duration: 200, easing: EASE_OUT }));
      }
      return;
    }

    tone.value = withTiming(0, { duration: 280, easing: EASE_FLUID });
    celebrateOpacity.value = withTiming(0, { duration: 100, easing: EASE_OUT });
    attendingOpacity.value = withTiming(0, { duration: 100, easing: EASE_OUT });
    idleY.value = 3;
    idleY.value = withDelay(80, withTiming(0, { duration: 220, easing: EASE_FLUID }));
    idleOpacity.value = withDelay(80, withTiming(1, { duration: 200, easing: EASE_OUT }));
  }, [
    mode,
    reduceMotion,
    tone,
    idleOpacity,
    idleY,
    celebrateOpacity,
    celebrateY,
    checkScale,
    attendingOpacity,
  ]);

  const fill = brand.fill;
  const tint = brand.tint;

  const pillStyle = useAnimatedStyle(() => {
    const pressScale = interpolate(press.pressed.value, [0, 1], [1, 0.985]);
    const pressOpacity = interpolate(press.pressed.value, [0, 1], [1, 0.84]);
    return {
      backgroundColor: interpolateColor(tone.value, [0, 1], [fill, tint]),
      opacity: pressOpacity * dimOpacity.value,
      transform: [{ scale: pressScale }],
    };
  }, [fill, tint]);

  const idleStyle = useAnimatedStyle(() => ({
    opacity: idleOpacity.value,
    transform: [{ translateY: idleY.value }],
  }));

  const celebrateStyle = useAnimatedStyle(() => ({
    opacity: celebrateOpacity.value,
    transform: [{ translateY: celebrateY.value }],
  }));

  const checkStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
  }));

  const attendingStyle = useAnimatedStyle(() => ({
    opacity: attendingOpacity.value,
  }));

  const label = mode === 'idle' ? confirmLabel : confirmedLabel;

  return (
    <Animated.View className={PILL_CLASS} style={[BORDER_CURVE, { height: CTA_HEIGHT }, pillStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: dimmed }}
        disabled={!interactive}
        onPress={attendance.onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        className="flex-1 items-center justify-center">
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, idleStyle]}
          className="items-center justify-center px-5">
          <PillText color="#FFFFFF">{confirmLabel}</PillText>
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, celebrateStyle]}
          className="flex-row items-center justify-center gap-1.5 px-5">
          <Animated.View style={checkStyle}>
            <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
          </Animated.View>
          <PillText color="#FFFFFF">{confirmedLabel}</PillText>
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, attendingStyle]}
          className="flex-row items-center justify-center gap-1.5 px-5">
          <Ionicons name="checkmark-circle" size={18} color={brand.ink} />
          <PillText color={brand.ink}>{confirmedLabel}</PillText>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
};

/** Barra apenas com ingressos/inscrição. */
const SingleTicketsBar = ({ tickets }: { tickets: TicketsProps }) => {
  const brand = useBrand();
  const press = usePressFeedback(true);

  const pillStyle = useAnimatedStyle(() => {
    const pressScale = interpolate(press.pressed.value, [0, 1], [1, 0.985]);
    const pressOpacity = interpolate(press.pressed.value, [0, 1], [1, 0.84]);
    return {
      opacity: pressOpacity,
      transform: [{ scale: pressScale }],
    };
  });

  return (
    <Animated.View
      className={PILL_CLASS}
      style={[BORDER_CURVE, { height: CTA_HEIGHT, backgroundColor: brand.fill }, pillStyle]}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={tickets.label}
        onPress={tickets.onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        className="flex-1 items-center justify-center px-5">
        <PillText color="#FFFFFF">{tickets.label}</PillText>
      </Pressable>
    </Animated.View>
  );
};

/**
 * Barra fixa do evento: presença e ingressos. Sem presença, confirmar é o destaque.
 * Ao confirmar, o botão ocupa a barra inteira por um instante ("Presença confirmada")
 * e depois encolhe para "Vou", devolvendo o destaque aos ingressos.
 */
export const EventActionBar = ({
  bottomInset,
  attendance,
  tickets,
}: {
  bottomInset: number;
  attendance: AttendanceProps | null;
  tickets: TicketsProps | null;
}) => (
  <View
    className="absolute right-0 bottom-0 left-0 border-t border-border bg-background px-4 pt-3"
    style={{ paddingBottom: Math.max(bottomInset, 12) }}>
    {attendance && tickets ? (
      <DualActionBar attendance={attendance} tickets={tickets} />
    ) : attendance ? (
      <SingleAttendBar attendance={attendance} />
    ) : tickets ? (
      <SingleTicketsBar tickets={tickets} />
    ) : null}
  </View>
);
