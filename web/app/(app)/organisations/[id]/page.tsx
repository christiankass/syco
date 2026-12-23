"use client";

import { useParams, useSearchParams } from "next/navigation";
import { AgreementBadge, AgreementDetails } from "@/components/agreement";
import { Checkbox, Field, Form, Select } from "@/components/form";
import { Guard, NoAccess } from "@/components/guard";
import { SettingsCards } from "@/components/settings";
import { ButtonLink, Card, Loading, Notice, PageHeader } from "@/components/ui";
import { api, call, type Organization, type Partnership, type Schemas } from "@/lib/api";
import { useOrganizations, usePartnerships } from "@/lib/data";
import { timezones, today } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function OrganizationPage() {
  return <Guard permission="organizations.manage"><OrganizationDetails /></Guard>;
}

function OrganizationDetails() {
  const { t } = useI18n();
  const { id } = useParams<{ id: string }>();
  const isNew = useSearchParams().has("nouvelle");
  const organizations = useOrganizations();
  const partnerships = usePartnerships();
  const organization = organizations.data?.find((item) => item.id === id);
  if (!organizations.data || !partnerships.data) {
    return <Loading error={organizations.error ?? partnerships.error} retry={() => { void organizations.mutate(); void partnerships.mutate(); }} />;
  }
  if (!organization) return <NoAccess />;
  const agreement = partnerships.data.find((item) => item.partner_organization_id === id);
  return (
    <>
      <PageHeader title={organization.name} subtitle={organization.code} back={{ href: "/organisations", label: t("nav.organizations") }}>
        <ButtonLink href={`/utilisateurs?organisation=${id}`}>{t("org.people")}</ButtonLink>
        <ButtonLink href={`/utilisateurs/nouveau?organisation=${id}`} icon="plus">{t("org.invite_admin")}</ButtonLink>
      </PageHeader>
      {isNew && !agreement && <Notice tone="ok">{t("org.created")}</Notice>}
      {organization.kind === "partner" && <Agreement key={agreement?.id} organization={organization} agreement={agreement} />}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Information organization={organization} />
        <SettingsCards organization={organization} />
      </div>
    </>
  );
}

function Agreement({ organization, agreement }: { organization: Organization; agreement?: Partnership }) {
  const { t } = useI18n();
  const { me } = useSession();
  const { mutate } = usePartnerships();
  return (
    <Card title={t("agreement.title")} aside={<AgreementBadge agreement={agreement} suspended={!organization.is_active} />}>
      <div className="grid gap-8 md:grid-cols-2">
        {agreement ? <AgreementDetails agreement={agreement} /> : <p className="leading-normal">{t("agreement.missing")}</p>}
        <Form submitLabel={agreement ? t("app.save") : t("agreement.create")} success={t("agreement.saved")} onSave={async (values) => {
          const body = {
            partner_organization_id: organization.id, share_reports: values.checked("share_reports"), allow_messaging: values.checked("allow_messaging"),
            shared_from_status: values.text("shared_from_status") as Partnership["shared_from_status"],
            starts_on: values.text("starts_on"), ends_on: values.optional("ends_on"),
          };
          await call(agreement ? api.PUT("/partnerships/{partnership_id}", { params: { path: { partnership_id: agreement.id } }, body }) : api.POST("/partnerships", { body }));
          await mutate();
        }}>
          <fieldset className="flex flex-col gap-3">
            <legend className="pb-3 font-bold text-ink">{t("agreement.allows")}</legend>
            <Checkbox name="share_reports" label={t("agreement.share")} hint={t("agreement.share.hint")} defaultChecked={agreement?.share_reports ?? true} />
            <Select name="shared_from_status" label={t("agreement.from")} defaultValue={agreement?.shared_from_status ?? "submitted"}>
              <option value="submitted">{t("agreement.from.submitted")}</option>
              <option value="validated">{t("agreement.from.validated")}</option>
            </Select>
            <Checkbox name="allow_messaging" label={t("agreement.chat")} hint={t("agreement.chat.hint")} defaultChecked={agreement?.allow_messaging ?? true} />
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field name="starts_on" type="date" label={t("agreement.starts_on")} defaultValue={agreement?.starts_on ?? today(me.active_organization.timezone)} />
            <Field name="ends_on" type="date" label={t("agreement.ends_on")} optional defaultValue={agreement?.ends_on ?? ""} hint={agreement && t("agreement.ends_on.hint")} />
          </div>
        </Form>
      </div>
    </Card>
  );
}

function Information({ organization }: { organization: Organization }) {
  const { t } = useI18n();
  const { me, setMe } = useSession();
  const { mutate } = useOrganizations();
  return (
    <Card title={t("org.info")}>
      <Form success={t("app.saved")} onSave={async (values) => {
        const saved = await call(api.PATCH("/organizations/{organization_id}", { params: { path: { organization_id: organization.id } }, body: {
          name: values.text("name"), timezone: values.text("timezone"), default_language: values.text("default_language") as Schemas["Language"],
          ...(organization.kind === "partner" && { is_active: values.checked("is_active") }),
        } }));
        await mutate();
        if (saved.id === me.active_organization.id) setMe({ ...me, active_organization: saved });
      }}>
        <Field name="name" label={t("org.fullname")} defaultValue={organization.name} maxLength={200} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select name="timezone" label={t("org.timezone")} defaultValue={organization.timezone}>
            {timezones().map((zone) => <option key={zone}>{zone}</option>)}
          </Select>
          <Select name="default_language" label={t("org.language")} defaultValue={organization.default_language}>
            <option value="fr">Français</option>
            <option value="en">English</option>
          </Select>
        </div>
        {organization.kind === "partner" && <Checkbox name="is_active" label={t("org.is_active")} hint={t("org.is_active.hint")} defaultChecked={organization.is_active} />}
      </Form>
    </Card>
  );
}
