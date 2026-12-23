"use client";

import { useSWRConfig } from "swr";
import { Guard } from "@/components/guard";
import { ImportList } from "@/components/import";
import { Card, Loading, PageHeader, Table } from "@/components/ui";
import { api, call } from "@/lib/api";
import { useZones } from "@/lib/data";
import { useI18n } from "@/lib/i18n";

const MODEL = [["Code", "Nom", "Type", "Province"], ["KN", "Kinshasa", "Province", ""], ["KN-01", "Exemple", "Zone de santé", "KN"]];

export default function ZonesPage() {
  const { t } = useI18n();
  const { mutate } = useSWRConfig();
  return (
    <Guard permission="organizations.manage">
      <div className="flex max-w-3xl flex-col gap-5">
        <PageHeader title={t("import.zones")} back={{ href: "/parametres", label: t("nav.settings") }} />
        <ImportList model={MODEL} modelName="modele-zones.csv" help={t("import.zones.help")}
          fields={{ code: "import.zones.code", name: "users.name", type: "import.zones.type", parent: "import.zones.parent" }}
          send={async (content, dry_run) => {
            const result = await call(api.POST("/zones/import", { body: { content, dry_run } }));
            if (!dry_run) await mutate("zones");
            return result;
          }}
          ready={({ created, updated }) => t("import.zones.ready", { created, updated: updated ?? 0 })} done={({ created, updated }) => t("import.zones.done", { created, updated: updated ?? 0 })} />
        <KnownZones />
      </div>
    </Guard>
  );
}

function KnownZones() {
  const { t } = useI18n();
  const { data, error, mutate } = useZones();
  if (!data) return <Loading error={error} retry={() => void mutate()} />;
  return (
    <Card title={t("import.zones.known", { count: data.length })} flush={data.length > 0}>
      {data.length === 0 ? <p>{t("import.zones.none")}</p> : (
        <div className="max-h-96 overflow-auto" tabIndex={0} role="region" aria-label={t("import.zones.known", { count: data.length })}>
          <Table caption={t("import.zones")} columns={[{ label: t("users.name") }, { label: t("import.zones.type") }]} rows={data.map((zone) => ({ key: zone.id, cells: [zone.name, t(`zone.${zone.zone_type}`)] }))} />
        </div>
      )}
    </Card>
  );
}
