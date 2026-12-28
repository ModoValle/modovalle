/** Umami Cloud page analytics, injected at build time when UMAMI_WEBSITE_ID is a valid UUID. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function umamiScriptTag(websiteId: string | undefined): string {
  const id = (websiteId ?? "").trim();
  if (!UUID.test(id)) return "";
  return (
    '<script defer src="https://cloud.umami.is/script.js" data-website-id="' +
    id.toLowerCase() +
    '"></script>'
  );
}

/** Inserts the Umami script before </head>; leaves HTML unchanged when disabled or already present. */
export function injectUmami(html: string, websiteId: string | undefined): string {
  const tag = umamiScriptTag(websiteId);
  if (!tag || !html.includes("</head>") || html.includes("cloud.umami.is/script.js")) return html;
  return html.replace("</head>", "  " + tag + "\n  </head>");
}
