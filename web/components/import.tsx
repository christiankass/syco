"use client";

import { useState } from "react";
import type { components } from "@/lib/api-types";
import type { MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n";
import { Confirm, Field, Form } from "./form";
import { Button, Card, Notice, Table } from "./ui";

export type ImportResult = components["schemas"]["ImportResult"];

type Props = {
  /** Lignes du modèle à remplir. La première donne les titres attendus par le serveur. */
  model: string[][];
  modelName: string;
  help: string;
  /** Titre affiché pour chaque champ cité dans une erreur. */
  fields: Record<string, MessageKey>;
  send: (content: string, dryRun: boolean) => Promise<ImportResult>;
  ready: (result: ImportResult) => string;
  done: (result: ImportResult) => string;
};

/** Lit un tableau CSV, le fait contrôler par le serveur, puis l'importe après confirmation. */
export function ImportList({ model, modelName, help, fields, send, ready, done }: Props) {
  const { t } = useI18n();
  const [file, setFile] = useState<File>();
  const [checked, setChecked] = useState<{ content: string; result: ImportResult }>();
  const [confirming, setConfirming] = useState(false);
  const [imported, setImported] = useState<ImportResult>();
  const errors = checked?.result.errors ?? [];

  return (
    <>
      <Card title={t("import.step.model")} hint={help}>
        <Button icon="download" onClick={() => saveModel(model, modelName)}>{t("import.model")}</Button>
      </Card>
      <Card title={t("import.step.file")}>
        <Form submitLabel={t("import.check")} onSave={async () => {
          setChecked(undefined);
          setImported(undefined);
          const content = file ? decode(await file.arrayBuffer()) : "";
          setChecked({ content, result: await send(content, true) });
        }}>
          <Field name="content" type="file" accept=".csv,text/csv" label={t("import.file")} hint={t("import.file.hint")} onChange={(event) => {
            setFile(event.target.files?.[0]);
            setChecked(undefined); // le contrôle portait sur l'autre fichier
            setImported(undefined);
          }} />
        </Form>
      </Card>
      <div aria-live="polite" className="flex flex-col gap-5">
        {imported && <Notice tone="ok">{done(imported)}</Notice>}
        {checked && errors.length === 0 && (
          <Card title={t("import.step.confirm")}>
            <p className="mb-4 leading-normal">{ready(checked.result)}</p>
            <Button variant="primary" icon="check" onClick={() => setConfirming(true)}>{t("import.run")}</Button>
          </Card>
        )}
        {errors.length > 0 && (
          <>
            <Notice tone="bad">{t("import.errors", { count: errors.length })}</Notice>
            <Card flush>
              <Table caption={t("import.errors.title")} columns={[t("import.line"), t("import.column"), t("import.problem")].map((label) => ({ label }))}
                rows={errors.map((error, index) => ({ key: String(index), cells: [error.line, error.field && fields[error.field] ? t(fields[error.field]) : "–", error.message] }))} />
            </Card>
          </>
        )}
      </div>
      {confirming && checked && (
        <Confirm variant="primary" title={t("import.run")} text={ready(checked.result)} onClose={() => setConfirming(false)} onConfirm={async () => {
          const result = await send(checked.content, false);
          // La base a pu changer depuis le contrôle : le serveur contrôle de nouveau
          setChecked(result.errors.length > 0 ? { content: checked.content, result } : undefined);
          setImported(result.errors.length > 0 ? undefined : result);
        }} />
      )}
    </>
  );
}

/** Excel sous Windows enregistre souvent le CSV en Windows-1252 plutôt qu'en UTF-8. */
function decode(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function saveModel(rows: string[][], name: string) {
  // La marque d'ordre des octets fait lire les accents correctement par Excel
  const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.map((row) => row.join(";")).join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
