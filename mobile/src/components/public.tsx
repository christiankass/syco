import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useI18n } from "@/lib/i18n";
import { colors, type } from "@/lib/theme";
import { styles as ui } from "./ui";

/** Cadre des écrans d'avant la connexion. */
export function PublicScreen({ footer, children }: { footer?: ReactNode; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <SafeAreaView style={ui.header}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={ui.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View>
            <Text style={styles.brand}>SYCO</Text>
            <Text style={[type.body, { color: colors.muted }]}>{t("app.tagline")}</Text>
          </View>
          {children}
          {footer && <View style={styles.footer}>{footer}</View>}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, gap: 16, paddingHorizontal: 24, paddingTop: 48, paddingBottom: 24, width: "100%", maxWidth: 480, alignSelf: "center" },
  brand: { ...type.title, fontSize: 28, lineHeight: 38 },
  footer: { marginTop: "auto", flexDirection: "row", gap: 12, backgroundColor: colors.canvas, borderRadius: 16, padding: 16 },
});
