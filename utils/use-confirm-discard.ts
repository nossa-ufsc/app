import { useCallback, useRef } from 'react';
import { router, usePreventRemove } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useActionSheet } from '@/ui/action-sheet';

/**
 * Formulário com rascunho: qualquer saída da tela (botão Cancelar, voltar do
 * Android, gesto) pergunta antes de jogar fora o que foi digitado. Sem alterações,
 * sai direto. `isDirty` pode ser uma função (estado numa ref); é lida a cada render.
 *
 * - `cancel`: para o botão Cancelar (passa pela mesma confirmação).
 * - `leave`: sai sem perguntar, depois de salvar/enviar com sucesso (padrão: voltar).
 */
export const useConfirmDiscard = (isDirty: boolean | (() => boolean)) => {
  const { t } = useTranslation();
  const { confirm } = useActionSheet();
  // Depois de `leave`, a tela está saindo: um render que chegue no meio (ex.: o
  // `setIsSaving(false)` do `finally`) não pode religar a confirmação.
  const leaving = useRef(false);
  const dirty = !leaving.current && (typeof isDirty === 'function' ? isDirty() : isDirty);

  const disablePrevention = usePreventRemove(dirty, ({ repeat }) => {
    confirm({
      title: t('common.discardTitle'),
      message: t('common.discardMessage'),
      confirmLabel: t('common.discard'),
      destructive: true,
    }).then((discard) => {
      if (!discard) return;
      disablePrevention();
      repeat();
    });
  });

  const cancel = useCallback(() => router.back(), []);
  const leave = useCallback(
    (navigate: () => void = () => router.back()) => {
      leaving.current = true;
      disablePrevention();
      navigate();
    },
    [disablePrevention]
  );

  return { cancel, leave };
};
