"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AssignmentFields, readAssignment } from "@/components/assignment-fields";
import { Checkbox, Field, Form } from "@/components/form";
import { Guard, NoAccess } from "@/components/guard";
import { IdentityFields, readIdentity } from "@/components/identity-fields";
import { readRoles, RolesField } from "@/components/roles-field";
import { Card, Loading, Notice, PageHeader } from "@/components/ui";
import { api, call, type User } from "@/lib/api";
import { useDepartments, useOrganizations, useTeams } from "@/lib/data";
import { fullName, today } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function InvitePage() {
  return <Guard permission="users.manage"><Invite /></Guard>;
}

function Invite() {
  const { t } = useI18n();
  const { me, can } = useSession();
  const router = useRouter();
  const own = me.active_organization;
  const target = useSearchParams().get("organisation") ?? own.id;
  const isOwn = target === own.id;
  const organizations = useOrganizations(!isOwn && can("organizations.manage"));
  const departments = useDepartments();
  const teams = useTeams();
  const [assigned, setAssigned] = useState(false);
  const [created, setCreated] = useState<{ user: User; email: string }>();

  const organization = isOwn ? own : organizations.data?.find((item) => item.id === target);
  const list = `/utilisateurs${isOwn ? "" : `?organisation=${target}`}`;
  if (!isOwn && !can("organizations.manage")) return <NoAccess />;
  if (!departments.data || !teams.data || (!isOwn && !organizations.data)) {
    return <Loading error={departments.error ?? teams.error ?? organizations.error} retry={() => { void departments.mutate(); void teams.mutate(); void organizations.mutate(); }} />;
  }
  if (!organization) return <NoAccess />;

  // Les structures lues sont celles de l'organisation active : un partenaire affecte lui-même ses agents
  const activeDepartments = isOwn ? departments.data.filter((item) => item.is_active) : [];
  const activeTeams = isOwn ? teams.data.filter((item) => item.is_active) : [];
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <PageHeader title={t("users.invite")} subtitle={organization.name} back={{ href: list, label: t("nav.users") }} />
      {created && (
        <Notice tone="ok">
          {created.user.invitation_pending ? t("users.invited", { email: created.email }) : t("users.created.existing", { name: fullName(created.user) })}
        </Notice>
      )}
      <Form key={created?.user.id} submitLabel={t("users.invite")} onCancel={() => router.push(list)} onSave={async (values) => {
        const email = values.text("email");
        const user = await call(api.POST("/users", { body: {
          ...readIdentity(values), email, is_active: true, roles: readRoles(values),
          ...(!isOwn && { organization_id: target }), ...(assigned && { assignment: readAssignment(values, "assignment.") }),
        } }));
        setCreated({ user, email });
        setAssigned(false);
        window.scrollTo({ top: 0 });
      }}>
        <Card title={t("users.identity")}>
          <div className="mb-4"><Field name="email" type="email" autoComplete="off" autoFocus label={t("login.email")} hint={t("users.email.hint")} maxLength={190} /></div>
          <IdentityFields />
        </Card>
        <Card title={t("users.roles")}>
          <RolesField kind={organization.kind} initial={[{ role: organization.kind === "partner" && !isOwn ? "partner_admin" : "field_agent" }]} departments={activeDepartments} teams={activeTeams} />
        </Card>
        {isOwn && (
          <Card title={t("users.assignment")} hint={t("users.assignment.hint")}>
            {activeDepartments.length === 0 ? <p>{t("users.no_department")}</p> : (
              <div className="flex flex-col gap-4">
                <Checkbox label={t("users.assignment.with")} checked={assigned} onChange={(event) => setAssigned(event.target.checked)} />
                {assigned && <AssignmentFields prefix="assignment." departments={activeDepartments} teams={activeTeams} startsOn={today(own.timezone)} />}
              </div>
            )}
          </Card>
        )}
      </Form>
    </div>
  );
}
