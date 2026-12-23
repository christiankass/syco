import { useEffect, useState } from "react";
import { Text } from "react-native";
import type { Person } from "@/lib/api";
import { problemText, useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { type } from "@/lib/theme";
import { Field, List, Notice, Row } from "./ui";

export const describe = (person: Person) => [person.job_title, person.organization.name].filter(Boolean).join(" · ");

/** Cherche une personne joignable : un collègue, ou un partenaire lié par un accord. */
export function PeopleSearch({ exclude, onChoose }: { exclude: string[]; onChoose: (person: Person) => void }) {
  const { t } = useI18n();
  const { send } = useSession();
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ people?: Person[]; problem?: unknown }>({});
  useEffect(() => {
    const query = text.trim();
    if (query.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      send<{ data: Person[] }>("GET", `/directory?limit=20&q=${encodeURIComponent(query)}`)
        .then(({ data }) => { if (current) setFound({ people: data }); }, (problem: unknown) => { if (current) setFound({ problem }); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [text, send]);
  const people = text.trim().length < 2 ? undefined : found.people?.filter(({ id }) => !exclude.includes(id));
  return (
    <>
      <Field name="search" label={t("chat.person")} hint={t("chat.person.hint")} value={text} onChangeText={setText} autoCorrect={false} />
      {found.problem ? <Notice tone="bad">{problemText(found.problem, t)}</Notice> : null}
      {people?.length === 0 && <Text style={type.body}>{t("chat.person.none")}</Text>}
      {people && people.length > 0 && <List>{people.map((person) => <Row key={person.id} title={person.name} subtitle={describe(person)} onPress={() => { setText(""); onChoose(person); }} />)}</List>}
    </>
  );
}
