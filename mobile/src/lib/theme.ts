import type { TextStyle } from "react-native";

/** Couleurs des maquettes validées, identiques au site web. */
export const colors = {
  brand: "#0A58CA", brandDark: "#08468F", brandTint: "#EEF4FF", brandDeep: "#06336B", signal: "#FFC53D",
  ink: "#101828", body: "#344054", muted: "#475467",
  line: "#EAECF0", edge: "#D0D5DD", canvas: "#F9FAFB", white: "#FFFFFF",
  ok: "#067647", okTint: "#ECFDF3", warn: "#B54708", warnTint: "#FFFAEB", bad: "#B42318", badTint: "#FEF3F2", badEdge: "#FDA29B",
};

/** Android ne choisit pas la graisse d'une police ajoutée : chaque graisse a son nom. */
export const font = { regular: "Inter_400Regular", semibold: "Inter_600SemiBold", bold: "Inter_700Bold" };

export const type = {
  title: { fontFamily: font.bold, fontSize: 20, lineHeight: 28, color: colors.ink },
  heading: { fontFamily: font.bold, fontSize: 16, lineHeight: 24, color: colors.ink },
  strong: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21, color: colors.ink },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 22, color: colors.body },
  small: { fontFamily: font.regular, fontSize: 13, lineHeight: 19, color: colors.muted },
} satisfies Record<string, TextStyle>;
