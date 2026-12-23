"use client";

import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export default function ErrorPage({ reset }: { reset: () => void }) {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl">{t("app.crash")}</h1>
      <Button onClick={reset}>{t("app.retry")}</Button>
    </main>
  );
}
