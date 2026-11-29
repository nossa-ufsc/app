import { describe, expect, test } from 'bun:test';
import { hasMappableAddress, mapsSearchUrl } from '../features/events/utils/maps-url';

describe('mapsSearchUrl', () => {
  test('appends the campus city and opens apple maps on ios', () => {
    expect(mapsSearchUrl('Atoa na Joa', 'Florianópolis', 'ios')).toBe(
      `https://maps.apple.com/?q=${encodeURIComponent('Atoa na Joa, Florianópolis - SC')}`
    );
  });
  test('uses google maps elsewhere and skips a city already in the text', () => {
    expect(mapsSearchUrl(' Bar X, Florianópolis ', 'Florianópolis', 'android')).toBe(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Bar X, Florianópolis')}`
    );
  });
});

describe('hasMappableAddress', () => {
  test.each([
    'Rua Goiabas, 2131 - Vargem Grande, Florianópolis - SC',
    'Rod. Admar Gonzaga, 3401 - Itacorubi, Florianópolis - SC, 88034-001, Brasil',
    'Av. Rio Branco, 729 - Conca Club',
    'Life Club Floripa - SC-401, 14525 - Vargem Pequena, Florianópolis - SC, 88050-000',
    'República TNT - Servidão Corintians, 405 - Carvoeira',
    'Vargem Grande, Rua Goiabas,2131, Florianópolis,',
  ])('accepts a street address: %s', (location) => {
    expect(hasMappableAddress(location)).toBe(true);
  });

  test.each([
    'Atoa na Joa',
    'Grêmio do HU - Salão Grande',
    'Bar 153',
    'B 12',
    'Sala 211/LEC - Bloco D - Centro de Comunicação e Expressão (CCE)',
    'Auditório do bloco 5 do Centro de Desportos da UFSC',
    'Evento on-line: https://www.youtube.com/watch?v=JhMKsYGynYE',
    'Teatro Álvaro de Carvalho',
  ])('rejects a bare place name: %s', (location) => {
    expect(hasMappableAddress(location)).toBe(false);
  });
});
