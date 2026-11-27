import { View } from 'react-native';
import { Image } from '@/ui/image';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';

// Tons claros com iniciais escuras: distinguem pessoas sem competir com o conteúdo.
const AVATAR_PALETTE = ['#C9DBF3', '#D3EDE3', '#F3E3C9', '#E9D7EE', '#F2D6D6', '#D6E4E8'];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'UF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getColorForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: number;
  verified?: boolean;
  className?: string;
}

export const UserAvatar = ({
  name,
  avatarUrl,
  size = 44,
  verified = false,
  className,
}: UserAvatarProps) => {
  const bgColor = getColorForName(name || 'UFSC');
  const fontSize = Math.max(8, Math.round(size * 0.4));
  const badgeSize = Math.max(16, Math.round(size * 0.3));

  return (
    <View className={cn('relative', className)} style={{ width: size, height: size }}>
      {avatarUrl ? (
        <Image
          source={{ uri: avatarUrl }}
          recyclingKey={avatarUrl}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          className="bg-muted"
        />
      ) : (
        <View
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: bgColor,
          }}
          className="items-center justify-center">
          <Text
            allowFontScaling={false}
            style={{
              fontSize,
              lineHeight: Math.round(fontSize * 1.2),
              color: '#1F2937',
              fontWeight: '600',
              textAlign: 'center',
              includeFontPadding: false,
            }}>
            {getInitials(name)}
          </Text>
        </View>
      )}

      {verified && (
        <View
          style={{
            width: badgeSize,
            height: badgeSize,
            borderRadius: badgeSize / 2,
          }}
          className="absolute -bottom-0.5 -right-0.5 items-center justify-center border-2 border-card bg-primary">
          <Ionicons name="checkmark" size={Math.round(badgeSize * 0.62)} color="#FFFFFF" />
        </View>
      )}
    </View>
  );
};
