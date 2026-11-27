import { useState } from 'react';
import { View, Pressable, Alert, ScrollView, TextInput, Platform } from 'react-native';
import { Image } from '@/ui/image';
import { Stack } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useMutation as useConvexMutation } from 'convex/react';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';
import { ConvexError } from 'convex/values';
import { Text } from '@/ui/text';
import { Container } from '@/ui/container';
import { DatePicker } from '@/ui/date-picker';
import { HeaderTextButton, plainHeaderItem } from '@/ui/header-text-button';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { api } from '@/convex/_generated/api';
import { isConvexConfigured } from '@/utils/convex';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { Event } from '@/types';
import { EventCard } from '../components/event-card';
import { uploadEventImage } from '../utils/upload-image';
import { normalizeUrl } from '../utils/format-date-time';
import { useConfirmDiscard } from '@/utils/use-confirm-discard';
import { communityErrorMessage } from '@/features/community/utils/community';

const HOUR_MS = 60 * 60 * 1000;

const nextFullHour = () => {
  const date = new Date();
  date.setMinutes(0, 0, 0);
  return new Date(date.getTime() + HOUR_MS);
};

export const NewEvent = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { user, homeCampus, campus: viewingCampus, isGuest } = useEnvironmentStore();
  // Evento só se divulga no campus de vínculo, mesmo vendo outro (o servidor confere).
  const campus = homeCampus ?? viewingCampus;
  const createUserEvent = useConvexMutation(api.events.createUserEvent);
  const posthog = usePostHog();

  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [ticketLink, setTicketLink] = useState('');
  const [startDate, setStartDate] = useState(nextFullHour);
  const [endDate, setEndDate] = useState(() => new Date(nextFullHour().getTime() + 2 * HOUR_MS));
  const [image, setImage] = useState<{ uri: string } | null>(null);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);

  const canPreview = !!name && !!location && !!image;
  const { cancel, leave } = useConfirmDiscard(
    !!name.trim() || !!location.trim() || !!ticketLink.trim() || !!image
  );

  const handleImagePick = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      aspect: [16, 9],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]) {
      setImage({
        uri: result.assets[0].uri,
      });
    }
  };

  const handlePreview = () => {
    if (!canPreview) {
      Alert.alert(t('common.error'), t('events.fillRequiredFields'));
      return;
    }

    if (endDate < startDate) {
      Alert.alert(t('common.error'), t('events.endDateAfterStart'));
      return;
    }

    if (endDate.getTime() <= Date.now()) {
      Alert.alert(t('common.error'), t('events.endDateInPast'));
      return;
    }

    if (ticketLink.trim() && !normalizeUrl(ticketLink)) {
      Alert.alert(t('common.error'), t('events.invalidUrl'));
      return;
    }

    setIsPreviewMode(true);
  };

  const buildEvent = (imageUrl: string): Omit<Event, 'id' | 'created_at'> => ({
    name: name.trim(),
    location: location.trim(),
    start_date: startDate.toISOString(),
    end_date: endDate.toISOString(),
    image_url: imageUrl,
    campus: campus!,
    created_by: {
      name: user!.name,
      enrollmentNumber: user!.enrollmentNumber,
    },
    ticket_url: normalizeUrl(ticketLink),
  });

  const handleSubmit = async () => {
    if (!isConvexConfigured) {
      Alert.alert(t('events.devPublishBlocked'));
      return;
    }

    // O tempo pode ter passado na prévia: confere de novo antes de subir a imagem.
    if (endDate.getTime() <= Date.now()) {
      Alert.alert(t('common.error'), t('events.endDateInPast'));
      return;
    }

    try {
      setIsPublishing(true);
      const imageStorageId = await uploadEventImage(image!.uri);
      // Entra como `pending`; só aparece no app depois de aprovado.
      await createUserEvent({
        name: name.trim(),
        location: location.trim(),
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        imageStorageId,
        ticketUrl: normalizeUrl(ticketLink),
      });
      posthog.capture('event_created');

      Alert.alert(
        t('events.submittedTitle'),
        t('events.submittedMessage'),
        [{ text: 'OK', onPress: () => leave() }],
        { cancelable: false, onDismiss: () => leave() }
      );
    } catch (error) {
      console.error('Error publishing event:', error);
      Alert.alert(
        t('common.error'),
        error instanceof ConvexError
          ? communityErrorMessage(t, error)
          : t('events.createEventFailed')
      );
    } finally {
      setIsPublishing(false);
    }
  };

  const inputStyle = { backgroundColor: colors.card, color: colors.foreground };

  const backButton = (
    <HeaderTextButton
      label={t('events.back')}
      onPress={() => setIsPreviewMode(false)}
      disabled={isPublishing}
    />
  );
  const submitButton = (
    <HeaderTextButton
      label={t('events.submit')}
      onPress={handleSubmit}
      disabled={isGuest}
      isLoading={isPublishing}
    />
  );
  const cancelButton = <HeaderTextButton label={t('common.cancel')} onPress={cancel} destructive />;
  const previewButton = (
    <HeaderTextButton label={t('events.preview')} onPress={handlePreview} disabled={!canPreview} />
  );

  if (isPreviewMode) {
    const previewData: Event = {
      id: 'preview',
      created_at: new Date().toISOString(),
      ...buildEvent(image!.uri),
    };

    return (
      <>
        <Stack.Screen
          options={{
            title: t('events.previewTitle'),
            headerLeft: () => backButton,
            headerRight: () => submitButton,
            unstable_headerLeftItems: () => plainHeaderItem(backButton),
            unstable_headerRightItems: () => plainHeaderItem(submitButton),
          }}
        />
        <Container scrollable className="px-4" contentClassName="pb-10">
          <Text variant="subhead" color="tertiary" className="mt-2 mb-4">
            {t('events.previewDisclaimer')}
          </Text>
          <EventCard event={previewData} />
          <Text
            variant="subhead"
            color="primary"
            className="mt-2 rounded-lg bg-destructive/20 px-4 py-2">
            {user!.cagrLinked === false
              ? t('events.publishDisclaimerNoEnrollment', { name: user!.name })
              : t('events.publishDisclaimer', {
                  name: user!.name,
                  enrollment: user!.enrollmentNumber,
                })}
          </Text>
        </Container>
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: t('events.newEvent'),
          headerLeft: () => cancelButton,
          headerRight: () => previewButton,
          unstable_headerLeftItems: () => plainHeaderItem(cancelButton),
          unstable_headerRightItems: () => plainHeaderItem(previewButton),
        }}
      />
      <Container>
        <ScrollView
          className="flex-1 px-4"
          contentContainerClassName="py-4 pb-10"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}>
          <View className="mb-4">
            <TextInput
              placeholder={t('events.namePlaceholder')}
              value={name}
              onChangeText={setName}
              className="rounded-xl px-4 py-3 text-[17px]"
              style={inputStyle}
              placeholderTextColor={colors.grey3}
              returnKeyType="next"
            />
          </View>

          <View className="mb-4">
            <TextInput
              placeholder={t('events.locationPlaceholder')}
              value={location}
              onChangeText={setLocation}
              className="rounded-xl px-4 py-3 text-[17px]"
              style={inputStyle}
              placeholderTextColor={colors.grey3}
              returnKeyType="next"
            />
          </View>

          <View className="mb-4">
            <View
              style={{ backgroundColor: colors.card }}
              className="flex-row items-center justify-between rounded-xl px-4 py-3">
              <Text className="text-[17px] text-foreground">{t('events.start')}</Text>
              <DatePicker
                locale={getDateLocale()}
                mode="datetime"
                onChange={(_, date) => {
                  if (!date) return;
                  setStartDate(date);
                  if (endDate <= date) setEndDate(new Date(date.getTime() + 2 * HOUR_MS));
                }}
                value={startDate}
                minimumDate={new Date()}
                minuteInterval={5}
              />
            </View>
          </View>

          <View className="mb-4">
            <View
              style={{ backgroundColor: colors.card }}
              className="flex-row items-center justify-between rounded-xl px-4 py-3">
              <Text className="text-[17px] text-foreground">{t('events.end')}</Text>
              <DatePicker
                locale={getDateLocale()}
                mode="datetime"
                onChange={(_, date) => date && setEndDate(date)}
                value={endDate}
                minimumDate={startDate}
                minuteInterval={5}
              />
            </View>
          </View>

          <View className="mb-1">
            <TextInput
              placeholder={t('events.ticketLinkPlaceholder')}
              value={ticketLink}
              onChangeText={setTicketLink}
              className="rounded-xl px-4 py-3 text-[17px]"
              style={inputStyle}
              placeholderTextColor={colors.grey3}
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
            />
          </View>
          <Text variant="footnote" color="tertiary" className="mb-4 ml-1">
            {t('events.ticketLinkHint')}
          </Text>

          <Pressable
            onPress={handleImagePick}
            className="mb-4 overflow-hidden rounded-xl"
            style={{ backgroundColor: colors.card }}>
            {image ? (
              <View>
                <Image
                  source={{ uri: image.uri }}
                  className="aspect-video w-full"
                  cachePolicy="none"
                />
                <View className="absolute right-0 bottom-0 left-0 bg-black/50 px-4 py-2">
                  <Text className="text-center text-[15px] text-white">
                    {t('events.tapToChangeImage')}
                  </Text>
                </View>
              </View>
            ) : (
              <View className="h-48 items-center justify-center px-4 py-3">
                <Ionicons name="image-outline" size={48} color={colors.grey3} />
                <Text className="mt-2 text-[15px] text-foreground">
                  {t('events.tapToSelectImage')}
                </Text>
              </View>
            )}
          </Pressable>
          {Platform.OS === 'ios' && <View className="h-4" />}
        </ScrollView>
      </Container>
    </>
  );
};
