import { MapHome } from '@/features/map/screens/map-home';

// O mapa como tela empilhada: aberto da matéria, o voltar leva de volta a ela.
export default function CampusMapRoute() {
  return <MapHome hasHeader />;
}

export { ErrorBoundary } from '@/ui/error-boundary';
