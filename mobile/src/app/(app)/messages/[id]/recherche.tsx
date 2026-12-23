import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { Bubble } from "@/components/message";
import { Field, Notice, Screen } from "@/components/ui";
import type { Message } from "@/lib/api";
import { formatMoment } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { useMe, useSession } from "@/lib/session";
import { type } from "@/lib/theme";

export default function MessageSearchScreen() {
  const { t, locale } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const { send } = useSession();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ messages?: Message[]; problem?: unknown }>({});
  useEffect(() => {
    const query = text.trim();
    if (query.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      send<{ data: Message[] }>("GET", `/conversations/${id}/messages?limit=50&q=${encodeURIComponent(query)}`)
        .then(({ data }) => { if (current) setFound({ messages: data.reverse() }); }, (problem: unknown) => { if (current) setFound({ problem }); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [text, id, send]);
  return (
    <Screen back title={t("chat.search")}>
      <Field name="search" label={t("app.search")} hint={t("chat.search.hint")} value={text} onChangeText={setText} autoFocus autoCorrect={false} />
      {found.problem ? <Notice tone="bad">{problemText(found.problem, t)}</Notice> : null}
      {found.messages?.length === 0 && <Text style={type.body}>{t("chat.search.none")}</Text>}
      {found.messages?.map((message) => (
        <Bubble key={message.id} message={{ ...message, quote: message.reply_to }} mine={message.sender.id === me.id} author={message.sender.name}
          footer={<Text style={type.small}>{formatMoment(message.created_at, me.active_organization.timezone, locale, t)}</Text>} />
      ))}
    </Screen>
  );
}
