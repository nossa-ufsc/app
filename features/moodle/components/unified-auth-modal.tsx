import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { MOODLE_URLS } from '../api/moodle-client';
import { saveMoodleToken } from '../storage/moodle-token';
import { useMoodleStore } from '../hooks/use-moodle-store';

/** Tempo máximo esperando o Moodle após o CAS responder — nunca trava o login do CAGR. */
const MOODLE_CAPTURE_TIMEOUT_MS = 10_000;

const EXTRACT_TOKENS_JS = `
(function () {
  try {
    var path = window.location.pathname || '';
    if (path.indexOf('/user/managetoken.php') === -1) return;
    var rows = [];
    var tables = document.querySelectorAll('table');
    for (var t = 0; t < tables.length; t++) {
      var trs = tables[t].querySelectorAll('tbody tr');
      for (var r = 0; r < trs.length; r++) {
        var cells = trs[r].querySelectorAll('td');
        if (cells.length >= 4) {
          var token = (cells[0].innerText || '').trim();
          var service = (cells[1].innerText || '').trim();
          var validUntil = (cells[2].innerText || '').trim();
          if (/^[a-f0-9]{16,}$/i.test(token) && service) {
            rows.push({ token: token, service: service, validUntil: validUntil });
          }
        }
      }
    }
    var isGuest = (document.body.innerText || '').indexOf('Você acessou como visitante') !== -1;
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'managetoken', isGuest: isGuest, rows: rows }));
  } catch (e) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', message: String(e) }));
  }
})();
true;
`;

export interface UnifiedAuthResult {
  code: string;
  state: string | null;
  moodleConnected: boolean;
  moodleValidUntil: string | null;
}

interface UnifiedAuthModalProps {
  visible: boolean;
  /** URL completa de autorização OAuth2 do CAS (gerada pelo `expo-auth-session` com PKCE). */
  authorizationUrl: string | null;
  /** Redirect URI esperado do CAGR (ex.: `nossa-ufsc://...`). */
  redirectUri: string;
  /** Disparado assim que o CAS devolve `?code=...`, antes da etapa silenciosa do Moodle. */
  onAuthCode?: (code: string, state: string | null) => void;
  onComplete: (result: UnifiedAuthResult) => void;
  onCancel: () => void;
}

/**
 * Modal de login unificado (idUFSC):
 * 1) Abre o CAS do idUFSC para autorizar o CAGR;
 * 2) Ao interceptar o `?code=...`, aproveita o cookie `TGC` vivo na mesma WebView
 *    para visitar `/user/managetoken.php` no Moodle e capturar o token permanente
 *    silenciosamente — sem o aluno precisar logar duas vezes.
 */
