"use client";

import Link from "next/link";
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { problemText, useI18n } from "@/lib/i18n";
import { Icon, type IconName } from "./icons";

const variants = {
  primary: "border-brand bg-brand text-white hover:bg-brand-dark",
  secondary: "border-edge bg-white text-body hover:bg-canvas",
  danger: "border-bad-edge bg-white text-bad hover:bg-bad-tint",
};
const buttonClass = (variant: keyof typeof variants) =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-semibold disabled:opacity-60 ${variants[variant]}`;

type ButtonLook = { variant?: keyof typeof variants; icon?: IconName; pending?: boolean };

export function Button({ variant = "secondary", icon, pending, children, className = "", ...props }: ButtonLook & ComponentProps<"button">) {
  return (
    <button type="button" {...props} disabled={props.disabled || pending} aria-busy={pending} className={`${buttonClass(variant)} ${className}`}>
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}

export function ButtonLink({ variant = "secondary", icon, children, ...props }: Omit<ButtonLook, "pending"> & ComponentProps<typeof Link>) {
  return (
    <Link {...props} className={buttonClass(variant)}>
      {icon && <Icon name={icon} size={18} />}
      {children}
    </Link>
  );
}

export function TextLink(props: ComponentProps<typeof Link>) {
  return <Link {...props} className="font-semibold text-brand underline-offset-2 hover:text-brand-dark hover:underline" />;
}

const tones = {
  ok: "bg-ok-tint text-ok",
  warn: "bg-warn-tint text-warn",
  bad: "bg-bad-tint text-bad",
  neutral: "bg-neutral-tint text-body",
  info: "bg-brand-tint text-brand-dark",
};
export type Tone = keyof typeof tones;
const toneIcons: Record<Tone, IconName> = { ok: "check", warn: "clock", bad: "cross", neutral: "clock", info: "clock" };

export function Badge({ tone, icon = toneIcons[tone], children }: { tone: Tone; icon?: IconName; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs leading-[18px] font-semibold whitespace-nowrap ${tones[tone]}`}>
      <Icon name={icon} size={12} />
      {children}
    </span>
  );
}

export function Notice({ tone, children }: { tone: "ok" | "bad" | "info" | "warn"; children: ReactNode }) {
  const look = { ok: "bg-ok-tint text-ok", bad: "bg-bad-tint text-bad", info: "bg-brand-tint text-brand-dark", warn: "bg-warn-tint text-warn" }[tone];
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={`flex gap-3 rounded-xl px-4 py-3 leading-normal ${look}`}>
      <Icon name={tone === "ok" ? "check" : "warning"} size={20} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function PageHeader({ title, subtitle, back, children }: { title: string; subtitle?: ReactNode; back?: { href: string; label: string }; children?: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · SYCO`;
  }, [title]);
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-1 inline-flex min-h-11 items-center gap-1 font-semibold text-brand hover:text-brand-dark">
            <Icon name="back" size={16} />
            {back.label}
          </Link>
        )}
        <h1 className="text-2xl leading-snug break-words">{title}</h1>
        {subtitle && <p className="leading-normal text-muted">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function Card({ title, hint, aside, flush, children }: { title?: string; hint?: ReactNode; aside?: ReactNode; flush?: boolean; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white print:break-inside-avoid">
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5">
          <div>
            <h2 className="text-base">{title}</h2>
            {hint && <p className="text-[13px] leading-normal text-muted">{hint}</p>}
          </div>
          {aside}
        </div>
      )}
      <div className={flush ? "overflow-x-auto" : "p-4"}>{children}</div>
    </section>
  );
}

/** Tableau. La première cellule de chaque ligne en est le titre. */
export function Table({ caption, columns, rows }: { caption: string; columns: { label: string; numeric?: boolean }[]; rows: { key: string; cells: ReactNode[] }[] }) {
  const cell = "border-line px-4 py-2.5 align-middle leading-snug";
  const align = (index: number) => (columns[index]?.numeric ? "text-right" : "text-left");
  return (
    <table className="w-full min-w-max border-separate border-spacing-0 md:min-w-0">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {columns.map((column, index) => (
            <th key={column.label} scope="col" className={`border-b border-line bg-canvas px-4 py-2.5 text-xs font-semibold text-muted ${align(index)}`}>
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, line) => {
          const border = line === rows.length - 1 ? "" : "border-b";
          return (
            <tr key={row.key}>
              {row.cells.map((content, index) =>
                index === 0 ? (
                  <th key={index} scope="row" className={`${cell} ${border} text-left font-semibold text-ink`}><div className="max-md:w-max max-md:max-w-44">{content}</div></th>
                ) : (
                  <td key={index} className={`${cell} ${border} ${align(index)}`}>{content}</td>
                ),
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-0.5 leading-normal break-words text-ink">{children}</dd>
    </div>
  );
}

/** Attente ou échec d'une lecture. */
export function Loading({ error, retry }: { error?: unknown; retry?: () => void }) {
  const { t } = useI18n();
  if (!error) return <p role="status" className="py-8 text-center text-muted">{t("app.loading")}</p>;
  return (
    <Notice tone="bad">
      <p>{problemText(error, t)}</p>
      {retry && <button type="button" onClick={retry} className="mt-1 min-h-11 font-semibold underline">{t("app.retry")}</button>}
    </Notice>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} aria-label={title} onCancel={(event) => { event.preventDefault(); onClose(); }} className="m-auto w-[min(560px,calc(100vw-32px))] rounded-2xl bg-white p-0 text-body shadow-xl backdrop:bg-ink/50">
      <div className="flex items-center justify-between gap-3 border-b border-line py-2 pr-2 pl-5">
        <h2 className="text-base">{title}</h2>
        <button type="button" onClick={onClose} aria-label={t("app.close")} className="flex size-11 items-center justify-center rounded-lg hover:bg-canvas">
          <Icon name="cross" />
        </button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}
