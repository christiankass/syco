"use client";

import useSWR from "swr";
import { api, call, type Organization } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Field, Form } from "./form";
import { Card, Loading } from "./ui";

/** Réglages d'une organisation. L'API les enregistre d'un bloc. */
export function SettingsCards({ organization }: { organization: Organization }) {
  const { t } = useI18n();
  const params = { path: { organization_id: organization.id } };
  const { data, error, mutate } = useSWR(["settings", organization.id], () => call(api.GET("/organizations/{organization_id}/settings", { params })), { revalidateOnFocus: false });
  if (!data) return <Card title={t("settings.report")}><Loading error={error} retry={() => void mutate()} /></Card>;
  return (
    <Card title={t("settings.report")} hint={`${t("settings.report.hint")} (${organization.timezone})`}>
      <Form success={t("app.saved")} onSave={async (values) => {
        const saved = await call(api.PUT("/organizations/{organization_id}/settings", { params, body: {
          report_deadline: values.text("report_deadline"), reminder_time: values.text("reminder_time"), max_file_mb: values.number("max_file_mb") ?? 0,
          archive_after_days: values.number("archive_after_days"), retention_years: values.number("retention_years"),
        } }));
        await mutate(saved, { revalidate: false });
      }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field name="report_deadline" type="time" label={t("settings.report_deadline")} defaultValue={data.report_deadline} />
          <Field name="reminder_time" type="time" label={t("settings.reminder_time")} defaultValue={data.reminder_time} />
        </div>
        <fieldset className="mt-1 border-t border-line pt-4">
          <legend className="float-left w-full font-bold text-ink">{t("settings.files")}</legend>
          <p className="clear-both mb-4 text-[13px] leading-normal text-muted">{t("settings.files.hint")}</p>
          <div className="grid items-end gap-4 sm:grid-cols-3">
            <Field name="max_file_mb" type="number" min={1} max={100} label={t("settings.max_file_mb")} defaultValue={data.max_file_mb} />
            <Field name="archive_after_days" type="number" min={1} label={t("settings.archive_after_days")} defaultValue={data.archive_after_days ?? ""} />
            <Field name="retention_years" type="number" min={1} max={100} label={t("settings.retention_years")} defaultValue={data.retention_years ?? ""} />
          </div>
        </fieldset>
      </Form>
    </Card>
  );
}
