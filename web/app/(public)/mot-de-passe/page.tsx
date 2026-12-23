"use client";

import { useEffect, useState } from "react";
import { Field, Form } from "@/components/form";
import { ButtonLink, Card, Loading, Notice, TextLink } from "@/components/ui";
import { ApiProblem, api, call } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** Ouverte depuis l'e-mail d'invitation ou de réinitialisation. L'adresse porte « #email=…&token=… ». */
export default function ChoosePasswordPage() {
  const { t } = useI18n();
  const [link, setLink] = useState<{ email: string; token: string } | null>();
  const [done, setDone] = useState(false);

  useEffect(() => {
    document.title = `${t("reset.title")} · SYCO`;
  }, [t]);

  useEffect(() => {
    function read() {
      const values = new URLSearchParams(window.location.hash.slice(1));
      const email = values.get("email");
      const token = values.get("token");
      if (email && token) {
        setLink({ email, token });
        window.history.replaceState(null, "", window.location.pathname); // le jeton ne reste pas dans l'historique
      } else {
        setLink((current) => current ?? null);
      }
    }
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  if (link === undefined) return <Loading />;
  return (
    <Card>
      <h1 className="mb-4 text-base">{t("reset.title")}</h1>
      {link === null && (
        <div className="flex flex-col gap-3">
          <Notice tone="bad">{t("reset.bad_link")}</Notice>
          <ButtonLink href="/mot-de-passe-oublie">{t("reset.again")}</ButtonLink>
        </div>
      )}
      {link && done && (
        <div className="flex flex-col gap-4">
          <Notice tone="ok">{t("reset.done")}</Notice>
          <ButtonLink href="/connexion" variant="primary">{t("login.submit")}</ButtonLink>
        </div>
      )}
      {link && !done && (
        <>
          <p className="mb-4 leading-normal break-words text-muted">{t("reset.for", { email: link.email })}</p>
          <Form wide submitLabel={t("reset.submit")} onSave={async (values) => {
            const password = values.raw("password");
            if (password !== values.raw("confirmation")) throw new ApiProblem(422, "VALIDATION_FAILED", t("reset.mismatch"), undefined, { confirmation: [t("reset.mismatch")] });
            await call(api.POST("/auth/password/reset", { body: { ...link, password } }));
            setDone(true);
          }}>
            <input type="hidden" autoComplete="username" value={link.email} readOnly />
            <Field name="password" type="password" autoComplete="new-password" label={t("reset.password")} hint={t("reset.password.hint")} />
            <Field name="confirmation" type="password" autoComplete="new-password" label={t("reset.confirm")} />
          </Form>
          <div className="mt-2 flex min-h-11 items-center justify-center"><TextLink href="/mot-de-passe-oublie">{t("reset.again")}</TextLink></div>
        </>
      )}
    </Card>
  );
}
