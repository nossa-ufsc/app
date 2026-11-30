# Transição de Semestre — Arquitetura Alvo ("Sweet Spot")

Documento de referência com o que já temos hoje e o que falta construir para sair do modelo atual (login obrigatório no CAGR todo semestre) para um **auto-fetch automático de semestre via Moodle + Catálogo de Turmas**, resistente a falhas e com CAGR como fallback oficial.

---

## 1. A ideia central ("Sweet Spot")

| Papel                                          | Fonte                                   | Quando roda                                                   |
| ---------------------------------------------- | --------------------------------------- | ------------------------------------------------------------- |
| **Identidade, vínculo e 1ª grade**             | **CAGR + idUFSC (OAuth CAS)**           | Uma única vez no primeiro login (e opcionalmente sob demanda) |
| **Virada de semestre e atualizações**          | **Moodle + Catálogo Público de Turmas** | Automático em foreground/background, sem pedir novo login     |
| **Notas, presença, prazos, avisos, materiais** | **Moodle**                              | Automático (já implementado)                                  |
| **Fallback / troca de curso ou campus**        | **CAGR (`UnifiedAuthModal`)**           | Sob demanda (botão em Ajustes ou quando Moodle não cobrir)    |

Por que essa combinação funciona melhor do que depender **só** do Moodle ou **só** do CAGR:

- **1º login no CAGR** continua garantindo OAuth oficial (sem risco de scraping quebrar o login), `enrollmentNumber`, `course`, `courseCode`, `homeCampus` e a grade completa já no dia do resultado da matrícula (crucial para calouros, antes de os professores abrirem o Moodle).
- **Moodle + Catálogo nos semestres seguintes** elimina a fricção de relogar no CAS todo semestre, mantém o token do Moodle 100% local no aparelho e ainda desbloqueia busca rápida de turmas para pós-graduação e matérias manuais.

---

## 2. O que já está pronto hoje

- **Sessão Convex sem hard cap:** o refresh token gira em janela deslizante de 180 dias de inatividade (`convex/authInternal.ts`), sem derrubar usuários ativos.
- **Moodle conectado e sincronizando:**
  - Token salvo no `SecureStore` (`features/moodle/storage/moodle-token.ts`);
  - `allCourses` já é buscado e persistido em MMKV (`features/moodle/hooks/use-moodle-sync.ts`, `use-moodle-store.ts`), incluindo background sync (`features/moodle/tasks/background-sync.ts`);
  - Parser de nomes padrão UFSC (`CODIGO-TURMA (SEMESTRE) - Nome`) já existe em `features/moodle/utils/match-course.ts`.
- **Calendário acadêmico oficial:** tabela `academicCalendars` (`convex/academicCalendars.ts`) já traz `startDate`, `endDate`, `recoveryEnd` e `enrollmentResultDate` por `semester × campus`, e `useSyncAcademicCalendar` regenera a grade quando `semester` muda.
- **Infraestrutura de pipelines:** `convex/http.ts` já segue o padrão de ingestão autenticada por rota (`MENU`, `CALENDAR`, `EVENTS`, `BUS`).
- **Fallback completo de reautenticação:** `SemesterTransitionSheet` + `UnifiedAuthModal` já renovam CAGR, Convex e Moodle em um único fluxo.

---

## 3. O que falta construir

### Bloco 1 — Catálogo completo de turmas (pipeline + Convex)

**Objetivo:** ter um catálogo atualizado de todas as turmas ofertadas nos 5 campi da UFSC por semestre, substituindo os dados que o Moodle não tem (`schedule`, `center`, `room`, `professors`, `weeklyClassCount`).

1. **Novo pipeline (`nossa-ufsc/turmas-ufsc`):**
   - Raspar o Cadastro de Turmas público do CAGR (`cagr.sistemas.ufsc.br/modules/comunidade/cadastroTurmas/index.xhtml`, JSF/ViewState, nos moldes do crawler do MatrUFSC) para os 5 campi (`florianopolis`, `joinville`, `blumenau`, `ararangua`, `curitibanos`) no semestre corrente e no próximo (quando já aberto).
   - **Frequência:** 1×/dia durante a janela de matrículas e ajustes (2 semanas antes até 3 semanas depois do início das aulas) e 1×/semana no restante do semestre.
   - **Proteção contra scrape quebrado:** nunca publicar catálogo vazio ou truncado — validar um mínimo esperado de turmas por campus e só enviar se o diff passar na checagem de sanidade.

