"use client";

import { useEffect, useId, useState, type KeyboardEvent } from "react";
import useSWR from "swr";
import { api, call, type Ref } from "@/lib/api";
import { fullName } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { FieldFrame } from "./form";
import { Button } from "./ui";

/** Choix d'une personne active de l'organisation, par recherche. */
export function PersonField({ name, label, initial }: { name: string; label: string; initial?: Ref | null }) {
  const { t } = useI18n();
  const id = useId();
  const [person, setPerson] = useState(initial ?? null);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);

  const { data } = useSWR(query.length < 2 ? null : ["people", query], () =>
    call(api.GET("/users", { params: { query: { q: query, is_active: true, limit: 8 } } })));
  const open = data !== undefined && text.trim().length >= 2;
  const people = open ? data.data.map((user) => ({ id: user.id, name: fullName(user), note: user.job_title })) : [];

  function choose(ref: Ref) {
    setPerson(ref);
    setText("");
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setIndex((current) => (current + step + people.length) % Math.max(people.length, 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (people[index]) choose(people[index]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setText("");
    }
  }

  return (
    <FieldFrame id={id} name={name} label={label} optional hint={person ? undefined : t("person.search")}>
      {({ name: field, ...props }) => (
        <div className="relative">
          <input type="hidden" name={field} value={person?.id ?? ""} />
          {person ? (
            <div className="flex items-center justify-between gap-2">
              <span id={props.id} className="text-[15px] text-ink">{person.name}</span>
              <Button onClick={() => setPerson(null)}>{t("person.clear")}</Button>
            </div>
          ) : (
            <input {...props} type="text" role="combobox" autoComplete="off" value={text}
              onChange={(event) => { setText(event.target.value); setIndex(0); }} onKeyDown={onKeyDown}
              aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list"
              aria-activedescendant={open && people[index] ? `${id}-${index}` : undefined}
              className="h-11 w-full rounded-lg border border-edge bg-white px-3 text-[15px] aria-invalid:border-bad" />
          )}
          {open && !person && (
            <ul id={`${id}-list`} role="listbox" aria-label={label} className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-edge bg-white py-1 shadow-lg">
              {people.length === 0 && <li className="px-3 py-2.5 text-muted">{t("person.none")}</li>}
              {people.map((option, position) => (
                <li key={option.id} id={`${id}-${position}`} role="option" aria-selected={position === index}
                  onMouseDown={(event) => { event.preventDefault(); choose({ id: option.id, name: option.name }); }}
                  className="cursor-pointer px-3 py-2.5 hover:bg-canvas aria-selected:bg-brand-tint">
                  <span className="font-semibold text-ink">{option.name}</span>
                  {option.note && <span className="text-muted"> · {option.note}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </FieldFrame>
  );
}
