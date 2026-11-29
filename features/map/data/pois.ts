// Lanchonetes, restaurantes, bancos e lojas dentro do campus, por unidade (chave de `units.ts`).
// Lista feita à mão: não tem pipeline. Quando um lugar fechar ou trocar de nome, edite aqui.
// Coordenadas: ponto do OSM quando existe; senão, a entrada do prédio no mapa. Lanchonete que fica
// em casinha própria (CTC, CCB) vai dentro dela, não no prédio do centro.
//
// Fontes (levantamento de 28/11/2026):
// - PNCP, contratos de concessão da UFSC (pncp.gov.br/app/contratos/83899526000182/...):
//   2026/265 restaurante do Centro de Eventos (mar/2026–mar/2027); 2025/708 Mini Kalzone;
//   2025/1877 lanchonete do CCB e 2025/1876 do EFI (out/2025–2028); 2026/818 café da BU
//   (ago/2026–2028); 2025/2262 Livros & Livros (dez/2025–dez/2026).
// - noticias.ufsc.br, 24/03/2026: praça de alimentação do Centro de Eventos com restaurante,
//   B'min e Mini Kalzone.
// - Cotidiano UFSC, rankings de coxinha e café (2022–2023): A Lanchonete (CTC), Café CCS,
//   Giga Café (CDS), Assim Assado (CCE), Pepo (CFH). Sem fonte mais nova: confirmar ao revisar.
// - OpenStreetMap: lanchonetes do CED/CFH, B.Min do CCB, cafeteria da BU (verificada em 09/2026)
//   e Santander. Café CCS e os pontos sem nó no OSM ficam na entrada do prédio.
// Fora da lista de propósito: Container do CSE (fechou em 2023), food trucks do CSE (credenciados
// no edital 3/2025, sem notícia de que estejam funcionando) e Subway (só existe fora do campus,
// na Lauro Linhares).
import type { CampusPoi } from '../types';

export const CAMPUS_POIS: Record<string, CampusPoi[]> = {
  florianopolis: [
    {
      id: 'ctc-lanchonete',
      type: 'lanchonete',
      name: 'A Lanchonete',
      building: 'CTC',
      where: 'Prédio próprio ao lado do CTC, perto da FEESC',
      lat: -27.600082,
      lon: -48.518286,
      tags: 'lanche salgado cafe',
    },
    {
      id: 'ccs-cafe',
      type: 'cafe',
      name: 'Café CCS',
      building: 'CCS',
      where: 'Centro de Ciências da Saúde',
      lat: -27.59912,
      lon: -48.51685,
      tags: 'lanchonete lanche salgado',
    },
    {
      id: 'ccb-lanchonete',
      type: 'lanchonete',
      name: 'Lanchonete do CCB',
      building: 'CCB',
      where: 'Prédio próprio ao lado do CCB',
      lat: -27.59844,
      lon: -48.514531,
      tags: 'lanche salgado cafe bmin',
    },
    {
      id: 'cce-assim-assado',
      type: 'lanchonete',
      name: 'Assim Assado',
      building: 'CCE',
      where: 'Centro de Comunicação e Expressão',
      lat: -27.600797,
      lon: -48.521455,
      tags: 'lanche salgado cafe',
    },
    {
      id: 'cfh-pepo',
      type: 'lanchonete',
      name: 'Pepo Lanchonete',
      building: 'CFH',
      where: 'Centro de Filosofia e Ciências Humanas',
      lat: -27.60261,
      lon: -48.523113,
      tags: 'lanche salgado cafe',
    },
    {
      id: 'ced-lanchonete',
      type: 'lanchonete',
      name: 'Lanchonete do CED',
      building: 'CED',
      where: 'Centro de Ciências da Educação',
      lat: -27.602187,
      lon: -48.523016,
      tags: 'lanche salgado cafe',
    },
    {
      id: 'efi-lanchonete',
      type: 'lanchonete',
      name: 'Lanchonete do EFI',
      building: 'EFI',
      where: 'Espaço Físico Integrado',
      lat: -27.60085,
      lon: -48.52321,
      tags: 'lanche salgado cafe',
    },
    {
      id: 'cds-giga-cafe',
      type: 'cafe',
      name: 'Giga Café',
      building: 'CDS',
      where: 'Centro de Desportos',
      lat: -27.60315,
      lon: -48.51947,
      tags: 'lanchonete lanche salgado',
    },
    {
      id: 'bu-cafe',
      type: 'cafe',
      name: 'Cafeteria Expresso Universitário',
      building: 'BU',
      where: 'Biblioteca Universitária',
      lat: -27.599643,
      lon: -48.519645,
      tags: 'lanchonete lanche biblioteca',
    },
    {
      id: 'hu-lanchonete',
      type: 'lanchonete',
      name: 'Lanchonete do HU',
      building: 'HU',
      where: 'Hospital Universitário',
      lat: -27.5973,
      lon: -48.5186,
      tags: 'lanche salgado cafe hospital',
    },
    // Praça de alimentação do Centro de Cultura e Eventos (pontos espaçados ~8 m pra não empilhar)
    {
      id: 'eventos-restaurante',
      type: 'restaurante',
      name: 'Restaurante do Centro de Eventos',
      building: 'Centro de Eventos',
      where: 'Praça de alimentação, térreo. Almoço por quilo',
      lat: -27.60222,
      lon: -48.52012,
      tags: 'almoco quilo comida praca de alimentacao',
    },
    {
      id: 'eventos-bmin',
      type: 'lanchonete',
      name: "B'min",
      building: 'Centro de Eventos',
      where: 'Praça de alimentação, térreo',
      lat: -27.60215,
      lon: -48.52004,
      tags: 'bmin lanche salgado cafe praca de alimentacao',
    },
    {
      id: 'eventos-mini-kalzone',
      type: 'lanchonete',
      name: 'Mini Kalzone',
      building: 'Centro de Eventos',
      where: 'Praça de alimentação, térreo. Lanches e sucos',
      lat: -27.60228,
      lon: -48.52025,
      tags: 'calzone suco lanche praca de alimentacao',
    },
    {
      id: 'eventos-livros',
      type: 'loja',
      name: 'Livros & Livros',
      building: 'Centro de Eventos',
      where: 'Livraria e papelaria, térreo',
      lat: -27.60212,
      lon: -48.52032,
      tags: 'livraria papelaria livro',
    },
    {
      id: 'eventos-santander',
      type: 'banco',
      name: 'Santander',
      building: 'Centro de Eventos',
      where: 'Agência e caixa eletrônico',
      lat: -27.60218,
      lon: -48.52017,
      tags: 'banco caixa eletronico saque',
    },
  ],
};