2. **Ingestão e armazenamento no Convex:**
   - Nova rota `POST /ingest/course-catalog` em `convex/http.ts` com chave isolada `INGEST_CATALOG_KEY`.
   - Nova tabela `courseOfferings` (ou equivalente) em `convex/schema.ts`:
     ```ts
     courseOfferings: defineTable({
       semester: v.number(), // ex.: 20262
       campus: campusValidator,
       subjectCode: v.string(), // ex.: "INE5402"
       classGroup: v.string(), // ex.: "02208A"
       subjectName: v.string(),
       weeklyClassCount: v.number(),
       professors: v.array(v.string()),
       schedule: v.array(
         v.object({
           weekDay: v.number(),
           startTime: v.string(),
           endTime: v.string(),
           center: v.string(),
           room: v.string(),
         })
       ),
       updatedAt: v.number(),
     })
       .index('by_semester_code_group', ['semester', 'subjectCode', 'classGroup'])
       .index('by_semester_campus_code', ['semester', 'campus', 'subjectCode'])
       .searchIndex('search_offerings', {
         searchField: 'subjectName',
         filterFields: ['semester', 'campus'],
       });
     ```
   - **Queries públicas/autenticadas leves:**
     - `courseCatalog.resolveBatch({ semester, items: [{ subjectCode, classGroup? }] })`: resolve em 1 chamada todas as matérias vindas do Moodle (retornando inclusive todas as candidatas quando houver turma agrupada).
     - `courseCatalog.search({ semester, campus, query })`: alimenta o "+ Adicionar matéria" rápido no app.
   - **Limpeza:** cron pode apagar `courseOfferings` com mais de 2 semestres de idade para manter o banco enxuto.

---

### Bloco 2 — Motor puro de reconciliação de semestre

**Objetivo:** lógica 100% pura e testável (`features/semester-transition/utils/reconcile-moodle-semester.ts`, com testes unitários em `scripts/`) que decide _quando_ virar o semestre e _como_ mesclar cursos do Moodle + catálogo na grade local sem destruir dados do usuário.

#### 2.1 Quando detectar um semestre novo

Um curso em `allCourses` só aciona a virada para `targetSemester > currentSemester` quando:

1. O nome faz parse com semestre válido (`parseMoodleCourseName`);
2. A data atual está dentro de uma janela segura — evitando virar cedo demais se um professor criar sala do próximo semestre com meses de antecedência:
   - `now >= getReadyDate(targetCalendar)` (já existe em `semester-transition.ts`), **ou**
   - `now > currentCalendar.endDate` (semestre atual já acabou), **ou**
   - o próprio curso do Moodle tem `startdate` dentro de ±21 dias de `now`.
3. O usuário **não** sincronizou explicitamente o `targetSemester` via CAGR recentemente (ver precedência abaixo).

#### 2.2 Resolução de turmas agrupadas (`EGC5018-08238/08304/09318`)

Quando `identity.classGroups.length > 1`, tentar resolver nesta ordem:

1. **Grupo no Moodle:** chamar `core_group_get_course_user_groups(token, courseId, userId)` (com `catch` silencioso) e ver se o nome de algum grupo contém um dos códigos de `classGroups`.
2. **Código do curso do aluno (`users.courseCode`):** na UFSC o código da turma quase sempre termina com o `courseCode` do CAGR (ex.: `07238` → curso `238`, `02208` → curso `208`). Se exatamente 1 candidata casa com o `courseCode` do usuário, seleciona automaticamente.
3. **Horários idênticos no catálogo:** se todas as candidatas têm o mesmo `schedule` e `room`, já hidrata a grade com esses horários e marca apenas a turma como aproximada (ou escolhe a 1ª).
4. **Ambígua real:** adiciona a matéria com `pendingClassGroupOptions: string[]` (sem inventar horário errado) e exibe um banner/picker de 1 toque (_"Qual é a sua turma de EGC5018?"_) listando as opções com seus respectivos horários do catálogo.

#### 2.3 Regras de merge (anti-perda de dados)

- **Precedência do CAGR:** guardar `scheduleSource: { semester: number; source: 'cagr' | 'moodle' }`.
  - Se o usuário já sincronizou `20262` pelo **CAGR**, o Moodle **não** sobrescreve a grade de `20262` (só faz o match normal para notas/prazos/avisos/materiais).
