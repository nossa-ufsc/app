# AGENTS.md — Nossa UFSC

Guia de contexto e boas práticas para desenvolvimento do app **Nossa UFSC** (React Native + Expo + Convex).

## Stack e Arquitetura

- **App:** Expo (CNG / `expo prebuild`), React Native, TypeScript (`strict: true`, alias `@/*`), Expo Router.
- **Estilo e UI:** Uniwind (Tailwind CSS v4) + `class-variance-authority` (`cva`) + `tailwind-merge` (`@/utils/cn`).
- **Backend:** Convex (`convex/`), em migração gradual do Supabase (rotas de ingestão em `convex/http.ts`).
- **Estado e Dados:** Convex (`useQuery` / `useMutation` / `useCachedQuery`), TanStack Query, Zustand + MMKV (`utils/use-environment-store.ts`), `expo-secure-store` para credenciais.
- **Extras:** i18next (`pt-BR`, `en-US`, `es`), `expo-widgets` (SwiftUI/Compose), Three.js em DOM component (`features/map/dom/`), PostHog.
- **Gerenciador de pacotes:** **Bun** (`bun@1.2.21`). Use sempre `bun` / `bunx`, não `npm` ou `yarn`.

## Comandos Essenciais

```bash
bun install                                      # instala deps e aplica patches/
bunx tsc --noEmit                                # typecheck do app (exclui convex/)
bunx tsc -p convex/tsconfig.json --noEmit        # typecheck do backend Convex
bun test                                         # testes unitários (roda no pre-commit)
bun run lint                                     # ESLint + Prettier check
bun run format                                   # corrige lint e formatação
bun run dev                                      # sincroniza dados de dev e abre o Expo
npx convex dev                                   # sobe backend Convex em desenvolvimento
bun run:ios / bun run:android                    # prebuild + build nativo
```

## Estrutura do Repositório

- `app/` — Rotas do Expo Router (`app/(app)/(tabs)/`, telas secundárias em `app/(app)/`, `app/onboarding.tsx`). Mantenha os arquivos de rota enxutos; lógica, hooks e componentes ficam em `features/`.
- `features/` — Código organizado por domínio (`home`, `calendar`, `map`, `community`, `events`, `menu`, `grades`, `moodle`, `onboarding`, `profile`, `subjects`, `settings`, `notifications`, `widgets`, `semester-transition`, `news`).
- `ui/` — Componentes base do design system (`Text`, `Button`, `BottomSheet`, `GroupedList`, `Badge`, `EmptyState`, `ErrorState`, `Skeleton`, `Toast`, `ActionSheet`, `DatePicker`, etc.).
- `convex/` — Schema, queries, mutations, actions, crons, rotas HTTP (`http.ts`) e helpers em `convex/lib/`.
- `utils/` — Hooks e utilitários globais (`use-cached-query.ts`, `use-environment-store.ts`, `use-color-scheme.tsx`, `i18n/`, `convex.ts`, `convex-auth.ts`, `local-reminders.ts`).
- `theme/` e `global.css` — Tokens de cores iOS/Android e light/dark.
- `widgets/` — Widgets nativos (`expo-widgets`, arquivos `.ios.tsx` e `.android.tsx`).
- `scripts/` — Testes (`*.test.ts`), sync de dev, build/submit e gerador de mapas 3D (`scripts/campus-map/`).

### Pastas geradas (não editar manualmente)

- `ios/` e `android/` — Geradas via `expo prebuild` (CNG).
- `convex/_generated/` — Gerada pelo CLI do Convex.
- `patches/` — Patches aplicados pelo Bun; só altere intencionalmente via fluxo de patch.

## Boas Práticas de UI, Estilo e Tema

