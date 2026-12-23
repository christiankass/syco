import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Attachment, Media, Message, Priority } from "@/lib/api";
import type { LocalFile } from "@/lib/files";
import { useI18n } from "@/lib/i18n";
import { colors, font, type } from "@/lib/theme";
import { Attachments } from "./attachments";
import { Icon } from "./icon";
import { Badge } from "./ui";

export function PriorityBadge({ priority }: { priority: Priority }) {
  const { t } = useI18n();
  if (priority === "normal") return null;
  if (priority !== "critical") return <Badge tone={priority === "urgent" ? "bad" : "warn"} icon="warning">{t(`chat.priority.${priority}`)}</Badge>;
  return (
    <View style={styles.critical}>
      <Icon name="warning" size={12} color={colors.white} />
      <Text style={[type.small, { color: colors.white, fontFamily: font.semibold }]}>{t("chat.priority.critical")}</Text>
    </View>
  );
}

const asAttachment = (media: Media, position: number): Attachment => ({ id: media.id, media_id: media.id, section_key: null, caption: null, position, media });

type Props = {
  message: Pick<Message, "body" | "priority"> & { media?: Media[]; files?: LocalFile[]; quote: { sender: { name: string }; body: string } | null };
  mine: boolean;
  /** Nom de l'auteur, dans un groupe. */
  author?: string;
  footer: ReactNode;
};

export function Bubble({ message, mine, author, footer }: Props) {
  const { t } = useI18n();
  const { body, priority, quote, files = [] } = message;
  const items = [...(message.media ?? []).map(asAttachment), ...files.map((file) => file.attachment)];
  return (
    <View style={[styles.message, mine ? styles.right : styles.left]}>
      {author && <Text style={[type.small, styles.author]}>{author}</Text>}
      <View style={[styles.bubble, mine && styles.mine, priority === "urgent" && { borderColor: colors.badEdge }, priority === "critical" && styles.alarm]}>
        <PriorityBadge priority={priority} />
        {quote && (
          <View style={styles.quote}>
            <Text style={[type.small, styles.author]}>{quote.sender.name}</Text>
            <Text style={type.small} numberOfLines={2}>{quote.body || t("chat.file")}</Text>
          </View>
        )}
        {body !== "" && <Text selectable style={[type.body, { color: colors.ink }]}>{body}</Text>}
        {items.length > 0 && <View style={styles.files}><Attachments items={items} files={files} /></View>}
      </View>
      {footer}
    </View>
  );
}

const styles = StyleSheet.create({
  message: { maxWidth: "85%", gap: 4 },
  left: { alignSelf: "flex-start", alignItems: "flex-start" },
  right: { alignSelf: "flex-end", alignItems: "flex-end" },
  author: { fontFamily: font.semibold },
  bubble: { gap: 6, alignItems: "flex-start", backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  mine: { backgroundColor: colors.brandTint, borderColor: "#C2D6F5" },
  alarm: { borderWidth: 2, borderColor: colors.bad },
  critical: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: colors.bad },
  quote: { borderLeftWidth: 2, borderColor: colors.brand, paddingLeft: 10 },
  files: { width: 250, maxWidth: "100%" },
});
