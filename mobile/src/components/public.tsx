import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useI18n } from "@/lib/i18n";
import { colors, type } from "@/lib/theme";
import { Network } from "./network";
import { styles as ui } from "./ui";

/** Cadre des écrans d'avant la connexion. */
export function PublicScreen({ footer, children }: { footer?: ReactNode; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.screen}>
      <StatusBar style="light" />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.page}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.band}>
            <Network />
            <View style={styles.column}>
              <Text style={styles.brand}>SYCO</Text>
              <Text style={[type.body, styles.tagline]}>{t("app.tagline")}</Text>
            </View>
          </View>
          <SafeAreaView edges={["bottom"]} style={[styles.column, styles.body]}>
            {children}
            {footer && <View style={styles.footer}>{footer}</View>}
          </SafeAreaView>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.brandDeep },
  page: { ...ui.fill, backgroundColor: colors.white },
  content: { flexGrow: 1 },
  band: { overflow: "hidden", paddingTop: 44, paddingBottom: 28, backgroundColor: colors.brandDeep },
  column: { width: "100%", maxWidth: 480, alignSelf: "center", paddingHorizontal: 24 },
  body: { flexGrow: 1, gap: 16, paddingTop: 24, paddingBottom: 24 },
  brand: { ...type.title, fontSize: 36, lineHeight: 46, color: colors.white },
  tagline: { color: colors.white, opacity: 0.85 },
  footer: { marginTop: "auto", flexDirection: "row", gap: 12, backgroundColor: colors.canvas, borderRadius: 16, padding: 16 },
});
