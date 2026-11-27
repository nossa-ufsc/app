#!/usr/bin/env node
/**
 * Gera um par de chaves RS256 para o Custom JWT Auth do Convex (`convex/auth.config.ts`)
 * e imprime os comandos `npx convex env set` prontos para rodar.
 *
 * Uso: node scripts/generate-convex-auth-keys.mjs
 */
import { exportJWK, exportPKCS8, generateKeyPair } from 'jose';

const kid = 'nossa-ufsc-key-1';
const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });

const pkcs8 = await exportPKCS8(privateKey);
const publicJwk = await exportJWK(publicKey);

const jwks = {
  keys: [
    {
      ...publicJwk,
      kid,
      use: 'sig',
      alg: 'RS256',
    },
  ],
};

const jwksBase64 = Buffer.from(JSON.stringify(jwks)).toString('base64');
const jwksDataUri = `data:application/json;base64,${jwksBase64}`;
const escapedPrivateKey = pkcs8.trim().replace(/\n/g, '\\n');

console.log('# Execute os comandos abaixo para configurar o Convex Auth (dev ou --prod):\n');
console.log(`npx convex env set AUTH_ISSUER "https://nossa-ufsc.app"`);
console.log(`npx convex env set AUTH_KEY_ID "${kid}"`);
console.log(`npx convex env set AUTH_JWKS_DATA_URI "${jwksDataUri}"`);
console.log(`npx convex env set AUTH_PRIVATE_KEY_PKCS8 "${escapedPrivateKey}"`);
