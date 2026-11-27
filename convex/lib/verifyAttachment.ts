import { DOCUMENT_TYPES, documentExtension, type DocumentExtension } from './attachmentRules';

/**
 * Confere pelos bytes que o arquivo é mesmo o que diz ser. O `Content-Type` e o nome
 * vêm do cliente, e o app é aberto: sem isso daria para subir um executável chamado
 * "resumo.pdf". Roda na action de publicação, que é quem pode ler o storage.
 */

const encoder = new TextEncoder();

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((byte, i) => bytes[offset + i] === byte);

/** Procura `needle` (ASCII) em `bytes`. */
function includes(bytes: Uint8Array, needle: string) {
  const pattern = encoder.encode(needle);
  const last = bytes.length - pattern.length;
  outer: for (let i = 0; i <= last; i++) {
    for (let j = 0; j < pattern.length; j++) {
      if (bytes[i + j] !== pattern[j]) continue outer;
    }
    return true;
  }
  return false;
}

const ZIP = [0x50, 0x4b, 0x03, 0x04];

/** Pasta principal de cada formato do Office dentro do ZIP. */
const OOXML_PART: Partial<Record<DocumentExtension, string>> = {
  docx: 'word/',
  pptx: 'ppt/',
  xlsx: 'xl/',
};

/**
 * O diretório central do ZIP (a lista de arquivos dentro dele) fica no fim. 1 MB cobre
 * apresentações com milhares de imagens.
 */
const ZIP_DIRECTORY_WINDOW = 1024 * 1024;

export async function isValidImage(blob: Blob, contentType: string) {
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  switch (contentType) {
    case 'image/jpeg':
      return startsWith(head, [0xff, 0xd8, 0xff]);
    case 'image/png':
      return startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/webp':
      return (
        startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)
      );
    default:
      return false;
  }
}

/** `true` se nome, tipo declarado e conteúdo batem. */
export async function isValidDocument(blob: Blob, name: string, contentType: string) {
  const ext = documentExtension(name);
  if (!ext || DOCUMENT_TYPES[ext] !== contentType) return false;

  const head = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
  if (ext === 'pdf') return includes(head, '%PDF-');

  if (!startsWith(head, ZIP)) return false;

  // OpenDocument: o primeiro arquivo do ZIP é `mimetype`, sem compressão, com o tipo.
  if (ext === 'odt' || ext === 'odp' || ext === 'ods') {
    const start = head.slice(0, 300);
    return includes(start, 'mimetype') && includes(start, DOCUMENT_TYPES[ext]);
  }

  // Office: o ZIP lista `[Content_Types].xml` e a pasta do formato (word/, ppt/, xl/).
  const tail = new Uint8Array(
    await blob.slice(Math.max(0, blob.size - ZIP_DIRECTORY_WINDOW)).arrayBuffer()
  );
  // Office com macro (vbaProject.bin) não entra, mesmo renomeado para .docx.
  return (
    includes(tail, '[Content_Types].xml') &&
    includes(tail, OOXML_PART[ext]!) &&
    !includes(tail, 'vbaProject.bin')
  );
}
