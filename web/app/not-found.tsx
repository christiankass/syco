"use client";

import { ButtonLink } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export default function NotFound() {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl">{t("app.not_found")}</h1>
      <ButtonLink href="/">{t("app.home")}</ButtonLink>
    </main>
  );
}
