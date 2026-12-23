import { useRouter } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { PublicScreen } from "@/components/public";
import { Button, Field, Fields, Notice, useSubmit } from "@/components/ui";
import { request } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { type } from "@/lib/theme";

/** Le lien reçu par e-mail s'ouvre sur le site web, où la personne choisit son mot de passe. */
export default function ForgotPasswordScreen() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { pending, problem, run } = useSubmit();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string>();
  const submit = () => run(async () => {
    await request("POST", "/auth/password/forgot", { language: locale, body: { email: email.trim() } });
    setSentTo(email.trim());
  });
  return (
    <PublicScreen>
      <Text accessibilityRole="header" style={type.heading}>{t("login.forgot")}</Text>
      {sentTo ? <Notice tone="ok">{t("forgot.sent", { email: sentTo })}</Notice> : (
        <Fields problem={problem}>
          <Text style={type.body}>{t("forgot.help")}</Text>
          <Field name="email" label={t("login.email")} value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" autoCapitalize="none" autoCorrect={false} onSubmitEditing={submit} />
          <Button variant="primary" label={t("forgot.submit")} pending={pending} onPress={submit} />
        </Fields>
      )}
      <Button variant="link" label={t("login.restart")} onPress={() => router.back()} />
    </PublicScreen>
  );
}
