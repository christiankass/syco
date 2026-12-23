"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { AttachmentEditor } from "@/components/attachments";
import { Confirm, Field, FieldErrors, Select, TextArea } from "@/components/form";
import { NoAccess } from "@/components/guard";
import { StatusBadge } from "@/components/report";
import { Button, ButtonLink, Card, Loading, Notice, PageHeader } from "@/components/ui";
import { api, ApiProblem, call, syncHeaders, type Attachment, type Report, type ReportTemplate } from "@/lib/api";
import { useReport, useZones } from "@/lib/data";
import { formatDay, formatMoment } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { toContent, toText } from "@/lib/rich-text";
import { useSession } from "@/lib/session";
import { useUploads } from "@/lib/uploads";

export default function EditReportPage() {
  const { t } = useI18n();
  const { me } = useSession();
  const { id } = useParams<{ id: string }>();
  const { data: report, error, mutate } = useReport(id);
  const template = useSWR("report-template", () => call(api.GET("/report-templates")));
  if (!report || !template.data) return error?.status === 404 ? <NoAccess /> : <Loading error={error ?? template.error} retry={() => { void mutate(); void template.mutate(); }} />;
  if (report.author.id !== me.id) return <NoAccess />;
  if (report.status !== "draft" && report.status !== "correction_requested") {
    return <div className="flex flex-col items-start gap-4"><Notice tone="info">{t("editor.locked")}</Notice><ButtonLink href={`/rapports/${id}`}>{t("app.back")}</ButtonLink></div>;
  }
  return <Editor key={id} initial={report} template={template.data} />;
}

type Draft = { mission_title: string; zone_id: string; location_name: string; sections: Record<string, string>; attachments: Attachment[] };

const read = (report: Report): Draft => ({
  mission_title: report.mission_title ?? "", zone_id: report.zone?.id ?? "", location_name: report.location_name ?? "",
  sections: Object.fromEntries(report.sections.map((section) => [section.section_key, toText(section.content)])),
  attachments: report.attachments,
});

const SAVE_AFTER = 1500;
const RETRY_AFTER = 15_000;

