import { internalMutation, query } from './_generated/server';
import { v } from 'convex/values';
import { busNetworkValidator, campusValidator } from './validators';
import { sameData } from './lib/sameData';
import { httpsUrlOrNull } from './lib/urls';

/** Rede de ônibus do campus (linhas, horários oficiais, trajetos e pontos), ou null se não houver. */
export const getByCampus = query({
  args: { campus: campusValidator },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query('busNetworks')
      .withIndex('by_campus', (q) => q.eq('campus', args.campus))
      .unique();
    return doc?.network ?? null;
  },
});

/**
 * Versão da rede do campus (muda só quando os dados mudam). O app assina só isto e
 * baixa a rede inteira uma vez por versão, guardando em disco.
 */
export const getVersion = query({
  args: { campus: campusValidator },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query('busNetworks')
      .withIndex('by_campus', (q) => q.eq('campus', args.campus))
      .unique();
    return doc?.updatedAt ?? null;
  },
});

/** Chamado pelo pipeline via POST /ingest/bus-lines. Substitui a rede inteira do campus. */
export const upsertFromPipeline = internalMutation({
  args: { network: busNetworkValidator },
  handler: async (ctx, args) => {
    if (args.network.linhas.length === 0)
      throw new Error('rede sem linhas: recusada para não apagar a anterior');
    const network = {
      ...args.network,
      linhas: args.network.linhas.map((linha) => ({
        ...linha,
        url: httpsUrlOrNull(linha.url) ?? '',
      })),
    };
    const existing = await ctx.db
      .query('busNetworks')
      .withIndex('by_campus', (q) => q.eq('campus', network.campus))
      .unique();
    const now = Date.now();
    if (existing) {
      // A coleta é diária, mas a rede muda pouco: sem mudança, sem nova versão para o app baixar.
      if (!sameData(existing.network, network, ['coletadoEm'])) {
        await ctx.db.patch(existing._id, { network, updatedAt: now });
      }
      return existing._id;
    }
    return await ctx.db.insert('busNetworks', { campus: network.campus, network, updatedAt: now });
  },
});