- **Na virada (`20261` → `20262`):**
  - Só aplica a virada quando houver pelo menos 1 curso válido de `20262`.
  - Limpa caches per-subject do semestre anterior no `useMoodleStore` (`gradesBySubjectId`, `attendanceBySubjectId`, `announcementsBySubjectId`, `activitiesBySubjectId`, `materialsBySubjectId`, `knownGradeFingerprints`, `readAnnouncementIds`).
  - Atualiza `semester` + `subjects` no `useEnvironmentStore` e executa `rebuildSchedule(nextSubjects)` (que regenera aulas, limpa itens órfãos e reagenda lembretes; `useSyncAcademicCalendar` sincroniza o calendário de `2026.2` em seguida).
- **Sync incremental dentro do mesmo semestre (`20262` → `20262`):**
  - Se um professor liberar o curso no Moodle na 2ª semana de aula, a matéria nova é **adicionada** à grade sem tocar nas matérias já existentes (`absences`, `ignored`, `manual` e edições de horário do aluno são preservados 100%).
  - **Nunca remover automaticamente** uma matéria porque o curso sumiu do Moodle (pode ser curso ocultado temporariamente pelo professor). Remoção fica sempre sob controle do usuário em `manage-subjects`.
  - Se o catálogo falhou ou ainda não tinha a turma na 1ª tentativa, a matéria entra com `schedule: []` + `needsCatalogHydration: true` (notas, avisos, prazos e materiais já funcionam) e é hidratada automaticamente no próximo sync em que o catálogo retornar a turma.

#### 2.4 Alunos sem CAGR (`cagrLinked === false`, ex.: pós-graduação)

- Relaxar a trava `subjectsCount === 0` em `features/moodle/hooks/use-moodle-sync.ts:457` para sincronizar sempre que `isConnected === true`.
- Permitir sugerir/importar cursos do semestre mais recente do Moodle mesmo sem entrada no catálogo de graduação (o aluno fica com notas/prazos/avisos/materiais imediatos e preenche horários se quiser).

---

### Bloco 3 — Atualização de `enrollments` no Convex (Salas de Matéria e Colegas)

Sem atualizar `enrollments` no servidor, a Home/Agenda/Widgets funcionam mas as **Salas de Matéria** e **Colegas de Turma** ficariam presas no semestre antigo.

Duas estratégias possíveis (escolher uma antes de implementar):

| Critério                | Opção A — `syncEnrollmentsFromCatalog` (**Recomendada**)                                                                                                                        | Opção B — `syncEnrollmentsFromMoodle`                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Como funciona**       | App envia `{ semester, subjects: [{ code, classGroup }] }`; Convex valida que o usuário é `verified_ufsc` ativo e que cada par existe em `courseOfferings` do semestre corrente | App envia o token do Moodle em memória para uma `action` do Convex que chama `core_webservice_get_site_info` + `core_enrol_get_users_courses`, confere o dono e descarta o token |
| **Token do Moodle**     | **Nunca sai do aparelho** (mantém garantia atual)                                                                                                                               | Trafega até o servidor (mesmo sem salvar/logar)                                                                                                                                  |
| **Anti-spoofing**       | Moderado: só alunos reais verificados da UFSC, limitado a `<= 15` turmas válidas do catálogo + rate limit                                                                       | Forte: validado diretamente contra a UFSC                                                                                                                                        |
| **Pré-requisito extra** | Nenhum (só o catálogo do Bloco 1)                                                                                                                                               | Confirmar se `site_info.username` na UFSC bate 1:1 com `idufscKey` ou `enrollmentNumber`                                                                                         |

**Recomendação:** começar com a **Opção A** (preserva a privacidade do token do Moodle, zero dependência de `username` do Moodle no servidor e reaproveita `replaceEnrollmentsForSemester` em `convex/authInternal.ts`). Além disso, nunca sobrescrever `enrollments` que já foram gravadas pelo CAGR para o mesmo semestre (adicionar campo opcional `source?: 'cagr' | 'moodle'` em `enrollments` ou só permitir escrita via catálogo quando ainda não existe `source === 'cagr'` naquele semestre).

---

### Bloco 4 — Experiência do Usuário (UX) e Fallbacks

