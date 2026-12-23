"use client";

import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { api, call } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { Field, Form } from "./form";

export const codeInput = { inputMode: "numeric", autoComplete: "one-time-code", maxLength: 6, pattern: "[0-9]{6}" } as const;

/** Activation en deux temps : mot de passe, puis premier code du téléphone. */
export function TwoFactorSetup({ onDone, onCancel }: { onDone?: () => void; onCancel?: () => void }) {
  const { t } = useI18n();
  const { me, setMe } = useSession();
  const [setup, setSetup] = useState<{ secret: string; otpauth_url: string }>();

  if (!setup) {
    return (
      <Form key="password" submitLabel={t("two_factor.next")} onCancel={onCancel} onSave={async (values) => {
        const code = values.text("code");
        setSetup(await call(api.POST("/me/two-factor", { body: { current_password: values.raw("current_password"), ...(code && { code }) } })));
      }}>
        <Field name="current_password" type="password" autoComplete="current-password" label={t("profile.password.current")} />
        {me.two_factor_enabled && <Field name="code" label={t("two_factor.current_code")} {...codeInput} />}
      </Form>
    );
  }
  return (
    <Form key="code" submitLabel={t("two_factor.activate")} onCancel={onCancel} onSave={async (values) => {
      const next = await call(api.POST("/me/two-factor/confirm", { body: { code: values.text("code") } }));
      onDone?.();
      setMe(next);
    }}>
      <p className="leading-normal">{t("two_factor.scan")}</p>
      <div className="self-center rounded-xl border border-line bg-white p-4"><QRCodeSVG value={setup.otpauth_url} size={184} title={t("two_factor.qr")} /></div>
      <p className="leading-normal">
        {t("two_factor.secret")}{" "}
        <code className="font-semibold break-all text-ink">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
      </p>
      <Field name="code" label={t("two_factor.enter")} {...codeInput} />
    </Form>
  );
}
