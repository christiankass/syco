"use client";

import { useRouter } from "next/navigation";
import useSWR from "swr";
import { Field, Form } from "@/components/form";
import { Guard } from "@/components/guard";
import { Card, Loading, PageHeader } from "@/components/ui";
import { api, ApiProblem, call, syncHeaders } from "@/lib/api";
import { today } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { toContent } from "@/lib/rich-text";
import { useSession } from "@/lib/session";

export default function NewReportPage() {
  return <Guard permission="reports.write"><NewReport /></Guard>;
}

function NewReport() {
  const { t } = useI18n();
  const { me } = useSession();
  const router = useRouter();
  const { data: template, error, mutate } = useSWR("report-template", () => call(api.GET("/report-templates")));
  const now = today(me.active_organization.timezone);
  return (
    <div className="flex max-w-xl flex-col gap-5">
      <PageHeader title={t("report.new")} subtitle={t("report.new.subtitle")} back={{ href: "/rapports", label: t("nav.reports") }} />
      {!template ? <Loading error={error} retry={() => void mutate()} /> : (
        <Card>
          <Form submitLabel={t("report.start")} onSave={async (values) => {
            const id = crypto.randomUUID();
            try {
              await call(api.PUT("/reports/{report_id}", { params: { path: { report_id: id }, header: syncHeaders() }, body: {
                base_version: null, report_date: values.text("report_date"), template_id: template.id, mission_title: values.text("mission_title"),
                sections: template.sections.map(({ section_key }) => ({ section_key, content: toContent("") })), attachments: [],
              } }));
              router.push(`/rapports/${id}/modifier`);
            } catch (problem) {
              const existing = problem instanceof ApiProblem ? problem.conflict.existing_report_id : undefined;
              if (!existing) throw problem;
              router.push(`/rapports/${existing}`); // le rapport de ce jour existe déjà : on l'ouvre
            }
          }}>
            <Field name="report_date" type="date" label={t("report.date")} defaultValue={now} max={now} />
            <Field name="mission_title" label={t("report.mission")} maxLength={255} />
          </Form>
        </Card>
      )}
    </div>
  );
}
