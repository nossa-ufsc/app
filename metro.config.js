// Learn more https://docs.expo.io/guides/customizing-metro
// O wrapper do PostHog estende o config do Expo com o debug id dos source maps,
// para os stack traces do error tracking apontarem para o código original.
const { getPostHogExpoConfig } = require('posthog-react-native/metro');
const { withUniwindConfig } = require('uniwind/metro');

/** @type {import('expo/metro-config').MetroConfig} */
// eslint-disable-next-line no-undef
const config = getPostHogExpoConfig(__dirname);

module.exports = withUniwindConfig(config, { cssEntryFile: './global.css' });
