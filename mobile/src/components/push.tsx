import * as Notifications from "expo-notifications";
import { usePathname, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, Text } from "react-native";
import { useChats } from "@/lib/chats";
import { useI18n } from "@/lib/i18n";
import { linkOf, useNotices } from "@/lib/notices";
import { useOrganizationSwitch } from "@/lib/organization";
import { canPush, prepareChannels, pushed, register, showUnless, type Pushed } from "@/lib/push";
import { useReports } from "@/lib/reports";
import { useMe, useSession } from "@/lib/session";
import { type } from "@/lib/theme";
import { Button, Card } from "./ui";

/** Autorisation donnée au téléphone, relue au retour des réglages. */
function usePermission() {
  const [permission, setPermission] = useState<Notifications.NotificationPermissionsStatus | null>(null);
  useEffect(() => {
    if (!canPush) return;
    const read = () => void Notifications.getPermissionsAsync().then(setPermission, () => {});
    read();
    const change = AppState.addEventListener("change", (status) => { if (status === "active") read(); });
    return () => change.remove();
  }, []);
  return [permission, setPermission] as const;
}

/** Relie les alertes du téléphone à l'application. N'affiche rien. */
export function PushLink() {
  const { t } = useI18n();
  const me = useMe();
  const { send, offline } = useSession();
  const { store: reports } = useReports();
  const { store: chats } = useChats();
  const { store, unread } = useNotices();
  const switchTo = useOrganizationSwitch();
  const router = useRouter();
  const path = usePathname();
  const [permission] = usePermission();
  const granted = permission?.granted === true;
  const response = Notifications.useLastNotificationResponse();
  const waiting = useRef<Pushed | null>(null);
  const home = me.active_organization.id;

  useEffect(() => { void prepareChannels(t).catch(() => {}); }, [t]);
  useEffect(() => showUnless((notice) => notice.organization_id === home && path === linkOf(notice)), [path, home]);

  useEffect(() => {
    if (!granted || offline) return;
    const failed = (problem: unknown) => console.warn("Alertes du téléphone non activées", problem); // réessayé au prochain démarrage
    register(send).catch(failed);
    const renewed = Notifications.addPushTokenListener(({ data }) => void register(send, String(data)).catch(failed));
    return () => renewed.remove();
  }, [granted, offline, send]);

  // Tout est lu : rien ne reste dans le volet du téléphone
  useEffect(() => {
    if (unread === 0) void Notifications.dismissAllNotificationsAsync().catch(() => {});
  }, [unread]);

  async function open(notice: Pushed) {
    const href = linkOf(notice);
    await Promise.all([reports.follow(me), chats.follow(me), store.follow(me)]);
    // L'écran a besoin de ce que le téléphone n'a pas encore reçu
    if (notice.type === "message.new") {
      if (!chats.read().chats.some(({ id }) => id === notice.entity_id)) await chats.sync();
    } else if (href) await reports.sync();
    router.navigate(href ?? "/notifications");
    if (href) store.markRead([notice.id]);
  }
  useEffect(() => {
    if (!response) return;
    Notifications.clearLastNotificationResponse();
    const notice = pushed(response.notification);
    if (!notice) return;
    if (notice.organization_id === home) return void open(notice);
    waiting.current = notice; // s'ouvre une fois l'organisation changée
    switchTo(notice.organization_id).catch(() => {
      waiting.current = null;
      router.navigate("/notifications");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par alerte touchée
  }, [response]);
  useEffect(() => {
    const notice = waiting.current;
    waiting.current = null;
    if (notice) void open(notice);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par changement d'organisation
  }, [home]);

  return null;
}

/** Propose d'activer les alertes, ou de les rétablir dans les réglages du téléphone. */
export function PushCard() {
  const { t } = useI18n();
  const { send } = useSession();
  const [permission, setPermission] = usePermission();
  if (!permission || permission.granted) return null;
  const ask = async () => {
    const answer = await Notifications.requestPermissionsAsync();
    setPermission(answer);
    if (answer.granted) await register(send);
  };
  return (
    <Card title={t("push.title")}>
      <Text style={type.body}>{t(permission.canAskAgain ? "push.off" : "push.blocked")}</Text>
      {permission.canAskAgain
        ? <Button variant="primary" label={t("push.enable")} onPress={() => void ask().catch((problem: unknown) => console.warn("Alertes du téléphone non activées", problem))} />
        : <Button label={t("push.settings")} onPress={() => void Linking.openSettings()} />}
    </Card>
  );
}
