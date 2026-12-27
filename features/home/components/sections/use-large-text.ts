import { useWindowDimensions } from 'react-native';

/** Letra do sistema grande demais para colunas lado a lado: os layouts passam a empilhar. */
export const useLargeText = () => useWindowDimensions().fontScale > 1.2;
