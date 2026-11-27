import * as Slot from '@rn-primitives/slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  PressableProps,
  View,
  ViewStyle,
} from 'react-native';

import { cn } from '@/utils/cn';
import { useColorScheme } from '@/utils/use-color-scheme';
import { COLORS } from '@/theme/colors';
import { Text, TextClassContext } from './text';
import { i18n } from '@/utils/i18n';

const buttonVariants = cva('items-center justify-center', {
  variants: {
    variant: {
      primary: 'ios:active:opacity-80 bg-primary',
      secondary: 'ios:border-primary ios:active:bg-primary/5 border border-foreground/40',
      tonal:
        'ios:bg-primary/10 dark:ios:bg-primary/10 ios:active:bg-primary/15 bg-primary/15 dark:bg-primary/30',
      plain: 'ios:active:opacity-70',
    },
    size: {
      none: '',
      sm: 'py-1 px-2.5 rounded-full',
      md: 'ios:rounded-lg py-2 ios:py-1.5 ios:px-3.5 px-5 rounded-full',
      lg: 'py-2.5 px-5 ios:py-2 rounded-xl',
      icon: 'ios:rounded-lg h-10 w-10 rounded-full',
    },
  },
  defaultVariants: {
    variant: 'primary',
    size: 'md',
  },
});

const androidRootVariants = cva('overflow-hidden', {
  variants: {
    size: {
      none: '',
      icon: 'rounded-full',
      sm: 'rounded-full',
      md: 'rounded-full',
      lg: 'rounded-xl',
    },
  },
  defaultVariants: {
    size: 'md',
  },
});

const buttonTextVariants = cva('font-medium', {
  variants: {
    variant: {
      primary: 'text-white',
      secondary: 'ios:text-primary text-foreground',
      tonal: 'ios:text-primary text-foreground',
      plain: 'text-foreground',
    },
    size: {
      none: '',
      icon: '',
      sm: 'text-[15px] leading-5',
      md: 'text-[17px] leading-7',
      lg: 'text-[17px] leading-7',
    },
  },
  defaultVariants: {
    variant: 'primary',
    size: 'md',
  },
});

function convertToRGBA(rgb: string, opacity: number): string {
  const rgbValues = rgb.match(/\d+/g);
  if (!rgbValues || rgbValues.length !== 3) {
    throw new Error('Invalid RGB color format');
  }
  const red = parseInt(rgbValues[0], 10);
  const green = parseInt(rgbValues[1], 10);
  const blue = parseInt(rgbValues[2], 10);
  if (opacity < 0 || opacity > 1) {
    throw new Error('Opacity must be a number between 0 and 1');
  }
  return `rgba(${red},${green},${blue},${opacity})`;
}

const ANDROID_RIPPLE = {
  dark: {
    primary: { color: convertToRGBA(COLORS.dark.grey3, 0.4), borderless: false },
    secondary: { color: convertToRGBA(COLORS.dark.grey5, 0.8), borderless: false },
    plain: { color: convertToRGBA(COLORS.dark.grey5, 0.8), borderless: false },
    tonal: { color: convertToRGBA(COLORS.dark.grey5, 0.8), borderless: false },
  },
  light: {
    primary: { color: convertToRGBA(COLORS.light.grey4, 0.4), borderless: false },
    secondary: { color: convertToRGBA(COLORS.light.grey5, 0.4), borderless: false },
    plain: { color: convertToRGBA(COLORS.light.grey5, 0.4), borderless: false },
    tonal: { color: convertToRGBA(COLORS.light.grey6, 0.4), borderless: false },
  },
};

// Add as class when possible: https://github.com/marklawlor/nativewind/issues/522
const BORDER_CURVE: ViewStyle = {
  borderCurve: 'continuous',
};

type ButtonVariantProps = Omit<VariantProps<typeof buttonVariants>, 'variant'> & {
  variant?: Exclude<VariantProps<typeof buttonVariants>['variant'], null>;
};

