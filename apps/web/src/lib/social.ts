/** Open Graph and Twitter Card tags shared by every generated page. */
import { escapeHtml } from "./html.js";
import type { Locale } from "./i18n.js";

export const SITE_NAME = "Modo Valle";
/** Localised 1200x630 share images in public/: Spanish at /og.png, English at /og-en.png. */
export const OG_IMAGE_URLS: Record<Locale, string> = {
  es: "https://modovalle.app/og.png",
  en: "https://modovalle.app/og-en.png",
};
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
const X_ACCOUNT_HANDLE = "@ModoValle";

export const OG_IMAGE_ALT: Record<Locale, string> = {
  es: "Modo Valle: datos abiertos y gratuitos de tarifas de luz y gas en España",
  en: "Modo Valle: free open data on Spain's electricity and gas tariffs",
};

export function renderSocialMeta(opts: {
  locale: Locale;
  title: string;
  description: string;
  url: string;
}): string {
  const title = escapeHtml(opts.title);
  const description = escapeHtml(opts.description);
  const alt = escapeHtml(OG_IMAGE_ALT[opts.locale]);
  const image = OG_IMAGE_URLS[opts.locale];
  return [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:locale" content="${opts.locale === "es" ? "es_ES" : "en_US"}" />`,
    `<meta property="og:locale:alternate" content="${opts.locale === "es" ? "en_US" : "es_ES"}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${escapeHtml(opts.url)}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="${OG_IMAGE_WIDTH}" />`,
    `<meta property="og:image:height" content="${OG_IMAGE_HEIGHT}" />`,
    `<meta property="og:image:alt" content="${alt}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:site" content="${X_ACCOUNT_HANDLE}" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<meta name="twitter:image:alt" content="${alt}" />`,
  ].join("\n    ");
}
