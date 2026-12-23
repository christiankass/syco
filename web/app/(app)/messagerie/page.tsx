"use client";

import { useI18n } from "@/lib/i18n";

export default function ChatHome() {
  const { t } = useI18n();
  return <p className="flex h-full items-center justify-center bg-canvas p-6 text-center text-muted">{t("chat.choose")}</p>;
}
