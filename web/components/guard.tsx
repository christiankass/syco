"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { ButtonLink, Notice } from "./ui";

/** Masque une page réservée. Le serveur contrôle de toute façon chaque demande. */
export function Guard({ permission, children }: { permission: string; children: ReactNode }) {
  return useSession().can(permission) ? children : <NoAccess />;
}

export function NoAccess() {
  const { t } = useI18n();
  return (
    <div className="flex max-w-xl flex-col items-start gap-4">
      <Notice tone="info">{t("app.not_found")}</Notice>
      <ButtonLink href="/">{t("app.home")}</ButtonLink>
    </div>
  );
}
