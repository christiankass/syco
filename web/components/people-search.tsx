"use client";

import { useEffect, useId, useState } from "react";
import useSWR from "swr";
import { api, call, type Person } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Loading } from "./ui";

/** Personnes joignables par la messagerie : collègues, et partenaires liés par un accord. */
export function PeopleSearch({ exclude, onChoose }: { exclude: string[]; onChoose: (person: Person) => void }) {
  const { t } = useI18n();
  const id = useId();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, error } = useSWR(query.length < 2 ? null : ["directory", query], () => call(api.GET("/directory", { params: { query: { q: query, limit: 20 } } })));
  const people = data?.data.filter((person) => !exclude.includes(person.id));
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-semibold text-ink">{t("chat.person")}</label>
      <input id={id} type="search" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} aria-describedby={`${id}-note`}
        onKeyDown={(event) => event.key === "Enter" && event.preventDefault()} className="h-11 w-full rounded-lg border border-edge bg-white px-3 text-[15px]" />
      <p id={`${id}-note`} role="status" className="text-[13px] text-muted">{people?.length === 0 ? t("person.none") : t("person.search")}</p>
      {Boolean(error) && <Loading error={error} />}
      <ul className="max-h-64 overflow-y-auto">
        {people?.map((person) => (
          <li key={person.id}>
            <button type="button" onClick={() => { onChoose(person); setText(""); setQuery(""); }} className="flex min-h-11 w-full flex-col rounded-lg px-3 py-2 text-left hover:bg-canvas">
              <span className="font-semibold text-ink">{person.name}</span>
              <span className="text-[13px] text-muted">{[person.job_title, person.organization.name].filter(Boolean).join(" · ")}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
