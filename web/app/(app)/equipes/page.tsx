"use client";

import { useState } from "react";
import { Checkbox, Field, Form, Select } from "@/components/form";
import { Guard } from "@/components/guard";
import { PersonField } from "@/components/person-field";
import { Badge, Button, Card, Loading, Modal, PageHeader, Table } from "@/components/ui";
import { api, call, type Department, type Team } from "@/lib/api";
import { useDepartments, useTeams } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function StructurePage() {
  return <Guard permission="structures.manage"><Structure /></Guard>;
}

type Editing = { department?: Department } | { team?: Team };

/** La structure et tout ce qui en dépend, dans l'ordre de l'arbre. */
const branch = (root: Department, all: Department[]): Department[] => [root, ...all.filter((item) => item.parent_id === root.id).flatMap((item) => branch(item, all))];

function Structure() {
  const { t } = useI18n();
  const { me } = useSession();
  const departments = useDepartments();
  const teams = useTeams();
  const [editing, setEditing] = useState<Editing>();
  const list = departments.data;

  return (
    <>
      <PageHeader title={t("nav.structure")} subtitle={me.active_organization.name}>
        <Button onClick={() => setEditing({ department: undefined })}>{t("structure.add_department")}</Button>
        <Button variant="primary" icon="plus" disabled={!list?.length} onClick={() => setEditing({ team: undefined })}>{t("structure.add_team")}</Button>
      </PageHeader>
      {!list || !teams.data ? <Loading error={departments.error ?? teams.error} retry={() => { void departments.mutate(); void teams.mutate(); }} /> : (
        <>
          {list.length === 0 && <Card><p className="py-4 text-center text-muted">{t("structure.empty")}</p></Card>}
          {list.filter((item) => !item.parent_id).map((root) => (
            <Tree key={root.id} root={root} departments={list} teams={teams.data ?? []} onEdit={setEditing} />
          ))}
        </>
      )}
      {editing && "department" in editing && <DepartmentForm department={editing.department} departments={list ?? []} onClose={() => setEditing(undefined)} />}
      {editing && "team" in editing && <TeamForm team={editing.team} departments={list ?? []} onClose={() => setEditing(undefined)} />}
    </>
  );
}

function Tree({ root, departments, teams, onEdit }: { root: Department; departments: Department[]; teams: Team[]; onEdit: (editing: Editing) => void }) {
  const { t } = useI18n();
  const manager = (item: Department) => t("structure.manager.line", { name: item.manager?.name ?? t("structure.unset") });
  const off = (item: { is_active?: boolean }) => item.is_active === false && <> <Badge tone="neutral">{t("app.inactive")}</Badge></>;
  const rows = branch(root, departments).flatMap((department) => {
    const place = department.id === root.id ? "–" : (
      <button key="department" type="button" onClick={() => onEdit({ department })} aria-label={`${t("app.edit")} ${department.name}`} className="min-h-11 text-left font-semibold text-brand hover:text-brand-dark">
        {department.name}{off(department)}
      </button>
    );
    const members = teams.filter((team) => team.department_id === department.id);
    if (members.length === 0) return department.id === root.id ? [] : [{ key: department.id, cells: [<span key="none" className="font-normal text-muted">{t("structure.no_team")}</span>, place, "–", "–", ""] }];
    return members.map((team) => ({ key: team.id, cells: [
      <span key="name">{team.name}{off(team)}</span>, place, team.leader?.name ?? t("structure.unset"), team.agent_count,
      <Button key="edit" onClick={() => onEdit({ team })} aria-label={`${t("app.edit")} ${team.name}`}>{t("app.edit")}</Button>,
    ] }));
  });
  return (
    <Card title={root.name} hint={manager(root)} flush aside={<div className="flex items-center gap-2">{off(root)}<Button onClick={() => onEdit({ department: root })} aria-label={`${t("app.edit")} ${root.name}`}>{t("app.edit")}</Button></div>}>
      {rows.length === 0 ? <p className="p-4 text-muted">{t("structure.no_team")}</p> : (
        <Table caption={root.name} rows={rows} columns={[{ label: t("users.team") }, { label: t("structure.department") }, { label: t("structure.leader") }, { label: t("structure.agents"), numeric: true }, { label: t("app.actions") }]} />
      )}
    </Card>
  );
}

function DepartmentForm({ department, departments, onClose }: { department?: Department; departments: Department[]; onClose: () => void }) {
  const { t } = useI18n();
  const { mutate } = useDepartments();
  const [type, setType] = useState<Department["type"]>(department?.type ?? "direction");
  const below = department ? branch(department, departments).map((item) => item.id) : [];
  const parents = departments.filter((item) => !below.includes(item.id) && (type === "service" || item.type === "direction"));
  return (
    <Modal title={t(department ? "structure.edit_department" : "structure.add_department")} onClose={onClose}>
      <Form onCancel={onClose} onSave={async (values) => {
        const body = { type, name: values.text("name"), parent_id: values.optional("parent_id"), manager_id: values.optional("manager_id"), is_active: department ? values.checked("is_active") : true };
        await call(department ? api.PUT("/departments/{department_id}", { params: { path: { department_id: department.id } }, body }) : api.POST("/departments", { body }));
        await mutate();
        onClose();
      }}>
        <Select name="type" label={t("structure.type")} value={type} onChange={(event) => setType(event.target.value as Department["type"])}>
          <option value="direction">{t("structure.type.direction")}</option>
          <option value="service">{t("structure.type.service")}</option>
        </Select>
        <Field name="name" label={t("structure.name")} defaultValue={department?.name} maxLength={200} />
        <Select key={type} name="parent_id" label={t("structure.parent")} defaultValue={department?.parent_id ?? ""}>
          <option value="">{t("structure.parent.none")}</option>
          {parents.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
        <PersonField name="manager_id" label={t("structure.manager")} initial={department?.manager} />
        <p className="text-[13px] leading-normal text-muted">{t("structure.leader.note")}</p>
        {department && <Checkbox name="is_active" label={t("structure.active")} hint={t("structure.active.hint")} defaultChecked={department.is_active} />}
      </Form>
    </Modal>
  );
}

function TeamForm({ team, departments, onClose }: { team?: Team; departments: Department[]; onClose: () => void }) {
  const { t } = useI18n();
  const { mutate } = useTeams();
  return (
    <Modal title={t(team ? "structure.edit_team" : "structure.add_team")} onClose={onClose}>
      <Form onCancel={onClose} onSave={async (values) => {
        const body = { department_id: values.text("department_id"), name: values.text("name"), leader_id: values.optional("leader_id"), is_active: team ? values.checked("is_active") : true };
        await call(team ? api.PUT("/teams/{team_id}", { params: { path: { team_id: team.id } }, body }) : api.POST("/teams", { body }));
        await mutate();
        onClose();
      }}>
        <Field name="name" label={t("structure.name")} defaultValue={team?.name} maxLength={200} />
        <Select name="department_id" label={t("users.department")} defaultValue={team?.department_id ?? ""}>
          <option value="">{t("users.choose")}</option>
          {departments.filter((item) => item.is_active || item.id === team?.department_id).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
        <PersonField name="leader_id" label={t("structure.leader")} initial={team?.leader} />
        <p className="text-[13px] leading-normal text-muted">{t("structure.leader.note")}</p>
        {team && <Checkbox name="is_active" label={t("structure.active")} hint={t("structure.active.hint")} defaultChecked={team.is_active} />}
      </Form>
    </Modal>
  );
}
