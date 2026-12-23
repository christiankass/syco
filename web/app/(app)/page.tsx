"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { sections } from "@/components/shell";
import { Loading } from "@/components/ui";
import { useSession } from "@/lib/session";

/** Ouvre la première rubrique accessible. Pour un responsable, c'est le tableau de bord. */
export default function HomePage() {
  const { can } = useSession();
  const router = useRouter();
  const target = sections.find((section) => section.permissions.length === 0 || section.permissions.some(can))?.href ?? "/profil";
  useEffect(() => router.replace(target), [router, target]);
  return <Loading />;
}
