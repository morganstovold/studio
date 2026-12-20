import { createColorScheme, createLocalStorage } from "@ui-sdk/core";

/** Light, dark or whatever the device uses. Kept in this browser and applied before the page is drawn. */
export const theme = createColorScheme({ global: true, storage: createLocalStorage("studio-theme") });
