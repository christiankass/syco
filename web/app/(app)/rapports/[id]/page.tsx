"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import { Confirm, Form, TextArea } from "@/components/form";
import { ExportButtons } from "@/components/export";
import { NoAccess } from "@/components/guard";
import { ReportBody, ReportHistory, StatusBadge } from "@/components/report";
import { Button, ButtonLink, Card, Detail, Loading, Modal, Notice, PageHeader } from "@/components/ui";
import { api, call, syncHeaders } from "@/lib/api";
import { useReport } from "@/lib/data";
import { formatDay, formatMoment } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSeen } from "@/lib/notifications";
import { useSession } from "@/lib/session";

export default function ReportPage() {
  const { t, locale } = useI18n();
  const { me, can } = useSession();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const params = { path: { report_id: id } };
  const { data: report, error, mutate } = useReport(id);
  useSeen(id, report !== undefined);
  const [asking, setAsking] = useState<"delete" | "reopen">();
  const mine = report?.author.id === me.id;
  const open = report?.status === "submitted" || report?.status === "in_review";
  // Le serveur dit seul si la décision m'appartient
  const { data: waiting } = useSWR(report && open && !mine && can("reports.validate") ? ["awaiting", id, report.version] : null, () =>
    call(api.GET("/reports", { params: { query: { awaiting_my_review: true, author_id: report?.author.id, from: report?.report_date, to: report?.report_date } } })));

  if (!report) return error?.status === 404 ? <NoAccess /> : <Loading error={error} retry={() => void mutate()} />;
  const editable = mine && (report.status === "draft" || report.status === "correction_requested");
  const day = formatDay(report.report_date, locale);
  const place = [report.zone?.name, report.location_name].filter(Boolean).join(", ");
  return (
    <>
      <PageHeader title={report.reference ?? t("report.title", { date: day })} back={{ href: "/rapports", label: t("nav.reports") }}
        subtitle={`${t("report.byline", { author: report.author.name, organization: report.organization.name })} · ${t("report.title", { date: day }).toLowerCase()}`}>
        <span className="flex items-center"><StatusBadge status={report.status} /></span>
        <ExportButtons kind="report" formats={["pdf"]} reportId={id} />
        {mine && report.status === "draft" && <Button variant="danger" onClick={() => setAsking("delete")}>{t("report.delete")}</Button>}
        {editable && <ButtonLink href={`/rapports/${id}/modifier`} variant="primary" icon="edit">{t(report.status === "draft" ? "report.edit" : "report.correct")}</ButtonLink>}
        {waiting?.data.some((item) => item.id === id) && <ButtonLink href={`/validation?rapport=${id}`} variant="primary" icon="review">{t("report.review")}</ButtonLink>}
        {!mine && can("reports.reopen") && report.organization.id === me.active_organization.id && (report.status === "validated" || report.status === "rejected")
          && <Button onClick={() => setAsking("reopen")}>{t("report.reopen")}</Button>}
      </PageHeader>
      {report.status_reason && (report.status === "correction_requested" || report.status === "rejected") && (
        <Notice tone={report.status === "rejected" ? "bad" : "warn"}>
          <p className="font-semibold">{t(report.status === "rejected" ? "report.rejection" : "report.correction")}</p>
          <p className="whitespace-pre-line">{report.status_reason}</p>
        </Notice>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-[1fr_300px]">
        <Card><ReportBody report={report} /></Card>
        <div className="flex flex-col gap-5">
          <Card>
            <dl className="flex flex-col gap-3.5">
              <Detail label={t("report.mission")}>{report.mission_title || "–"}</Detail>
              <Detail label={t("report.location")}>{place || "–"}</Detail>
              <Detail label={t("users.team")}>{[report.department?.name, report.team?.name].filter(Boolean).join(", ")}</Detail>
              {report.submitted_at && <Detail label={t("report.received")}>{formatMoment(report.submitted_at, me.active_organization.timezone, locale, t)}</Detail>}
            </dl>
          </Card>
          <ReportHistory report={report} />
        </div>
      </div>
      {asking === "delete" && (
        <Confirm title={t("report.delete")} text={t("report.delete.confirm")} onClose={() => setAsking(undefined)} onConfirm={async () => {
          await call(api.DELETE("/reports/{report_id}", { params: { ...params, header: syncHeaders() } }));
          router.replace("/rapports");
        }} />
      )}
      {asking === "reopen" && (
        <Modal title={t("report.reopen")} onClose={() => setAsking(undefined)}>
          <Form submitLabel={t("report.reopen")} onCancel={() => setAsking(undefined)} onSave={async (values) => {
            const next = await call(api.POST("/reports/{report_id}/reopen", { params, body: { version: report.version, reason: values.text("reason") } }));
            await mutate(next, { revalidate: false });
            setAsking(undefined);
          }}>
            <TextArea name="reason" label={t("report.reopen.reason")} hint={t("report.reopen.hint")} maxLength={2000} />
          </Form>
        </Modal>
      )}
    </>
  );
}
