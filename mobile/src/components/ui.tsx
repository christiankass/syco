import { useRouter } from "expo-router";
import { createContext, useContext, useState, type ReactNode } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiProblem } from "@/lib/api";
import { problemText, useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { colors, type } from "@/lib/theme";
import { Icon, type IconName } from "./icon";

/** Bandeau commun à tous les écrans connectés. */
export const ScreenAlert = createContext<ReactNode>(null);

type ScreenProps = { title: string; subtitle?: string; back?: boolean; action?: ReactNode; onRefresh?: () => Promise<unknown>; footer?: ReactNode; /** Le contenu défile lui-même. */ fixed?: boolean; children: ReactNode };

/** Écran connecté : en-tête, bandeau hors ligne, contenu défilant. */
export function Screen({ title, subtitle, back, action, onRefresh, footer, fixed, children }: ScreenProps) {
  const { t } = useI18n();
  const { offline } = useSession();
  const router = useRouter();
  const alert = useContext(ScreenAlert);
  const [refreshing, setRefreshing] = useState(false);
  const pull = onRefresh && (
    <RefreshControl refreshing={refreshing} tintColor={colors.brand} onRefresh={() => {
      setRefreshing(true);
      void onRefresh().finally(() => setRefreshing(false));
    }} />
  );
  return (
    <SafeAreaView style={styles.header} edges={["top", "left", "right"]}>
      <View style={styles.bar}>
        {back && (
          <Pressable accessibilityRole="button" accessibilityLabel={t("app.back")} onPress={() => router.back()} style={styles.round}>
            <Icon name="back" color={colors.body} />
          </Pressable>
        )}
        <View style={styles.fill}>
          <Text accessibilityRole="header" style={type.title}>{title}</Text>
          {subtitle ? <Text style={type.small}>{subtitle}</Text> : null}
        </View>
        {action}
      </View>
      {alert}
      {offline && (
        <View accessibilityLiveRegion="polite" style={styles.offline}>
          <Icon name="offline" size={18} color={colors.warn} />
          <Text style={[type.small, styles.offlineText]}>{t("app.offline")}</Text>
        </View>
      )}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.canvas}>
        {fixed ? children : <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" refreshControl={pull}>{children}</ScrollView>}
        {footer && <SafeAreaView edges={["bottom"]} style={styles.footer}>{footer}</SafeAreaView>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      {title && <Text accessibilityRole="header" style={type.heading}>{title}</Text>}
      {children}
    </View>
  );
}

export function Detail({ label, children }: { label: string; children: string }) {
  return (
    <View>
      <Text style={type.small}>{label}</Text>
      <Text style={[type.body, { color: colors.ink }]}>{children}</Text>
    </View>
  );
}

type ButtonProps = { label: string; onPress: () => void; variant?: "primary" | "secondary" | "danger" | "link"; pending?: boolean; accessibilityLabel?: string };

export function Button({ label, onPress, variant = "secondary", pending, accessibilityLabel }: ButtonProps) {
  const color = { primary: colors.white, secondary: colors.body, danger: colors.bad, link: colors.brand }[variant];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ busy: pending, disabled: pending }} disabled={pending} onPress={onPress}
      style={({ pressed }) => [styles.button, styles[variant], (pressed || pending) && styles.dim]}>
      {pending && <ActivityIndicator size="small" color={color} />}
      <Text style={[type.strong, styles.center, { color }]}>{label}</Text>
    </Pressable>
  );
}

export function Notice({ tone, children }: { tone: "ok" | "bad" | "info" | "warn"; children: string }) {
  const [background, color] = { ok: [colors.okTint, colors.ok], bad: [colors.badTint, colors.bad], info: [colors.brandTint, colors.brandDark], warn: [colors.warnTint, colors.warn] }[tone];
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.notice, { backgroundColor: background }]}>
      <Icon name={tone === "ok" ? "check" : "warning"} size={20} color={color} />
      <Text style={[type.body, styles.fill, { color }]}>{children}</Text>
    </View>
  );
}

export type Tone = "ok" | "bad" | "warn" | "info" | "neutral";
const tones: Record<Tone, [string, string, IconName]> = {
  ok: [colors.okTint, colors.ok, "check"], bad: [colors.badTint, colors.bad, "cross"], warn: [colors.warnTint, colors.warn, "clock"],
  info: [colors.brandTint, colors.brandDark, "clock"], neutral: [colors.line, colors.body, "clock"],
};

export function Badge({ tone, icon = tones[tone][2], children }: { tone: Tone; icon?: IconName; children: string }) {
  const [background, color] = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: background }]}>
      <Icon name={icon} size={12} color={color} />
      <Text style={[type.small, { color, fontFamily: type.strong.fontFamily }]}>{children}</Text>
    </View>
  );
}

