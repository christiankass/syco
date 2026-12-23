"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { usePartners } from "./data";
import { useSession } from "./session";

/** Filtres d'une page. Ils vivent dans l'adresse : le bouton Retour du navigateur les retrouve. */
export function useFilters() {
  const path = usePathname();
  const query = useSearchParams();
  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(window.location.search);
    for (const [name, value] of Object.entries(changes)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    // L'adresse change aussitôt : deux filtres modifiés coup sur coup ne s'effacent pas l'un l'autre
    window.history.replaceState(null, "", `${path}?${next}`);
  };
  return { value: (name: string) => query.get(name) ?? undefined, set };
}

/** Champ de recherche relié à l'adresse, après une courte pause dans la saisie. */
export function useSearch({ value, set }: ReturnType<typeof useFilters>) {
  const [text, setText] = useState(value("q") ?? "");
  useEffect(() => {
    const timer = setTimeout(() => {
      const wanted = text.trim().length >= 2 ? text.trim() : "";
      if (wanted !== (new URLSearchParams(window.location.search).get("q") ?? "")) set({ q: wanted });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seule la saisie relance la recherche
  }, [text]);
  return [text, setText] as const;
}

/** Organisations dont les rapports se lisent ici : la mienne, et les partenaires pour ceux qui les suivent. */
export function useReadable() {
  const { me, can } = useSession();
  const crossing = can("reports.view_partners");
  const partners = usePartners(crossing).data ?? [];
  return { crossing, organizations: [me.active_organization, ...partners] };
}
