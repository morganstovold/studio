import { createStart } from "@tanstack/react-start";

/** Every screen depends on live records, so nothing is rendered ahead of time. */
export const startInstance = createStart(() => ({ defaultSsr: false }));