/** État d'un formulaire : envoi en cours, erreur générale, erreurs par champ. */
export function useSubmit() {
  const [state, setState] = useState<{ pending: boolean; problem: unknown }>({ pending: false, problem: null });
  async function run(action: () => Promise<unknown>) {
    if (state.pending) return;
    setState({ pending: true, problem: null });
    try {
      await action();
      setState({ pending: false, problem: null });
    } catch (problem) {
      setState({ pending: false, problem });
    }
  }
  return { ...state, run };
}

const FieldErrors = createContext<Record<string, string[]>>({});

export function Fields({ problem, children }: { problem: unknown; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <FieldErrors value={problem instanceof ApiProblem ? problem.errors : {}}>
      {problem ? <Notice tone="bad">{problemText(problem, t)}</Notice> : null}
      {children}
    </FieldErrors>
  );
}

/** Ligne d'une liste, qui ouvre un écran. */
export function Row({ title, subtitle, aside, onPress, selected }: { title: string; subtitle?: string; aside?: ReactNode; onPress: () => void; selected?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.dim]}>
      <View style={styles.fill}>
        <Text style={type.strong}>{title}</Text>
        {subtitle ? <Text style={type.small}>{subtitle}</Text> : null}
      </View>
      {aside}
    </Pressable>
  );
}

/** Carte faite de lignes séparées par un trait. */
export function List({ title, children }: { title?: string; children: ReactNode[] }) {
  return (
    <View style={styles.list}>
      {title && <Text accessibilityRole="header" style={type.heading}>{title}</Text>}
      <View style={[styles.card, styles.rows]}>
        {children.map((child, index) => <View key={index} style={index > 0 && styles.separated}>{child}</View>)}
      </View>
    </View>
  );
}

export function Field({ name, label, hint, secureTextEntry, multiline, ...input }: { name: string; label: string; hint?: string } & TextInputProps) {
  const { t } = useI18n();
  const error = useContext(FieldErrors)[name]?.[0];
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={type.strong}>{label}</Text>
      <TextInput {...input} multiline={multiline} secureTextEntry={secureTextEntry && !visible} accessibilityLabel={input.accessibilityLabel ?? label} accessibilityHint={error ?? hint}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} placeholderTextColor={colors.muted}
        style={[type.body, styles.input, multiline && styles.area, focused && styles.focused, error ? styles.invalid : null]} />
      {secureTextEntry && (
        <Pressable accessibilityRole="button" onPress={() => setVisible(!visible)} style={styles.reveal}>
          <Text style={[type.small, { color: colors.brand }]}>{t(visible ? "login.hide" : "login.show")}</Text>
        </Pressable>
      )}
      {(error ?? hint) ? <Text style={[type.small, error ? { color: colors.bad } : null]}>{error ?? hint}</Text> : null}
    </View>
  );
}

export const CodeField = ({ name = "code", ...props }: { name?: string; label: string; value: string; onChangeText: (text: string) => void; onSubmitEditing?: () => void; autoFocus?: boolean }) => (
  <Field name={name} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} {...props} />
);

export const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  header: { flex: 1, backgroundColor: colors.white },
  bar: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 60, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.line },
  round: { width: 48, height: 48, alignItems: "center", justifyContent: "center", marginLeft: -12 },
  count: { position: "absolute", top: 4, right: 2, minWidth: 18, alignItems: "center", borderRadius: 9, paddingHorizontal: 4, backgroundColor: colors.brand },
  offline: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.warnTint },
  offlineText: { flex: 1, color: colors.warn, fontFamily: type.strong.fontFamily },
  canvas: { flex: 1, backgroundColor: colors.canvas },
  footer: { padding: 16, gap: 8, backgroundColor: colors.white, borderTopWidth: 1, borderColor: colors.line },
  content: { padding: 16, gap: 16, paddingBottom: 40, width: "100%", maxWidth: 640, alignSelf: "center" },
  card: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 16, gap: 12 },
  button: { minHeight: 48, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderRadius: 8, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10 },
  primary: { backgroundColor: colors.brand, borderColor: colors.brand },
  secondary: { backgroundColor: colors.white, borderColor: colors.edge },
  danger: { backgroundColor: colors.white, borderColor: colors.badEdge },
  link: { borderColor: "transparent" },
  dim: { opacity: 0.7 },
  notice: { flexDirection: "row", gap: 12, borderRadius: 12, padding: 14 },
  badge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  field: { gap: 6 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.edge, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: colors.white },
  area: { minHeight: 200, textAlignVertical: "top" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 10 },
  list: { gap: 8 },
  rows: { paddingVertical: 0, gap: 0 },
  separated: { borderTopWidth: 1, borderColor: colors.line },
  focused: { borderColor: colors.brand, borderWidth: 2, paddingHorizontal: 11, paddingVertical: 9 },
  invalid: { borderColor: colors.bad },
  reveal: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
});
