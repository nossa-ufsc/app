import type { AuthConfig } from 'convex/server';

const issuer = process.env.AUTH_ISSUER ?? 'https://nossa-ufsc.app';
const jwks = process.env.AUTH_JWKS_DATA_URI;

export default {
  providers: jwks
    ? [
        {
          type: 'customJwt',
          applicationID: 'nossa-ufsc',
          issuer,
          jwks,
          algorithm: 'RS256',
        },
      ]
    : [],
} satisfies AuthConfig;
