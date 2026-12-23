"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Select } from "@/components/form";
import { Icon, type IconName } from "@/components/icons";
import { Badge, Button, ButtonLink, Card, Loading, Notice, PageHeader } from "@/components/ui";
import { api, call, type Notification } from "@/lib/api";
import { usePages } from "@/lib/data";
import { formatDate, formatTime } from "@/lib/format";
import { problemText, useI18n } from "@/lib/i18n";
import { linkOf, markRead, useNotificationsChanged, useUnread } from "@/lib/notifications";
import { useSession } from "@/lib/session";

const CATEGORIES = ["reports", "messages", "alerts"] as const;
type Filters = { category?: (typeof CATEGORIES)[number]; unread?: true };

const looks: Record<Notification["type"], { icon: IconName; tone: string }> = {
  "message.new": { icon: "chat", tone: "bg-brand-tint text-brand-dark" },
  "report.submitted": { icon: "report", tone: "bg-brand-tint text-brand-dark" },
  "report.validated": { icon: "check", tone: "bg-ok-tint text-ok" },
  "report.returned": { icon: "edit", tone: "bg-warn-tint text-warn" },
  "report.rejected": { icon: "cross", tone: "bg-bad-tint text-bad" },
  "report.reminder": { icon: "clock", tone: "bg-warn-tint text-warn" },
  "instruction.new": { icon: "review", tone: "bg-neutral-tint text-body" },
  "alert.operational": { icon: "warning", tone: "bg-bad-tint text-bad" },
};

export default function NotificationsPage() {
  const { t, locale } = useI18n();
  const { me, can } = useSession();
  const zone = me.active_organization.timezone;
  const count = useUnread().data?.unread_count ?? 0;
  const [filters, setFilters] = useState<Filters>({});
  const [problem, setProblem] = useState<unknown>();
  const { items, error, mutate, more, isLoadingMore } = usePages("notification-list", filters, (cursor) => call(api.GET("/notifications", { params: { query: { ...filters, cursor } } })));
  useNotificationsChanged(useCallback(() => void mutate(), [mutate]));
  const read = (body: Parameters<typeof markRead>[0]) => markRead(body).then(() => setProblem(undefined), setProblem);
  const days = Object.entries(Object.groupBy(items ?? [], (item) => formatDate(item.created_at, zone, locale, t)));

  return (
    <>
      <PageHeader title={t("nav.notifications")} subtitle={count > 0 ? t(count === 1 ? "notifications.unread.one" : "notifications.unread", { count }) : t("notifications.none_unread")}>
        {count > 0 && <Button icon="check" onClick={() => void read({ all: true })}>{t("notifications.read_all")}</Button>}
        {can("alerts.publish") && <ButtonLink href="/notifications/diffuser" variant="primary" icon="send">{t("alert.publish")}</ButtonLink>}
      </PageHeader>
      {Boolean(problem) && <Notice tone="bad">{problemText(problem, t)}</Notice>}
      <div className="grid gap-3 sm:max-w-xl sm:grid-cols-2">
        <Select compact name="category" label={t("notifications.category")} value={filters.category ?? ""} onChange={(event) => setFilters({ ...filters, category: CATEGORIES.find((item) => item === event.target.value) })}>
          <option value="">{t("app.all")}</option>
          {CATEGORIES.map((item) => <option key={item} value={item}>{t(`notifications.category.${item}`)}</option>)}
        </Select>
        <Select compact name="state" label={t("notifications.state")} value={filters.unread ? "unread" : ""} onChange={(event) => setFilters({ ...filters, unread: event.target.value ? true : undefined })}>
          <option value="">{t("notifications.state.all")}</option>
          <option value="unread">{t("notifications.state.unread")}</option>
        </Select>
      </div>
      {!items || error ? <Loading error={error} retry={() => void mutate()} /> : items.length === 0 ? <Card><p className="py-6 text-center text-muted">{t("notifications.empty")}</p></Card> : (
        <>
          {days.map(([day, list = []]) => (
            <Card key={day} title={day} flush>
              <ul className="divide-y divide-line">{list.map((item) => <Row key={item.id} item={item} time={formatTime(item.created_at, zone, locale)} onRead={() => read({ ids: [item.id] })} />)}</ul>
            </Card>
          ))}
          {more && <div><Button onClick={more} pending={isLoadingMore}>{t("app.more")}</Button></div>}
        </>
      )}
    </>
  );
}

function Row({ item, time, onRead }: { item: Notification; time: string; onRead: () => Promise<void> }) {
  const { t } = useI18n();
  const { icon, tone } = looks[item.type];
  const href = linkOf(item);
  const unread = item.read_at === null;
  const content = (
    <>
      <span className={`flex size-10 flex-none items-center justify-center rounded-full ${tone}`}><Icon name={icon} /></span>
      <span className="min-w-0 flex-1">
        {!href && <span className="mb-0.5 flex flex-wrap items-center gap-2 text-[13px] text-muted">
          {t(item.type === "alert.operational" ? "alert.type.alert" : "alert.type.instruction")}
          {item.priority !== "normal" && <Badge tone={item.priority === "important" ? "warn" : "bad"} icon="warning">{t(`chat.priority.${item.priority}`)}</Badge>}
        </span>}
        <span className={`block break-words text-ink ${unread ? "font-bold" : ""}`}>{item.title}</span>
        {item.body && <span className={`block leading-normal break-words ${href ? "text-[13px] text-muted" : "mt-1 whitespace-pre-line"}`}>{item.body}</span>}
        {item.sender && <span className="mt-1 block text-[13px] text-muted">{item.sender}</span>}
      </span>
      <span className="flex flex-none items-center gap-2 text-[13px] text-muted">
        {time}
        {unread && <span role="img" aria-label={t("notifications.is_unread")} className="size-2.5 rounded-full bg-brand" />}
      </span>
    </>
  );
  return (
    <li>
      {href ? <Link href={href} onClick={() => { if (unread) void onRead(); }} className="flex items-start gap-3 px-4 py-3 hover:bg-canvas">{content}</Link> : <div className="flex items-start gap-3 px-4 py-3">{content}</div>}
      {!href && unread && <div className="-mt-2 pr-4 pb-2 pl-17"><button type="button" onClick={() => void onRead()} className="min-h-11 font-semibold text-brand hover:text-brand-dark">{t("notifications.read")}</button></div>}
    </li>
  );
}