function Editor({ initial, template }: { initial: Report; template: ReportTemplate }) {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const router = useRouter();
  const { mutate: store } = useSWRConfig();
  const zones = useZones().data ?? [];
  const [report, setReport] = useState(initial);
  const [draft, setDraft] = useState(() => read(initial));
  const [problem, setProblem] = useState<unknown>();
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Version et texte les plus récents, lus par les enregistrements qui se suivent
  const latest = useRef({ draft, version: initial.version, dirty: false, blocked: false, failed: undefined as Draft | undefined });
  const queue = useRef<Promise<void>>(Promise.resolve());

  // Un rapport commencé avec un ancien modèle garde ses rubriques
  const sections = initial.template_id === template.id
    ? template.sections.map((section) => ({ key: section.section_key, label: locale === "en" ? section.label_en : section.label_fr, required: section.is_required }))
    : initial.sections.map((section) => ({ key: section.section_key, label: section.title ?? section.section_key, required: false }));
  const keys = useRef(sections.map((section) => section.key));

  const saved = useCallback((next: Report) => {
    latest.current.version = next.version;
    setReport(next);
    void store(["report", next.id], next, { revalidate: false });
  }, [store]);

  /** Enregistre le texte le plus récent. Les envois passent l'un après l'autre, sinon ils se feraient conflit. */
  const save = useCallback((): Promise<void> => {
    const run = async () => {
      const current = latest.current;
      if (!current.dirty || current.blocked) return;
      const sent = current.draft;
      setSaving(true);
      try {
        const next = await call(api.PUT("/reports/{report_id}", { params: { path: { report_id: initial.id }, header: syncHeaders() }, body: {
          base_version: current.version, report_date: initial.report_date, template_id: initial.template_id, mission_title: sent.mission_title,
          zone_id: sent.zone_id || null, location_name: sent.location_name || null,
          sections: keys.current.map((key) => ({ section_key: key, content: toContent(sent.sections[key] ?? "") })),
          attachments: sent.attachments.map(({ id, media_id, section_key, caption }, position) => ({ id, media_id, section_key, caption: caption || null, position })),
        } }));
        current.dirty = current.draft !== sent;
        setDirty(current.dirty);
        setProblem(undefined);
        saved(next);
      } catch (failure) {
        current.blocked = failure instanceof ApiProblem && failure.code === "REPORT_VERSION_CONFLICT";
        current.failed = sent;
        setProblem(failure);
        throw failure;
      } finally {
        setSaving(false);
      }
    };
    const result = queue.current.then(run);
    queue.current = result.catch(() => {});
    return result;
  }, [initial, saved]);

  function change(next: Draft) {
    latest.current.draft = next;
    latest.current.dirty = true;
    setDraft(next);
    setDirty(true);
  }

  useEffect(() => {
    if (!dirty) return;
    // Un texte déjà refusé ou resté bloqué attend plus longtemps avant de repartir
    const retry = latest.current.failed === draft;
    const send = () => void save().catch(() => {});
    const timer = setTimeout(send, retry ? RETRY_AFTER : SAVE_AFTER);
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("online", send);
    window.addEventListener("beforeunload", warn);
    return () => { clearTimeout(timer); window.removeEventListener("online", send); window.removeEventListener("beforeunload", warn); };
  }, [dirty, draft, problem, save]);

  // Quitter la page par un lien enregistre ce qui reste
  useEffect(() => () => void save().catch(() => {}), [save]);

  // Après un refus, la première rubrique en cause reçoit le curseur, une fois la fenêtre fermée
  const refused = useRef<string>(undefined);
  useEffect(() => {
    if (asking || !refused.current) return;
    document.getElementsByName(refused.current)[0]?.focus();
    refused.current = undefined;
  }, [asking]);

  const uploads = useUploads();
  const arrived = draft.attachments.every(({ media }) => (uploads.get(media.id)?.media ?? media).upload_status === "ready");

  const errors = problem instanceof ApiProblem ? problem.errors : {};
  const conflict = problem instanceof ApiProblem && problem.code === "REPORT_VERSION_CONFLICT" ? problem.conflict.current : undefined;

  function resolve(current: Report, mine: boolean) {
    latest.current.blocked = false;
    latest.current.version = current.version;
    setProblem(undefined);
    if (mine) {
      void save().catch(() => {});
      return;
    }
    latest.current.draft = read(current);
    latest.current.dirty = false;
    setDraft(latest.current.draft);
    setDirty(false);
    saved(current);
  }

  async function submit() {
    try {
      await save();
      saved(await call(api.POST("/reports/{report_id}/submit", { params: { path: { report_id: initial.id }, header: syncHeaders() }, body: { version: latest.current.version, client_submitted_at: new Date().toISOString() } })));
      router.replace(`/rapports/${initial.id}`);
    } catch (failure) {
      setProblem(failure);
      refused.current = failure instanceof ApiProblem ? Object.keys(failure.errors)[0] : undefined;
    }
  }

  const state = saving ? t("editor.saving") : dirty ? t("editor.unsaved") : t("editor.saved", { date: formatMoment(report.updated_at, me.active_organization.timezone, locale, t) });
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <PageHeader title={t("report.title", { date: formatDay(report.report_date, locale) })} back={{ href: `/rapports/${initial.id}`, label: t("app.back") }}
        subtitle={<span role="status">{state}</span>}>
        <span className="flex items-center"><StatusBadge status={report.status} /></span>
      </PageHeader>
      {report.status === "correction_requested" && report.status_reason && (
        <Notice tone="warn"><p className="font-semibold">{t("report.correction")}</p><p className="whitespace-pre-line">{report.status_reason}</p></Notice>
      )}
      <FieldErrors value={errors}>
        <Card>
          <div className="flex flex-col gap-4">
            <Field name="mission_title" label={t("report.mission")} maxLength={255} value={draft.mission_title} onChange={(event) => change({ ...draft, mission_title: event.target.value })} />
            <div className="grid gap-4 sm:grid-cols-2">
              {zones.length > 0 && (
                <Select name="zone_id" label={t("report.zone")} optional value={draft.zone_id} onChange={(event) => change({ ...draft, zone_id: event.target.value })}>
                  <option value="">{t("editor.no_zone")}</option>
                  {zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
                </Select>
              )}
              <Field name="location_name" label={t("report.location")} optional maxLength={255} value={draft.location_name} onChange={(event) => change({ ...draft, location_name: event.target.value })} />
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex flex-col gap-5">
            {sections.map((section) => (
              <TextArea key={section.key} name={`sections.${section.key}`} label={section.label} optional={!section.required} value={draft.sections[section.key] ?? ""}
                onChange={(event) => change({ ...draft, sections: { ...draft.sections, [section.key]: event.target.value } })} />
            ))}
          </div>
        </Card>
      </FieldErrors>
      <AttachmentEditor items={draft.attachments} onChange={(edit) => change({ ...latest.current.draft, attachments: edit(latest.current.draft.attachments) })} onAdded={() => void save().catch(() => {})} />
      {conflict ? (
        <Notice tone="warn">
          <p className="font-semibold">{t("editor.conflict")}</p>
          <p>{t("editor.conflict.help")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => resolve(conflict, true)}>{t("editor.conflict.mine")}</Button>
            <Button onClick={() => resolve(conflict, false)}>{t("editor.conflict.theirs")}</Button>
          </div>
        </Notice>
      ) : Boolean(problem) && <Notice tone="bad">{problemText(problem, t)}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={Boolean(conflict) || !arrived} onClick={() => setAsking(true)}>{t("editor.submit")}</Button>
        {!arrived && <p className="text-muted">{t("attachment.wait")}</p>}
      </div>
      {asking && <Confirm title={t("editor.submit")} text={t("editor.submit.confirm")} variant="primary" onClose={() => setAsking(false)} onConfirm={submit} />}
    </div>
  );
}
