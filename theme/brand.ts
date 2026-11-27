import { useColorScheme } from '@/utils/use-color-scheme';

/**
 * Azul do logotipo Nossa UFSC. `ink` é para texto e ícones sobre o fundo,
 * `fill` é para superfícies com texto branco por cima (botão principal).
 */
const BRAND = {
  light: { ink: '#0A4FA0', fill: '#0A4FA0', tint: 'rgba(10, 79, 160, 0.08)' },
  dark: { ink: '#7DB0F2', fill: '#2563B8', tint: 'rgba(125, 176, 242, 0.12)' },
} as const;

export const useBrand = () => {
  const { colorScheme } = useColorScheme();
  return BRAND[colorScheme];
};
