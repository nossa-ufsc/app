import { useCallback } from 'react';
import { useMutation } from 'convex/react';
import { useTranslation } from 'react-i18next';
import { MMKV } from 'react-native-mmkv';

import { api } from '@/convex/_generated/api';
import { useMyProfile } from '@/features/profile/hooks/use-my-profile';
import { convex } from '@/utils/convex';
import { useActionSheet } from '@/ui/action-sheet';

const storage = new MMKV({ id: 'community-guidelines' });
/** Por conta: outra pessoa entrando no mesmo aparelho vê as regras de novo. */
const seenKey = (userId: string) => `seen:v1:${userId}`;

/**
 * Regras da comunidade antes da primeira publicação (post, comentário, prazo) neste
 * aparelho. Mostra o sheet uma vez por conta, guarda no aparelho e registra o aceite no
 * servidor (que exige o aceite para publicar). Resolve `false` se a pessoa fechar o
 * sheet: nada deve ser enviado.
 */
export const useGuidelinesGate = () => {
  const { t } = useTranslation();
  const { confirm } = useActionSheet();
  const { profile, isRemote } = useMyProfile();
  const acceptGuidelines = useMutation(api.users.acceptGuidelines);

  return useCallback(async () => {
    // Só a conta do servidor vale: o perfil local (antes de carregar) tem outro id e não
    // diz se as regras já foram aceitas. Se ainda não carregou, busca agora.
    const remote = isRemote && profile ? profile : await convex.query(api.users.me, {});
    if (!remote) return false;
    const key = seenKey(String(remote._id));
    const seen = storage.getBoolean(key) === true;

    if (!seen) {
      const accepted = await confirm({
        title: t('community.guidelines.title'),
        message: t('community.guidelines.message'),
        points: [
          { icon: 'hand-left-outline', label: t('community.guidelines.offense') },
          { icon: 'eye-off-outline', label: t('community.guidelines.sexual') },
          { icon: 'megaphone-outline', label: t('community.guidelines.political') },
          { icon: 'ban-outline', label: t('community.guidelines.spam') },
        ],
        confirmLabel: t('community.guidelines.confirm'),
      });
      if (!accepted) return false;
    }

    if (!remote.acceptedGuidelinesAt) await acceptGuidelines({});
    // Só marca no aparelho depois do aceite no servidor dar certo.
    if (!seen) storage.set(key, true);
    return true;
  }, [acceptGuidelines, confirm, isRemote, profile, t]);
};
