"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Field, Select } from "@/components/form";
import { Guard } from "@/components/guard";
import { rolesOf } from "@/components/roles-field";
import { Button, ButtonLink, Card, Loading, Notice, PageHeader, Table, TextLink } from "@/components/ui";
import { UserBadge } from "@/components/user-badge";
import { api, call, type RoleCode } from "@/lib/api";
import { useOrganizations, usePages } from "@/lib/data";
import { formatMoment, fullName } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export default function UsersPage() {
  return <Guard permission="users.manage"><Users /></Guard>;
}

function Users() {
  const { t, locale } = useI18n();
  const { me, can } = useSession();
  const router = useRouter();
  const query = useSearchParams();
  const own = me.active_organization;
  const organizations = useOrganizations(can("organizations.manage")).data;
  const organizationId = query.get("organisation") ?? own.id;
  const organization = organizations?.find((item) => item.id === organizationId) ?? own;
  const isOwn = organizationId === own.id;

  // Les filtres vivent dans l'adresse : le bouton Retour du navigateur les retrouve
  function filter(name: string, value: string) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(name, value);
    else next.delete(name);
    if (name === "organisation") next.delete("role"); // les rôles diffèrent selon le type d'organisation
    router.replace(`/utilisateurs?${next}`, { scroll: false });
  }

  const [text, setText] = useState(query.get("q") ?? "");
  useEffect(() => {
    const timer = setTimeout(() => {
      const wanted = text.trim().length >= 2 ? text.trim() : "";
      if (wanted !== (new URLSearchParams(window.location.search).get("q") ?? "")) filter("q", wanted);
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seule la saisie relance la recherche
  }, [text]);

  const state = query.get("etat");
  const filters = {
    q: query.get("q") ?? undefined, role: (query.get("role") as RoleCode | null) ?? undefined,
    is_active: state ? state === "actif" : undefined, organization_id: isOwn ? undefined : organizationId,
  };
  const { items, error, mutate, more, isLoadingMore } = usePages("users", filters, (cursor) => call(api.GET("/users", { params: { query: { ...filters, cursor } } })));

  return (
    <>
      <PageHeader title={t("nav.users")} subtitle={t("users.subtitle")}>
        {isOwn && <ButtonLink href="/utilisateurs/importer" icon="users">{t("import.users")}</ButtonLink>}
        <ButtonLink href={`/utilisateurs/nouveau${isOwn ? "" : `?organisation=${organizationId}`}`} variant="primary" icon="plus">{t("users.invite")}</ButtonLink>
      </PageHeader>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr]">
        <Field compact name="q" type="search" label={t("users.search")} placeholder={t("users.search.placeholder")} value={text} onChange={(event) => setText(event.target.value)} />
        {organizations && (
          <Select compact name="organisation" label={t("org.name")} value={organizationId} onChange={(event) => filter("organisation", event.target.value === own.id ? "" : event.target.value)}>
            {organizations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        )}
        <Select compact name="role" label={t("users.role")} value={filters.role ?? ""} onChange={(event) => filter("role", event.target.value)}>
          <option value="">{t("app.all")}</option>
          {rolesOf(organization.kind).map((role) => <option key={role} value={role}>{t(`role.${role}`)}</option>)}
        </Select>
        <Select compact name="etat" label={t("app.state")} value={state ?? ""} onChange={(event) => filter("etat", event.target.value)}>
          <option value="">{t("app.all")}</option>
          <option value="actif">{t("users.state.active")}</option>
          <option value="suspendu">{t("users.state.suspended")}</option>
        </Select>
      </div>
      {!isOwn && <Notice tone="info">{t("users.partner_note", { name: organization.name })}</Notice>}
      {!items || error ? <Loading error={error} retry={() => void mutate()} /> : (
        <Card flush>
          {items.length === 0 ? <p className="px-4 py-8 text-center text-muted">{t("users.empty")}</p> : (
            <Table caption={t("nav.users")} columns={["users.name", "users.team", "users.role", "users.last_seen", "app.state"].map((key) => ({ label: t(key as "users.name") }))}
              rows={items.map((user) => ({ key: user.id, cells: [
                isOwn ? <TextLink key="name" href={`/utilisateurs/${user.id}`}>{fullName(user)}</TextLink> : fullName(user),
                user.assignment?.team?.name ?? user.assignment?.department.name ?? "–",
                [...new Set(user.roles.map(({ role }) => t(`role.${role}`)))].join(", ") || "–",
                formatMoment(user.last_seen_at, own.timezone, locale, t),
                <UserBadge key="state" user={user} />,
              ] }))} />
          )}
          {more && <div className="border-t border-line p-3"><Button onClick={more} pending={isLoadingMore}>{t("app.more")}</Button></div>}
        </Card>
      )}
      <p className="leading-normal text-muted">{t("users.note")}</p>
    </>
  );
}
