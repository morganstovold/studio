import { useSyncExternalStore } from "react";

import { getBuildState } from "~/server/fns.ts";

import { type Activity, nothing } from "./activity.ts";

/** One prototype being made. Kept outside the screens, so moving around Studio does not lose sight of it. */
export interface Build extends Activity {
  readonly problem?: string;
}

const builds = new Map<string, Build>();
const listeners = new Set<() => void>();
const set = (id: string, build: Build | undefined) => {
  if (build) builds.set(id, build);
  else builds.delete(id);
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useBuild = (id: string) =>
  useSyncExternalStore(
    subscribe,
    () => builds.get(id),
    () => undefined,
  );

export const stepOf = (build: Activity | undefined) => build?.stages.at(-1)?.title ?? "Starting";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Starts the work and follows it until it ends. The work runs by itself on the server, so closing the window does not
 * stop it. Gives back the new version's number, or nothing when it did not work or stopped to ask you something.
 */
export async function runBuild(
  id: string,
  input: { request: string; fresh: boolean; resume?: boolean },
  /** The newest version there was before this. */
  before = 0,
): Promise<number | undefined> {
  if (builds.get(id) && !builds.get(id)!.problem) return undefined;
  let now: Build = nothing(Date.now());
  set(id, now);
  let done: number | undefined;
  let problem: string | undefined;
  try {
    const response = await fetch(`/api/prototypes/${id}/build`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!response.ok) throw new Error((await response.text()) || "Something went wrong.");
    await response.body?.cancel();
    let lost = 0;
    for (;;) {
      await pause(1500);
      let state: Awaited<ReturnType<typeof getBuildState>>;
      try {
        state = await getBuildState({ data: { id } });
        lost = 0;
      } catch {
        // A dropped connection says nothing about the work, which carries on. Give it a while before saying so.
        if (++lost < 8) continue;
        problem = "The connection was lost. The work carries on by itself, so look again in a few minutes.";
        break;
      }
      if (state.story) {
        now = state.story;
        set(id, now);
        continue;
      }
      if (state.problem) problem = state.problem;
      else if (state.held) break;
      else if (state.newest && (input.resume || state.newest > before)) done = state.newest;
      else problem = "The work stopped before it was finished. Please try again.";
      break;
    }
  } catch (error) {
    problem = error instanceof Error ? error.message : "Something went wrong.";
  }
  set(id, problem ? { ...now, html: "", problem } : undefined);
  return problem ? undefined : done;
}
