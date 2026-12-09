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
