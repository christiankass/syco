"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Table } from "./ui";

/** Barre d'avancement, de 0 à 1. */
export const Meter = ({ value }: { value: number }) => (
  <svg width="100%" height="8" aria-hidden="true" className="block rounded-full">
    <rect width="100%" height="8" rx="4" className="fill-neutral-tint" />
    {value > 0 && <rect width={`${100 * Math.min(1, value)}%`} height="8" rx="4" className="fill-brand" />}
  </svg>
);

/** Liste de barres horizontales, avec leur valeur écrite. */
export function BarList({ items }: { items: { key: string; label: string; value: number; text: string }[] }) {
  return (
    <ul className="flex flex-col gap-4">
      {items.map((item) => (
        <li key={item.key}>
          <div className="mb-1.5 flex justify-between gap-4">
            <span className="min-w-0 break-words text-ink">{item.label}</span>
            <span className="flex-none font-semibold text-ink">{item.text}</span>
          </div>
          <Meter value={item.value} />
        </li>
      ))}
    </ul>
  );
}

const HEIGHT = 200;
const TOP = 12;

/** Graduations rondes, au plus cinq. */
function ticks(max: number): number[] {
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find((size) => max / size <= 4) ?? 20000;
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, index) => index * step);
}

/** Une barre par jour. Le survol, le toucher ou les flèches du clavier affichent le détail du jour ; un tableau donne les mêmes nombres. */
export function DayChart({ caption, value, days }: { caption: string; value: string; days: { key: string; short: string; long: string; value: number; detail: string }[] }) {
  const { t } = useI18n();
  const [active, setActive] = useState<number>();
  const marks = ticks(Math.max(...days.map((day) => day.value)));
  const top = marks.at(-1) ?? 1;
  const y = (amount: number) => TOP + (HEIGHT - TOP) * (1 - amount / top);
  const width = 100 / days.length;
  const every = Math.ceil(days.length / 8);
  const shown = active === undefined ? undefined : days[active];
  return (
    <>
      <p aria-live="polite" className="mb-2 min-h-5 text-[13px] text-muted print:hidden">{shown ? <><b className="text-ink">{shown.long}</b> · {shown.detail}</> : t("stats.hint")}</p>
      <div className="flex gap-2">
        <svg width="36" height={HEIGHT + 24} aria-hidden="true" className="flex-none overflow-visible">
          {marks.map((mark) => <text key={mark} x="36" y={y(mark) + 4} textAnchor="end" className="fill-muted text-xs">{mark}</text>)}
        </svg>
        <svg width="100%" height={HEIGHT + 24} role="img" aria-label={caption} tabIndex={0} className="min-w-0 overflow-visible" onMouseLeave={() => setActive(undefined)} onBlur={() => setActive(undefined)}
          onKeyDown={(event) => {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
            if (!step) return;
            event.preventDefault();
            setActive(Math.min(days.length - 1, Math.max(0, active === undefined ? (step > 0 ? 0 : days.length - 1) : active + step)));
          }}>
          {marks.map((mark) => <line key={mark} x1="0" x2="100%" y1={y(mark)} y2={y(mark)} className="stroke-line" />)}
          {days.map((day, index) => (
            <g key={day.key} onMouseEnter={() => setActive(index)} onClick={() => setActive(index)}>
              <rect x={`${index * width}%`} y="0" width={`${width}%`} height={HEIGHT} fill="transparent" />
              <DayBar x={index * width} width={width} y={y(day.value)} active={index === active} />
              {index % every === 0 && <text x={`${(index + 0.5) * width}%`} y={HEIGHT + 18} textAnchor="middle" className="fill-muted text-xs">{day.short}</text>}
            </g>
          ))}
        </svg>
      </div>
      <details className="mt-3 print:hidden">
        <summary className="inline-flex min-h-11 items-center font-semibold text-brand">{t("stats.table")}</summary>
        <div className="overflow-x-auto"><Table caption={caption} columns={[{ label: t("report.date") }, { label: value, numeric: true }, { label: t("audit.changes") }]} rows={days.map((day) => ({ key: day.key, cells: [day.long, day.value, day.detail] }))} /></div>
      </details>
    </>
  );
}

/** Barre arrondie en haut seulement : le bas est caché sous la ligne de base. */
function DayBar({ x, width, y, active }: { x: number; width: number; y: number; active: boolean }) {
  if (y >= HEIGHT) return null;
  return (
    <svg x={`${x + width * 0.15}%`} y={y} width={`${width * 0.7}%`} height={HEIGHT - y}>
      <rect width="100%" height={HEIGHT - y + 4} rx={width < 2 ? 1 : 4} className={active ? "fill-brand-dark" : "fill-brand"} />
    </svg>
  );
}