export function UnifiedAuthModal({
  visible,
  authorizationUrl,
  redirectUri,
  onAuthCode,
  onComplete,
  onCancel,
}: UnifiedAuthModalProps) {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState<'cas' | 'moodle'>('cas');
  const [currentUrl, setCurrentUrl] = useState<string | null>(null);
  const [webLoading, setWebLoading] = useState(true);

  const authCodeRef = useRef<{ code: string; state: string | null } | null>(null);
  const finishedRef = useRef(false);
  const redirectedToManageRef = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const finish = useCallback(
    (moodleConnected: boolean, moodleValidUntil: string | null) => {
      if (finishedRef.current || !authCodeRef.current) return;
      finishedRef.current = true;
      clearTimer();
      const { code, state } = authCodeRef.current;
      onComplete({ code, state, moodleConnected, moodleValidUntil });
    },
    [clearTimer, onComplete]
  );

  useEffect(() => {
    if (visible && authorizationUrl) {
      authCodeRef.current = null;
      finishedRef.current = false;
      redirectedToManageRef.current = false;
      setStage('cas');
      setCurrentUrl(authorizationUrl);
    } else {
      clearTimer();
      setCurrentUrl(null);
    }
    return clearTimer;
  }, [visible, authorizationUrl, clearTimer]);

  const handleShouldStart = useCallback(
    (request: WebViewNavigation) => {
      const url = request.url;

      // Intercepta o retorno OAuth do CAGR (`redirectUri?code=...&state=...`).
      if (stage === 'cas' && !authCodeRef.current && url.startsWith(redirectUri)) {
        try {
          const parsed = new URL(url);
          const code = parsed.searchParams.get('code');
          const state = parsed.searchParams.get('state');
          if (code) {
            authCodeRef.current = { code, state };
            // Já dispara a troca do código no Convex enquanto a WebView busca o token do Moodle.
            onAuthCode?.(code, state);
            Keyboard.dismiss();
            setStage('moodle');
            // Aproveita a sessão recém-criada do CAS para abrir o Moodle sem pedir senha.
            setCurrentUrl(MOODLE_URLS.login);
            timeoutRef.current = setTimeout(() => {
              finish(false, null);
            }, MOODLE_CAPTURE_TIMEOUT_MS);
            return false;
          }
        } catch {
          // URL inválida — segue o fluxo normal.
        }
      }

      // Permite apenas HTTPS em domínios oficiais da UFSC (e `about:blank` inicial).
      if (url === 'about:blank') return true;
      try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        if (parsed.protocol !== 'https:') return false;
        if (host !== 'ufsc.br' && !host.endsWith('.ufsc.br')) return false;
      } catch {
        return false;
      }

      return true;
    },
    [stage, redirectUri, finish, onAuthCode]
  );

  const handleNavChange = useCallback(
    (nav: WebViewNavigation) => {
      if (stage !== 'moodle' || finishedRef.current || nav.loading) return;
      if (
        nav.url.startsWith(MOODLE_URLS.base) &&
        !nav.url.includes('/login/') &&
        !nav.url.includes('/user/managetoken.php') &&
        !redirectedToManageRef.current
      ) {
        redirectedToManageRef.current = true;
        setCurrentUrl(MOODLE_URLS.manageToken);
      }
    },
    [stage]
  );

  const handleMessage = useCallback(
    async (event: WebViewMessageEvent) => {
      if (stage !== 'moodle' || finishedRef.current) return;
      if (!event.nativeEvent.url?.startsWith(MOODLE_URLS.manageToken)) return;
      try {
        const data = JSON.parse(event.nativeEvent.data);
        if (data?.type !== 'managetoken') return;

        if (data.isGuest) {
          // Sessão do CAS não propagou para o Moodle: conclui login do CAGR normalmente.
          finish(false, null);
          return;
        }

        const rows = Array.isArray(data.rows)
          ? (data.rows as { token: string; service: string; validUntil: string }[])
          : [];
        const mobile = rows.find((r) => /mobile/i.test(r.service)) ?? rows[0];
        if (!mobile?.token) {
          finish(false, null);
          return;
        }

        await saveMoodleToken(mobile.token);
        const validUntil = mobile.validUntil ? mobile.validUntil : null;
        useMoodleStore.getState().setConnection({ tokenValidUntil: validUntil });
        finish(true, validUntil);
      } catch {
        // Ignora mensagens não relacionadas.
      }
    },
    [stage, finish]
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onCancel}>
      <View
        style={[
          styles.root,
          {
            backgroundColor: colors.background,
            paddingBottom: insets.bottom,
          },
        ]}>
        <View
          style={[
            styles.header,
            {
              backgroundColor: colors.background,
              borderBottomColor: colors.grey5,
            },
          ]}>
          <Pressable
            onPress={() => {
              clearTimer();
              onCancel();
            }}
            hitSlop={10}
            style={styles.cancelButton}>
            <Ionicons name="close" size={22} color={colors.foreground} />
            <Text style={{ fontSize: 15, color: colors.foreground }}>{t('common.cancel')}</Text>
          </Pressable>
          <Text style={{ fontSize: 15, fontWeight: '600', color: colors.foreground }}>idUFSC</Text>
          <View style={styles.headerSpacer} />
        </View>

        <View style={styles.webContainer}>
          {currentUrl ? (
            <WebView
              source={{ uri: currentUrl }}
              onShouldStartLoadWithRequest={handleShouldStart}
              onNavigationStateChange={handleNavChange}
              onLoadStart={() => setWebLoading(true)}
              onLoadEnd={() => setWebLoading(false)}
              injectedJavaScript={EXTRACT_TOKENS_JS}
              onMessage={handleMessage}
              originWhitelist={['*']}
              sharedCookiesEnabled
              thirdPartyCookiesEnabled
              style={[styles.webview, { opacity: stage === 'moodle' ? 0 : 1 }]}
            />
          ) : null}

          {stage === 'cas' && webLoading ? (
            <View
              pointerEvents="none"
              style={[styles.loadingOverlay, { backgroundColor: colors.background }]}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : null}

          {stage === 'moodle' ? (
            <View style={[styles.loadingOverlay, { backgroundColor: colors.background }]}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text
                style={{
                  fontSize: 17,
                  fontWeight: '600',
                  color: colors.foreground,
                  textAlign: 'center',
                }}>
                {t('moodle.connectingTitle')}
              </Text>
              <Text
                style={{
                  fontSize: 14,
                  color: colors.grey,
                  textAlign: 'center',
                }}>
                {t('moodle.connectingSubtitle')}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
  },
  cancelButton: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerSpacer: {
    width: 72,
  },
  webContainer: {
    flex: 1,
    position: 'relative',
  },
  webview: {
    flex: 1,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 10,
    elevation: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 32,
    paddingBottom: 52,
  },
});
