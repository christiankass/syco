import { useRouter } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { Icon } from "@/components/icon";
import { PublicScreen } from "@/components/public";
import { Button, CodeField, Field, Fields, Notice, styles, useSubmit } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { colors, type } from "@/lib/theme";

export default function SignInScreen() {
  const { t } = useI18n();
  const { signIn, ended } = useSession();
  const router = useRouter();
  const { pending, problem, run } = useSubmit();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<string>();

  if (challenge) return <CodeStep challenge={challenge} onRestart={() => setChallenge(undefined)} />;
  const submit = () => run(async () => {
    const step = await signIn(email.trim(), password);
    setPassword("");
    setChallenge(step?.challenge);
  });
  return (
    <PublicScreen footer={<><Icon name="offline" color={colors.muted} /><Text style={[type.small, styles.fill]}>{t("login.first")}</Text></>}>
      {ended && !problem && <Notice tone="info">{t(`login.ended.${ended}`)}</Notice>}
      <Fields problem={problem}>
        <Field name="email" label={t("login.email")} value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" textContentType="username" autoCapitalize="none" autoCorrect={false} />
        <Field name="password" label={t("login.password")} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" autoCapitalize="none" onSubmitEditing={submit} />
        <Button variant="primary" label={t("login.submit")} pending={pending} onPress={submit} />
      </Fields>
      <Button variant="link" label={t("login.forgot")} onPress={() => router.push("/mot-de-passe-oublie")} />
    </PublicScreen>
  );
}

function CodeStep({ challenge, onRestart }: { challenge: string; onRestart: () => void }) {
  const { t } = useI18n();
  const { confirmCode } = useSession();
  const { pending, problem, run } = useSubmit();
  const [code, setCode] = useState("");
  const submit = () => run(() => confirmCode(challenge, code));
  return (
    <PublicScreen footer={<Text style={[type.small, styles.fill]}>{t("login.code.lost")}</Text>}>
      <Text accessibilityRole="header" style={type.heading}>{t("login.code.title")}</Text>
      <Text style={type.body}>{t("login.code.help")}</Text>
      <Fields problem={problem}>
        <CodeField label={t("login.code")} value={code} onChangeText={setCode} onSubmitEditing={submit} autoFocus />
        <Button variant="primary" label={t("login.code.submit")} pending={pending} onPress={submit} />
      </Fields>
      <Button variant="link" label={t("login.restart")} onPress={onRestart} />
    </PublicScreen>
  );
}
