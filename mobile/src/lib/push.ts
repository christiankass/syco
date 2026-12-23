import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { Platform } from "react-native";
import type { Notification } from "./api";
import type { Translate } from "./i18n";
import type { Send } from "./upload";
import { deviceId } from "./vault";

/** Ce que l'alerte transporte : de quoi ouvrir le bon écran, jamais le contenu. */
export type Pushed = Pick<Notification, "id" | "type" | "entity_id"> & { organization_id: string };

/** Compilée sans les fichiers de Firebase ou d'Apple, l'application ne prévient que lorsqu'elle est ouverte. */
export const canPush = (Constants.expoConfig?.extra?.push as string[] | undefined)?.includes(Platform.OS) ?? false;

export function pushed({ request }: Notifications.Notification): Pushed | null {
  const data = request.content.data as Partial<Pushed> | null;
  return data?.type && data.organization_id ? (data as Pushed) : null;
}

/** Une alerte sur la conversation déjà ouverte n'apprend rien. */
export function showUnless(isOpen: (notice: Pushed) => boolean) {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const notice = pushed(notification);
      const show = notice === null || !isOpen(notice);
      return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
    },
  });
}

/** Android garde les réglages de chaque canal : la personne peut couper l'un sans l'autre. Les noms suivent sa langue. */
export async function prepareChannels(t: Translate) {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync("default", { name: t("push.channel.default"), importance: AndroidImportance.DEFAULT });
  await Notifications.setNotificationChannelAsync("urgent", { name: t("push.channel.urgent"), importance: AndroidImportance.HIGH, vibrationPattern: [0, 400, 200, 400] });
}

/** Donne au serveur l'adresse de ce téléphone. */
export async function register(send: Send, token?: string) {
  const push_token = token ?? String((await Notifications.getDevicePushTokenAsync()).data);
  await send("PUT", `/me/devices/${await deviceId()}`, { push_token, app_version: Constants.expoConfig?.version });
}

/** À la déconnexion : plus d'alerte pour cette personne sur ce téléphone, même si le serveur n'a pas pu être prévenu. */
export async function silence() {
  await Notifications.dismissAllNotificationsAsync().catch(() => {});
  if (canPush) await Notifications.unregisterForNotificationsAsync().catch(() => {});
}
