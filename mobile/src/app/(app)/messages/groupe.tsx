import { useRouter } from "expo-router";
import { useState } from "react";
import { Icon } from "@/components/icon";
import { describe, PeopleSearch } from "@/components/people";
import { Button, Field, Fields, List, Notice, Row, Screen, useSubmit } from "@/components/ui";
import { ApiProblem, type Person } from "@/lib/api";
import { useChats } from "@/lib/chats";
import { useI18n } from "@/lib/i18n";
import { useMe } from "@/lib/session";
import { colors } from "@/lib/theme";

export default function NewGroupScreen() {
  const { t } = useI18n();
  const me = useMe();
  const { store } = useChats();
  const router = useRouter();
  const { pending, problem, run } = useSubmit();
  const [name, setName] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const missing = problem instanceof ApiProblem ? problem.errors.member_ids?.[0] : undefined;
  return (
    <Screen back title={t("chat.new_group")} footer={<Button variant="primary" label={t("chat.new_group")} pending={pending} onPress={() => void run(async () => router.replace(`/messages/${await store.create("group", people.map(({ id }) => id), name.trim())}`))} />}>
      <Fields problem={problem}>
        {missing ? <Notice tone="bad">{missing}</Notice> : null}
        <Field name="name" label={t("chat.name")} value={name} onChangeText={setName} maxLength={150} />
      </Fields>
      {people.length > 0 && (
        <List title={t("chat.selected")}>
          {people.map((person) => <Row key={person.id} title={person.name} subtitle={describe(person)} aside={<Icon name="cross" color={colors.bad} />} onPress={() => setPeople(people.filter((other) => other !== person))} />)}
        </List>
      )}
      <PeopleSearch exclude={[me.id, ...people.map(({ id }) => id)]} onChoose={(person) => setPeople([...people, person])} />
    </Screen>
  );
}
