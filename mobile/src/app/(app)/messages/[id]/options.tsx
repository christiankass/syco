import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Attachments } from "@/components/attachments";
import { Capture } from "@/components/capture";
import { Icon } from "@/components/icon";
import { Button, Card, List, Notice, Row, Screen } from "@/components/ui";
import type { Priority } from "@/lib/api";
import { draftOf, MAX_MESSAGE_FILES } from "@/lib/chat-store";
import { useChats } from "@/lib/chats";
import { useI18n } from "@/lib/i18n";
import { useMe } from "@/lib/session";
import { colors } from "@/lib/theme";

/** Fichiers et importance du message en cours d'écriture. */
export default function MessageOptionsScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { store, outgoing } = useChats();
  const urgent = useMe().permissions.includes("messages.send_urgent");
  const router = useRouter();
  const [recording, setRecording] = useState(false);
  const draft = draftOf(outgoing, id);
  const files = draft?.files ?? [];
  const room = MAX_MESSAGE_FILES - files.length;
  const priorities: Priority[] = urgent ? ["normal", "important", "urgent", "critical"] : ["normal", "important"];
  return (
    <Screen back={!recording} title={t("chat.options")} footer={recording ? undefined : <Button variant="primary" label={t("chat.options.done")} onPress={() => router.back()} />}>
      {room > 0 || recording ? <Capture room={room} onAdd={(added) => store.edit(id, (current) => ({ files: [...current.files, ...added] }))} onRecording={setRecording} /> : <Notice tone="info">{t("attachment.full", { count: MAX_MESSAGE_FILES })}</Notice>}
      {files.length > 0 && (
        <Card title={t("chat.files")}>
          <Attachments items={files.map((file) => file.attachment)} files={files} footer={(item) => (
            <Button variant="danger" label={t("attachment.remove")} accessibilityLabel={t("attachment.remove_of", { name: item.media.original_name })}
              onPress={() => store.edit(id, (current) => ({ files: current.files.filter((file) => file.attachment.id !== item.id) }))} />
          )} />
        </Card>
      )}
      <List title={t("chat.priority")}>
        {priorities.map((priority) => {
          const selected = (draft?.priority ?? "normal") === priority;
          return <Row key={priority} title={t(`chat.priority.${priority}`)} selected={selected} aside={selected && <Icon name="check" color={colors.brand} />} onPress={() => store.edit(id, () => ({ priority }))} />;
        })}
      </List>
    </Screen>
  );
}
