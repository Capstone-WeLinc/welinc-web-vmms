import plexSansLatin400 from "@fontsource/ibm-plex-sans/latin-400.css?inline";
import plexSansLatin500 from "@fontsource/ibm-plex-sans/latin-500.css?inline";
import plexSansLatin600 from "@fontsource/ibm-plex-sans/latin-600.css?inline";
import plexSansLatin700 from "@fontsource/ibm-plex-sans/latin-700.css?inline";
import plexSansLatinExt400 from "@fontsource/ibm-plex-sans/latin-ext-400.css?inline";
import plexSansLatinExt500 from "@fontsource/ibm-plex-sans/latin-ext-500.css?inline";
import plexSansLatinExt600 from "@fontsource/ibm-plex-sans/latin-ext-600.css?inline";
import plexSansLatinExt700 from "@fontsource/ibm-plex-sans/latin-ext-700.css?inline";

export const standaloneTypographyStyles = `
  ${[
    plexSansLatin400,
    plexSansLatin500,
    plexSansLatin600,
    plexSansLatin700,
    plexSansLatinExt400,
    plexSansLatinExt500,
    plexSansLatinExt600,
    plexSansLatinExt700,
  ].join("\n")}
  :root { --font-sans: "IBM Plex Sans", system-ui, sans-serif; }
  body { font-family: var(--font-sans); font-variant-numeric: lining-nums tabular-nums; }
`;

const standaloneColorTokens = [
  "--color-brand-primary",
  "--color-brand-dark",
  "--color-brand-black",
  "--color-brand-danger",
  "--color-brand-warning",
  "--color-brand-success",
  "--color-error-bg",
  "--color-success-bg",
  "--color-warning-bg",
  "--color-info-bg",
  "--color-status-success",
  "--color-status-info",
  "--color-status-secondary",
  "--color-status-warning",
  "--color-status-caution",
  "--color-status-error",
  "--color-status-pending",
  "--color-status-special",
  "--color-status-neutral",
  "--color-maintenance-upcoming-bg",
  "--color-maintenance-upcoming-fg",
  "--color-maintenance-due-bg",
  "--color-maintenance-due-fg",
  "--color-maintenance-progress-bg",
  "--color-maintenance-progress-fg",
  "--color-maintenance-review-bg",
  "--color-maintenance-review-fg",
  "--color-maintenance-completed-bg",
  "--color-maintenance-completed-fg",
  "--color-maintenance-overdue-bg",
  "--color-maintenance-overdue-fg",
  "--color-maintenance-cancelled-bg",
  "--color-maintenance-cancelled-fg",
  "--color-page-bg",
  "--color-card-bg",
  "--color-text-primary",
  "--color-text-secondary",
  "--color-border",
  "--color-input-bg",
  "--color-input-border",
  "--color-divider",
  "--color-card-bg-hover",
  "--color-table-head",
  "--color-highlight",
  "--color-highlight-foreground",
  "--color-sidebar",
  "--color-sidebar-mark",
];

export function standaloneColorTokenStyles(): string {
  const root = window.getComputedStyle(document.documentElement);
  const declarations = standaloneColorTokens
    .map((token) => `${token}:${root.getPropertyValue(token).trim()}`)
    .filter((declaration) => !declaration.endsWith(":"))
    .join(";");
  return `:root{${declarations}}`;
}
