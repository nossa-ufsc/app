import { internalMutation, query } from './_generated/server';
import { v } from 'convex/values';
import { menuValidator } from './validators';
import { sameData } from './lib/sameData';
import { httpsUrlOrNull } from './lib/urls';

export const getByRestaurant = query({
  args: { restaurantKey: v.string() },
  handler: async (ctx, args) => {
    const doc = await ctx.db
      .query('menus')
      .withIndex('by_restaurant_key', (q) => q.eq('restaurantKey', args.restaurantKey))
      .unique();

    return doc?.menu ?? null;
  },
});

export const upsertFromPipeline = internalMutation({
  args: {
    restaurantKey: v.string(),
    menu: menuValidator,
  },
  handler: async (ctx, args) => {
    const { cardapio, fonteUrl } = args.menu;
    if (!Array.isArray(cardapio) && !httpsUrlOrNull(cardapio.url_imagem)) {
      throw new Error('url_imagem precisa ser https.');
    }
    const menu = { ...args.menu, fonteUrl: httpsUrlOrNull(fonteUrl) ?? undefined };

    const existing = await ctx.db
      .query('menus')
      .withIndex('by_restaurant_key', (q) => q.eq('restaurantKey', args.restaurantKey))
      .unique();

    const now = Date.now();
    if (existing) {
      if (!sameData(existing.menu, menu, ['atualizadoEm'])) {
        await ctx.db.patch(existing._id, { menu, updatedAt: now });
      }
      return existing._id;
    }

    return await ctx.db.insert('menus', {
      restaurantKey: args.restaurantKey,
      menu,
      updatedAt: now,
    });
  },
});
