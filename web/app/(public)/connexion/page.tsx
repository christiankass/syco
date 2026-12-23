"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Field, Form } from "@/components/form";
import { codeInput } from "@/components/two-factor";
import { Card, Notice, TextLink } from "@/components/ui";
import { api, call } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { safeDestination } from "@/lib/session";

export default function SignInPage() {
  const { t } = useI18n();
  const query = useSearchParams();
  const [challenge, setChallenge] = useState<string>();
  const enter = () => window.location.assign(safeDestination(query.get("suite")));
  const title = t(challenge ? "login.code.title" : "login.title");

  useEffect(() => {
    document.title = `${title} · SYCO`;
  }, [title]);

  if (challenge) {
    return (
      <>
        <Card>
          <h1 className="mb-1 text-base">{title}</h1>
          <p className="mb-4 leading-normal text-muted">{t("login.code.help")}</p>
          <Form key="code" wide submitLabel={t("login.code.submit")} onSave={async (values) => {
            await call(api.POST("/auth/two-factor", { body: { challenge, code: values.text("code") } }));
            enter();
          }}>
            <Field name="code" label={t("login.code")} autoFocus {...codeInput} />
          </Form>
          <button type="button" onClick={() => setChallenge(undefined)} className="mt-2 min-h-11 w-full font-semibold text-brand hover:text-brand-dark">{t("login.restart")}</button>
        </Card>
        <p className="text-[13px] leading-normal text-muted">{t("login.code.lost")}</p>
      </>
    );
  }
  return (
    <>
      {query.has("expiree") && <Notice tone="info">{t("login.expired")}</Notice>}
      <Card>
        <h1 className="mb-4 text-xl">{title}</h1>
        <Form key="password" wide submitLabel={t("login.submit")} onSave={async (values) => {
          const result = await call(api.POST("/auth/session", { body: { email: values.text("email"), password: values.raw("password") } }));
          if ("challenge" in result) setChallenge(result.challenge);
          else enter();
        }}>
          <Field name="email" type="email" autoComplete="username" autoFocus label={t("login.email")} />
          <Field name="password" type="password" autoComplete="current-password" label={t("login.password")} />
        </Form>
        <div className="mt-2 flex min-h-11 items-center justify-center"><TextLink href="/mot-de-passe-oublie">{t("login.forgot")}</TextLink></div>
      </Card>
      <p className="text-[13px] leading-normal text-muted">{t("login.help")}</p>
    </>
  );
}
