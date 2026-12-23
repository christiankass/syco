"use client";

import { useState } from "react";
import type { Department, Schemas, Team } from "@/lib/api";
import { weekdays } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { Field, Select, useFieldError, type Values } from "./form";

type Assignment = Schemas["Assignment"];

/** La zone est conservée telle quelle : elle deviendra modifiable avec la liste officielle des zones de santé. */
export const readAssignment = (values: Values, prefix: string, current?: Assignment | null): Schemas["AssignmentInput"] => ({
  department_id: values.text(`${prefix}department_id`), team_id: values.optional(`${prefix}team_id`), zone_id: current?.zone?.id ?? null,
  reporting_weekdays: values.numbers(`${prefix}reporting_weekdays`), starts_on: values.text(`${prefix}starts_on`), ends_on: values.optional(`${prefix}ends_on`),
});

export function AssignmentFields({ prefix = "", current, departments, teams, startsOn }: { prefix?: string; current?: Assignment | null; departments: Department[]; teams: Team[]; startsOn: string }) {
  const { t, locale } = useI18n();
  const [department, setDepartment] = useState(current?.department.id ?? "");
  const daysError = useFieldError(`${prefix}reporting_weekdays`);
  const days = current?.reporting_weekdays ?? [1, 2, 3, 4, 5];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select name={`${prefix}department_id`} label={t("users.department")} value={department} onChange={(event) => setDepartment(event.target.value)}>
          <option value="">{t("users.choose")}</option>
          {departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
        <Select key={department} name={`${prefix}team_id`} label={t("users.team")} optional defaultValue={current?.department.id === department ? (current?.team?.id ?? "") : ""}>
          <option value="">{t("users.no_team")}</option>
          {teams.filter((team) => team.department_id === department).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </Select>
        <Field name={`${prefix}starts_on`} type="date" label={t("users.starts_on")} defaultValue={startsOn} hint={current ? t("users.starts_on.hint") : undefined} />
        <Field name={`${prefix}ends_on`} type="date" label={t("agreement.ends_on")} optional />
      </div>
      <fieldset>
        <legend className="pb-1.5 font-semibold text-ink">{t("users.weekdays")}</legend>
        <div className="flex flex-wrap gap-2">
          {weekdays(locale).map(({ day, label }) => (
            <label key={day} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-edge px-3">
              <input type="checkbox" name={`${prefix}reporting_weekdays`} value={day} defaultChecked={days.includes(day)} className="size-4 accent-brand" />
              {label}
            </label>
          ))}
        </div>
        {daysError && <p className="mt-1 text-[13px] text-bad">{daysError}</p>}
      </fieldset>
    </>
  );
}