type AndroidOnlyButtonProps = {
  /**
   * ANDROID ONLY: The class name of root responsible for hidding the ripple overflow.
   */
  androidRootClassName?: string;
};

type ButtonProps = PressableProps &
  ButtonVariantProps &
  AndroidOnlyButtonProps & {
    isLoading?: boolean;
  };

const Root = Platform.OS === 'android' ? View : Slot.Pressable;

/**
 * No Android o Pressable fica dentro de uma View (para cortar o ripple). Classes que
 * definem o tamanho do botão no pai (`flex-1`, `w-full`, `self-*`) precisam ir para
 * essa View (e sair do Pressable: `flex-1` nele vira altura 0 dentro da View),
 * senão o botão colapsa: dois botões `flex-1` lado a lado sumiam.
 */
const ROOT_LAYOUT = /^(flex-1|grow|flex-grow|shrink|basis-\S+|w-full|self-\S+)$/;
const withoutRootLayout = (className?: string) => {
  const classes = (className ?? '').split(/\s+/);
  const rest = classes.filter((c) => !ROOT_LAYOUT.test(c));
  // O Pressable preenche a View quando ela recebeu o tamanho (vizinho mais alto, etc.).
  return classes.length !== rest.length ? cn(rest.join(' '), 'grow') : rest.join(' ');
};
const rootLayoutClasses = (className?: string) =>
  (className ?? '')
    .split(/\s+/)
    .filter((c) => ROOT_LAYOUT.test(c))
    .join(' ');

const Button = React.forwardRef<React.ElementRef<typeof Pressable>, ButtonProps>(
  (
    {
      children,
      className,
      variant = 'primary',
      size,
      style = BORDER_CURVE,
      androidRootClassName,
      isLoading,
      ...props
    },
    ref
  ) => {
    const { colorScheme } = useColorScheme();
    const isDisabled = !!props.disabled || !!isLoading;

    const renderContent = (node: React.ReactNode) => (
      <>
        {/* Mantém o conteúdo no layout (invisível) durante o loading para o botão nunca mudar de tamanho. */}
        <View
          className={cn(
            'max-w-full flex-row items-center justify-center gap-2',
            isLoading && 'opacity-0'
          )}
          accessibilityElementsHidden={!!isLoading}
          importantForAccessibility={isLoading ? 'no-hide-descendants' : 'auto'}>
          {typeof node === 'string' ? <Text variant="body">{node}</Text> : node}
        </View>
        {isLoading ? (
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
            <ActivityIndicator
              size="small"
              color={variant === 'primary' ? COLORS.white : COLORS[colorScheme].primary}
              accessibilityLabel={i18n.t('common.loading')}
            />
          </View>
        ) : null}
      </>
    );

    return (
      <TextClassContext.Provider value={buttonTextVariants({ variant, size })}>
        <Root
          className={Platform.select({
            ios: undefined,
            default: androidRootVariants({
              size,
              className: cn(rootLayoutClasses(className), androidRootClassName),
            }),
          })}>
          <Pressable
            accessibilityRole="button"
            className={cn(
              props.disabled && !isLoading && 'opacity-50',
              buttonVariants({
                variant,
                size,
                className: Platform.OS === 'android' ? withoutRootLayout(className) : className,
              })
            )}
            ref={ref}
            style={style}
            android_ripple={ANDROID_RIPPLE[colorScheme][variant]}
            {...props}
            accessibilityState={{
              ...props.accessibilityState,
              disabled: isDisabled,
              busy: !!isLoading,
            }}
            disabled={isDisabled}>
            {typeof children === 'function'
              ? (state) => renderContent(children(state))
              : renderContent(children)}
          </Pressable>
        </Root>
      </TextClassContext.Provider>
    );
  }
);

Button.displayName = 'Button';

export { Button, buttonTextVariants, buttonVariants };
export type { ButtonProps };
