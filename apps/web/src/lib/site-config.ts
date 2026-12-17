export type SiteMode = "landing" | "app" | "all";

export const SITE_MODE: SiteMode =
  import.meta.env.VITE_SITE_MODE === "landing"
    ? "landing"
    : import.meta.env.VITE_SITE_MODE === "app"
      ? "app"
      : "all";

export const APP_ORIGIN =
  (import.meta.env.VITE_APP_URL as string | undefined)?.trim().replace(/\/+$/, "") ||
  "https://app.browcode.sukhjitsingh.tech";

export const LANDING_ORIGIN =
  (import.meta.env.VITE_LANDING_URL as string | undefined)?.trim().replace(/\/+$/, "") ||
  "https://browcode.sukhjitsingh.tech";
