import type { Metadata } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { I18nProvider } from "@/lib/i18n";
import "./globals.css";

export const metadata: Metadata = {
  title: "SYCO",
  description: "Rapports et communication du COUSP et de ses partenaires",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Avant la connexion, la langue suit le navigateur. Lire les en-têtes rend aussi la page dynamique, ce qu'exige le nonce.
  const languages = (await headers()).get("accept-language") ?? "";
  const locale = languages.toLowerCase().match(/\b(fr|en)\b/)?.[1] === "en" ? "en" : "fr";
  return (
    <html lang={locale}>
      <body>
        <I18nProvider initial={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
