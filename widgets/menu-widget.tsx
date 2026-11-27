import type { Widget } from 'expo-widgets';
import type { MenuWidgetProps } from './types';

// Plataformas sem widget (web): o Metro usa .ios.tsx / .android.tsx no celular.
const MenuWidget = {
  reload() {},
  updateSnapshot() {},
  updateTimeline() {},
} as unknown as Widget<MenuWidgetProps>;

export default MenuWidget;
