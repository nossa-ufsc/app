import { Pressable, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import * as Haptics from 'expo-haptics';
import { Text } from '@/ui/text';
import { openExternalUrl } from '@/utils/open-external-url';
import {
  buildSocialUrl,
  formatSocialHandle,
  type SocialLinks,
  type SocialPlatform,
} from '../utils/social-links';

const SOCIAL_CONFIG: {
  key: SocialPlatform;
  label: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  color: string;
}[] = [
  { key: 'instagram', label: 'Instagram', icon: 'instagram', color: '#E1306C' },
  { key: 'twitter', label: 'X', icon: 'twitter', color: '#1DA1F2' },
  { key: 'linkedin', label: 'LinkedIn', icon: 'linkedin', color: '#0A66C2' },
  { key: 'github', label: 'GitHub', icon: 'github', color: '#6E7681' },
  { key: 'lattes', label: 'Lattes', icon: 'school-outline', color: '#059669' },
];

/** Redes preenchidas, já com URL e o @ formatado, na ordem de exibição. */
export const socialEntries = (socialLinks?: SocialLinks | null) => {
  if (!socialLinks) return [];
  return SOCIAL_CONFIG.map((cfg) => {
    const raw = socialLinks[cfg.key];
    if (!raw?.trim()) return null;
    const url = buildSocialUrl(cfg.key, raw);
    if (!url) return null;
    return {
      ...cfg,
      url,
      display: formatSocialHandle(cfg.key, raw),
    };
  }).filter((item): item is NonNullable<typeof item> => item !== null);
};

export const SocialLinksRow = ({ socialLinks }: { socialLinks?: SocialLinks | null }) => {
  const entries = socialEntries(socialLinks);
  if (entries.length === 0) return null;

  return (
    <View className="flex-row flex-wrap gap-2">
      {entries.map((item) => (
        <Pressable
          key={item.key}
          onPress={() => {
            Haptics.selectionAsync();
            openExternalUrl(item.url);
          }}
          className="flex-row items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 active:opacity-75">
          <MaterialCommunityIcons name={item.icon} size={16} color={item.color} />
          <Text variant="footnote" className="font-medium">
            {item.display}
          </Text>
        </Pressable>
      ))}
    </View>
  );
};
