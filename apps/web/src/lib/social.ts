/** Open Graph and Twitter Card tags shared by every generated page. */
import { escapeHtml } from "./html.js";
import type { Locale } from "./i18n.js";

export const SITE_NAME = "Modo Valle";
export const OG_IMAGE_URL = "https://modovalle.app/og.png";
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
const X_ACCOUNT_HANDLE = "@ModoValle";

const OG_IMAGE_ALT: Record<Locale, string> = {
  es: "Logotipo de Modo Valle",
  en: "Modo Valle logo",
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
  return [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:locale" content="${opts.locale === "es" ? "es_ES" : "en_US"}" />`,
    `<meta property="og:locale:alternate" content="${opts.locale === "es" ? "en_US" : "es_ES"}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${escapeHtml(opts.url)}" />`,
    `<meta property="og:image" content="${OG_IMAGE_URL}" />`,
    `<meta property="og:image:width" content="${OG_IMAGE_WIDTH}" />`,
    `<meta property="og:image:height" content="${OG_IMAGE_HEIGHT}" />`,
    `<meta property="og:image:alt" content="${alt}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:site" content="${X_ACCOUNT_HANDLE}" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${OG_IMAGE_URL}" />`,
    `<meta name="twitter:image:alt" content="${alt}" />`,
  ].join("\n    ");
}
