import { Link, Stack } from 'expo-router';
import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

export default function NotFoundScreen() {
  const { t } = useTranslation();
  return (
    <>
      <Stack.Screen options={{ title: t('notFound.title') }} />
      <View className={styles.container}>
        <Text className={styles.title}>{t('notFound.message')}</Text>
        <Link href="/" style={{ marginTop: 16, paddingTop: 16 }}>
          <Text className={styles.linkText}>{t('notFound.goHome')}</Text>
        </Link>
      </View>
    </>
  );
}

const styles = {
  container: `items-center flex-1 justify-center p-5`,
  title: `text-xl font-bold`,
  linkText: `text-base text-[#2e78b7]`,
};
