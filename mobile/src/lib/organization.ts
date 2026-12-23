import type { Me } from "./api";
import { useChats } from "./chats";
import { useNotices } from "./notices";
import { useReports } from "./reports";
import { useSession } from "./session";

/** Change d'organisation, une fois les envois en cours arrêtés. */
export function useOrganizationSwitch() {
  const { send, setMe } = useSession();
  const { store: reports } = useReports();
  const { store: chats } = useChats();
  const { store } = useNotices();
  return (organization_id: string) => reports.alone(() => chats.alone(() => store.alone(async () => setMe(await send<Me>("PUT", "/me/active-organization", { organization_id })))));
}
