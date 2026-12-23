import { queryOptions } from "@tanstack/react-query";

import {
  getCompany,
  listCompanyNames,
  getCounts,
  getHome,
  getMoney,
  getQueue,
  getPrototype,
  getSettings,
  getStory,
  listChanges,
  listCompanies,
  listDeals,
  listIntakes,
  listPeople,
  listPrototypes,
  listSites,
  getSite,
  getSitesStatus,
  listTasks,
  listThreads,
} from "~/server/fns.ts";

import { isBuilding } from "./activity.ts";
import { JUDGING_LASTS } from "./prototype.ts";

/** What each screen loads. Kept together so the shell can fetch them before they are opened. */
export const load = {
  home: queryOptions({ queryKey: ["home"], queryFn: () => getHome() }),
  counts: queryOptions({ queryKey: ["counts"], queryFn: () => getCounts(), refetchInterval: 60_000 }),
  companies: queryOptions({ queryKey: ["companies"], queryFn: () => listCompanies() }),
  people: queryOptions({ queryKey: ["people"], queryFn: () => listPeople() }),
  deals: queryOptions({ queryKey: ["deals"], queryFn: () => listDeals() }),
  tasks: queryOptions({ queryKey: ["tasks"], queryFn: () => listTasks() }),
  sites: queryOptions({ queryKey: ["sites"], queryFn: () => listSites() }),
  // Follows along while anything is being built, whichever window started it.
  prototypes: queryOptions({
    queryKey: ["prototypes"],
    queryFn: () => listPrototypes(),
    refetchInterval: (q) =>
      q.state.data?.some(
        (p) => isBuilding(p.buildingAt) || (p.judgingSince && Date.now() - p.judgingSince < JUDGING_LASTS),
      )
        ? 5000
        : 30_000,
  }),
  story: (id: string) =>
    queryOptions({
      queryKey: ["story", id],
      queryFn: () => getStory({ data: { id } }),
      staleTime: 0,
      gcTime: 0,
      refetchInterval: 2000,
    }),
  changes: queryOptions({ queryKey: ["changes"], queryFn: () => listChanges() }),
  sitesStatus: queryOptions({ queryKey: ["sites", "status"], queryFn: () => getSitesStatus(), staleTime: 60_000 }),
  site: (id: string) => queryOptions({ queryKey: ["sites", id], queryFn: () => getSite({ data: { id } }) }),
  intakes: queryOptions({ queryKey: ["intakes"], queryFn: () => listIntakes(), refetchInterval: 60_000 }),
  threads: queryOptions({ queryKey: ["threads"], queryFn: () => listThreads(), refetchInterval: 60_000 }),
  money: queryOptions({ queryKey: ["money"], queryFn: () => getMoney() }),
  queue: queryOptions({ queryKey: ["queue"], queryFn: () => getQueue() }),
  settings: queryOptions({ queryKey: ["settings"], queryFn: () => getSettings() }),
  // Looks again by itself only while a build started in another window is going on.
  prototype: (id: string) =>
    queryOptions({
      queryKey: ["prototype", id],
      queryFn: () => getPrototype({ data: { id } }),
      refetchInterval: (q) => (q.state.data?.working || q.state.data?.judging !== null ? 5000 : false),
    }),
  companyNames: queryOptions({ queryKey: ["companyNames"], queryFn: () => listCompanyNames() }),
  company: (id: string) =>
    queryOptions({ queryKey: ["company", id], queryFn: () => getCompany({ data: { id } }), refetchInterval: 60_000 }),
};
