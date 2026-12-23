"use client";

import type { User } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Badge } from "./ui";

export function UserBadge({ user }: { user: User }) {
  const { t } = useI18n();
  if (!user.is_active) return <Badge tone="bad">{t("users.state.suspended")}</Badge>;
  return user.invitation_pending ? <Badge tone="neutral">{t("users.state.invited")}</Badge> : <Badge tone="ok">{t("users.state.active")}</Badge>;
}
