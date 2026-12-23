import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { Icon } from "@/components/icon";
import { Button, Card, Detail, Field, Fields, Notice, Screen, styles as ui, useSubmit } from "@/components/ui";
import { ApiProblem, type Me } from "@/lib/api";
import { useChats } from "@/lib/chats";
import { problemText, useI18n } from "@/lib/i18n";
import { useOrganizationSwitch } from "@/lib/organization";
import { isUnsent } from "@/lib/report-store";
import { useReports } from "@/lib/reports";
import { useMe, useSession } from "@/lib/session";
import { colors, type } from "@/lib/theme";

export default function ProfileScreen() {
  const { t } = useI18n();
  const me = useMe();
  const { send, setMe, signOut, refresh, offline } = useSession();
  const { reports } = useReports();
  const { outgoing } = useChats();
  const switchOrganization = useOrganizationSwitch();
  const unsent = reports.filter(isUnsent).length + outgoing.filter((item) => item.written_at).length;
  const router = useRouter();
  const phone = useSubmit();
  const setting = useSubmit();
  const [number, setNumber] = useState(me.phone ?? "");
  const [saved, setSaved] = useState(false);

  const name = `${me.first_name} ${me.last_name}`;
  const place = [me.active_organization.name, me.assignment?.department.name, me.assignment?.team?.name].filter(Boolean).join(", ");
  const change = (body: Partial<Me>) => setting.run(async () => setMe(await send<Me>("PATCH", "/me", body)));
  const switchTo = (organization_id: string) => setting.run(() => switchOrganization(organization_id));
  const network = setting.problem instanceof ApiProblem && setting.problem.code === "NETWORK";

  return (
    <Screen back title={t("profile.title")} subtitle={name} onRefresh={refresh}>
      <Card>
        <View style={styles.person}>
          <View style={styles.avatar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Text style={[type.heading, { color: colors.brandDark }]}>{`${me.first_name[0] ?? ""}${me.last_name[0] ?? ""}`.toUpperCase()}</Text>
          </View>
          <View style={ui.fill}>
            <Text style={type.heading}>{name}</Text>
            <Text style={type.small}>{[me.job_title, me.employee_number && t("profile.number", { number: me.employee_number })].filter(Boolean).join(", ") || me.email}</Text>
          </View>
        </View>
        <Detail label={t("profile.assignment")}>{place}</Detail>
        {me.assignment?.zone && <Detail label={t("profile.zone")}>{me.assignment.zone.name}</Detail>}
        <Fields problem={phone.problem}>
          <Field name="phone" label={t("profile.phone")} value={number} onChangeText={(text) => { setNumber(text); setSaved(false); }} keyboardType="phone-pad" autoComplete="tel" maxLength={30} />
          {saved && <Notice tone="ok">{t("app.saved")}</Notice>}
          {number.trim() !== (me.phone ?? "") && (
            <Button label={t("app.save")} pending={phone.pending} onPress={() => phone.run(async () => {
              await setMe(await send<Me>("PATCH", "/me", { phone: number.trim() || null }));
              setSaved(true);
            })} />
          )}
        </Fields>
      </Card>

      {setting.problem ? <Notice tone="bad">{network ? t("profile.needs_network") : problemText(setting.problem, t)}</Notice> : null}
      <Card>
        <View style={styles.row}>
          <View style={ui.fill}>
            <Text style={type.strong}>{t("profile.available")}</Text>
            <Text style={type.small}>{t("profile.available.hint")}</Text>
          </View>
          <Switch accessibilityLabel={t("profile.available")} value={me.availability === "available"} disabled={setting.pending} trackColor={{ true: colors.brand, false: colors.muted }} thumbColor={colors.white}
            onValueChange={(on) => void change({ availability: on ? "available" : "unavailable" })} />
        </View>
      </Card>
      <Choices title={t("profile.language")} value={me.language} disabled={setting.pending} onChange={(language) => void change({ language })} options={[{ value: "fr", label: "Français" }, { value: "en", label: "English" }]} />
      {me.organizations.length > 1 && (
        <Choices title={t("profile.organization")} value={me.active_organization.id} disabled={setting.pending} onChange={(id) => void switchTo(id)} options={me.organizations.map(({ id, name: label }) => ({ value: id, label }))} />
      )}
      <Pressable accessibilityRole="button" onPress={() => router.push("/securite")} style={({ pressed }) => [ui.card, styles.row, pressed && ui.dim]}>
        <Icon name="lock" color={colors.muted} />
        <View style={ui.fill}>
          <Text style={type.strong}>{t("profile.security")}</Text>
          <Text style={type.small}>{t("profile.security.hint")}</Text>
        </View>
        <Icon name="right" size={18} color={colors.muted} />
      </Pressable>
      <Button variant="danger" label={t("profile.logout")} onPress={() => Alert.alert(t("profile.logout"), [unsent > 0 && t("profile.logout.unsent", { count: unsent }), t(offline ? "profile.logout.offline" : "profile.logout.confirm")].filter(Boolean).join("\n\n"), [
        { text: t("app.cancel"), style: "cancel" }, { text: t("profile.logout"), style: "destructive", onPress: () => void signOut() },
      ])} />
    </Screen>
  );
}

function Choices<T extends string>({ title, value, options, disabled, onChange }: { title: string; value: T; options: { value: T; label: string }[]; disabled: boolean; onChange: (value: T) => void }) {
  return (
    <Card title={title}>
      <View accessibilityRole="radiogroup" accessibilityLabel={title}>
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked, disabled }} disabled={disabled || checked} onPress={() => onChange(option.value)} style={[styles.row, styles.choice]}>
              <View style={[styles.radio, checked && styles.radioOn]} />
              <Text style={[type.body, ui.fill]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  person: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.brandTint },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  choice: { minHeight: 48 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.muted },
  radioOn: { borderWidth: 7, borderColor: colors.brand },
});
