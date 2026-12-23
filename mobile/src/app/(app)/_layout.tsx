import { Stack } from "expo-router";
import { Button, Notice, Screen } from "@/components/ui";
import { ChatsProvider } from "@/lib/chats";
import { useI18n } from "@/lib/i18n";
import { ReportsProvider } from "@/lib/reports";

export default function AppLayout() {
  const { t } = useI18n();
  return (
    <ReportsProvider fallback={(retry) => (
      <Screen title="SYCO"><Notice tone="bad">{t("app.stored_failed")}</Notice><Button label={t("app.retry")} onPress={retry} /></Screen>
    )}>
      <ChatsProvider><Stack screenOptions={{ headerShown: false }} /></ChatsProvider>
    </ReportsProvider>
  );
}
