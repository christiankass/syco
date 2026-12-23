import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { TwoFactorSetup } from "@/components/two-factor";
import { Badge, Button, Card, Field, Fields, Notice, Screen, styles as ui, useSubmit } from "@/components/ui";
import type { Schemas } from "@/lib/api";
import { formatMoment } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { useMe, useSession } from "@/lib/session";
import { colors, type } from "@/lib/theme";
import { deviceId } from "@/lib/vault";

type Login = { succeeded: boolean; created_at: string; ip_address?: string | null };

export default function SecurityScreen() {
  const { t } = useI18n();
  return (
    <Screen back title={t("security.title")}>
      <SecondFactor />
      <Password />
      <Activity />
    </Screen>
  );
}

function SecondFactor() {
  const { t } = useI18n();
  const me = useMe();
  const [open, setOpen] = useState(false);
  return (
    <Card title={t("two_factor.title")}>
      <View style={styles.row}>
        <Text style={[type.body, ui.fill]}>{t(me.two_factor_enabled ? "two_factor.on" : "two_factor.off")}</Text>
        <Badge tone={me.two_factor_enabled ? "ok" : "neutral"}>{t(me.two_factor_enabled ? "app.on" : "app.off")}</Badge>
      </View>
      {open && <TwoFactorSetup onDone={() => setOpen(false)} />}
      <Button label={t(open ? "app.cancel" : me.two_factor_enabled ? "two_factor.change" : "two_factor.start")} onPress={() => setOpen(!open)} />
    </Card>
  );
}

function Password() {
  const { t } = useI18n();
  const { send } = useSession();
  const { pending, problem, run } = useSubmit();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [done, setDone] = useState(false);
  return (
    <Card title={t("security.password")}>
      {done && <Notice tone="ok">{t("security.password.done")}</Notice>}
      <Fields problem={problem}>
        <Field name="current_password" label={t("security.password.current")} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" autoCapitalize="none" />
        <Field name="password" label={t("security.password.new")} hint={t("security.password.hint")} value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" autoCapitalize="none" />
        <Button label={t("security.password.submit")} pending={pending} onPress={() => {
          setDone(false);
          void run(async () => {
            await send("PUT", "/me/password", { current_password: current, password: next });
            setCurrent("");
            setNext("");
            setDone(true);
          });
        }} />
      </Fields>
    </Card>
  );
}

function Activity() {
  const { t, locale } = useI18n();
  const { active_organization: organization } = useMe();
  const { send, signOut } = useSession();
  const [data, setData] = useState<{ own: string; devices: Schemas["Device"][]; logins: Login[] }>();
  const [failure, setFailure] = useState<unknown>(null);

  const load = useCallback(() => Promise.all([deviceId(), send<{ data: Schemas["Device"][] }>("GET", "/me/devices"), send<{ data: Login[] }>("GET", "/me/logins?limit=5")])
    .then(([own, devices, logins]) => { setData({ own, devices: devices.data, logins: logins.data }); setFailure(null); }, setFailure), [send]);
  useEffect(() => { void load(); }, [load]);

  const revoke = (id: string) => send("DELETE", `/me/devices/${encodeURIComponent(id)}`).then(load, setFailure);
  const ask = (id: string, own: boolean) => Alert.alert(t("security.device.revoke"), t(own ? "profile.logout.confirm" : "security.device.confirm"), [
    { text: t("app.cancel"), style: "cancel" },
    { text: t("security.device.revoke"), style: "destructive", onPress: () => void (own ? signOut() : revoke(id)) },
  ]);
  const when = (date: string) => formatMoment(date, organization.timezone, locale, t);

  return (
    <>
      {failure !== null && (
        <Card>
          <Notice tone="bad">{problemText(failure, t)}</Notice>
          <Button label={t("app.retry")} onPress={() => void load()} />
        </Card>
      )}
      {!data && failure === null && <Text style={[type.body, ui.center]}>{t("app.loading")}</Text>}
      {data && (
        <>
          <Card title={t("security.devices")}>
            {data.devices.map((device) => (
              <Line key={device.id} title={t(device.id === data.own ? "security.device.this" : `security.device.${device.platform}`)} note={t("security.device.seen", { date: when(device.last_seen_at) })}>
                {device.revoked_at ? <Badge tone="neutral">{t("security.device.revoked")}</Badge> : <Button label={t("security.device.revoke")} onPress={() => ask(device.id, device.id === data.own)} />}
              </Line>
            ))}
          </Card>
          <Card title={t("security.logins")}>
            {data.logins.map((login, index) => (
              <Line key={index} title={when(login.created_at)} note={login.ip_address ?? ""}>
                <Badge tone={login.succeeded ? "ok" : "bad"}>{t(login.succeeded ? "security.login.ok" : "security.login.failed")}</Badge>
              </Line>
            ))}
          </Card>
        </>
      )}
    </>
  );
}

function Line({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <View style={[styles.row, styles.line]}>
      <View style={ui.fill}>
        <Text style={type.strong}>{title}</Text>
        {note ? <Text style={type.small}>{note}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  line: { borderTopWidth: 1, borderColor: colors.line, paddingTop: 12 },
});
