/**
 * Compara dados de pipeline ignorando campos que mudam a cada coleta (`coletadoEm`,
 * `atualizadoEm`...) e a ordem das chaves. Sem mudança real, não se grava: toda escrita
 * re-executa a query de todo mundo que está com aquela tela aberta.
 */
export function sameData(a: unknown, b: unknown, ignore: readonly string[] = []) {
  return canonical(a, ignore) === canonical(b, ignore);
}

function canonical(value: unknown, ignore: readonly string[]): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item, ignore)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([key, inner]) => inner !== undefined && !ignore.includes(key))
      .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
    return `{${entries.map(([key, inner]) => `${JSON.stringify(key)}:${canonical(inner, ignore)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}
