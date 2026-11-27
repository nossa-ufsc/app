# Nossa UFSC

App feito por alunos da UFSC em React Native com Expo.

## O que tem no app

O app tem cinco abas (Início, Agenda, Mapa, Comunidade e Eventos), mais o cardápio do RU como tela própria aberta pelo Início:

- Início: resumo do dia com próximas aulas, cardápio do RU, eventos e destaques da comunidade.
- Agenda: grade importada do CAGR, calendário acadêmico oficial da UFSC (início/fim do semestre, feriados e limite de faltas), provas/trabalhos e edição de matérias.
- Mapa 3D: maquete 3D dos campi (Florianópolis, Joinville, Blumenau, Araranguá e Curitibanos) com busca de prédios, rota a pé, localização e previsão de ônibus.
- Comunidade: fórum geral, salas por matéria, prazos compartilhados da turma, colegas e perfis.
- Eventos: eventos do campus com filtro por categoria e envio de novos eventos pelos alunos.
- Cardápio do RU: almoço e jantar por categoria, ingredientes e alergênicos (Trindade, CCA, Joinville, Blumenau, Araranguá e Curitibanos).
- Widgets, notificações e idiomas: widgets de aulas de hoje e cardápio do RU (iOS e Android), lembretes locais de aula, push da comunidade e interface em português (`pt-BR`), inglês (`en-US`) e espanhol (`es`).

## Como rodar

O projeto usa Continuous Native Generation do Expo, então `ios/` e `android/` são geradas pelo `expo prebuild`.

Pré-requisitos: Node.js, [Bun](https://bun.sh/), Xcode (pra iOS) e/ou Android Studio (pra Android).

Instale as dependências (o Bun também aplica os patches de `patches/`):

```bash
bun install
```

Pra rodar com build nativo (primeira vez ou depois de mexer em libs nativas/widgets):

```bash
bun run:ios
# ou
bun run:android
```

Com o dev client já instalado no simulador ou aparelho, dá pra subir só o Metro:

```bash
bun run dev        # popula dados de dev no Convex e abre o Expo
# ou
bun run start      # só abre o Expo
```

Outros scripts do `package.json`:

- `bun run ios` / `bun run android`: abre o app sem rodar `expo prebuild` de novo.
- `bun run dev:data`: roda `scripts/sync-dev-data.mjs` pra mandar cardápios e eventos pro deployment de dev do Convex (lê do Supabase se configurado no `.env`, senão usa `scripts/fixtures/` com datas ajustadas pra semana atual).
- `bun run lint` / `bun run format`: checa ou corrige ESLint e Prettier.

### Rodando sem `.env`

Não precisa das credenciais de produção pra desenvolver. Sem `.env`, em `__DEV__` o app sobe com URL placeholder no Convex (`utils/convex.ts`) e PostHog desligado (`app/_layout.tsx`).

Na tela de login do onboarding, em `__DEV__` aparece um botão de acesso rápido (modo convidado). Se o Convex de dev estiver configurado com `ALLOW_DEV_LOGIN=true`, ele entra numa conta demo no servidor; sem Convex, cai nos mocks de `features/onboarding/mocks/cagr-api.ts`. O login real com idUFSC/CAGR também funciona em dev builds quando as variáveis de OAuth estão configuradas.

Todas as variáveis de ambiente do app (`EXPO_PUBLIC_*`) e do servidor Convex estão listadas em `.env.example`. Pra gerar o par de chaves RS256 do Convex Auth:

```bash
node scripts/generate-convex-auth-keys.mjs
```

## Backend e dados

A gente está migrando o backend do Supabase pro Convex. Durante a transição, o Supabase ainda é a fonte da verdade pros dados que vêm dos pipelines antigos e pra moderação de eventos legados, enquanto o Convex recebe uma cópia pelas rotas HTTP de `convex/http.ts` (`/ingest/menu`, `/ingest/academic-calendar`, `/ingest/events` e `/ingest/bus-lines`). O que é novo já roda direto no Convex: auth (OAuth do CAGR trocado por JWT RS256 no servidor), perfis, matrículas, comunidade, prazos da turma, push e eventos criados no app novo.

Os dados externos vêm de repos e pipelines separados: cardápios dos RUs, notícias/eventos (Cheers e UFSC oficial), calendário acadêmico (`nossa-ufsc/calendario-ufsc`) e ônibus (`nossa-ufsc/onibus-ufsc`).

Pra subir o backend do Convex em dev:

```bash
npx convex dev
```

## Estrutura do repo

- `app/`: rotas do Expo Router (abas em `app/(app)/(tabs)/`, cardápio em `app/(app)/menu.tsx`, onboarding em `app/onboarding.tsx`).
- `features/`: código separado por feature (`home`, `calendar`, `map`, `community`, `events`, `menu`, `onboarding`, `profile`, `subjects`, `settings`, `notifications`, `widgets`, `semester-transition`, `news`).
- `convex/`: schema, queries, mutations, actions, crons e rotas HTTP do backend.
- `widgets/`: layouts dos dois widgets com `expo-widgets` (SwiftUI no iOS, Jetpack Compose no Android). A sincronização com o app fica em `features/widgets/`.
- `ui/` e `theme/`: componentes compartilhados e cores/tema.
- `utils/`: cliente e auth do Convex, store local (Zustand + MMKV), notificações e i18n (`utils/i18n/locales/`).
- `scripts/`: sincronização de dados de dev, geração de chaves do Convex, gerador dos mapas 3D (`scripts/campus-map/`) e scripts de build/envio.
- `patches/`: patches de dependências aplicados pelo Bun.
- `fastlane/`: upload de builds pra TestFlight e Google Play.

## Notas rápidas

- Mapa 3D: roda em `three.js` num componente DOM do Expo (WebView) em `features/map/dom/`. Mais detalhes e como regerar um campus estão em `features/map/README.md` e `scripts/campus-map/README.md`.
- Widgets: configurados no `app.json` via `expo-widgets` (`CalendarWidget` e `NossaUfscMenu`). Se mexer em `widgets/` ou na config do plugin, precisa rodar `expo prebuild`.
- Idiomas: traduções em `utils/i18n/locales/` (`pt-BR.json` é a referência, replicada em `en-US.json` e `es.json`). Na abertura, `pt` usa `pt-BR`, `es` usa `es` e outros idiomas usam `en-US` (fallback `pt-BR`); dá pra trocar nas Configurações.
- Builds e envio: os scripts `build:ios:*`, `build:android:*`, `submit:ios` e `submit:android` do `package.json` usam EAS Build (`eas.json`) e Fastlane (`fastlane/Fastfile`).
- Commits: o repo tem Husky com Commitlint (`commitlint.config.js`), então as mensagens precisam seguir Conventional Commits (`feat:`, `fix:`, `docs:`, etc.) em minúsculas.
