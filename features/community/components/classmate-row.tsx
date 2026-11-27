import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import type { FunctionReturnType } from 'convex/server';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { UserAvatar } from '@/features/profile/components/user-avatar';

export type Classmate = NonNullable<
  FunctionReturnType<typeof api.classrooms.getClassroomSummary>
>['classmatesPreview'][number];

/** Colega da turma: foto, nome e curso; abre o perfil. */
export const ClassmateRow = memo(function ClassmateRow({ mate }: { mate: Classmate }) {
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/profile/[id]', params: { id: mate._id } })}
      className="active:bg-foreground/5 flex-row items-center gap-3 px-4 py-2.5">
      <UserAvatar
        name={mate.displayName}
        avatarUrl={mate.avatarUrl}
        verified={mate.verified}
        size={32}
      />
      <View className="flex-1">
        <Text className="text-[17px] leading-[22px]" numberOfLines={1}>
          {mate.displayName}
        </Text>
        {mate.course ? (
          <Text className="text-[15px] text-muted-foreground" numberOfLines={1}>
            {mate.course}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
});
