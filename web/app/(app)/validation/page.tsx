"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { FieldErrors, TextArea } from "@/components/form";
import { Guard } from "@/components/guard";
import { ReportBody, StatusBadge } from "@/components/report";
import { Button, Card, Loading, Notice, PageHeader } from "@/components/ui";
import { api, ApiProblem, call, type Report } from "@/lib/api";
import { usePages, useReport } from "@/lib/data";
import { formatDay, formatMoment } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { useSeen } from "@/lib/notifications";
import { useSession } from "@/lib/session";

export default function ReviewPage() {
  return <Guard permission="reports.validate"><Review /></Guard>;
}

const FILTERS = { awaiting_my_review: true };

function Review() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const router = useRouter();
  const selected = useSearchParams().get("rapport");
  const [done, setDone] = useState(false);
  const { items, error, mutate, more, isLoadingMore } = usePages("reviews", FILTERS, (cursor) => call(api.GET("/reports", { params: { query: { ...FILTERS, cursor } } })));
  if (!items) return <><PageHeader title={t("nav.review")} subtitle={t("review.subtitle")} /><Loading error={error} retry={() => void mutate()} /></>;
  return (
    <>
      <PageHeader title={t("nav.review")} subtitle={t("review.subtitle")} />
      {done && !selected && <Notice tone="ok">{t("review.done")}</Notice>}
      {items.length === 0 && !selected ? <Card><p className="py-6 text-center text-muted">{t("review.empty")}</p></Card> : (
        <div className="grid items-start gap-5 lg:grid-cols-[280px_1fr]">
          <div className={selected ? "max-lg:order-2" : ""}>
            <Card flush>
              <ul className="divide-y divide-line">
                {items.map((report) => (
                  <li key={report.id}>
                    <Link href={`/validation?rapport=${report.id}`} aria-current={report.id === selected ? "true" : undefined} className="flex flex-col items-start gap-1 px-4 py-3 hover:bg-canvas aria-[current]:bg-brand-tint">
                      <span className="font-semibold text-ink">{report.author.name}</span>
                      <span className="text-[13px] text-muted">{formatDay(report.report_date, locale)} · {formatMoment(report.submitted_at, me.active_organization.timezone, locale, t)}</span>
                      <StatusBadge status={report.status} />
                    </Link>
                  </li>
                ))}
              </ul>
              {more && <div className="border-t border-line p-3"><Button onClick={more} pending={isLoadingMore}>{t("app.more")}</Button></div>}
            </Card>
          </div>
          {selected ? (
            <Decision key={selected} id={selected} onDone={async (left) => {
              await mutate();
              if (left) { setDone(true); router.replace("/validation"); }
            }} />
          ) : <Card><p className="py-6 text-center text-muted">{t("review.choose")}</p></Card>}
        </div>
      )}
    </>
  );
}

type Choice = "start" | "approve" | "return" | "reject";

function Decision({ id, onDone }: { id: string; onDone: (left: boolean) => Promise<void> }) {
  const { t, locale } = useI18n();
  const { data: report, error, mutate } = useReport(id);
  useSeen(id, report !== undefined);
  const [comment, setComment] = useState("");
  const [pending, setPending] = useState<Choice>();
  const [problem, setProblem] = useState<unknown>();
  if (!report) return <Card><Loading error={error} retry={() => void mutate()} /></Card>;

  async function decide(current: Report, decision: Choice) {
    setPending(decision);
    setProblem(undefined);
    try {
      const next = await call(api.POST("/reports/{report_id}/reviews", { params: { path: { report_id: id } }, body: { decision, version: current.version, comment: comment.trim() || undefined } }));
      await mutate(next, { revalidate: false });
      await onDone(decision !== "start");
    } catch (failure) {
      setProblem(failure);
      if (failure instanceof ApiProblem && failure.conflict.current) await mutate(failure.conflict.current, { revalidate: false });
    } finally {
      setPending(undefined);
    }
  }
  const button = (decision: Choice) => ({ pending: pending === decision, disabled: pending !== undefined, onClick: () => void decide(report, decision) });
  const conflict = problem instanceof ApiProblem && problem.code === "REPORT_VERSION_CONFLICT";
  const open = report.status === "submitted" || report.status === "in_review";
  return (
    <Card title={`${report.author.name}, ${t("report.title", { date: formatDay(report.report_date, locale) }).toLowerCase()}`} aside={<StatusBadge status={report.status} />}
      hint={[report.reference, report.mission_title, report.zone?.name, report.location_name].filter(Boolean).join(" · ")}>
      <div className="flex flex-col gap-6">
        <ReportBody report={report} />
        {open && (
          <div className="flex flex-col gap-4 border-t border-line pt-5">
            {Boolean(problem) && <Notice tone="bad">{conflict ? t("review.changed") : problemText(problem, t)}</Notice>}
            <FieldErrors value={problem instanceof ApiProblem ? problem.errors : {}}>
              <TextArea name="comment" label={t("review.comment")} hint={t("review.comment.hint")} maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)} />
            </FieldErrors>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" icon="check" {...button("approve")}>{t("review.approve")}</Button>
              <Button icon="edit" {...button("return")}>{t("review.return")}</Button>
              {report.status === "submitted" && <Button {...button("start")}>{t("review.start")}</Button>}
              <Button variant="danger" {...button("reject")}>{t("review.reject")}</Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
