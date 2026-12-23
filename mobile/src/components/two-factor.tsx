import { useState } from "react";
import { Linking, Text } from "react-native";
import type { Me } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useMe, useSession } from "@/lib/session";
import { colors, type } from "@/lib/theme";
import { Button, CodeField, Field, Fields, Notice, useSubmit } from "./ui";

/** Activation en deux temps. L'application d'authentification est sur ce téléphone : un lien remplace le code QR. */
export function TwoFactorSetup({ onDone }: { onDone?: () => void }) {
  const { t } = useI18n();
  const me = useMe();
  const { send, setMe } = useSession();
  const { pending, problem, run } = useSubmit();
  const [setup, setSetup] = useState<{ secret: string; otpauth_url: string }>();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [noApp, setNoApp] = useState(false);

  const begin = () => run(async () => {
    setSetup(await send("POST", "/me/two-factor", { current_password: password, ...(me.two_factor_enabled && { code }) }));
    setPassword("");
    setCode("");
  });
  const confirm = () => run(async () => {
    const next = await send<Me>("POST", "/me/two-factor/confirm", { code });
    onDone?.();
    await setMe(next);
  });

  if (!setup) {
    return (
      <Fields problem={problem}>
        <Field name="current_password" label={t("security.password.current")} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" autoCapitalize="none" />
        {me.two_factor_enabled && <CodeField label={t("two_factor.current_code")} value={code} onChangeText={setCode} />}
        <Button variant="primary" label={t("two_factor.next")} pending={pending} onPress={begin} />
      </Fields>
    );
  }
  return (
    <Fields problem={problem}>
      <Text style={type.body}>{t("two_factor.secret")}</Text>
      <Text selectable style={[type.strong, { color: colors.ink, letterSpacing: 1 }]}>{setup.secret.match(/.{1,4}/g)?.join(" ")}</Text>
      <Button label={t("two_factor.open")} onPress={() => { Linking.openURL(setup.otpauth_url).then(() => setNoApp(false), () => setNoApp(true)); }} />
      {noApp && <Notice tone="info">{t("two_factor.open.failed")}</Notice>}
      <CodeField label={t("two_factor.enter")} value={code} onChangeText={setCode} onSubmitEditing={confirm} />
      <Button variant="primary" label={t("two_factor.activate")} pending={pending} onPress={confirm} />
    </Fields>
  );
}
