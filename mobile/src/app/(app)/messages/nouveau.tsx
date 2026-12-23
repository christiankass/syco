import { useRouter } from "expo-router";
import { PeopleSearch } from "@/components/people";
import { Notice, Screen, useSubmit } from "@/components/ui";
import { useChats } from "@/lib/chats";
import { problemText, useI18n } from "@/lib/i18n";
import { useMe } from "@/lib/session";

export default function NewChatScreen() {
  const { t } = useI18n();
  const me = useMe();
  const { store } = useChats();
  const router = useRouter();
  const { problem, run } = useSubmit();
  return (
    <Screen back title={t("chat.new")}>
      {problem ? <Notice tone="bad">{problemText(problem, t)}</Notice> : null}
      <PeopleSearch exclude={[me.id]} onChoose={(person) => void run(async () => router.replace(`/messages/${await store.create("direct", [person.id])}`))} />
    </Screen>
  );
}
