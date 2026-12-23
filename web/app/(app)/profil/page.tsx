"use client";

import { useState } from "react";
import useSWR from "swr";
import { Confirm, Field, Form, Select } from "@/components/form";
import { TwoFactorSetup } from "@/components/two-factor";
import { Badge, Button, Card, Detail, Loading, Notice, PageHeader, Table } from "@/components/ui";
import { api, call, type Schemas } from "@/lib/api";
import { usePages } from "@/lib/data";
import { formatMoment, fullName } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function ProfilePage() {
  const { t } = useI18n();
  const { me } = useSession();
  return (
    <>
      <PageHeader title={t("nav.profile")} subtitle={t("profile.subtitle")} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-5">
          <Information />
          {me.organizations.length > 1 && <SwitchOrganization />}
          <Devices />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <SecondFactor />
          <Password />
          <SignIns />
        </div>
      </div>
    </>
  );
}

function Information() {
  const { t } = useI18n();
  const { me, setMe } = useSession();
  return (
    <Card title={t("profile.info")} hint={t("profile.admin_managed")}>
      <dl className="mb-5 grid gap-3.5 sm:grid-cols-2">
        <Detail label={t("users.name")}>{fullName(me)}</Detail>
        <Detail label={t("login.email")}>{me.email}</Detail>
        <Detail label={t("org.name")}>{me.active_organization.name}</Detail>
        <Detail label={t("users.job_title")}>{me.job_title ?? "–"}</Detail>
      </dl>
      <Form success={t("app.saved")} onSave={async (values) =>
        setMe(await call(api.PATCH("/me", { body: { phone: values.optional("phone"), language: values.text("language") as Schemas["Language"] } })))}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field name="phone" type="tel" autoComplete="tel" label={t("users.phone")} defaultValue={me.phone ?? ""} optional />
          <Select name="language" label={t("profile.language")} defaultValue={me.language}>
            <option value="fr">Français</option>
            <option value="en">English</option>
          </Select>
        </div>
      </Form>
    </Card>
  );
}

function SwitchOrganization() {
  const { t } = useI18n();
  const { me } = useSession();
  return (
    <Card title={t("profile.organization")} hint={t("profile.organization.hint")}>
      <Form submitLabel={t("profile.switch")} onSave={async (values) => {
        await call(api.PUT("/me/active-organization", { body: { organization_id: values.text("organization_id") } }));
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- rechargement voulu : rien de l'ancienne organisation ne reste en mémoire
        window.location.assign("/");
      }}>
        <Select name="organization_id" label={t("org.name")} defaultValue={me.active_organization.id}>
          {me.organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
        </Select>
      </Form>
    </Card>
  );
}

function SecondFactor() {
  const { t } = useI18n();
  const { me } = useSession();
  const [step, setStep] = useState<"idle" | "setup" | "done">("idle");
  return (
    <Card title={t("two_factor.title")} aside={me.two_factor_enabled ? <Badge tone="ok">{t("app.active")}</Badge> : <Badge tone="warn">{t("app.inactive")}</Badge>}>
      {step === "setup" ? (
        <TwoFactorSetup onCancel={() => setStep("idle")} onDone={() => setStep("done")} />
      ) : (
        <div className="flex flex-col items-start gap-4">
          {step === "done" && <Notice tone="ok">{t("two_factor.done")}</Notice>}
          <p className="leading-normal">{t(me.two_factor_enabled ? "two_factor.on" : "two_factor.off")}</p>
          <Button onClick={() => setStep("setup")}>{t(me.two_factor_enabled ? "two_factor.change" : "two_factor.start")}</Button>
        </div>
      )}
    </Card>
  );
}

function Password() {
  const { t } = useI18n();
  const [version, setVersion] = useState(0);
  return (
    <Card title={t("profile.password")}>
      {version > 0 && <div className="mb-4"><Notice tone="ok">{t("profile.password.done")}</Notice></div>}
      <Form key={version} submitLabel={t("profile.password.change")} onSave={async (values) => {
        await call(api.PUT("/me/password", { body: { current_password: values.raw("current_password"), password: values.raw("password") } }));
        setVersion(version + 1);
      }}>
        <Field name="current_password" type="password" autoComplete="current-password" label={t("profile.password.current")} />
        <Field name="password" type="password" autoComplete="new-password" label={t("reset.password")} hint={t("reset.password.hint")} />
      </Form>
    </Card>
  );
}

function Devices() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const { data, error, mutate } = useSWR("devices", () => call(api.GET("/me/devices")));
  const [revoking, setRevoking] = useState<string>();
  if (!data) return <Card title={t("profile.devices")}><Loading error={error} retry={() => void mutate()} /></Card>;
  return (
    <Card title={t("profile.devices")}>
      {data.data.length === 0 && <p className="text-muted">{t("profile.devices.none")}</p>}
      <ul className="flex flex-col divide-y divide-line">
        {data.data.map((device) => (
          <li key={device.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
            <div>
              <p className="font-semibold text-ink">{t(`profile.device.${device.platform}`)}</p>
              <p className="text-[13px] text-muted">{t("profile.device.seen", { date: formatMoment(device.last_seen_at, me.active_organization.timezone, locale, t) })}</p>
            </div>
            {device.revoked_at ? <Badge tone="neutral">{t("profile.device.revoked")}</Badge> : <Button onClick={() => setRevoking(device.id)}>{t("profile.device.revoke")}</Button>}
          </li>
        ))}
      </ul>
      {revoking && (
        <Confirm title={t("profile.device.revoke")} text={t("profile.device.confirm")} onClose={() => setRevoking(undefined)} onConfirm={async () => {
          await call(api.DELETE("/me/devices/{device_id}", { params: { path: { device_id: revoking } } }));
          await mutate();
        }} />
      )}
    </Card>
  );
}

function SignIns() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const { items, error, mutate, more, isLoadingMore } = usePages("logins", {}, (cursor) => call(api.GET("/me/logins", { params: { query: { cursor, limit: 5 } } })));
  if (!items) return <Card title={t("profile.logins")}><Loading error={error} retry={() => void mutate()} /></Card>;
  return (
    <Card title={t("profile.logins")} flush>
      <Table caption={t("profile.logins")} columns={[{ label: t("audit.date") }, { label: t("audit.ip") }, { label: t("app.state") }]}
        rows={items.map((login, index) => ({ key: `${login.created_at}-${index}`, cells: [
          formatMoment(login.created_at, me.active_organization.timezone, locale, t),
          login.ip_address ?? "–",
          <Badge key="state" tone={login.succeeded ? "ok" : "bad"}>{t(login.succeeded ? "profile.login.ok" : "profile.login.failed")}</Badge>,
        ] }))} />
      {more && <div className="border-t border-line p-3"><Button onClick={more} pending={isLoadingMore}>{t("app.more")}</Button></div>}
    </Card>
  );
}
