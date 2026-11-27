import type { ComponentProps } from 'react';

import { Text as BaseText } from '@/ui/text';

/**
 * Texto das prévias do onboarding. As prévias são ilustrações com layout fixo
 * (grade, widgets, mapa) e não seguem o tamanho de fonte do sistema, senão quebram
 * ("08:2/0"). O texto de verdade da tela (título, descrição, botões) continua
 * acessível, com limite, em onboarding-initial.
 */
export const Text = (props: ComponentProps<typeof BaseText>) => (
  <BaseText allowFontScaling={false} {...props} />
);
