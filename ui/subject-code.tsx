import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';

/**
 * Código de disciplina do CAGR (ex.: INE5402). É a forma como a UFSC nomeia
 * as matérias, então aparece sempre do mesmo jeito: pequeno, tabular e discreto.
 */
export const SubjectCode = ({ code, className }: { code: string; className?: string }) => (
  <Text
    className={cn('text-[12px] font-medium leading-4 text-muted-foreground', className)}
    style={{ fontVariant: ['tabular-nums'], letterSpacing: 0.3 }}>
    {code}
  </Text>
);
