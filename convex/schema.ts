import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import {
  academicCalendarDayValidator,
  academicCalendarSourceValidator,
  campusValidator,
  contentStatusValidator,
  deadlineTypeValidator,
  eventAgeRatingValidator,
  eventCategoryValidator,
  eventSourceValidator,
  eventStatusValidator,
  postAttachmentValidator,
  linkPreviewValidator,
  menuValidator,
  busNetworkValidator,
  courseOfferingSlotValidator,
  notificationKindValidator,
  postCampusValidator,
  socialLinksValidator,
  userPrivacyValidator,
} from './validators';

export default defineSchema({
  /**
   * Usuários autenticados via CAGR OAuth (identidade real vinculada à matrícula).
   * `enrollmentNumber` é privado e nunca deve ser retornado em perfis públicos.
   */
  users: defineTable({
    enrollmentNumber: v.string(),
    fullName: v.string(),
    displayName: v.string(),
    avatarStorageId: v.optional(v.id('_storage')),
    /** Avatar em 144px para as listas. Sem ela (contas antigas), as listas usam o avatar. */
    avatarThumbStorageId: v.optional(v.id('_storage')),
    bio: v.optional(v.string()),
    /** Nome do curso vindo do CAGR (`getInformacaoAluno`). Não editável pelo aluno. */
    course: v.optional(v.string()),
    /** Código do curso no CAGR — chave das futuras comunidades de curso. */
    courseCode: v.optional(v.string()),
    /**
     * HMAC do id do idUFSC (CAS), gravado a cada login. Liga a conta à pessoa quando o
     * CAGR não a reconhece (pós, ou o CAGR respondendo errado). Nunca sai do servidor.
     */
    idufscKey: v.optional(v.string()),
    campus: v.optional(campusValidator),
    socialLinks: v.optional(socialLinksValidator),
    privacy: userPrivacyValidator,
    badges: v.array(v.string()),
    isReviewerDemo: v.optional(v.boolean()),
    /** Suspensão pela moderação (rota /admin/moderation): bloqueia login, sessão e publicação. */
    suspendedAt: v.optional(v.number()),
    acceptedGuidelinesAt: v.optional(v.number()),
    /** Quando viu o aviso de que a presença em eventos fica visível (aparece uma vez). */
    attendanceNoticeAt: v.optional(v.number()),
    profileCompletedAt: v.optional(v.number()),
    /** Categorias de push da comunidade; ausente = ligada. */
    pushPrefs: v.optional(
      v.object({
        replies: v.optional(v.boolean()),
        votes: v.optional(v.boolean()),
        classroom: v.optional(v.boolean()),
      })
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_enrollment', ['enrollmentNumber'])
    .index('by_idufsc_key', ['idufscKey'])
    .index('by_campus', ['campus'])
    .index('by_course', ['courseCode']),

  /**
   * Sessões de refresh token do app mobile para emitir novos JWTs RS256 sem
   * exigir re-login frequente no CAS da UFSC.
   */
  authSessions: defineTable({
    userId: v.id('users'),
    refreshTokenHash: v.string(),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
    createdAt: v.number(),
    /** Refresh token anterior, ainda aceito após girar (`REFRESH_GRACE_MS`). */
    previousRefreshTokenHash: v.optional(v.string()),
    rotatedAt: v.optional(v.number()),
  })
    .index('by_refresh_token_hash', ['refreshTokenHash'])
    .index('by_previous_refresh_token_hash', ['previousRefreshTokenHash'])
    .index('by_user', ['userId'])
    .index('by_expires', ['expiresAt']),

  /**
   * Disciplinas importadas pelo aluno no semestre — alimenta salas de matéria,
   * colegas de turma (opt-in) e calendário colaborativo.
   */
  enrollments: defineTable({
    userId: v.id('users'),
    semester: v.number(),
    subjectCode: v.string(),
    subjectName: v.string(),
    classGroup: v.string(),
    campus: v.optional(campusValidator),
    /**
     * `catalog`: matrícula montada pelo app a partir do Moodle + catálogo de turmas, sem
     * novo login no CAGR. Ausente = veio do CAGR (contas antigas). Uma grade do CAGR no
     * mesmo semestre sempre substitui a do catálogo, nunca o contrário.
     */
    source: v.optional(v.union(v.literal('cagr'), v.literal('catalog'))),
    updatedAt: v.number(),
  })
    .index('by_user_semester', ['userId', 'semester'])
    .index('by_user_subject_semester', ['userId', 'subjectCode', 'semester'])
    .index('by_subject_semester_group', ['subjectCode', 'semester', 'classGroup']),

  /**
   * Cardápios dos Restaurantes Universitários (migrado de Supabase `menus`).
   */
  menus: defineTable({
    restaurantKey: v.string(),
    menu: menuValidator,
    updatedAt: v.number(),
  }).index('by_restaurant_key', ['restaurantKey']),

  /**
   * Calendários Acadêmicos oficiais do DAE por semestre × campus
   * (migrado de Supabase `academic_calendars`).
   */
  academicCalendars: defineTable({
    semester: v.string(),
    campus: campusValidator,
    startDate: v.string(),
    endDate: v.string(),
    weeks: v.number(),
    recoveryStart: v.union(v.string(), v.null()),
    recoveryEnd: v.union(v.string(), v.null()),
    recessStart: v.string(),
    classDaysByWeekday: v.array(v.number()),
    totalClassDays: v.number(),
    holidays: v.array(academicCalendarDayValidator),
    nonClassDays: v.array(academicCalendarDayValidator),
    /** Último resultado de ajustes de matrícula (DAE) — a grade nova já está no CAGR. */
    enrollmentResultDate: v.optional(v.union(v.string(), v.null())),
    source: academicCalendarSourceValidator,
    updatedAt: v.number(),
  }).index('by_semester_campus', ['semester', 'campus']),

  /**
   * Eventos do campus: cadastrados por alunos, Cheers ou calendário oficial UFSC
   * (migrado de Supabase `events`).
   */
  events: defineTable({
    externalId: v.optional(v.string()),
    name: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    location: v.string(),
    imageUrl: v.optional(v.string()),
    imageStorageId: v.optional(v.id('_storage')),
    campus: campusValidator,
    createdByUserId: v.optional(v.id('users')),
    createdBy: v.object({
      name: v.string(),
      enrollmentNumber: v.optional(v.string()),
    }),
    ticketUrl: v.optional(v.union(v.string(), v.null())),
    status: eventStatusValidator,
    source: eventSourceValidator,
    description: v.optional(v.union(v.string(), v.null())),
    tags: v.optional(v.union(v.array(v.string()), v.null())),
    category: v.optional(v.union(eventCategoryValidator, v.null())),
    infoUrl: v.optional(v.union(v.string(), v.null())),
    isFree: v.optional(v.union(v.boolean(), v.null())),
    isAllDay: v.optional(v.boolean()),
    instagramUrl: v.optional(v.union(v.string(), v.null())),
    ageRating: v.optional(v.union(eventAgeRatingValidator, v.null())),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index('by_campus_status_end', ['campus', 'status', 'endDate'])
    .index('by_campus_status_category_end', ['campus', 'status', 'category', 'endDate'])
    .index('by_status_created', ['status', 'createdAt'])
    .index('by_status_external_created', ['status', 'externalId', 'createdAt'])
    .index('by_creator', ['createdByUserId', 'createdAt'])
    .index('by_external_id', ['externalId']),

  /**
   * "Confirmar presença" em eventos: público para quem está logado, apagado 3 dias depois
   * do fim do evento (`eventAttendance.purgeEnded`). `courseCode` é copiado do usuário para
   * listar primeiro quem é do curso de quem olha.
   */
  eventAttendees: defineTable({
    eventId: v.id('events'),
    userId: v.id('users'),
    courseCode: v.optional(v.string()),
    /** Fim do evento em ms, copiado para o cron de limpeza (revalidado contra o evento). */
    eventEndsAt: v.number(),
    createdAt: v.number(),
  })
    .index('by_event_user', ['eventId', 'userId'])
    .index('by_event_created', ['eventId', 'createdAt'])
    .index('by_event_course_created', ['eventId', 'courseCode', 'createdAt'])
    .index('by_ends', ['eventEndsAt'])
    .index('by_user', ['userId']),

  /**
   * Contadores de presença fora do documento do evento: escrever no evento re-executaria a
   * lista de eventos do campus inteiro. `courseCode` ausente = total do evento (fica depois
   * da limpeza, só o número); com valor = quantos daquele curso.
   */
  eventAttendanceCounts: defineTable({
    eventId: v.id('events'),
    courseCode: v.optional(v.string()),
    count: v.number(),
  }).index('by_event_course', ['eventId', 'courseCode']),

  /**
   * Motor único de postagens: cobre o Fórum Geral (`scope: 'general'`)
   * e as Salas por Matéria (`scope: 'subject'`).
   */
  posts: defineTable({
    scope: v.union(v.literal('general'), v.literal('subject')),
    campus: postCampusValidator,
    subjectCode: v.optional(v.string()),
    semester: v.optional(v.number()),
    classGroup: v.optional(v.string()),
    flair: v.string(),
    authorId: v.id('users'),
    title: v.string(),
    /** Markdown canônico (`lib/markdown.ts`) quando `bodyFormat` é 'markdown'; senão texto puro. */
    body: v.string(),
    /** Ausente nos posts de texto puro, de antes do markdown. */
    bodyFormat: v.optional(v.literal('markdown')),
    /** Corpo sem marcação e com spoiler escondido: lista, busca e notificações. */
    bodyText: v.optional(v.string()),
    /** Posts antigos: uma imagem só. Os novos usam `attachments`. */
    imageStorageId: v.optional(v.id('_storage')),
    /** Imagens e documentos, na ordem em que aparecem. Regras em `lib/attachmentRules`. */
    attachments: v.optional(v.array(postAttachmentValidator)),
    linkPreview: v.optional(linkPreviewValidator),
    upvotesCount: v.number(),
    commentsCount: v.number(),
    hotScore: v.number(),
    /** Maior marco de votos já avisado ao autor (tirar e repor o voto não avisa de novo). */
    lastNotifiedMilestone: v.optional(v.number()),
    /**
     * Versão atual (ausente = 1). Sobe a cada edição, inclusive as da janela de correção
     * logo depois de publicar: é o controle de concorrência entre dois aparelhos.
     */
    revision: v.optional(v.number()),
    /** Última edição que aparece como "editado" (fora da janela de correção). */
    editedAt: v.optional(v.number()),
    status: contentStatusValidator,
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_scope_campus_hot', ['scope', 'campus', 'status', 'hotScore'])
    .index('by_scope_campus_created', ['scope', 'campus', 'status', 'createdAt'])
    .index('by_scope_campus_flair_hot', ['scope', 'campus', 'status', 'flair', 'hotScore'])
    .index('by_scope_campus_flair_created', ['scope', 'campus', 'status', 'flair', 'createdAt'])
    // Sala da matéria: só existe dentro de um semestre (os posts são apagados no fim dele).
    .index('by_subject_semester_created', [
      'scope',
      'subjectCode',
      'semester',
      'status',
      'createdAt',
    ])
    .index('by_subject_semester_hot', ['scope', 'subjectCode', 'semester', 'status', 'hotScore'])
    .index('by_subject_semester_flair_created', [
      'scope',
      'subjectCode',
      'semester',
      'status',
      'flair',
      'createdAt',
    ])
    .index('by_subject_semester_flair_hot', [
      'scope',
      'subjectCode',
      'semester',
      'status',
      'flair',
      'hotScore',
    ])
    .index('by_subject_semester_group_created', [
      'scope',
      'subjectCode',
      'semester',
      'classGroup',
      'status',
      'createdAt',
    ])
    .index('by_subject_semester_group_hot', [
      'scope',
      'subjectCode',
      'semester',
      'classGroup',
      'status',
      'hotScore',
    ])
    .index('by_subject_semester_group_flair_created', [
      'scope',
      'subjectCode',
      'semester',
      'classGroup',
      'status',
      'flair',
      'createdAt',
    ])
    .index('by_subject_semester_group_flair_hot', [
      'scope',
      'subjectCode',
      'semester',
      'classGroup',
      'status',
      'flair',
      'hotScore',
    ])
    .index('by_status_updated', ['status', 'updatedAt'])
    .index('by_scope_semester', ['scope', 'semester'])
    .index('by_author', ['authorId', 'createdAt'])
    .searchIndex('search_posts', {
      searchField: 'title',
      filterFields: ['scope', 'campus', 'subjectCode', 'status'],
    }),

  /**
   * Histórico de edição: as versões anteriores de um post (a atual fica no próprio post).
   * Só texto; anexos não mudam na edição. Apagado junto com o post.
   */
  postRevisions: defineTable({
    postId: v.id('posts'),
    /** Número da versão (`posts.revision` de quando ela estava no ar); bate com `reports.targetRevision`. */
    revision: v.number(),
    title: v.string(),
    body: v.string(),
    bodyFormat: v.optional(v.literal('markdown')),
    /** Quando esta versão passou a valer (publicação ou edição anterior). */
    createdAt: v.number(),
    /** Quando foi substituída. */
    replacedAt: v.number(),
  }).index('by_post_created', ['postId', 'createdAt']),

  comments: defineTable({
    postId: v.id('posts'),
    parentCommentId: v.optional(v.id('comments')),
    authorId: v.id('users'),
    body: v.string(),
    upvotesCount: v.number(),
    lastNotifiedMilestone: v.optional(v.number()),
    status: contentStatusValidator,
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_post_created', ['postId', 'createdAt'])
    .index('by_post_parent_created', ['postId', 'parentCommentId', 'createdAt'])
    .index('by_author', ['authorId', 'createdAt'])
    .index('by_status_updated', ['status', 'updatedAt']),

  votes: defineTable({
    userId: v.id('users'),
    targetType: v.union(v.literal('post'), v.literal('comment')),
    targetId: v.string(),
    value: v.literal(1),
    createdAt: v.number(),
  })
    .index('by_user_target', ['userId', 'targetType', 'targetId'])
    .index('by_target', ['targetType', 'targetId']),

  savedPosts: defineTable({
    userId: v.id('users'),
    postId: v.id('posts'),
    savedAt: v.number(),
  })
    .index('by_user_saved', ['userId', 'savedAt'])
    .index('by_user_post', ['userId', 'postId'])
    .index('by_post', ['postId']),

  reports: defineTable({
    reporterId: v.id('users'),
    targetType: v.union(
      v.literal('post'),
      v.literal('comment'),
      v.literal('deadline'),
      v.literal('gradeScheme'),
      v.literal('user')
    ),
    targetId: v.string(),
    reason: v.string(),
    details: v.optional(v.string()),
    /**
     * Se a denúncia conta para a ocultação automática. Falso para contas novas e para a
     * conta demo da revisão das lojas (ausente = conta, para denúncias antigas).
     */
    countsTowardHide: v.optional(v.boolean()),
    /** Descartada pela moderação ao restaurar o conteúdo: deixa de contar, mas impede re-denúncia. */
    dismissedAt: v.optional(v.number()),
    /**
     * Post: versão que estava no ar quando a denúncia foi feita. Editar depois não apaga
     * o que foi denunciado (as versões anteriores ficam em `postRevisions`).
     */
    targetRevision: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_target', ['targetType', 'targetId'])
    .index('by_type_created', ['targetType', 'createdAt'])
    .index('by_reporter_target', ['reporterId', 'targetType', 'targetId']),

  blocks: defineTable({
    blockerId: v.id('users'),
    blockedUserId: v.id('users'),
    createdAt: v.number(),
  })
    .index('by_pair', ['blockerId', 'blockedUserId'])
    // Quem me bloqueou: o bloqueio vale nos dois sentidos nas listas.
    .index('by_blocked', ['blockedUserId', 'blockerId']),

  /**
   * Calendário colaborativo da turma: alunos compartilham datas de provas/trabalhos
   * e colegas confirmam ou salvam com 1 toque na própria agenda.
   */
  sharedDeadlines: defineTable({
    subjectCode: v.string(),
    semester: v.number(),
    classGroup: v.optional(v.string()),
    title: v.string(),
    type: deadlineTypeValidator,
    date: v.string(),
    description: v.optional(v.string()),
    createdBy: v.id('users'),
    confirmationsCount: v.number(),
    /** Quando a turma foi avisada por push (uma vez, ao chegar a 2 confirmações). */
    classNotifiedAt: v.optional(v.number()),
    /** Origem da data: manual (aluno) ou importada oficialmente do Moodle. */
    source: v.optional(v.union(v.literal('manual'), v.literal('moodle'))),
    /** Chave externa para dedup/upsert de datas do Moodle (`moodle:<courseId>:<kind>:<id>`). */
    externalId: v.optional(v.string()),
    /** Link direto da atividade no Moodle. */
    url: v.optional(v.string()),
    status: contentStatusValidator,
    createdAt: v.number(),
  })
    .index('by_subject_semester_status_date', ['subjectCode', 'semester', 'status', 'date'])
    .index('by_subject_semester_external', ['subjectCode', 'semester', 'externalId'])
    .index('by_subject_semester_status_type_date', [
      'subjectCode',
      'semester',
      'status',
      'type',
      'date',
    ])
    .index('by_subject_semester_status_creator_date', [
      'subjectCode',
      'semester',
      'status',
      'createdBy',
      'date',
    ])
    .index('by_creator', ['createdBy', 'createdAt'])
    .index('by_status_created', ['status', 'createdAt'])
    .index('by_semester', ['semester']),

  /**
   * Pesos de avaliação que alunos sugerem para a própria turma quando o Moodle não tem
   * nenhum (só nomes e pesos, nunca notas). Anônimos para quem vê; uma sugestão viva por
   * pessoa por turma. Trocar cria um documento novo: o antigo fica `deleted`, pra não dar
   * pra juntar adoções com uma sugestão e trocar o conteúdo depois.
   */
  gradeSchemes: defineTable({
    subjectCode: v.string(),
    semester: v.number(),
    classGroup: v.string(),
    createdBy: v.id('users'),
    items: v.array(v.object({ name: v.string(), weight: v.number() })),
    /** Nomes normalizados + pesos normalizados, para não duplicar sugestões iguais. */
    fingerprint: v.string(),
    /** Quantas pessoas usam (o autor conta). */
    adoptionsCount: v.number(),
    status: contentStatusValidator,
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_class_status_adoptions', [
      'subjectCode',
      'semester',
      'classGroup',
      'status',
      'adoptionsCount',
    ])
    .index('by_class_status_fingerprint', [
      'subjectCode',
      'semester',
      'classGroup',
      'status',
      'fingerprint',
    ])
    .index('by_creator_class', ['createdBy', 'subjectCode', 'semester', 'classGroup'])
    .index('by_creator_class_status', [
      'createdBy',
      'subjectCode',
      'semester',
      'classGroup',
      'status',
    ])
    .index('by_status_updated', ['status', 'updatedAt'])
    .index('by_semester', ['semester']),

  /** Quem usa qual sugestão: no máximo uma por pessoa por turma. */
  gradeSchemeAdoptions: defineTable({
    schemeId: v.id('gradeSchemes'),
    userId: v.id('users'),
    subjectCode: v.string(),
    semester: v.number(),
    classGroup: v.string(),
    createdAt: v.number(),
  })
    .index('by_scheme_user', ['schemeId', 'userId'])
    .index('by_user_class', ['userId', 'subjectCode', 'semester', 'classGroup']),

  sharedDeadlineConfirmations: defineTable({
    deadlineId: v.id('sharedDeadlines'),
    userId: v.id('users'),
    createdAt: v.number(),
  })
    .index('by_deadline_user', ['deadlineId', 'userId'])
    .index('by_user', ['userId']),

  /**
   * Linhas de ônibus que passam por cada campus (pipeline nossa-ufsc/onibus-ufsc, um documento
   * por campus, substituído a cada coleta diária).
   */
  busNetworks: defineTable({
    campus: campusValidator,
    network: busNetworkValidator,
    updatedAt: v.number(),
  }).index('by_campus', ['campus']),

  /**
   * Catálogo de turmas da graduação por semestre × campus (pipeline nossa-ufsc/turmas-ufsc,
   * raspado do Cadastro de Turmas público do CAGR). Preenche horário, sala e professores de
   * disciplinas que o aluno adiciona à mão ou que vêm do Moodle (ver `courseCatalog.ts`).
   */
  courseOfferings: defineTable({
    semester: v.number(), // 20262
    campus: campusValidator,
    subjectCode: v.string(), // "INE5402"
    classGroup: v.string(), // "02208A"
    subjectName: v.string(),
    weeklyClassCount: v.number(),
    professors: v.array(v.string()),
    schedule: v.array(courseOfferingSlotValidator),
    /** Código, nome e professores em minúsculas e sem acento, para a busca. */
    searchText: v.string(),
    updatedAt: v.number(),
  })
    .index('by_semester_code_group', ['semester', 'subjectCode', 'classGroup'])
    .index('by_semester_campus_code', ['semester', 'campus', 'subjectCode'])
    .searchIndex('search_offerings', {
      searchField: 'searchText',
      filterFields: ['semester', 'campus'],
    }),

  /**
   * Estado do último envio completo de cada semestre × campus do catálogo: hash das turmas
   * (calculado pelo pipeline) e quantas são. O pipeline compara o hash antes de enviar e
   * pula, ou manda só a diferença, sem reler `courseOfferings` inteiro (database I/O).
   */
  courseCatalogState: defineTable({
    semester: v.number(),
    campus: campusValidator,
    hash: v.string(),
    count: v.number(),
    /** Versão do formato gravado no servidor (`CATALOG_FORMAT`); se mudar, força envio completo. */
    format: v.number(),
    updatedAt: v.number(),
  }).index('by_semester_campus', ['semester', 'campus']),

  /**
   * Arquivos do storage já vinculados a algo (post, avatar, evento), com dono. Só se anexa
   * um arquivo que ninguém reivindicou, e o que fica sem vínculo é apagado pelo cron.
   */
  uploads: defineTable({
    storageId: v.id('_storage'),
    ownerId: v.id('users'),
    /**
     * `post` é imagem de post; `postThumb`, a miniatura dela na lista; `avatarThumb`, o
     * avatar em tamanho de lista; `postFile`, documento anexado na sala da matéria.
     */
    kind: v.union(
      v.literal('post'),
      v.literal('postThumb'),
      v.literal('avatar'),
      v.literal('avatarThumb'),
      v.literal('event'),
      v.literal('postFile')
    ),
    createdAt: v.number(),
  })
    .index('by_storage', ['storageId'])
    .index('by_owner', ['ownerId']),

  /**
   * Aparelhos que recebem push (Expo Push Service). Um por instalação do app: a mesma pessoa
   * pode ter vários, e um token nunca fica em duas contas. Preso à sessão de login: revogar a
   * sessão (logout, suspensão, exclusão) apaga o aparelho junto.
   */
  pushDevices: defineTable({
    userId: v.id('users'),
    /** `ExponentPushToken[...]`. */
    token: v.string(),
    /** Id aleatório gerado pelo app na instalação (sobrevive a troca de conta no aparelho). */
    installationId: v.string(),
    /** Sessão do JWT (`sid`) que registrou o aparelho; ausente em JWTs antigos. */
    sessionId: v.optional(v.id('authSessions')),
    platform: v.union(v.literal('ios'), v.literal('android')),
    /** Idioma do app, para montar o texto do push no servidor. */
    locale: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_user', ['userId'])
    .index('by_token', ['token'])
    .index('by_installation', ['installationId'])
    .index('by_session', ['sessionId']),

  /**
   * Tickets do Expo Push aguardando o recibo de entrega (`push.checkReceipts`), que diz se o
   * aparelho ainda existe. Só guarda ids, nunca o texto do push.
   */
  pushTickets: defineTable({
    ticketId: v.string(),
    deviceId: v.id('pushDevices'),
    token: v.string(),
    createdAt: v.number(),
  }).index('by_created', ['createdAt']),

  /**
   * Atividade da comunidade para uma pessoa (base dos pushes e da futura tela de Atividade).
   * Atividades do mesmo tipo no mesmo alvo, dentro da janela de envio, viram uma linha só
   * ("Ana e mais 2 comentaram"). Guarda ids, nunca texto: o texto é montado no envio.
   */
  notifications: defineTable({
    recipientId: v.id('users'),
    kind: notificationKindValidator,
    /** Alvo do agrupamento: post, comentário, data ou `alvo:marco`. */
    targetKey: v.string(),
    postId: v.optional(v.id('posts')),
    /** Comentário mais recente (o push abre nele). */
    commentId: v.optional(v.id('comments')),
    deadlineId: v.optional(v.id('sharedDeadlines')),
    /** Últimas pessoas que agiram (mais recente primeiro), no máximo 5. */
    actorIds: v.array(v.id('users')),
    actorCount: v.number(),
    milestone: v.optional(v.number()),
    /** Envio agendado e ainda não feito: novas atividades entram nesta linha. */
    pendingUntil: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    readAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_recipient_target', ['recipientId', 'kind', 'targetKey'])
    .index('by_recipient', ['recipientId', 'updatedAt'])
    .index('by_post', ['postId'])
    .index('by_deadline', ['deadlineId'])
    .index('by_updated', ['updatedAt']),

  /** Token buckets do rate limiting (ver `lib/rateLimit.ts`). */
  rateLimits: defineTable({
    name: v.string(),
    key: v.string(),
    tokens: v.number(),
    updatedAt: v.number(),
  })
    .index('by_name_key', ['name', 'key'])
    .index('by_updated', ['updatedAt']),

  /**
   * "Em alta na semana" pré-calculado por campus (cron em `posts.refreshTrending`): só a
   * ordem dos ids, num documento pequeno, no lugar de reler 400 posts a cada voto.
   */
  trendingPosts: defineTable({
    campus: postCampusValidator,
    postIds: v.array(v.id('posts')),
    updatedAt: v.number(),
  }).index('by_campus', ['campus']),

  /**
   * Monitoramento dos pipelines (ver `health.ts`). Um aviso por execução dos jobs do VPS,
   * mandado pelo wrapper do cron mesmo quando o job quebra; podado depois de 60 dias.
   */
  pipelineRuns: defineTable({
    job: v.string(),
    startedAt: v.number(),
    finishedAt: v.number(),
    exitCode: v.number(),
    /** Itens que falharam (no cardápio, os RUs: linhas `FALHA <campus>`). */
    failedItems: v.array(v.string()),
    /** Fim do log, já sem credenciais. */
    tail: v.string(),
  }).index('by_job_started', ['job', 'startedAt']),

  /** Última chamada de cada rota de ingestão (o ônibus só dá sinal por aqui). */
  pipelineSignals: defineTable({
    source: v.string(),
    lastSeenAt: v.number(),
  }).index('by_source', ['source']),

  /** Problemas abertos e resolvidos: o alerta sai uma vez ao abrir e outra ao fechar. */
  healthAlerts: defineTable({
    key: v.string(),
    severity: v.union(v.literal('error'), v.literal('warning')),
    message: v.string(),
    openedAt: v.number(),
    lastSeenAt: v.number(),
    notifiedAt: v.number(),
    resolvedAt: v.optional(v.number()),
  }).index('by_resolved', ['resolvedAt']),
});
