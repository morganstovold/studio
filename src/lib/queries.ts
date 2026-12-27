import { queryOptions } from "@tanstack/react-query";

import {
  getCompany,
  listCompanyNames,
  getCounts,
  getHome,
  getMoney,
  getQueue,
  getSettings,
  listChanges,
  listCompanies,
  listDeals,
  listIntakes,
  listPeople,
  listSites,
  getSite,
  getSitesStatus,
  listTasks,
  listThreads,
} from "~/server/fns.ts";
import { getShoot, listPhotographers, listShoots } from "~/server/shoots.ts";

/** What each screen loads. Kept together so the shell can fetch them before they are opened. */
export const load = {
  home: queryOptions({ queryKey: ["home"], queryFn: () => getHome() }),
  counts: queryOptions({ queryKey: ["counts"], queryFn: () => getCounts(), refetchInterval: 60_000 }),
  companies: queryOptions({ queryKey: ["companies"], queryFn: () => listCompanies() }),
  people: queryOptions({ queryKey: ["people"], queryFn: () => listPeople() }),
  deals: queryOptions({ queryKey: ["deals"], queryFn: () => listDeals() }),
  tasks: queryOptions({ queryKey: ["tasks"], queryFn: () => listTasks() }),
  sites: queryOptions({ queryKey: ["sites"], queryFn: () => listSites() }),
  changes: queryOptions({ queryKey: ["changes"], queryFn: () => listChanges() }),
  sitesStatus: queryOptions({ queryKey: ["sites", "status"], queryFn: () => getSitesStatus(), staleTime: 60_000 }),
  site: (id: string) => queryOptions({ queryKey: ["sites", id], queryFn: () => getSite({ data: { id } }) }),
  intakes: queryOptions({ queryKey: ["intakes"], queryFn: () => listIntakes(), refetchInterval: 60_000 }),
  threads: queryOptions({ queryKey: ["threads"], queryFn: () => listThreads(), refetchInterval: 60_000 }),
  money: queryOptions({ queryKey: ["money"], queryFn: () => getMoney() }),
  queue: queryOptions({ queryKey: ["queue"], queryFn: () => getQueue() }),
  settings: queryOptions({ queryKey: ["settings"], queryFn: () => getSettings() }),
  photographers: queryOptions({ queryKey: ["photographers"], queryFn: () => listPhotographers() }),
  shoots: queryOptions({ queryKey: ["shoots"], queryFn: () => listShoots() }),
  companyShoots: (companyId: string) =>
    queryOptions({ queryKey: ["shoots", "company", companyId], queryFn: () => listShoots({ data: { companyId } }) }),
  shoot: (id: string) => queryOptions({ queryKey: ["shoots", id], queryFn: () => getShoot({ data: { id } }) }),
  companyNames: queryOptions({ queryKey: ["companyNames"], queryFn: () => listCompanyNames() }),
  company: (id: string) =>
    queryOptions({ queryKey: ["company", id], queryFn: () => getCompany({ data: { id } }), refetchInterval: 60_000 }),
};
