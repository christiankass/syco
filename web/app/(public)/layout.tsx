"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";

export default function PublicLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="flex w-full max-w-[400px] flex-col gap-5">
        <div className="text-center">
          <p className="text-[28px] leading-snug font-bold text-ink">SYCO</p>
          <p className="text-[15px] leading-normal text-muted">{t("app.tagline.full")}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
