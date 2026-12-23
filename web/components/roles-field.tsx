"use client";

import { useState } from "react";
import type { Department, Organization, RoleAssignment, RoleCode, Team } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useFieldError, type Values } from "./form";
import { Icon } from "./icons";
import { Button } from "./ui";

const COMMON: RoleCode[] = ["service_manager", "team_leader", "field_agent", "observer"];
export const rolesOf = (kind: Organization["kind"]): RoleCode[] => [...(kind === "coordinator" ? (["cousp_admin", "coordinator"] as const) : (["partner_admin"] as const)), ...COMMON];

/** Ces rôles portent toujours sur toute l'organisation. */
const WIDE: RoleCode[] = ["cousp_admin", "coordinator", "partner_admin"];

export function readRoles(values: Values): RoleAssignment[] {
  const roles: RoleAssignment[] = [];
  for (let index = 0; values.checked(`roles.${index}.role`); index++) {
    const [type, id] = values.text(`roles.${index}.scope`).split(":");
    roles.push({ role: values.text(`roles.${index}.role`) as RoleCode, department_id: type === "department" ? id : null, team_id: type === "team" ? id : null });
  }
  return roles;
}

type Props = { kind: Organization["kind"]; initial: RoleAssignment[]; departments: Department[]; teams: Team[] };

/** Rôles d'une personne et leur portée. */
export function RolesField({ kind, initial, departments, teams }: Props) {
  const { t } = useI18n();
  const [rows, setRows] = useState(() => initial.map((role, key) => ({ ...role, key })));
  const change = (key: number, role: RoleCode) => setRows(rows.map((row) => (row.key === key ? { ...row, role } : row)));
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] leading-normal text-muted">{t("users.roles.hint")}</p>
      {rows.length === 0 && <p>{t("users.role.none")}</p>}
      {rows.map((row, index) => (
        <RoleRow key={row.key} {...{ row, index, kind, departments, teams }} onChange={(role) => change(row.key, role)} onRemove={() => setRows(rows.filter((other) => other.key !== row.key))} />
      ))}
      <Button icon="plus" className="self-start" onClick={() => setRows([...rows, { role: "field_agent", key: Math.max(-1, ...rows.map((row) => row.key)) + 1 }])}>{t("users.role.add")}</Button>
    </div>
  );
}

function RoleRow({ row, index, kind, departments, teams, onChange, onRemove }: Omit<Props, "initial"> & { row: RoleAssignment; index: number; onChange: (role: RoleCode) => void; onRemove: () => void }) {
  const { t } = useI18n();
  const name = `roles.${index}`;
  const errors = [useFieldError(`${name}.role`), useFieldError(`${name}.department_id`), useFieldError(`${name}.team_id`)].filter(Boolean);
  const select = "h-11 w-full min-w-0 rounded-lg border border-edge bg-white px-3 text-[15px] disabled:bg-canvas aria-invalid:border-bad";
  const wide = WIDE.includes(row.role);
  return (
    <div>
      <div className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <select name={`${name}.role`} aria-label={t("users.role")} value={row.role} aria-invalid={errors.length > 0 || undefined} onChange={(event) => onChange(event.target.value as RoleCode)} className={select}>
          {rolesOf(kind).map((role) => <option key={role} value={role}>{t(`role.${role}`)}</option>)}
        </select>
        {/* La clé remet la portée à « toute l'organisation » quand le rôle l'impose */}
        <select key={String(wide)} name={`${name}.scope`} aria-label={t("users.scope")} disabled={wide} className={`${select} max-sm:row-start-2`}
          defaultValue={wide ? "" : row.team_id ? `team:${row.team_id}` : row.department_id ? `department:${row.department_id}` : ""}>
          <option value="">{t("users.scope.all")}</option>
          {departments.length > 0 && (
            <optgroup label={t("users.scope.departments")}>
              {departments.map((item) => <option key={item.id} value={`department:${item.id}`}>{item.name}</option>)}
            </optgroup>
          )}
          {teams.length > 0 && (
            <optgroup label={t("users.scope.teams")}>
              {teams.map((item) => <option key={item.id} value={`team:${item.id}`}>{item.name}</option>)}
            </optgroup>
          )}
        </select>
        <button type="button" onClick={onRemove} aria-label={t("users.role.remove")} className="flex size-11 items-center justify-center rounded-lg hover:bg-canvas">
          <Icon name="cross" />
        </button>
      </div>
      {errors.map((error) => <p key={error} className="mt-1 text-[13px] text-bad">{error}</p>)}
    </div>
  );
}
