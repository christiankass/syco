import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import type { Attachment, Media } from "@/lib/api";
import { fileUrl } from "@/lib/api";
import { openFile, uriOf, type LocalFile } from "@/lib/files";
import { formatSize } from "@/lib/format";
import { useI18n, type Translate } from "@/lib/i18n";
import { useReports } from "@/lib/reports";
import { useSession } from "@/lib/session";
import { colors, type } from "@/lib/theme";
import { Icon } from "./icon";
import { Notice, styles as ui } from "./ui";

type Variant = "original" | "thumbnail";

/** Demande au serveur l'adresse d'un fichier, valable 5 minutes. */
function useLink() {
  const { send } = useSession();
  return async (media: Media, variant: Variant) => fileUrl((await send<{ url: string }>("GET", `/media/${media.id}/content?variant=${variant}`)).url);
}

function Preview({ media, local }: { media: Media; local?: string }) {
  const link = useLink();
  const { offline } = useSession();
  const [uri, setUri] = useState(local);
  const wanted = !local && !offline && media.has_thumbnail;
  useEffect(() => {
    if (!wanted) return;
    let shown = true;
    link(media, "thumbnail").then((found) => { if (shown) setUri(found); }, () => {}); // l'icône suffit
    return () => { shown = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une vignette ne change jamais
  }, [wanted, media.id]);
  return (
    <View style={styles.preview}>
      {uri && media.kind === "image" ? <Image source={{ uri }} style={styles.image} accessibilityIgnoresInvertColors /> : <Icon name={media.kind === "document" ? "report" : media.kind} color={colors.brandDark} />}
    </View>
  );
}

function stateOf(files: LocalFile[], { media }: Attachment, wifiOnly: boolean, size: string, t: Translate): string {
  const file = files.find((item) => item.attachment.media_id === media.id);
  if (file?.problem) return t("attachment.refused", { text: file.problem });
  if (media.upload_status === "ready") return size;
  if (media.upload_status === "rejected") return t("attachment.rejected");
  if (!file) return t("attachment.elsewhere");
  if (media.upload_status === "verifying") return t("attachment.verifying");
  if (media.received_bytes > 0) return t("attachment.sending", { percent: Math.floor((media.received_bytes / media.byte_size) * 100) });
  return t(wifiOnly ? "attachment.wifi" : "attachment.waiting", { size });
}

/** Pièces jointes d'un rapport ou d'un message, dont celles encore sur ce téléphone (`files`). Toucher un fichier l'ouvre avec une application du téléphone. */
export function Attachments({ items, files = [], footer }: { items: Attachment[]; files?: LocalFile[]; footer?: (item: Attachment) => React.ReactNode }) {
  const { t, locale } = useI18n();
  const { wifiOnly } = useReports();
  const link = useLink();
  const [failed, setFailed] = useState(false);
  const localOf = (item: Attachment) => files.find((file) => file.attachment.id === item.id);

  async function open(item: Attachment) {
    setFailed(false);
    try {
      const local = localOf(item);
      await openFile(item.media, local ? { local } : { url: await link(item.media, "original") });
    } catch {
      setFailed(true);
    }
  }

  return (
    <View style={styles.list}>
      {failed && <Notice tone="bad">{t("attachment.open_failed")}</Notice>}
      {items.map((item) => {
        const local = localOf(item);
        const { media } = item;
        const name = item.caption || media.original_name;
        const bad = Boolean(local?.problem) || media.upload_status === "rejected";
        return (
          <View key={item.id} style={styles.item}>
            <Pressable accessibilityRole="button" accessibilityLabel={t("attachment.open", { name })} disabled={!local && media.upload_status !== "ready"} onPress={() => void open(item)}
              style={({ pressed }) => [styles.line, pressed && ui.dim]}>
              <Preview media={media} local={local && uriOf(local)} />
              <View style={ui.fill}>
                <Text numberOfLines={2} style={type.strong}>{footer ? media.original_name : name}</Text>
                <Text style={[type.small, bad && { color: colors.bad }]}>{stateOf(files, item, wifiOnly, formatSize(media.byte_size, locale), t)}</Text>
              </View>
            </Pressable>
            {footer?.(item)}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 24 },
  item: { gap: 8 },
  line: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56 },
  preview: { width: 56, height: 56, borderRadius: 8, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.brandTint },
  image: { width: 56, height: 56 },
});
