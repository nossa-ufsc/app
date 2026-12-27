import { Easing, FadeIn, FadeInUp } from 'react-native-reanimated';

// Uma curva para tudo que entra; seções com 50 ms de defasagem.
const EASE = Easing.bezier(0.22, 1, 0.36, 1);

export const enterSection = (index: number) =>
  FadeInUp.duration(420)
    .delay(index * 50)
    .easing(EASE)
    .withInitialValues({ opacity: 0, transform: [{ translateY: 8 }] });

/** Conteúdo que chega depois do esqueleto entra num fade curto, sem deslocar. */
export const reveal = FadeIn.duration(260).easing(EASE);
