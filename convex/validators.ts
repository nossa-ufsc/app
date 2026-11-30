import { v } from 'convex/values';

export const campusValidator = v.union(
  v.literal('ararangua'),
  v.literal('florianopolis'),
  v.literal('joinville'),
  v.literal('blumenau'),
  v.literal('curitibanos')
);

export const postCampusValidator = v.union(campusValidator, v.literal('all'));

export const eventStatusValidator = v.union(
  v.literal('pending'),
  v.literal('approved'),
  v.literal('rejected')
);

export const eventSourceValidator = v.union(
  v.literal('user'),
  v.literal('cheers'),
  v.literal('ufsc')
);

export const eventAgeRatingValidator = v.union(
  v.literal('free'),
  v.literal('16'),
  v.literal('16_accompanied'),
  v.literal('18'),
  v.literal('18_accompanied')
);

export const eventCategoryValidator = v.union(
  v.literal('festa'),
  v.literal('palestra'),
  v.literal('curso'),
  v.literal('cultura'),
  v.literal('academico'),
  v.literal('esporte'),
  v.literal('saude'),
  v.literal('outro')
);

export const menuCategoryValidator = v.union(
  v.literal('base'),
  v.literal('carne'),
  v.literal('vegetariano'),
  v.literal('guarnicao'),
  v.literal('salada'),
  v.literal('molho'),
  v.literal('sobremesa'),
  v.literal('outro')
);

export const menuMealValidator = v.union(v.literal('almoco'), v.literal('jantar'));

export const menuAllergensValidator = v.object({
  gluten: v.optional(v.boolean()),
  lacteos: v.optional(v.boolean()),
  origemAnimal: v.optional(v.boolean()),
});

export const menuDishValidator = v.object({
  nome: v.string(),
  categoria: menuCategoryValidator,
  refeicao: v.optional(menuMealValidator),
  alergenos: v.optional(menuAllergensValidator),
  ingredientes: v.optional(v.string()),
});

export const menuItemValidator = v.object({
  dia: v.string(),
  data: v.string(),
  itens: v.array(v.string()),
  pratos: v.optional(v.array(menuDishValidator)),
  /** Café da manhã, quando o RU publica (Joinville). Fora de `itens`/`pratos`. */
  cafe: v.optional(v.array(v.string())),
});

export const menuValidator = v.object({
  cardapio: v.union(v.array(menuItemValidator), v.object({ url_imagem: v.string() })),
  diaInicial: v.union(v.string(), v.null()),
  diaFinal: v.union(v.string(), v.null()),
  versao: v.optional(v.literal(2)),
  refeicoes: v.optional(v.array(menuMealValidator)),
  fonteUrl: v.optional(v.string()),
  atualizadoEm: v.optional(v.string()),
});

export const academicCalendarDayValidator = v.object({
  date: v.string(),
  label: v.string(),
});

export const academicCalendarSourceValidator = v.object({
  resolution: v.string(),
  url: v.string(),
  sha256: v.string(),
  year: v.number(),
  fetchedAt: v.optional(v.string()),
});

export const socialLinksValidator = v.object({
  instagram: v.optional(v.string()),
  twitter: v.optional(v.string()),
  linkedin: v.optional(v.string()),
  github: v.optional(v.string()),
  lattes: v.optional(v.string()),
});

export const userPrivacyValidator = v.object({
  showSocials: v.boolean(),
  showInClassmates: v.boolean(),
});

export const deadlineTypeValidator = v.union(
  v.literal('task'),
  v.literal('exam'),
  v.literal('assignment')
);

/** Tipos de atividade da comunidade que geram push (ver `notifications.ts`). */
export const notificationKindValidator = v.union(
  v.literal('post_comment'),
  v.literal('comment_reply'),
  v.literal('post_milestone'),
  v.literal('comment_milestone'),
  v.literal('class_post'),
  v.literal('class_deadline'),
  v.literal('content_hidden')
);

export const contentStatusValidator = v.union(
  v.literal('active'),
  v.literal('hidden_by_reports'),
  v.literal('deleted')
);

/**
 * Rede de ônibus de um campus, no formato do pipeline nossa-ufsc/onibus-ufsc (fonte: programação
 * oficial das operadoras na API do Bus2/Mobilibus). Nomes em português de propósito: é o contrato
 * do pipeline.
 */
export const busDayTypeValidator = v.union(
  v.literal('util'),
  v.literal('sabado'),
  v.literal('domingo')
);

export const busNetworkValidator = v.object({
  versao: v.number(),
  campus: campusValidator,
  fonte: v.string(),
  coletadoEm: v.string(),
  diasEspeciais: v.record(v.string(), busDayTypeValidator),
  pontos: v.array(v.object({ id: v.string(), nome: v.string(), lat: v.number(), lon: v.number() })),
  linhas: v.array(
    v.object({
      codigo: v.string(),
      nome: v.string(),
      url: v.string(),
      caracteristica: v.union(v.string(), v.null()),
      quadros: v.array(
        v.object({
          tipoDia: busDayTypeValidator,
          origem: v.string(),
          terminal: v.union(v.string(), v.null()),
          saidas: v.array(
            v.object({ hora: v.string(), acessivel: v.boolean(), previsto: v.boolean() })
          ),
        })
      ),
      itinerario: v.array(v.string()),
      trajetos: v.array(
        v.object({
          nome: v.string(),
          origens: v.array(v.string()),
          terminal: v.union(v.string(), v.null()),
          comprimentoM: v.number(),
          /** [lon, lat], recortado ao entorno do campus pelo pipeline. */
          coordenadas: v.array(v.array(v.number())),
          pontos: v.array(
            v.object({
              pontoId: v.string(),
              distanciaM: v.number(),
              /** Tempo oficial da saída até o ponto (s), da programação da operadora (Bus2). */
              segundos: v.optional(v.number()),
            })
          ),
        })
      ),
      hash: v.string(),
      alteradaEm: v.string(),
    })
  ),
});

export const postAttachmentValidator = v.object({
  storageId: v.id('_storage'),
  kind: v.union(v.literal('image'), v.literal('file')),
  /** Nome limpo do arquivo (só documentos). */
  name: v.optional(v.string()),
  contentType: v.string(),
  size: v.number(),
  /** Miniatura da lista (~200px), só na primeira imagem. Sem ela, a lista usa a imagem. */
  thumbStorageId: v.optional(v.id('_storage')),
});

/** Prévia do primeiro link do post, montada no servidor ao publicar (`lib/linkSafety`). */
export const linkPreviewValidator = v.object({
  url: v.string(),
  domain: v.string(),
  title: v.string(),
  description: v.optional(v.string()),
  siteName: v.optional(v.string()),
});

/**
 * Turma ofertada no Cadastro de Turmas público do CAGR (pipeline nossa-ufsc/turmas-ufsc).
 * `schedule` vem aula a aula, no mesmo formato da grade importada do CAGR.
 */
export const courseOfferingSlotValidator = v.object({
  weekDay: v.number(),
  startTime: v.string(),
  endTime: v.string(),
  center: v.string(),
  room: v.string(),
});

export const courseOfferingInputValidator = v.object({
  subjectCode: v.string(),
  classGroup: v.string(),
  subjectName: v.string(),
  weeklyClassCount: v.number(),
  professors: v.array(v.string()),
  schedule: v.array(courseOfferingSlotValidator),
});