1. **Quando o auto-fetch funcionou:**
   - Em vez de abrir o `SemesterTransitionSheet` pedindo login no CAS, exibir um resumo leve (uma vez por semestre, ou banner dispensável na Home):
     - _"Sua grade de 2026.2 foi atualizada pelo Moodle (4 matérias)"_
     - Se houver turma agrupada ambígua → CTA direto para escolher a turma (1 toque).
     - Link secundário discreto: _"Faltou alguma matéria?"_ → abre busca no catálogo ou _"Sincronizar com CAGR"_.
2. **Quando o auto-fetch NÃO rodou (fallback automático):**
   - `tokenExpired === true`, `!isConnected`, ou passou de `enrollmentResultDate` e ainda não apareceu nenhum curso do novo semestre no Moodle → mantém exatamente o `SemesterTransitionSheet` atual, levando ao `UnifiedAuthModal` (1 login resolve CAGR + Moodle juntos).
3. **Busca no catálogo em `manage-subjects.tsx`:**
   - Em "+ Adicionar matéria", oferecer busca no catálogo do semestre antes do formulário manual em branco — resolve em segundos qualquer disciplina cujo professor não usa Moodle.

---

## 4. Matriz de falhas e resiliência

| Cenário de erro                                          | Comportamento esperado                                                                                                                                                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Scraper do CAGR quebra / catálogo atrasado**           | Validação bloqueia sobrescrita por catálogo vazio. Se o semestre novo ainda não está no catálogo, as matérias do Moodle entram sem horário (`needsCatalogHydration`) e hidratam assim que o catálogo subir — ou o usuário usa o botão fallback do CAGR. |
| **Moodle fora do ar / timeout**                          | `syncMoodleOverview` já absorve erro de rede sem limpar estado local; tenta novamente no próximo foreground (throttle 30 min) ou background (2h).                                                                                                       |
| **Token do Moodle revogado/expirado**                    | `isInvalidTokenError` seta `tokenExpired = true`; o `SemesterTransitionSheet` assume normalmente e o `UnifiedAuthModal` renova CAGR + Moodle de uma vez.                                                                                                |
| **Professor cria curso do próximo semestre cedo demais** | Trava de janela temporal (Bloco 2.1) impede virada prematura no meio do semestre corrente.                                                                                                                                                              |
| **Professor libera o Moodle só na 2ª/3ª semana**         | Sync incremental adiciona a matéria nova quando aparecer, preservando faltas e edições das outras.                                                                                                                                                      |
| **Professor oculta curso temporariamente**               | Sync nunca remove matérias existentes automaticamente; nada some da grade do aluno.                                                                                                                                                                     |
| **Professor não usa Moodle**                             | Banner _"Faltou alguma matéria?"_ permite adicionar pelo catálogo em 2 toques ou puxar do CAGR.                                                                                                                                                         |
| **Turma agrupada sem desempate automático**              | Matéria entra com flag de desambiguação e picker de 1 toque mostrando horários das candidatas.                                                                                                                                                          |
| **Aluno mudou de curso ou campus**                       | Botão _"Sincronizar com CAGR"_ em Ajustes continua atualizando `homeCampus`, `course`, `courseCode` e grade completa.                                                                                                                                   |
| **App aberto offline**                                   | Grade e calendário locais permanecem intocados; reconciliação só roda após resposta válida do Moodle + catálogo (ou cache local do catálogo).                                                                                                           |
| **Corrida foreground vs. background vs. CAGR manual**    | `inFlightSync` serializa syncs do Moodle; `withScheduleLock` serializa rebuild da agenda/notificações; `scheduleSource.source === 'cagr'` tem precedência no semestre.                                                                                  |

---

## 5. Resultados da Fase 0 (29/11/2026, token real no simulador)

Sondado com o token do Moodle salvo no app (as chamadas saíram do aparelho direto para o Moodle):

