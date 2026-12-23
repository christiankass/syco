"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { AssignmentFields, readAssignment } from "@/components/assignment-fields";
import { Confirm, Form } from "@/components/form";
import { Guard, NoAccess } from "@/components/guard";
import { IdentityFields, readIdentity } from "@/components/identity-fields";
import { readRoles, RolesField } from "@/components/roles-field";
import { Button, Card, Loading, Notice, PageHeader, TextLink } from "@/components/ui";
import { UserBadge } from "@/components/user-badge";
import { api, call, type Department, type Team, type User } from "@/lib/api";
import { useDepartments, useTeams } from "@/lib/data";
import { formatDay, fullName, today } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function UserPage() {
  return <Guard permission="users.manage"><UserDetails /></Guard>;
}

function UserDetails() {
  const { t } = useI18n();
  const { me } = useSession();
  const { id } = useParams<{ id: string }>();
  const params = { path: { user_id: id } };
  const { mutate: refresh } = useSWRConfig();
  const { data: user, error, mutate } = useSWR(["user", id], () => call(api.GET("/users/{user_id}", { params })), { revalidateOnFocus: false });
  const departments = useDepartments();
  const teams = useTeams();

  if (error?.status === 404) return <NoAccess />;
  if (!user || !departments.data || !teams.data) {
    return <Loading error={error ?? departments.error ?? teams.error} retry={() => { void mutate(); void departments.mutate(); void teams.mutate(); }} />;
  }
  async function save(request: Promise<User>) {
    await mutate(await request, { revalidate: false });
    void refresh("teams"); // le nombre d'agents par équipe a pu changer
  }
  const own = user.id === me.id;
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <PageHeader title={fullName(user)} subtitle={user.email} back={{ href: "/utilisateurs", label: t("nav.users") }}><UserBadge user={user} /></PageHeader>
      {own && <Notice tone="info">{t("users.own")} <TextLink href="/profil">{t("nav.profile")}</TextLink></Notice>}
      {!own && user.invitation_pending && user.is_active && <Notice tone="info">{t("users.pending")}</Notice>}
      {!own && (
        <>
          <Card title={t("users.identity")}>
            <Form success={t("app.saved")} onSave={(values) => save(call(api.PATCH("/users/{user_id}", { params, body: readIdentity(values) })))}>
              <IdentityFields user={user} />
            </Form>
          </Card>
          <Card title={t("users.roles")}>
            <Form success={t("app.saved")} onSave={(values) => save(call(api.PUT("/users/{user_id}/roles", { params, body: { roles: readRoles(values) } })))}>
              <RolesField kind={me.active_organization.kind} initial={user.roles} departments={departments.data} teams={teams.data} />
            </Form>
          </Card>
          <Assignment user={user} departments={departments.data} teams={teams.data} onSave={(body) => save(call(api.POST("/users/{user_id}/assignments", { params, body })))} />
          <Security user={user} onSave={save} />
        </>
      )}
    </div>
  );
}

function Assignment({ user, departments, teams, onSave }: { user: User; departments: Department[]; teams: Team[]; onSave: (body: ReturnType<typeof readAssignment>) => Promise<void> }) {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const now = today(me.active_organization.timezone);
  const current = user.assignment;
  let summary = t("users.assignment.none");
  if (current) {
    const place = [current.department.name, current.team?.name].filter(Boolean).join(", ");
    const start = formatDay(current.starts_on, locale);
    if (current.ends_on) summary = t("users.assignment.until", { place, start, end: formatDay(current.ends_on, locale) });
    else summary = t(current.starts_on > now ? "users.assignment.future" : "users.assignment.current", { place, start });
  }
  // Une structure désactivée reste proposée si la personne y est encore affectée
  const usable = departments.filter((item) => item.is_active || item.id === current?.department.id);
  return (
    <Card title={t("users.assignment")} hint={t("users.assignment.hint")}>
      <p className="mb-4 leading-normal text-ink">{summary}</p>
      {usable.length === 0 ? <p>{t("users.no_department")}</p> : (
        <Form submitLabel={t("users.assignment.save")} success={t("app.saved")} onSave={(values) => onSave(readAssignment(values, "", current))}>
          <AssignmentFields current={current} departments={usable} teams={teams.filter((item) => item.is_active || item.id === current?.team?.id)} startsOn={now} />
        </Form>
      )}
    </Card>
  );
}

function Security({ user, onSave }: { user: User; onSave: (request: Promise<User>) => Promise<void> }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState<"suspend" | "reset">();
  const [reset, setReset] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const params = { path: { user_id: user.id } };
  const setActive = (is_active: boolean) => onSave(call(api.PATCH("/users/{user_id}", { params, body: { is_active } })));
  const close = () => setAsking(undefined);
  return (
    <Card title={t("users.security")}>
      <div className="flex flex-col items-start gap-4">
        {failure !== undefined && <Loading error={failure} />}
        {reset && <Notice tone="ok">{t("users.reset_2fa.done")}</Notice>}
        <div>
          <Button onClick={() => { setReset(false); setAsking("reset"); }}>{t("users.reset_2fa")}</Button>
          <p className="mt-1.5 text-[13px] leading-normal text-muted">{t("users.reset_2fa.hint")}</p>
        </div>
        {user.is_active ? <Button variant="danger" onClick={() => setAsking("suspend")}>{t("users.suspend")}</Button> : (
          <Button onClick={() => { setFailure(undefined); setActive(true).catch(setFailure); }}>{t("users.reactivate")}</Button>
        )}
      </div>
      {asking === "suspend" && <Confirm title={t("users.suspend")} text={t("users.suspend.confirm", { name: fullName(user) })} onClose={close} onConfirm={() => setActive(false)} />}
      {asking === "reset" && (
        <Confirm title={t("users.reset_2fa")} text={t("users.reset_2fa.confirm", { name: fullName(user) })} onClose={close} onConfirm={async () => {
          await call(api.DELETE("/users/{user_id}/two-factor", { params }));
          setReset(true);
        }} />
      )}
    </Card>
  );
}
