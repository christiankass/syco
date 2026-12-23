"use client";

import useSWR from "swr";
import { api, call, type Report, type ReportStatus } from "@/lib/api";
import { formatMoment } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { blocks, type Block } from "@/lib/rich-text";
import { useSession } from "@/lib/session";
import type { IconName } from "./icons";
import { Badge, Card, Loading, type Tone } from "./ui";

const looks: Record<ReportStatus, [Tone, IconName?]> = {
  draft: ["neutral", "edit"], submitted: ["info"], in_review: ["info"], correction_requested: ["warn", "edit"], validated: ["ok"], rejected: ["bad"], archived: ["neutral", "check"],
};

export function StatusBadge({ status }: { status: ReportStatus }) {
  const { t } = useI18n();
  const [tone, icon] = looks[status];
  return <Badge tone={tone} icon={icon}>{t(`status.${status}`)}</Badge>;
}

function RichText({ content }: { content: Block[] }) {
  return content.map((block, index) => {
    const inner = <RichText content={block.content ?? []} />;
    switch (block.type) {
      case "text": {
        const has = (mark: string) => block.marks?.some(({ type }) => type === mark);
        return <span key={index} className={`${has("bold") ? "font-semibold" : ""} ${has("italic") ? "italic" : ""} ${has("underline") ? "underline" : ""}`}>{block.text}</span>;
      }
      case "hardBreak": return <br key={index} />;
      case "heading": return <h4 key={index} className="font-semibold text-ink">{inner}</h4>;
      case "bulletList": return <ul key={index} className="list-disc pl-5">{inner}</ul>;
      case "orderedList": return <ol key={index} className="list-decimal pl-5">{inner}</ol>;
      case "listItem": return <li key={index}>{inner}</li>;
      default: return <p key={index} className="min-h-[1lh]">{inner}</p>;
    }
  });
}

/** Rubriques remplies, puis pièces jointes. */
export function ReportBody({ report }: { report: Report }) {
  const { t } = useI18n();
  const filled = report.sections.filter((section) => blocks(section.content).length > 0);
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      {filled.length === 0 && <p className="text-muted">{t("report.section.empty")}</p>}
      {filled.map((section) => (
        <section key={section.section_key}>
          <h3>{section.title}</h3>
          <div className="mt-1 text-[15px] leading-relaxed break-words"><RichText content={blocks(section.content)} /></div>
        </section>
      ))}
      {report.attachments.length > 0 && (
        <section>
          <h3>{t("report.attachments")}</h3>
          <ul className="mt-1 list-disc pl-5 leading-relaxed">{report.attachments.map((item) => <li key={item.id}>{item.caption || item.media.original_name}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

export function ReportHistory({ report }: { report: Report }) {
  const { t, locale } = useI18n();
  const { me } = useSession();
  // La version fait relire l'historique après chaque action
  const { data, error, mutate } = useSWR(["history", report.id, report.version], () => call(api.GET("/reports/{report_id}/history", { params: { path: { report_id: report.id } } })));
  return (
    <Card title={t("report.history")}>
      {!data ? <Loading error={error} retry={() => void mutate()} /> : (
        <ol className="flex flex-col gap-3.5">
          {data.data.map((entry, index) => (
            <li key={index} className="leading-normal">
              <p className="text-ink">{t(`history.${entry.new_status}`, { name: entry.actor?.name ?? t("audit.system") })}</p>
              <p className="text-[13px] text-muted">{formatMoment(entry.created_at, me.active_organization.timezone, locale, t)}</p>
              {entry.comment && <p className="mt-0.5 break-words whitespace-pre-line">« {entry.comment} »</p>}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
