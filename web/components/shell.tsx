"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { api, call } from "@/lib/api";
import { isMuted, useConversations } from "@/lib/chat";
import { fullName } from "@/lib/format";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { markRead, useUnread } from "@/lib/notifications";
import { useRealtime } from "@/lib/realtime";
import { useSession } from "@/lib/session";
import { Icon, type IconName } from "./icons";
import { TwoFactorSetup } from "./two-factor";
import { Card, Notice, PageHeader, TextLink } from "./ui";

export const sections: { href: string; label: MessageKey; icon: IconName; permissions: string[] }[] = [
  { href: "/tableau-de-bord", label: "nav.dashboard", icon: "home", permissions: ["dashboard.view"] },
  { href: "/validation", label: "nav.review", icon: "review", permissions: ["reports.validate"] },
  { href: "/rapports", label: "nav.reports", icon: "report", permissions: ["reports.write", "reports.view", "reports.validate"] },
  { href: "/archives", label: "nav.archives", icon: "archive", permissions: ["reports.view"] },
  { href: "/statistiques", label: "nav.statistics", icon: "chart", permissions: ["dashboard.view"] },
  { href: "/messagerie", label: "nav.chat", icon: "chat", permissions: [] },
  { href: "/notifications", label: "nav.notifications", icon: "bell", permissions: [] },
  { href: "/organisations", label: "nav.organizations", icon: "organization", permissions: ["organizations.manage"] },
  { href: "/utilisateurs", label: "nav.users", icon: "users", permissions: ["users.manage"] },
  { href: "/equipes", label: "nav.structure", icon: "structure", permissions: ["structures.manage"] },
  { href: "/audit", label: "nav.audit", icon: "clock", permissions: ["audit.view"] },
  { href: "/parametres", label: "nav.settings", icon: "settings", permissions: ["structures.manage"] },
];

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { me, can } = useSession();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const locked = me.two_factor_required === true;
  useRealtime(!locked);
  const links = [...(locked ? [] : sections.filter(({ permissions }) => permissions.length === 0 || permissions.some(can))), ...(locked ? [] : [{ href: "/profil", label: "nav.profile", icon: "user" } as const])];

  async function signOut() {
    await call(api.DELETE("/auth/session")).catch(() => {});
    window.location.replace("/connexion");
  }

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <a href="#contenu" className="sr-only z-20 rounded-lg bg-white px-4 py-3 font-semibold text-brand focus:not-sr-only focus:fixed focus:top-2 focus:left-2">{t("app.skip")}</a>
      <aside className="border-line print:hidden bg-white px-3 max-lg:border-b lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-58 lg:flex-none lg:flex-col lg:gap-6 lg:overflow-y-auto lg:border-r lg:py-5">
        <div className="flex items-center justify-between px-3 max-lg:min-h-14">
          <div>
            <p className="text-xl font-bold text-ink">SYCO</p>
            <p className="mt-0.5 text-xs leading-snug text-muted max-lg:hidden">{t("app.tagline")}</p>
          </div>
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="menu" className="flex min-h-11 items-center gap-2 rounded-lg px-3 font-semibold lg:hidden">
            <Icon name={open ? "cross" : "menu"} />
            {t("app.menu")}
          </button>
        </div>
        <div id="menu" className={`flex-1 flex-col gap-6 max-lg:pb-3 lg:flex ${open ? "flex" : "max-lg:hidden"}`}>
          <nav aria-label={t("app.nav")} className="flex flex-1 flex-col gap-1">
            {links.map((link) => {
              const current = path === link.href || path.startsWith(`${link.href}/`);
              return (
                <Link key={link.href} href={link.href} onClick={() => setOpen(false)} aria-current={current ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-3 rounded-lg px-3 ${current ? "bg-brand-tint font-semibold text-brand-dark" : "hover:bg-canvas"}`}>
                  <Icon name={link.icon} />
                  {t(link.label)}
                  {link.href === "/messagerie" && <UnreadMessages />}
                  {link.href === "/notifications" && <UnreadNotifications />}
                </Link>
              );
            })}
          </nav>
          <div className="border-t border-line px-3 pt-4">
            <p className="font-semibold break-words text-ink">{fullName(me)}</p>
            <p className="mt-0.5 text-xs leading-snug text-muted">{me.active_organization.name}</p>
            <button type="button" onClick={signOut} className="mt-1 min-h-11 font-semibold text-brand hover:text-brand-dark">{t("nav.logout")}</button>
          </div>
        </div>
      </aside>
      <main id="contenu" className="flex min-w-0 flex-1 flex-col gap-5 p-4 sm:px-8 sm:py-6">
        {locked ? <RequiredTwoFactor /> : <>{path !== "/notifications" && <div className="contents print:hidden"><CriticalAlerts /></div>}{children}</>}
      </main>
    </div>
  );
}

function UnreadMessages() {
  const { data = [] } = useConversations();
  return <Count label="chat.unread" count={data.reduce((sum, item) => sum + (isMuted(item) ? 0 : item.unread_count), 0)} />;
}

const UnreadNotifications = () => <Count label="notifications.count" count={useUnread().data?.unread_count ?? 0} />;

function Count({ label, count }: { label: MessageKey; count: number }) {
  const { t } = useI18n();
  return count > 0 && <span aria-label={t(label, { count })} className="ml-auto rounded-full bg-brand px-2 text-xs leading-5 font-semibold text-white">{count > 99 ? "99+" : count}</span>;
}

/** Une alerte critique reste en tête de chaque écran tant qu'elle n'est pas lue. */
function CriticalAlerts() {
  const { t } = useI18n();
  const alerts = useUnread().data?.data.filter((item) => item.priority === "critical") ?? [];
  return alerts.map((item) => (
    <Notice key={item.id} tone="bad">
      <p className="font-bold">{item.title}</p>
      <p className="line-clamp-3 break-words whitespace-pre-line">{item.body}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-5">
        <TextLink href="/notifications">{t("alert.open")}</TextLink>
        <button type="button" onClick={() => void markRead({ ids: [item.id] }).catch(() => {})} className="min-h-11 font-semibold text-brand hover:text-brand-dark">{t("notifications.read")}</button>
      </div>
    </Notice>
  ));
}

function RequiredTwoFactor() {
  const { t } = useI18n();
  return (
    <div className="flex w-full max-w-xl flex-col gap-5">
      <PageHeader title={t("two_factor.required.title")} subtitle={t("two_factor.required")} />
      <Card><TwoFactorSetup /></Card>
    </div>
  );
}
