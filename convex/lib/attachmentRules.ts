/**
 * Regras dos anexos de post, compartilhadas entre o servidor e o app. Sem imports de
 * servidor: o app importa este arquivo para validar antes de enviar. Quem decide é o
 * servidor (o app é aberto e qualquer um pode chamar a API direto).
 */

const MB = 1024 * 1024;

export const ATTACHMENT_LIMITS = {
  imagesPerPost: 4,
  /** Documentos só existem nas salas de matéria. */
  filesPerPost: 3,
  /** O app reduz para 1600px em JPEG antes; o resto é margem para PNG/WebP. */
  imageMaxBytes: 5 * MB,
  /**
   * Miniatura da primeira imagem, feita no app (`THUMB_SIDE` px, JPEG). A lista mostra só
   * ela: ~15 KB em vez dos ~300 KB da imagem a cada post que passa no feed.
   */
  thumbMaxBytes: 100 * 1024,
  /**
   * Slides e listas em PDF ficam quase sempre abaixo disso. O que pesa no plano do
   * Convex é a banda (cada colega que abre baixa o arquivo inteiro), não o storage:
   * arquivo maior vai como link do Drive, que ganha prévia e não custa nada.
   */
  fileMaxBytes: 10 * MB,
  /** Soma de tudo que vai num post. */
  postMaxBytes: 20 * MB,
  fileNameMax: 120,
} as const;

/** Lado menor da miniatura: o quadrado de 64pt da lista em tela 3x. */
export const THUMB_SIDE = 192;

/**
 * Miniatura do avatar: feed, comentários e lista da turma mostram a foto com 18–44pt, então
 * 144px basta (~5 KB em vez dos ~40 KB da foto de 512px). Perfil e ajustes usam a foto.
 */
export const AVATAR_THUMB_SIDE = 144;
export const AVATAR_THUMB_MAX_BYTES = 50 * 1024;

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/**
 * Documentos aceitos, por extensão. Só formatos sem macro e que abrem no celular:
 * nada de .doc/.ppt/.xls antigos, .docm, executáveis ou .zip (que não dá para inspecionar).
 */
export const DOCUMENT_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  odt: 'application/vnd.oasis.opendocument.text',
  odp: 'application/vnd.oasis.opendocument.presentation',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
} as const;

export type DocumentExtension = keyof typeof DOCUMENT_TYPES;

export const fileExtension = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

/** Extensão aceita do nome do arquivo, ou `null`. */
export const documentExtension = (name: string): DocumentExtension | null => {
  const ext = fileExtension(name);
  return ext in DOCUMENT_TYPES ? (ext as DocumentExtension) : null;
};

/**
 * Nome seguro para mostrar e salvar: sem caminho, sem caracteres de controle ou
 * reservados, sem truques de direção de texto ("fotoexe.pdf" ao contrário), com tamanho
 * máximo preservando a extensão.
 */
export const sanitizeFileName = (raw: string) => {
  const base = raw.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  let name = base.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩<>:"|?*]/g, '');
  name = name.replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  const ext = fileExtension(name);
  if (name.length > ATTACHMENT_LIMITS.fileNameMax) {
    const keep = ATTACHMENT_LIMITS.fileNameMax - ext.length - 1;
    name = `${name.slice(0, keep).trim()}.${ext}`;
  }
  return name;
};
