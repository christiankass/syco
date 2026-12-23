"use client";

import { useRef, useState } from "react";
import { Checkbox, Confirm, Field, Form, Select, TextArea } from "@/components/form";
import { Guard } from "@/components/guard";
import { ButtonLink, Card, Loading, Notice, PageHeader } from "@/components/ui";
import { api, call, type Priority, type Schemas } from "@/lib/api";
import { useDepartments, usePartners, usePartnerships, useTeams, useZones } from "@/lib/data";
import { agreementState, today } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

const PRIORITIES: Priority[] = ["normal", "important", "urgent", "critical"];
type Alert = Schemas["AlertInput"];

export default function PublishPage() {
  return <Guard permission="alerts.publish"><Publish /></Guard>;
}

/** Une diffusion ne se rappelle pas : elle passe toujours par une confirmation. */
function Publish() {
  const { t } = useI18n();
  const { me } = useSession();
  const home = me.active_organization;
  const departments = useDepartments();
  const teams = useTeams();
  const zones = useZones();
  const agreements = usePartnerships();
  const partners = usePartners(home.kind === "coordinator");
  const [department, setDepartment] = useState("");
  const [asking, setAsking] = useState<Alert>();
  const [recipients, setRecipients] = useState<number>();
  const answer = useRef<{ resolve: () => void; reject: (problem: unknown) => void }>(null);
  const error = departments.error ?? teams.error ?? zones.error ?? agreements.error ?? partners.error;
  const header = <PageHeader title={t("alert.publish")} subtitle={t("alert.subtitle")} back={{ href: "/notifications", label: t("nav.notifications") }} />;

  if (recipients !== undefined) return <>{header}<Notice tone="ok">{t(recipients === 1 ? "alert.sent.one" : "alert.sent", { count: recipients })}</Notice><div><ButtonLink href="/notifications">{t("nav.notifications")}</ButtonLink></div></>;
  if (!departments.data || !teams.data || !zones.data || !agreements.data || error) return <>{header}<Loading error={error} /></>;
  const now = today(home.timezone);
  const reachable = (partners.data ?? []).filter((partner) => {
    const agreement = agreements.data?.find((item) => item.partner_organization_id === partner.id);
    return agreement?.allow_messaging && ["active", "expiring"].includes(agreementState(agreement, now));
  });

  return (
    <>
      {header}
      <div className="max-w-2xl">
        <Card>
          <Form submitLabel={t("alert.publish")} onSave={(values) => {
            const list = (name: string) => { const id = values.optional(name); return id ? [id] : undefined; };
            const team = list("team_id");
            const body: Alert = {
              type: values.text("type") === "alert.operational" ? "alert.operational" : "instruction.new", priority: PRIORITIES.find((item) => item === values.text("priority")) ?? "normal",
              title: values.text("title"), body: values.text("body"),
              audience: { organization_ids: [home, ...reachable].map(({ id }) => id).filter((id) => values.checked(id)), department_ids: team ? undefined : list("department_id"), team_ids: team, zone_ids: list("zone_id") },
            };
            setAsking(body);
            // Le formulaire attend la réponse, pour montrer les erreurs du serveur à leur place
            return new Promise<void>((resolve, reject) => { answer.current = { resolve, reject }; });
          }}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Select name="type" label={t("alert.type")}>
                <option value="instruction.new">{t("alert.type.instruction")}</option>
                <option value="alert.operational">{t("alert.type.alert")}</option>
              </Select>
              <Select name="priority" label={t("chat.priority")}>
                {PRIORITIES.map((item) => <option key={item} value={item}>{t(`chat.priority.${item}`)}</option>)}
              </Select>
            </div>
            <Field name="title" label={t("alert.title")} maxLength={150} />
            <TextArea name="body" label={t("alert.body")} maxLength={4000} hint={t("alert.body.hint")} />
            <fieldset className="border-t border-line pt-4">
              <legend className="float-left mb-2 w-full font-bold text-ink">{t("alert.audience")}</legend>
              <div className="clear-both flex flex-col">
                <Checkbox name={home.id} label={home.name} defaultChecked />
                {reachable.map(({ id, name }) => <Checkbox key={id} name={id} label={name} />)}
              </div>
              <p className="mt-3 mb-3 text-[13px] leading-normal text-muted">{t("alert.audience.hint")}</p>
              <div className="grid gap-4 sm:grid-cols-3">
                <Select name="department_id" label={t("users.department")} value={department} onChange={(event) => setDepartment(event.target.value)}>
                  <option value="">{t("alert.any")}</option>
                  {departments.data.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
                <Select key={department} name="team_id" label={t("users.team")}>
                  <option value="">{t("alert.any")}</option>
                  {teams.data.filter((item) => !department || item.department_id === department).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
                <Select name="zone_id" label={t("alert.zone")}>
                  <option value="">{t("alert.any")}</option>
                  {zones.data.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              </div>
            </fieldset>
          </Form>
        </Card>
      </div>
      {asking && (
        <Confirm title={t("alert.confirm")} text={t("alert.confirm.text")} variant="primary"
          onClose={() => { setAsking(undefined); answer.current?.resolve(); }}
          onConfirm={async () => {
            try {
              setRecipients((await call(api.POST("/alerts", { body: asking }))).recipients);
            } catch (problem) {
              answer.current?.reject(problem);
            }
          }} />
      )}
    </>
  );
}
