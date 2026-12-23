import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Icon } from "@/components/icon";
import { Field, List, Row, Screen } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { headOf } from "@/lib/report-store";
import { useReports } from "@/lib/reports";
import { colors } from "@/lib/theme";

const SHOWN = 40;
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export default function ZoneScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { store, reports, settings } = useReports();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const report = reports.find((item) => item.id === id);
  const current = report && headOf(report).zone_id;
  const zones = settings?.zones ?? [];
  const names = new Map(zones.map((zone) => [zone.id, zone.name]));
  const found = zones.filter((zone) => plain(zone.name).includes(plain(search.trim()))).slice(0, SHOWN);
  const choices = [{ id: null, name: t("report.no_zone"), parent_id: null }, ...found];
  return (
    <Screen back title={t("report.zone")}>
      <Field name="search" label={t("app.search")} value={search} onChangeText={setSearch} autoCorrect={false} />
      <List>
        {choices.map((zone) => (
          <Row key={zone.id} title={zone.name} subtitle={zone.parent_id ? names.get(zone.parent_id) : undefined} selected={zone.id === current} aside={zone.id === current && <Icon name="check" color={colors.brand} />}
            onPress={() => { store.edit(id, { zone_id: zone.id }); router.back(); }} />
        ))}
      </List>
    </Screen>
  );
}