- **`core_webservice_get_site_info.username` = matrícula do CAGR** (`enrollmentNumber`). `userid` é o id interno do Moodle. Não traz `usercustomfields`.
- **`core_user_get_users_by_field` (field=id, o próprio usuário) traz os campos do CAGR** em `customfields`: `curso` (= `courseCode`, ex.: `238`), `nomecurso`, `modalidade` (`GR`), `matricula` e `situacao` (ex.: `formado`, que deve ser `regular` para quem está cursando). `auth` = `cas_ufsc`. Isso viabiliza a Opção B do Bloco 3 e o desempate 2.2.2 sem depender do CAGR.
- **Curso não agrupado tem `idnumber` estruturado:** `turma|CAGR|GR|238|20251|EGC5017|09304` (= `turma|CAGR|<modalidade>|<curso>|<semestre>|<disciplina>|<turma>`). É mais confiável que o parse do `fullname` e deve ser a primeira fonte do `parseMoodleCourseName`.
- **Curso agrupado (`EGC5018-08238/08304/09318`) tem `idnumber` vazio, mas `core_group_get_course_user_groups` resolve a turma do aluno:** o grupo vem com nome `EGC5018-08304 (20252)` e `idnumber` `agrupamento_38298:EGC5018-08304 (20252)`. Nos 2 cursos agrupados testados, o aluno estava em exatamente 1 grupo de turma (além de grupos de trabalho, como `Grupo S12`, que não seguem o padrão). Ou seja, o passo 2.2.1 resolve o caso comum; o picker (2.2.4) fica para quando não houver grupo de turma.
- `startdate` vem preenchido em todos os cursos; cursos que não são disciplina (CA, DCE, sala de coordenação) não têm semestre no nome nem `idnumber` de turma e já são ignorados pelo parser.
- Funções disponíveis no serviço mobile relevantes: `core_group_get_course_user_groups`, `core_group_get_course_groups`, `core_user_get_users_by_field`, `core_user_get_course_user_profiles`, `core_enrol_get_users_courses`, `core_course_get_enrolled_courses_by_timeline_classification`.

## 6. Ordem sugerida de implementação

1. **Fase 0 — Descoberta rápida (15 min em dev):** ✅ feita em 29/11/2026, ver seção 5.
   - Testar com um token real do Moodle UFSC o retorno de `core_webservice_get_site_info` (campo `username` e `usercustomfields`) e `core_group_get_course_user_groups` em um curso agrupado.
2. **Fase 1 — Catálogo de Turmas (valor imediato mesmo sem auto-fetch):** ✅ feita em 29/11/2026 (repo `nossa-ufsc/turmas-ufsc` no cron do VPS, `convex/courseCatalog.ts` em dev e prod, busca em `features/subjects/screens/add-subject.tsx`).
   - Criar o pipeline `nossa-ufsc/turmas-ufsc` + `POST /ingest/course-catalog` + tabela `courseOfferings`.
   - Plugar a busca do catálogo no "+ Adicionar matéria" de `features/subjects/screens/manage-subjects.tsx`.
3. **Fase 2 — Motor puro + testes:** ✅ feita em 29/11/2026 (`utils/reconcile-moodle-semester.ts`, 23 testes em `scripts/semester-reconcile.test.ts`). Decisões: o `idnumber` do curso tem prioridade sobre o nome; na virada a grade do semestre anterior sai inteira (quem nunca teve semestre, como a pós, mantém o que cadastrou à mão); turma sem catálogo entra com `weeklyClassCount = 4` até ser completada; a escolha manual de turma agrupada usa `applyClassGroupChoice`.
   - Implementar `reconcile-moodle-semester.ts` e suíte de testes (`scripts/semester-reconcile.test.ts`) cobrindo virada, merge incremental, janela temporal, turmas agrupadas, precedência do CAGR e catálogo parcial/ausente.
4. **Fase 3 — Wiring completo + UX + observabilidade:** ✅ feita em 30/11/2026. `utils/run-moodle-semester-sync.ts` roda dentro do `syncMoodleOverview` (só em foreground), grava `scheduleSource` no store (o login do CAGR grava `cagr`), chama `courseCatalog.syncEnrollmentsFromCatalog` (Opção A; `enrollments.source`) e registra o resumo mostrado por `components/moodle-auto-sync-sheet.tsx`. O aviso do CAGR espera um sync recente do Moodle antes de aparecer. Turma agrupada pendente se escolhe em `/add-subject?code=X&replaceId=Y`. Mudança em relação ao plano: o código do curso do aluno **não** escolhe a turma sozinho (teste real: aluno do curso 238 estava na 08304), só ordena as opções.
   - Conectar reconciliação ao `syncMoodleOverview` (e `syncEnrollmentsFromCatalog` no Convex);
   - Adaptar `SemesterTransitionSheet` para suportar os estados _"Atualizado automaticamente"_, _"Escolher turma agrupada"_ e fallback CAGR;
   - Adicionar eventos no PostHog (`semester_auto_synced`, `semester_auto_subject_added`, `semester_auto_ambiguous_group`, `semester_auto_fallback_cagr`) para acompanhar a taxa de sucesso na próxima virada de semestre real.
