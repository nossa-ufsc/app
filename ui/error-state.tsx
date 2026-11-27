import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '@/ui/text';
import { Button } from '@/ui/button';
import { cn } from '@/utils/cn';

/**
 * Par do `EmptyState` para quando algo deu errado: o que aconteceu, o que fazer, e
 * um "Tentar de novo" quando há como tentar. `compact` serve para seções dentro de
 * uma tela (sem o espaço de tela cheia).
 */
export const ErrorState = ({
  title,
  subtitle,
  onRetry,
  retryLabel,
  compact = false,
  children,
}: {
  title?: string;
  subtitle?: string;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
  children?: React.ReactNode;
}) => {
  const { t } = useTranslation();
  return (
    <View
      accessibilityRole="alert"
      className={cn('items-center px-8', compact ? 'py-10' : 'flex-1 justify-center pb-16')}>
      <Text className="text-center text-lg font-medium">{title ?? t('common.errorTitle')}</Text>
      <Text className="mt-2 text-center text-muted-foreground">
        {subtitle ?? t('common.errorSubtitle')}
      </Text>
      {onRetry ? (
        <Button variant="tonal" className="mt-5" onPress={onRetry}>
          <Text>{retryLabel ?? t('common.retry')}</Text>
        </Button>
      ) : null}
      {children}
    </View>
  );
};
