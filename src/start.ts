import { createCsrfMiddleware, createStart } from "@tanstack/react-start";

/**
 * Server functions answer only to Studio's own pages. A browser says where a request came from, and one from any
 * other site is turned away before it reaches a function. The functions check this again themselves, see guard.ts.
 */
const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" });

/** Every screen depends on live records, so nothing is rendered ahead of time. */
export const startInstance = createStart(() => ({ defaultSsr: false, requestMiddleware: [csrf] }));
