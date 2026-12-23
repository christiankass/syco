"use client";

import type { ReactNode } from "react";
import { Network } from "@/components/network";
import { useI18n } from "@/lib/i18n";

export default function PublicLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <header className="relative overflow-hidden bg-brand-deep px-6 pt-10 pb-20 text-white lg:flex lg:w-[54%] lg:flex-col lg:justify-between lg:gap-8 lg:p-12">
        <Network className="absolute -top-26 -right-24 w-80 opacity-60 lg:static lg:min-h-0 lg:w-full lg:flex-1 lg:basis-0 lg:opacity-100" />
        <div className="rise relative mx-auto w-full max-w-[400px] lg:mx-0 lg:max-w-none">
          <p className="text-4xl leading-tight font-bold tracking-tight lg:text-7xl lg:leading-none">SYCO</p>
          <p className="mt-1 text-[15px] leading-normal text-balance text-white/85 lg:mt-4 lg:text-xl">{t("app.tagline")}</p>
        </div>
      </header>
      <main className="relative flex flex-1 justify-center px-6 pb-8 max-lg:-mt-12 lg:items-center lg:py-12">
        <div className="rise flex w-full max-w-[400px] flex-col gap-5 [animation-delay:120ms]">{children}</div>
      </main>
    </div>
  );
}
