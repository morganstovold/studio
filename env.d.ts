import type { WorkerEnv } from "./alchemy.run.ts";

declare global {
  type Env = WorkerEnv;
  namespace Cloudflare {
    interface Env extends WorkerEnv {}
  }
}

