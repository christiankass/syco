"use client";

import type { ReactNode } from "react";
import type { Partnership } from "@/lib/api";
import { agreementState, formatDay, today, type AgreementState } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { Badge, Detail, type Tone } from "./ui";

const tones: Record<AgreementState, Tone> = { none: "neutral", active: "ok", expiring: "warn", upcoming: "neutral", ended: "bad" };

export function AgreementBadge({ agreement, suspended }: { agreement?: Partnership; suspended?: boolean }) {
  const { t } = useI18n();
  const { me } = useSession();
  if (suspended) return <Badge tone="bad">{t("agreement.suspended")}</Badge>;
  const state = agreementState(agreement, today(me.active_organization.timezone));
  return <Badge tone={tones[state]}>{t(`agreement.${state}`)}</Badge>;
}

export function AgreementDetails({ agreement, children }: { agreement: Partnership; children?: ReactNode }) {
  const { t, locale } = useI18n();
  const start = formatDay(agreement.starts_on, locale);
  return (
    <dl className="flex flex-col gap-3.5">
      <Detail label={t("agreement.period")}>
        {agreement.ends_on ? t("agreement.period.closed", { start, end: formatDay(agreement.ends_on, locale) }) : t("agreement.period.open", { start })}
      </Detail>
      {children}
      <Detail label={t("agreement.end")}>{t("agreement.end.text")}</Detail>
      {agreement.approved_by && <Detail label={t("agreement.approved_by")}>{agreement.approved_by.name}</Detail>}
    </dl>
  );
}
