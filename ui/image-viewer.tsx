import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  Share,
  StatusBar,
  useWindowDimensions,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { File, Paths } from 'expo-file-system';
import { useTranslation } from 'react-i18next';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  clamp,
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ExpoImage, type ImageSource } from '@/ui/image';
import { useColorScheme } from '@/utils/use-color-scheme';

const AnimatedImage = Animated.createAnimatedComponent(ExpoImage);

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
/** Arrastar pra baixo além disso (com zoom 1x) fecha o visualizador. */
const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 800;
/** Quanto do arrasto passa quando a imagem ampliada já está na borda. */
const EDGE_RESISTANCE = 0.3;
const DECELERATION = 0.994;
const EASE_OUT = Easing.bezier(0.25, 0.1, 0.25, 1);
/** Zoom/ajustes sem quique: curva padrão do iOS. */
const ZOOM_TIMING = { duration: 280, easing: EASE_OUT };
/** Mola criticamente amortecida: volta rápido e sem passar do ponto. */
const SNAP_BACK = { stiffness: 320, damping: 36, mass: 1 };

/** Zoom além dos limites cede cada vez menos (efeito elástico, sem travar seco). */
function rubberScale(s: number) {
  'worklet';
  if (s > MAX_SCALE) return MAX_SCALE * Math.pow(s / MAX_SCALE, 0.35);
  if (s < MIN_SCALE) return MIN_SCALE * Math.pow(s / MIN_SCALE, 0.5);
  return s;
}

interface ImageViewerProps {
  /** Remota (`{ uri }`) ou empacotada (`require(...)`, ex.: a imagem padrão de eventos). */
  source: ImageSource;
  visible: boolean;
  onClose: () => void;
  accessibilityLabel?: string;
}

const extensionOf = (uri: string) => /\.(jpe?g|png|webp|heic|gif)(?:\?|$)/i.exec(uri)?.[1] ?? 'jpg';

/** URL de uma fonte remota (`{ uri }` ou string); vazio para imagem empacotada. */
const uriOf = (source: ImageSource) => {
  if (typeof source === 'string') return source;
  if (source && typeof source === 'object' && 'uri' in source) return source.uri ?? '';
  return '';
};

/**
 * Abre a folha de compartilhar do sistema com a imagem: no iOS ela já traz "Salvar
 * imagem" (vai para Fotos), sem biblioteca nativa extra. Usa o arquivo que o expo-image
 * já tem em disco e só baixa de novo se ele não estiver lá. No Android a folha recebe
 * só o link.
 */
async function shareImage(uri: string) {
  if (Platform.OS !== 'ios') {
    await Share.share({ message: uri });
    return;
  }
  const target = new File(Paths.cache, `nossa-ufsc-${Date.now()}.${extensionOf(uri)}`);
  const cachedPath = await ExpoImage.getCachePathAsync(uri).catch(() => null);
  const cached = cachedPath
    ? new File(cachedPath.startsWith('file://') ? cachedPath : `file://${cachedPath}`)
    : null;
  if (cached?.exists) {
    cached.copy(target);
    await Share.share({ url: target.uri });
    return;
  }
  const saved = await File.downloadFileAsync(uri, target);
  await Share.share({ url: saved.uri });
}

/**
 * Visualizador de imagem em tela cheia: pinça pra dar zoom (em torno dos dedos),
 * arrasta quando ampliada, toque duplo alterna o zoom e arrastar pra baixo fecha. Imagem
 * remota ganha o botão de compartilhar/salvar no canto direito.
 */
