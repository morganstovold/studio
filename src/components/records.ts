import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";

import { patched, without } from "~/lib/patch.ts";
import { deleteRecord, type Table, updateRecord } from "~/server/fns.ts";

import { problemText, toast } from "./ui.tsx";

/** Shows a change everywhere at once. Returns the way back, in case the server says no. */
async function ahead(queries: QueryClient, change: (data: unknown) => unknown) {
  await queries.cancelQueries();
  const before = queries.getQueriesData({});
  queries.setQueriesData({}, (data: unknown) => change(data));
  return () => {
    for (const [key, data] of before) queries.setQueryData(key, data);
  };
}

/** Edits one record. The screen changes at once and the save follows. */
export function useSave(table: Table) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; values: Record<string, unknown> }) => updateRecord({ data: { table, ...input } }),
    onMutate: ({ id, values }) => ahead(queries, (data) => patched(data, id, values)),
    onError: (error, _input, back) => {
      back?.();
      toast(problemText(error), true);
    },
    onSettled: () => void queries.invalidateQueries(),
  });
}

export function useDelete(table: Table, done: string, after?: () => void) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => deleteRecord({ data: { table, ids } }),
    onMutate: (ids) => ahead(queries, (data) => without(data, new Set(ids))),
    onSuccess: () => {
      toast(done);
      after?.();
    },
    onError: (error, _ids, back) => {
      back?.();
      toast(problemText(error), true);
    },
    onSettled: () => void queries.invalidateQueries(),
  });
}

/** Ticks off a task that a screen only lists while it is open, so it leaves the list at once. */
export function useDone() {
  const queries = useQueryClient();
  const save = useMutation({
    mutationFn: (id: string) => updateRecord({ data: { table: "tasks", id, values: { doneAt: Date.now() } } }),
    onMutate: (id) => ahead(queries, (data) => without(data, new Set([id]))),
    onSuccess: () => toast("Task finished"),
    onError: (error, _id, back) => {
      back?.();
      toast(problemText(error), true);
    },
    onSettled: () => void queries.invalidateQueries(),
  });
  return (id: string) => save.mutate(id);
}
