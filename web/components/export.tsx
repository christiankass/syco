"use client";

import { useEffect, useRef, useState } from "react";
import { api, ApiProblem, call, type Schemas } from "@/lib/api";
import { problemText, useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { Button } from "./ui";

type Format = "pdf" | "xlsx";
type Props = { kind: "report" | "report_list" | "statistics" | "audit_log"; formats?: Format[]; reportId?: string; filters?: Record<string, unknown>; label?: string };

const POLL = 1_000;
/** Au-delà, la tâche ne finira pas : le serveur l'arrête bien avant. */
const TRIES = 300;

/** Boutons qui font préparer un fichier par le serveur, puis le téléchargent. */
export function ExportButtons({ kind, formats = ["xlsx", "pdf"], reportId, filters, label }: Props) {
  const { t } = useI18n();
  const { can } = useSession();
  const [pending, setPending] = useState<Format>();
  const [problem, setProblem] = useState<string>();
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => { left.current = true; };
  }, []);
  if (!can("reports.export")) return null;

  async function download(format: Format) {
    setPending(format);
    setProblem(undefined);
    try {
      let state: Schemas["Export"] = await call(api.POST("/exports", { body: { kind, format, report_id: reportId, filters } }));
      for (let tries = 0; tries < TRIES && (state.status === "queued" || state.status === "running"); tries++) {
        await new Promise((resolve) => setTimeout(resolve, POLL));
        if (left.current) return;
        state = await call(api.GET("/exports/{export_id}", { params: { path: { export_id: state.id } } }));
      }
      if (!state.download_url) return setProblem(t("export.failed"));
      const link = document.createElement("a");
      link.href = new URL(state.download_url).pathname;
      link.download = "";
      link.click();
    } catch (failure) {
      const reasons = failure instanceof ApiProblem ? Object.values(failure.errors).flat() : [];
      setProblem(reasons.join(" ") || problemText(failure, t));
    } finally {
      setPending(undefined);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      {formats.map((format) => (
        <Button key={format} icon="download" pending={pending === format} disabled={pending !== undefined} onClick={() => void download(format)}>
          {pending === format ? t("export.pending") : label ?? t(`export.${format}`)}
        </Button>
      ))}
      {problem && <p role="alert" className="basis-full text-[13px] text-bad">{problem}</p>}
    </div>
  );
}