export const ImageViewer = ({ source, visible, onClose, accessibilityLabel }: ImageViewerProps) => {
  const { t } = useTranslation();
  const uri = uriOf(source);
  const remote = /^https?:\/\//.test(uri);
  const [sharing, setSharing] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const { width: W, height: H } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const { colors, isDarkColorScheme } = useColorScheme();
  // O tamanho vale só para a imagem que o mediu: trocar de imagem não herda o da anterior.
  const sourceKey = typeof source === 'number' ? `asset:${source}` : uri;
  const [measured, setMeasured] = useState<{ key: string; w: number; h: number } | null>(null);
  const size = measured?.key === sourceKey ? measured : null;

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    // Lê do cache do expo-image (a imagem já apareceu na tela antes de abrir aqui).
    ExpoImage.loadAsync(source as string | number, { maxWidth: W * 2, maxHeight: H * 2 })
      .then((ref) => alive && setMeasured({ key: sourceKey, w: ref.width, h: ref.height }))
      .catch(() => alive && setMeasured({ key: sourceKey, w: W, h: H }));
    return () => {
      alive = false;
    };
  }, [source, sourceKey, visible, W, H]);

  // Tamanho da imagem "contida" na tela (o que se vê com zoom 1x).
  const fit = size ? Math.min(W / size.w, H / size.h) : 1;
  const dispW = size ? size.w * fit : W;
  const dispH = size ? size.h * fit : H;

  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  // Arrasto pra fechar (só com zoom 1x), separado do deslocamento do zoom.
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const pinching = useSharedValue(false);
  const dismissing = useSharedValue(false);
  const pinchStart = useSharedValue({ s: 1, x: 0, y: 0, fx: 0, fy: 0 });
  const controls = useSharedValue(1);
  const enter = useSharedValue(0);

  useEffect(() => {
    if (!visible) return;
    scale.value = 1;
    tx.value = 0;
    ty.value = 0;
    dx.value = 0;
    dy.value = 0;
    dismissing.value = false;
    controls.value = 1;
    setControlsVisible(true);
    enter.value = 0;
    enter.value = withTiming(1, { duration: 220, easing: EASE_OUT });
  }, [visible, scale, tx, ty, dx, dy, dismissing, controls, enter]);

  /** Limites do deslocamento pra imagem ampliada não deixar folga nas bordas. */
  const bounds = (s: number) => {
    'worklet';
    return {
      x: Math.max(0, (dispW * s - W) / 2),
      y: Math.max(0, (dispH * s - H) / 2),
    };
  };

  /** Anima zoom e deslocamento até um estado válido, sem passar do ponto. */
  const animateTo = (s: number, x: number, y: number) => {
    'worklet';
    const b = bounds(s);
    scale.value = withTiming(s, ZOOM_TIMING);
    tx.value = withTiming(clamp(x, -b.x, b.x), ZOOM_TIMING);
    ty.value = withTiming(clamp(y, -b.y, b.y), ZOOM_TIMING);
  };

  const pinch = Gesture.Pinch()
    .onStart((e) => {
      pinching.value = true;
      // Pinça no meio de um arrasto pra fechar: devolve a imagem ao lugar.
      if (dismissing.value) {
        dismissing.value = false;
        dx.value = withTiming(0, ZOOM_TIMING);
        dy.value = withTiming(0, ZOOM_TIMING);
      }
      pinchStart.value = {
        s: scale.value,
        x: tx.value,
        y: ty.value,
        fx: e.focalX - W / 2,
        fy: e.focalY - H / 2,
      };
    })
    .onUpdate((e) => {
      const st = pinchStart.value;
      const s = rubberScale(st.s * e.scale);
      // O ponto que estava sob os dedos acompanha os dedos (zoom + arrasto com dois dedos).
      const px = (st.fx - st.x) / st.s;
      const py = (st.fy - st.y) / st.s;
      scale.value = s;
      tx.value = e.focalX - W / 2 - px * s;
      ty.value = e.focalY - H / 2 - py * s;
    })
    .onEnd(() => {
      pinching.value = false;
      if (scale.value <= MIN_SCALE) {
        animateTo(MIN_SCALE, 0, 0);
        return;
      }
      const s = Math.min(scale.value, MAX_SCALE);
      // Mantém o ponto central da pinça ao recolher o excesso de zoom.
      const k = s / scale.value;
      animateTo(s, tx.value * k, ty.value * k);
    })
    .onFinalize(() => {
      pinching.value = false;
    });

  const pan = Gesture.Pan()
    .averageTouches(true)
    .onStart(() => {
      dismissing.value = scale.value <= MIN_SCALE + 0.01 && !pinching.value;
    })
    .onChange((e) => {
      if (pinching.value) return;
      if (dismissing.value) {
        dx.value += e.changeX;
        dy.value += e.changeY;
        return;
      }
      // Ampliada: segue o dedo e resiste ao passar da borda.
      const b = bounds(scale.value);
      const nx = tx.value + e.changeX;
      const ny = ty.value + e.changeY;
      tx.value = Math.abs(nx) > b.x ? tx.value + e.changeX * EDGE_RESISTANCE : nx;
      ty.value = Math.abs(ny) > b.y ? ty.value + e.changeY * EDGE_RESISTANCE : ny;
    })
    .onEnd((e) => {
      if (pinching.value) return;
      if (dismissing.value) {
        const fling =
          Math.abs(e.velocityY) > DISMISS_VELOCITY &&
          Math.sign(e.velocityY) === Math.sign(dy.value);
        if (Math.abs(dy.value) > DISMISS_DISTANCE || fling) {
          const dir = Math.sign(dy.value || e.velocityY);
          // Segue na direção do gesto, com a velocidade que o dedo soltou.
          const remaining = H - Math.abs(dy.value);
          const duration = clamp((remaining / Math.max(Math.abs(e.velocityY), 1)) * 1000, 140, 260);
          controls.value = withTiming(0, { duration: 120 });
          dx.value = withTiming(dx.value + (e.velocityX * duration) / 1000, {
            duration,
            easing: Easing.linear,
          });
          dy.value = withTiming(dir * H, { duration, easing: Easing.linear }, (done) => {
            if (done) runOnJS(onClose)();
          });
          return;
        }
        dismissing.value = false;
        dx.value = withSpring(0, { ...SNAP_BACK, velocity: e.velocityX });
        dy.value = withSpring(0, { ...SNAP_BACK, velocity: e.velocityY });
        return;
      }
      const b = bounds(scale.value);
      // Fora da borda: volta pro limite. Dentro: continua com inércia até parar na borda.
      if (Math.abs(tx.value) > b.x) tx.value = withTiming(clamp(tx.value, -b.x, b.x), ZOOM_TIMING);
      else
        tx.value = withDecay({
          velocity: e.velocityX,
          clamp: [-b.x, b.x],
          deceleration: DECELERATION,
        });
      if (Math.abs(ty.value) > b.y) ty.value = withTiming(clamp(ty.value, -b.y, b.y), ZOOM_TIMING);
      else
        ty.value = withDecay({
          velocity: e.velocityY,
          clamp: [-b.y, b.y],
          deceleration: DECELERATION,
        });
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDelay(250)
    .onEnd((e) => {
      if (scale.value > MIN_SCALE + 0.01) {
        animateTo(MIN_SCALE, 0, 0);
        return;
      }
      // Amplia em torno do ponto tocado.
      const k = DOUBLE_TAP_SCALE;
      const fx = e.x - W / 2;
      const fy = e.y - H / 2;
      animateTo(k, -fx * (k - 1), -fy * (k - 1));
    });

  // Toque simples mostra/esconde os botões, como no app de Fotos.
  const singleTap = Gesture.Tap().onEnd(() => {
    const show = controls.value < 0.5;
    controls.value = withTiming(show ? 1 : 0, { duration: 200 });
    runOnJS(setControlsVisible)(show);
  });

  const gesture = Gesture.Race(
    Gesture.Exclusive(doubleTap, singleTap),
    Gesture.Simultaneous(pinch, pan)
  );

  /** 0 parada → 1 arrastada até ~meia tela pra fechar. */
  const dragProgress = () => {
    'worklet';
    return Math.min(Math.hypot(dx.value, dy.value) / (H * 0.5), 1);
  };

  const imageStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value + dx.value },
      { translateY: ty.value + dy.value },
      // Diminui um pouco conforme arrasta pra fechar.
      { scale: scale.value * (1 - dragProgress() * 0.25) * (0.96 + enter.value * 0.04) },
    ],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: 1 - dragProgress(),
  }));

  const controlsStyle = useAnimatedStyle(() => ({
    opacity: controls.value * (1 - Math.min(dragProgress() * 3, 1)),
  }));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <StatusBar barStyle={isDarkColorScheme ? 'light-content' : 'dark-content'} />
        <Animated.View style={[{ flex: 1, backgroundColor: colors.background }, backdropStyle]} />
        <GestureDetector gesture={gesture}>
          <View
            className="absolute inset-0 items-center justify-center"
            collapsable={false}
            accessible
            accessibilityRole="image"
            accessibilityLabel={accessibilityLabel}>
            <AnimatedImage
              source={source}
              style={[{ width: dispW, height: dispH }, imageStyle]}
              contentFit="contain"
              cachePolicy="memory-disk"
            />
          </View>
        </GestureDetector>
        <Animated.View
          pointerEvents={controlsVisible ? 'box-none' : 'none'}
          style={[{ position: 'absolute', inset: 0 }, controlsStyle]}>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            className="absolute left-4 h-9 w-9 items-center justify-center rounded-full bg-black/45 active:opacity-70"
            style={{ top: top + 12 }}>
            <Ionicons name="close" size={22} color="white" />
          </Pressable>
          {remote ? (
            <Pressable
              onPress={async () => {
                Haptics.selectionAsync();
                setSharing(true);
                try {
                  await shareImage(uri);
                } catch (error) {
                  console.error('Error sharing image:', error);
                  Alert.alert(t('common.error'), t('imageViewer.saveError'));
                } finally {
                  setSharing(false);
                }
              }}
              disabled={sharing}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={t('imageViewer.share')}
              accessibilityState={{ disabled: sharing, busy: sharing }}
              className="absolute right-4 h-9 w-9 items-center justify-center rounded-full bg-black/45 active:opacity-70"
              style={{ top: top + 12 }}>
              <View
                className={sharing ? 'opacity-0' : undefined}
                accessibilityElementsHidden={sharing}
                importantForAccessibility={sharing ? 'no-hide-descendants' : 'auto'}>
                <Ionicons name="share-outline" size={20} color="white" />
              </View>
              {sharing ? (
                <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
                  <ActivityIndicator
                    size="small"
                    color="white"
                    accessibilityLabel={t('common.loading')}
                  />
                </View>
              ) : null}
            </Pressable>
          ) : null}
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
};
