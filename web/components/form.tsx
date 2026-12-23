"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode, type SubmitEvent } from "react";
import { ApiProblem } from "@/lib/api";
import { problemText, useI18n } from "@/lib/i18n";
import { Button, Modal, Notice } from "./ui";

export const FieldErrors = createContext<Record<string, string[]>>({});

type FormProps = {
  /** Reçoit les valeurs saisies. Une erreur levée ici s'affiche dans le formulaire. */
  onSave: (values: Values) => Promise<unknown>;
  submitLabel?: string;
  variant?: "primary" | "danger";
  onCancel?: () => void;
  success?: string;
  wide?: boolean;
  children: ReactNode;
};

/** Formulaire relié aux erreurs du serveur : chaque champ affiche la sienne, le reste va en tête. */
export function Form({ onSave, submitLabel, variant = "primary", onCancel, success, wide, children }: FormProps) {
  const { t } = useI18n();
  const form = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<{ pending?: boolean; saved?: boolean; problem?: unknown; others?: string[] }>({});
  const errors = state.problem instanceof ApiProblem ? state.problem.errors : {};

  useEffect(() => {
    if (state.problem) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [state.problem]);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.pending) return;
    const element = event.currentTarget;
    setState({ pending: true });
    try {
      await onSave(new Values(new FormData(element)));
      setState({ saved: true });
    } catch (problem) {
      const fields = problem instanceof ApiProblem ? Object.entries(problem.errors) : [];
      setState({ problem, others: fields.filter(([name]) => !element.elements.namedItem(name)).flatMap(([, messages]) => messages) });
    }
  }

  return (
    <form ref={form} onSubmit={submit} onChange={() => state.saved && setState({})} noValidate className="flex flex-col gap-4">
      {Boolean(state.problem) && (
        <Notice tone="bad">
          <p>{problemText(state.problem, t)}</p>
          {state.others?.map((message) => <p key={message}>{message}</p>)}
        </Notice>
      )}
      <FieldErrors value={errors}>{children}</FieldErrors>
      {state.saved && success && <Notice tone="ok">{success}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant={variant} pending={state.pending} className={wide ? "w-full" : ""}>{submitLabel ?? t("app.save")}</Button>
        {onCancel && <Button onClick={onCancel}>{t("app.cancel")}</Button>}
      </div>
    </form>
  );
}

/** Valeurs d'un formulaire, converties vers les types attendus par l'API. */
export class Values {
  constructor(private readonly data: FormData) {}
  text = (name: string) => String(this.data.get(name) ?? "").trim();
  /** Sans suppression des espaces : pour les mots de passe. */
  raw = (name: string) => String(this.data.get(name) ?? "");
  optional = (name: string) => this.text(name) || null;
  number = (name: string) => (this.text(name) === "" ? null : Number(this.text(name)));
  checked = (name: string) => this.data.has(name);
  numbers = (name: string) => this.data.getAll(name).map(Number);
}

export function useFieldError(name: string) {
  return useContext(FieldErrors)[name]?.[0];
}

const control = "h-11 w-full rounded-lg border border-edge bg-white px-3 text-[15px] text-body disabled:bg-canvas aria-invalid:border-bad";

type LabelProps = { label: string; name: string; hint?: ReactNode; optional?: boolean; compact?: boolean };

export function FieldFrame({ id, label, name, hint, optional, compact, children }: LabelProps & { id: string; children: (props: { id: string; name: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode }) {
  const { t } = useI18n();
  const error = useFieldError(name);
  const note = error ?? hint;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={compact ? "text-xs font-semibold text-muted" : "font-semibold text-ink"}>
        {label}
        {optional && <span className="font-normal text-muted"> ({t("app.optional")})</span>}
      </label>
      {children({ id, name, "aria-invalid": error ? true : undefined, "aria-describedby": note ? `${id}-note` : undefined })}
      {note && <p id={`${id}-note`} className={`text-[13px] leading-normal ${error ? "text-bad" : "text-muted"}`}>{note}</p>}
    </div>
  );
}

export function Field({ label, name, hint, optional, compact, ...input }: LabelProps & Omit<ComponentProps<"input">, "name">) {
  const id = useId();
  return (
    <FieldFrame {...{ id, label, name, hint, optional, compact }}>
      {(props) => <input type="text" {...input} {...props} className={`${control} file:me-3 file:h-full file:border-0 file:bg-transparent file:font-semibold file:text-brand`} />}
    </FieldFrame>
  );
}

export function Select({ label, name, hint, optional, compact, children, ...select }: LabelProps & Omit<ComponentProps<"select">, "name">) {
  const id = useId();
  return (
    <FieldFrame {...{ id, label, name, hint, optional, compact }}>
      {(props) => <select {...select} {...props} className={control}>{children}</select>}
    </FieldFrame>
  );
}

export function TextArea({ label, name, hint, optional, compact, ...area }: LabelProps & Omit<ComponentProps<"textarea">, "name">) {
  const id = useId();
  return (
    <FieldFrame {...{ id, label, name, hint, optional, compact }}>
      {(props) => <textarea rows={4} {...area} {...props} className="field-sizing-content min-h-24 w-full rounded-lg border border-edge bg-white px-3 py-2.5 text-[15px] leading-normal text-body aria-invalid:border-bad" />}
    </FieldFrame>
  );
}

export function Checkbox({ label, hint, ...input }: { label: string; hint?: string } & ComponentProps<"input">) {
  const error = useFieldError(input.name ?? "");
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3">
      <input type="checkbox" {...input} className="mt-px size-5 flex-none accent-brand" />
      <span>
        <span className="block font-semibold text-ink">{label}</span>
        {hint && <span className="mt-0.5 block text-[13px] leading-snug text-muted">{hint}</span>}
        {error && <span className="mt-0.5 block text-[13px] text-bad">{error}</span>}
      </span>
    </label>
  );
}

/** Demande une confirmation avant une action aux effets immédiats. */
export function Confirm({ title, text, variant = "danger", onConfirm, onClose }: { title: string; text: string; variant?: "primary" | "danger"; onConfirm: () => Promise<unknown>; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <Form variant={variant} submitLabel={title} onCancel={onClose} onSave={async () => { await onConfirm(); onClose(); }}>
        <p className="leading-normal">{text}</p>
      </Form>
    </Modal>
  );
}
