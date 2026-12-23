"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AgreementBadge } from "@/components/agreement";
import { Field, Form, Select } from "@/components/form";
import { Guard } from "@/components/guard";
import { Button, Card, Loading, Modal, PageHeader, Table, TextLink } from "@/components/ui";
import { api, call, type Partnership, type Schemas } from "@/lib/api";
import { useOrganizations, usePartnerships } from "@/lib/data";
import { agreementState, timezones, today } from "@/lib/format";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function OrganizationsPage() {
  return <Guard permission="organizations.manage"><Organizations /></Guard>;
}

function access(agreement: Partnership | undefined, now: string): MessageKey {
  const state = agreementState(agreement, now);
  if (!agreement || state === "upcoming" || state === "ended") return "org.access.none";
  if (agreement.share_reports) return agreement.allow_messaging ? "org.access.both" : "org.access.reports";
  return agreement.allow_messaging ? "org.access.chat" : "org.access.none";
}

function Organizations() {
  const { t } = useI18n();
  const { me } = useSession();
  const organizations = useOrganizations();
  const partnerships = usePartnerships();
  const [adding, setAdding] = useState(false);
  const error = organizations.error ?? partnerships.error;
  const now = today(me.active_organization.timezone);

  // Le COUSP en tête, puis ses partenaires par ordre alphabétique
  const list = organizations.data?.toSorted((a, b) => Number(b.kind === "coordinator") - Number(a.kind === "coordinator"));
  return (
    <>
      <PageHeader title={t("nav.organizations")} subtitle={t("org.subtitle")}>
        <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>{t("org.add")}</Button>
      </PageHeader>
      {list && partnerships.data ? (
        <Card flush>
          <Table caption={t("nav.organizations")} columns={[{ label: t("org.name") }, { label: t("org.code") }, { label: t("org.access") }, { label: t("org.agreement") }]}
            rows={list.map((organization) => {
              const agreement = partnerships.data?.find((item) => item.partner_organization_id === organization.id);
              const coordinator = organization.kind === "coordinator";
              return { key: organization.id, cells: [
                <TextLink key="name" href={`/organisations/${organization.id}`}>{organization.name}</TextLink>,
                organization.code,
                t(coordinator ? "org.access.all" : organization.is_active ? access(agreement, now) : "org.access.none"),
                coordinator ? "–" : <AgreementBadge key="state" agreement={agreement} suspended={!organization.is_active} />,
              ] };
            })} />
        </Card>
      ) : (
        <Loading error={error} retry={() => { void organizations.mutate(); void partnerships.mutate(); }} />
      )}
      {adding && <AddOrganization onClose={() => setAdding(false)} />}
    </>
  );
}

function AddOrganization({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const { mutate } = useOrganizations();
  return (
    <Modal title={t("org.add")} onClose={onClose}>
      <Form submitLabel={t("org.add")} onCancel={onClose} onSave={async (values) => {
        const created = await call(api.POST("/organizations", { body: {
          name: values.text("name"), code: values.text("code").toUpperCase(), timezone: values.text("timezone"),
          default_language: values.text("default_language") as Schemas["Language"], is_active: true,
        } }));
        await mutate();
        router.push(`/organisations/${created.id}?nouvelle=1`);
      }}>
        <Field name="name" label={t("org.fullname")} autoFocus maxLength={200} />
        <Field name="code" label={t("org.code")} hint={t("org.code.hint")} maxLength={20} autoCapitalize="characters" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select name="timezone" label={t("org.timezone")} defaultValue="Africa/Kinshasa">
            {timezones().map((zone) => <option key={zone}>{zone}</option>)}
          </Select>
          <Select name="default_language" label={t("org.language")} defaultValue="fr">
            <option value="fr">Français</option>
            <option value="en">English</option>
          </Select>
        </div>
      </Form>
    </Modal>
  );
}
