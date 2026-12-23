import { Text } from "react-native";
import { TwoFactorSetup } from "@/components/two-factor";
import { Button, Card, Screen } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { type } from "@/lib/theme";

/** Imposé aux administrateurs et aux coordonnateurs avant tout accès aux données. */
export default function RequiredTwoFactorScreen() {
  const { t } = useI18n();
  const { signOut } = useSession();
  return (
    <Screen title={t("two_factor.required.title")}>
      <Card>
        <Text style={type.body}>{t("two_factor.required")}</Text>
        <TwoFactorSetup />
      </Card>
      <Button variant="link" label={t("profile.logout")} onPress={() => void signOut()} />
    </Screen>
  );
}