1. **Reutilize `@/ui/*`:** Antes de criar um componente novo, verifique `ui/`. Use sempre `Text` de `@/ui/text` (com `variant` e `color`) em vez de `Text` cru do `react-native`.
2. **Tokens semânticos de cor:** Use classes Uniwind baseadas em `global.css` (`bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `text-primary`, `text-destructive`, `border-border`) em vez de hex/rgb fixos. O app adapta paletas para **iOS vs. Android** e **claro vs. escuro**.
3. **Cores em JS:** Para ícones, gráficos e props nativas que não aceitam `className`, use `useColorScheme()` (`@/utils/use-color-scheme`) e `COLORS` (`@/theme/colors`).
4. **Composição de classes:** Use `cn()` de `@/utils/cn`.
5. **Acessibilidade e movimento:** Respeite `ReduceMotion` (`@/utils/reduce-motion`) em animações e mantenha áreas de toque confortáveis.
6. **Carregamento sem pulos de layout:** Para queries autenticadas pequenas (resumos/prévias), prefira `useCachedQuery` (`@/utils/use-cached-query`) — nunca use em listas paginadas. Use `Skeleton` (`@/ui/skeleton`) quando não houver cache.

## Internacionalização (i18n)

- **Zero strings hardcoded na UI:** Todo texto visível ao usuário deve usar `useTranslation()` (`react-i18next`).
- **Mantenha os 3 idiomas sincronizados:** Ao adicionar, renomear ou remover chaves em `utils/i18n/locales/pt-BR.json` (referência), atualize também `en-US.json` e `es.json`.

## Backend (Convex), Auth e Segurança

- **Autenticação:** Use `getCurrentUser(ctx)` ou `requireCurrentUser(ctx)` de `convex/lib/auth.ts` (valida JWT, sessão revogável `sid` e conta suspensa). Nunca confie em `userId` enviado pelo cliente.
- **Privacidade:** Sempre converta usuários com `toPublicUser(ctx, user)` antes de retornar ao cliente — nunca exponha `enrollmentNumber` nem `socialLinks` quando `privacy.showSocials` for falso.
- **Limites, moderação e validação:**
  - Valide argumentos com os validators do Convex (`convex/validators.ts`).
  - Use `LIMITS` e `clampPage()` de `convex/lib/community.ts` em queries paginadas e campos de texto.
  - Em conteúdo criado por usuários (posts, comentários, eventos, denúncias), aplique rate limit (`convex/lib/rateLimit.ts`), verificação de links (`convex/lib/linkSafety.ts`) e moderação (`convex/moderation.ts`, `convex/lib/maskedInsults.ts`).
- **Erros de domínio:** Use `fail(...)` (`ConvexError`) de `convex/lib/community.ts` para erros esperados que a UI precisa tratar.
- **Conceito de Campus:**
  - `campus`: campus que o usuário está visualizando no aparelho (mapa, RU, ônibus, eventos, fórum).
  - `homeCampus`: campus de vínculo vindo do CAGR (definido no servidor). Controla onde o usuário pode postar/divulgar eventos e ancora o calendário acadêmico.

## Áreas Específicas (Docs de Referência)

Consulte a documentação local antes de alterar subsistemas especializados:

- **Mapa 3D:** `features/map/README.md` e `scripts/campus-map/README.md`.
- **Widgets:** `widgets/` e `features/widgets/`. Mudanças em `widgets/` ou na config do plugin em `app.json` exigem `expo prebuild`.
- **Notas e Moodle:** Lógica pura em `features/grades/utils/` e `features/moodle/utils/`, coberta por `scripts/grades.test.ts`.
- **Variáveis de ambiente:** `.env.example` (em `__DEV__`, o app roda sem `.env` usando modo convidado/mocks).

## Testes, Commits e Verificação

- **Testes:** Escreva testes unitários com `bun:test` em `scripts/*.test.ts` para lógica pura (parsers, cálculos, moderação, formatação) e rode `bun test`.
- **Commits (Husky + Commitlint):** Siga `commitlint.config.js` rigorosamente:
  - Conventional Commits: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
  - **Tudo em minúsculas**, **sem escopo** (`scope-empty`) e **sem ponto final**.
  - Correto: `feat: show bus stop departures grouped by line`
  - Errado: `feat(map): Show bus stop departures.`
- **Checklist antes de concluir uma tarefa:**
  1. `bunx tsc --noEmit` (e `bunx tsc -p convex/tsconfig.json --noEmit` se alterou `convex/`).
  2. `bun test`.
  3. `bun run lint` (ou `bun run format`).
  4. Se alterou textos da interface, confirmar as chaves em `pt-BR.json`, `en-US.json` e `es.json`.
