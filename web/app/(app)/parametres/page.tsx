"use client";

import { AgreementBadge, AgreementDetails } from "@/components/agreement";
import { Guard } from "@/components/guard";
import { SettingsCards } from "@/components/settings";
import { ButtonLink, Card, Detail, Loading, PageHeader } from "@/components/ui";
import { usePartnerships } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function SettingsPage() {
  const { t } = useI18n();
  const { me, can } = useSession();
  const organization = me.active_organization;
  return (
    <Guard permission="structures.manage">
      <PageHeader title={t("nav.settings")} subtitle={organization.name}>
        {can("organizations.manage") && <ButtonLink href="/parametres/zones" icon="structure">{t("import.zones")}</ButtonLink>}
      </PageHeader>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <SettingsCards organization={organization} />
        {organization.kind === "partner" && <OwnAgreement />}
      </div>
    </Guard>
  );
}

/** Le partenaire lit son accord ; seul le COUSP le modifie. */
function OwnAgreement() {
  const { t } = useI18n();
  const { data, error, mutate } = usePartnerships();
  if (!data) return <Card title={t("agreement.partner")}><Loading error={error} retry={() => void mutate()} /></Card>;
  const agreement = data[0];
  return (
    <Card title={t("agreement.partner")} aside={<AgreementBadge agreement={agreement} />}>
      {agreement ? (
        <AgreementDetails agreement={agreement}>
          <Detail label={t("agreement.share")}>{t(agreement.share_reports ? `agreement.from.${agreement.shared_from_status}` : "app.no")}</Detail>
          <Detail label={t("agreement.chat")}>{t(agreement.allow_messaging ? "app.yes" : "app.no")}</Detail>
        </AgreementDetails>
      ) : (
        <p className="leading-normal">{t("agreement.partner.none")}</p>
      )}
    </Card>
  );
}
