import { Stack, usePathname } from "expo-router";
import { CriticalAlert } from "@/components/critical";
import { PushLink } from "@/components/push";
import { Button, Notice, Screen, ScreenAlert } from "@/components/ui";
import { ChatsProvider } from "@/lib/chats";
import { useI18n } from "@/lib/i18n";
import { NoticesProvider } from "@/lib/notices";
import { ReportsProvider } from "@/lib/reports";

export default function AppLayout() {
  const { t } = useI18n();
  const path = usePathname();
  return (
    <ReportsProvider fallback={(retry) => (
      <Screen title="SYCO"><Notice tone="bad">{t("app.stored_failed")}</Notice><Button label={t("app.retry")} onPress={retry} /></Screen>
    )}>
      <NoticesProvider>
        <ChatsProvider>
          <PushLink />
          <ScreenAlert value={path === "/notifications" ? null : <CriticalAlert />}><Stack screenOptions={{ headerShown: false }} /></ScreenAlert>
        </ChatsProvider>
      </NoticesProvider>
    </ReportsProvider>
  );
}
