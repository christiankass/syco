"use client";

import { useEffect, useState } from "react";
import { Field, Form } from "@/components/form";
import { Card, Notice, TextLink } from "@/components/ui";
import { api, call } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export default function ForgotPasswordPage() {
  const { t } = useI18n();
  const [sentTo, setSentTo] = useState<string>();
  useEffect(() => {
    document.title = `${t("forgot.title")} · SYCO`;
  }, [t]);

  return (
    <Card>
      <h1 className="mb-1 text-base">{t("forgot.title")}</h1>
      {sentTo ? (
        <Notice tone="ok">{t("forgot.sent", { email: sentTo })}</Notice>
      ) : (
        <>
          <p className="mb-4 leading-normal text-muted">{t("forgot.help")}</p>
          <Form wide submitLabel={t("forgot.submit")} onSave={async (values) => {
            const email = values.text("email");
            await call(api.POST("/auth/password/forgot", { body: { email } }));
            setSentTo(email);
          }}>
            <Field name="email" type="email" autoComplete="username" autoFocus label={t("login.email")} />
          </Form>
        </>
      )}
      <div className="mt-2 flex min-h-11 items-center justify-center"><TextLink href="/connexion">{t("login.restart")}</TextLink></div>
    </Card>
  );
}
