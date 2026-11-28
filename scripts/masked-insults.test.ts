/** Xingamento disfarçado (`convex/lib/maskedInsults.ts`): `bun test scripts/masked-insults.test.ts`. */
import { describe, expect, test } from 'bun:test';

import { hasMaskedInsult } from '../convex/lib/maskedInsults';

describe('barra', () => {
  test.each([
    'filho ** **** ou pa* ** teu **',
    'filho ** ****',
    'pa* ** teu **',
    'filho da p***',
    'filha da pvta',
    'filho da putaaaa',
    'vai tomar no c*',
    'vai tomar no cu',
    'toma no c*',
    'vai se f*der',
    'vai te fuder professor',
    'vtnc',
    'v t n c',
    'v.s.f',
    'pnc',
    'seu arromb*do',
    'seu arrombado',
    'sua vagabunda',
    'c0rn0',
    'que prof v14d0',
    'r3t4rd4d0',
    'filhodaputa',
    'f i l h o d a p u t a',
    'chupa meu p*u',
    'Fílho dá Pútá',
  ])('%s', (text) => expect(hasMaskedInsult(text)).toBe(true));
});

describe('deixa passar', () => {
  test.each([
    'Alguém tem a lista 3 de Cálculo?',
    'A prova de **Física** foi ** muito ** difícil',
    'porra, que prova difícil',
    'o RU hoje tava ruim demais',
    'vendo livro de cálculo, R$ 50',
    'função densidade de probabilidade (fdp) da normal',
    'filho do professor tá na turma',
    'vai ter aula amanhã?',
    'toma nota: prova dia 12',
    'P1 marcada pra 12/12, sala CTC-107',
    'a_b * c = d',
    'quem tem o pdf do livro?',
    'o meu cachorro é um corno, brincadeira',
    'vi um veado no campus de Curitibanos',
    'e a o i u',
    'Turma 2024, nota 10/10',
    'seu trabalho ficou ótimo',
    'tu viu o macaco-prego no bosque?',
  ])('%s', (text) => expect(hasMaskedInsult(text)).toBe(false));
});
