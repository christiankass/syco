"use client";

import type { User } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Field, type Values } from "./form";

export const readIdentity = (values: Values) => ({
  first_name: values.text("first_name"), middle_name: values.optional("middle_name"), last_name: values.text("last_name"),
  phone: values.optional("phone"), employee_number: values.optional("employee_number"), job_title: values.optional("job_title"),
});

export function IdentityFields({ user }: { user?: User }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field name="first_name" label={t("users.first_name")} defaultValue={user?.first_name} maxLength={80} />
      <Field name="last_name" label={t("users.last_name")} defaultValue={user?.last_name} maxLength={80} />
      <Field name="middle_name" label={t("users.middle_name")} defaultValue={user?.middle_name ?? ""} maxLength={80} optional />
      <Field name="phone" type="tel" label={t("users.phone")} defaultValue={user?.phone ?? ""} maxLength={30} optional />
      <Field name="employee_number" label={t("users.employee_number")} defaultValue={user?.employee_number ?? ""} maxLength={50} optional />
      <Field name="job_title" label={t("users.job_title")} defaultValue={user?.job_title ?? ""} maxLength={150} optional />
    </div>
  );
}
