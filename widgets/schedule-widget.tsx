import type { Widget } from 'expo-widgets';
import type { ScheduleWidgetProps } from './types';

// Plataformas sem widget (web): o Metro usa .ios.tsx / .android.tsx no celular.
const ScheduleWidget = {
  reload() {},
  updateSnapshot() {},
  updateTimeline() {},
} as unknown as Widget<ScheduleWidgetProps>;

export default ScheduleWidget;
