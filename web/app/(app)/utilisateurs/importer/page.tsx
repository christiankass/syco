"use client";

import { Guard } from "@/components/guard";
import { ImportList } from "@/components/import";
import { PageHeader } from "@/components/ui";
import { api, call } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

const MODEL = [
  ["Prénom", "Nom", "Postnom", "Adresse électronique", "Téléphone", "Matricule", "Fonction", "Rôle", "Service", "Équipe", "Zone"],
  ["Grâce", "Ngoma", "Mbuyi", "grace.ngoma@example.org", "+243 810 000 000", "M-0001", "Épidémiologiste", "Agent de terrain", "", "", ""],
];

export default function ImportUsersPage() {
  const { t } = useI18n();
  const { me } = useSession();
  return (
    <Guard permission="users.manage">
      <div className="flex max-w-3xl flex-col gap-5">
        <PageHeader title={t("import.users")} subtitle={me.active_organization.name} back={{ href: "/utilisateurs", label: t("nav.users") }} />
        <ImportList model={MODEL} modelName="modele-utilisateurs.csv" help={t("import.users.help")}
          fields={{
            first_name: "users.first_name", last_name: "users.last_name", middle_name: "users.middle_name", email: "login.email", phone: "users.phone",
            employee_number: "users.employee_number", job_title: "users.job_title", role: "users.role", department: "users.department", team: "users.team", zone: "report.zone",
          }}
          send={(content, dry_run) => call(api.POST("/users/import", { body: { content, dry_run } }))}
          ready={({ rows }) => t("import.users.ready", { count: rows })} done={({ created }) => t("import.users.done", { count: created })} />
      </div>
    </Guard>
  );
}
