/** Static onboarding pages for the Modo Valle MCP server: /mcp/ (ES) and /en/mcp/ (EN). */
import { renderCatalogShell } from "./catalog.js";
import { escapeHtml } from "./html.js";
import type { Locale } from "./i18n.js";

export const MCP_ENDPOINT = "https://mcp.modovalle.app";
export const MCP_PAGE_PATHS = { es: "/mcp/", en: "/en/mcp/" } as const;

export const CURSOR_INSTALL_URL =
  "cursor://anysphere.cursor-deeplink/mcp/install?name=modovalle&config=" +
  Buffer.from(JSON.stringify({ url: MCP_ENDPOINT })).toString("base64");
export const VSCODE_INSTALL_URL =
  "vscode:mcp/install?" +
  encodeURIComponent(JSON.stringify({ name: "modovalle", type: "http", url: MCP_ENDPOINT }));
export const CLAUDE_CODE_COMMAND = "claude mcp add --transport http modovalle " + MCP_ENDPOINT;
export const CONFIG_SNIPPET = JSON.stringify(
  { mcpServers: { modovalle: { url: MCP_ENDPOINT } } },
  null,
  2,
);

const TOOLS: [string, string, string][] = [
  [
    "search_retailers",
    "Busca comercializadoras de luz y gas por nombre, NIF/CIF o marca.",
    "Search electricity and gas retailers by name, tax ID or brand.",
  ],
  [
    "get_retailer",
    "Ficha completa de una comercializadora y sus tarifas.",
    "Full record of one retailer and its tariffs.",
  ],
  [
    "dataset_info",
    "Recuentos, versión de los datos y licencia.",
    "Counts, data version and licence.",
  ],
  [
    "search_electricity_tariffs",
    "Lista tarifas de luz domésticas (2.0TD).",
    "List household electricity tariffs (2.0TD).",
  ],
  [
    "get_electricity_tariff",
    "Ficha completa de una tarifa de luz.",
    "Full record of one electricity tariff.",
  ],
  [
    "estimate_annual_electricity_cost",
    "Estima y ordena el coste anual de luz.",
    "Estimate and rank annual electricity costs.",
  ],
  [
    "search_gas_tariffs",
    "Lista tarifas de gas natural domésticas (RL.1–RL.3).",
    "List household natural gas tariffs (RL.1–RL.3).",
  ],
  ["get_gas_tariff", "Ficha completa de una tarifa de gas.", "Full record of one gas tariff."],
  [
    "estimate_annual_gas_cost",
    "Estima y ordena el coste anual de gas.",
    "Estimate and rank annual gas costs.",
  ],
  [
    "estimate_annual_dual_cost",
    "Compara luz + gas juntos frente a contratarlos por separado.",
    "Compare electricity + gas together versus contracting them separately.",
  ],
];

const PROMPTS = {
  es: [
    [
      "Luz",
      "Tengo 4,6 kW contratados y consumo unos 3.500 kWh de luz al año en la península. ¿Qué tarifas de luz salen más baratas según Modo Valle?",
    ],
    [
      "Gas",
      "Consumo unos 8.000 kWh de gas natural al año. Compara las tarifas de gas domésticas y dime las más baratas con su fuente.",
    ],
    [
      "Luz + gas",
      "Tengo luz y gas en casa: 4,6 kW, 3.500 kWh de luz y 7.000 kWh de gas al año. ¿Me conviene contratar luz y gas con la misma comercializadora o por separado?",
    ],
  ],
  en: [
    [
      "Electricity",
      "I have 4.6 kW of contracted power and use about 3,500 kWh of electricity a year in mainland Spain. Which electricity tariffs are cheapest according to Modo Valle?",
    ],
    [
      "Gas",
      "I use about 8,000 kWh of natural gas a year. Compare domestic gas tariffs and tell me the cheapest ones with their sources.",
    ],
    [
      "Electricity + gas",
      "I have electricity and gas at home: 4.6 kW, 3,500 kWh of electricity and 7,000 kWh of gas a year. Is it better to get both from the same retailer or separately?",
    ],
  ],
} as const;

function copyButton(value: string, locale: Locale, label: string): string {
  const es = locale === "es";
  return (
    '<button type="button" class="mcp-copy" data-copy="' +
    escapeHtml(value) +
    '" data-copied="' +
    (es ? "Copiado" : "Copied") +
    '" aria-label="' +
    escapeHtml(label) +
    '">' +
    (es ? "Copiar" : "Copy") +
    "</button>"
  );
}

function codeBlock(value: string, locale: Locale, label: string): string {
  return (
    '<div class="mcp-code"><pre><code>' +
    escapeHtml(value) +
    "</code></pre>" +
    copyButton(value, locale, label) +
    "</div>"
  );
}

export const MCP_COPY_SCRIPT =
  "<script>" +
  'document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("button.mcp-copy");if(!b||!navigator.clipboard)return;var o=b.textContent;navigator.clipboard.writeText(b.dataset.copy||"").then(function(){b.textContent=b.dataset.copied||o;setTimeout(function(){b.textContent=o},2000)})})' +
  "<" +
  "/script>";

/** Shared install + example prompts block, used on the home pages and on /mcp/ and /en/mcp/. */
export function renderMcpOnboarding(locale: Locale): string {
  const es = locale === "es";
  const copyLabel = es ? "Copiar" : "Copy";
  const promptsHtml = PROMPTS[locale]
    .map(
      ([label, text]) =>
        '<li class="mcp-prompt"><p class="mcp-prompt-label">' +
        escapeHtml(label) +
        '</p><div class="mcp-code"><p class="mcp-prompt-text">' +
        escapeHtml(text) +
        "</p>" +
        copyButton(text, locale, copyLabel + ": " + label) +
        "</div></li>",
    )
    .join("\n");
  return [
    '<div class="mcp-onboarding">',
    '<section class="mod-card">',
    "<h2>" + (es ? "Instalación en un clic" : "One-click install") + "</h2>",
    '<p class="mcp-actions"><a class="mcp-btn" href="' +
      escapeHtml(CURSOR_INSTALL_URL) +
      '">' +
      (es ? "Añadir a Cursor" : "Add to Cursor") +
      '</a> <a class="mcp-btn" href="' +
      escapeHtml(VSCODE_INSTALL_URL) +
      '">' +
      (es ? "Añadir a VS Code" : "Add to VS Code") +
      "</a></p>",
    "<h3>Claude Code</h3>",
    codeBlock(
      CLAUDE_CODE_COMMAND,
      locale,
      es ? "Copiar el comando de Claude Code" : "Copy the Claude Code command",
    ),
    "</section>",
    '<section class="mod-card">',
    "<h2>" + (es ? "Claude, ChatGPT y Grok" : "Claude, ChatGPT and Grok") + "</h2>",
    "<ul>",
    es
      ? "<li><strong>Claude.ai / Claude Desktop:</strong> abre Ajustes → Conectores → Añadir conector personalizado, pega <code>" +
        MCP_ENDPOINT +
        "</code> y guarda. No hace falta autenticación.</li>"
      : "<li><strong>Claude.ai / Claude Desktop:</strong> open Settings → Connectors → Add custom connector, paste <code>" +
        MCP_ENDPOINT +
        "</code> and save. No authentication is needed.</li>",
    es
      ? "<li><strong>ChatGPT:</strong> en modo desarrollador, añade un conector o aplicación con la URL MCP <code>" +
        MCP_ENDPOINT +
        "</code>, sin autenticación.</li>"
      : "<li><strong>ChatGPT:</strong> in developer mode, add a connector or app with the MCP URL <code>" +
        MCP_ENDPOINT +
        "</code>, with no authentication.</li>",
    es
      ? '<li><strong>Grok:</strong> entra en <a href="https://grok.com/connectors">grok.com/connectors</a> (web, iOS o Android), pulsa New Connector y luego Custom, pon el nombre Modo Valle y la URL <code>' +
        MCP_ENDPOINT +
        "</code>, y guarda. No necesita autenticación.</li>"
      : '<li><strong>Grok:</strong> go to <a href="https://grok.com/connectors">grok.com/connectors</a> (web, iOS or Android), select New Connector and then Custom, enter the name Modo Valle and the URL <code>' +
        MCP_ENDPOINT +
        "</code>, and save. No authentication is needed.</li>",
    "</ul>",
    "<h3>" + (es ? "Configuración JSON" : "JSON configuration") + "</h3>",
    codeBlock(
      CONFIG_SNIPPET,
      locale,
      es ? "Copiar la configuración JSON" : "Copy the JSON configuration",
    ),
    "</section>",
    '<section class="mod-card">',
    "<h2>" + (es ? "Ejemplos de preguntas" : "Example prompts") + "</h2>",
    '<ul class="mcp-prompts">',
    promptsHtml,
    "</ul>",
    "</section>",
    "</div>",
  ].join("\n");
}

/** Tool overview block for the MCP pages. */
function renderMcpTools(locale: Locale): string {
  const es = locale === "es";
  const toolsHtml = TOOLS.map(
    ([name, dEs, dEn]) =>
      "<li><code>" + escapeHtml(name) + "</code> · " + escapeHtml(es ? dEs : dEn) + "</li>",
  ).join("\n");
  return [
    '<section class="mod-card">',
    "<h2>" + (es ? "Herramientas (10, solo lectura)" : "Tools (10, read-only)") + "</h2>",
    '<ul class="mcp-tools">',
    toolsHtml,
    "</ul>",
    es
      ? "<p>También incluye 3 prompts predefinidos: <code>compare_electricity_tariffs</code>, <code>compare_gas_tariffs</code> y <code>compare_dual_tariffs</code>.</p>"
      : "<p>It also includes 3 predefined prompts: <code>compare_electricity_tariffs</code>, <code>compare_gas_tariffs</code> and <code>compare_dual_tariffs</code>.</p>",
    '<p><a href="/.well-known/mcp/server-card.json">server-card.json</a> · <a href="/llms.txt">llms.txt</a> · <a href="' +
      (es ? "/comparador/" : "/en/comparator/") +
      '">' +
      (es ? "Comparador" : "Comparator") +
      "</a></p>",
    "</section>",
  ].join("\n");
}

export function renderMcpPage(locale: Locale, assetsHtml: string): string {
  const es = locale === "es";
  const title = es
    ? "Servidor MCP de Modo Valle: conecta tu asistente · Modo Valle"
    : "Modo Valle MCP server: connect your assistant · Modo Valle";
  const description = es
    ? "Conecta Claude, ChatGPT, Grok, Cursor o VS Code al servidor MCP público y gratuito de Modo Valle para consultar tarifas de luz y gas domésticas de datos abiertos CC BY 4.0."
    : "Connect Claude, ChatGPT, Grok, Cursor or VS Code to the free public Modo Valle MCP server to look up household electricity and gas tariffs from CC BY 4.0 open data.";

  const mainHtml = [
    es ? "      <h1>Servidor MCP de Modo Valle</h1>" : "      <h1>Modo Valle MCP server</h1>",
    es
      ? '      <p class="mcp-lede">Modo Valle ofrece un servidor MCP público, gratuito y de solo lectura sobre datos abiertos (CC BY 4.0) de comercializadoras y tarifas domésticas de luz y gas en España. No requiere registro ni autenticación.</p>'
      : '      <p class="mcp-lede">Modo Valle offers a free, public, read-only MCP server over CC BY 4.0 open data on Spanish household electricity and gas retailers and tariffs. No sign-up or authentication is required.</p>',
    '      <div class="mcp-code"><pre><code>' +
      MCP_ENDPOINT +
      "</code></pre>" +
      copyButton(
        MCP_ENDPOINT,
        locale,
        es ? "Copiar la URL del servidor MCP" : "Copy the MCP server URL",
      ) +
      "</div>",
    renderMcpOnboarding(locale),
    renderMcpTools(locale),
    '      <p class="mcp-directory">' +
      (es ? "También en " : "Also on ") +
      '<a href="https://glama.ai/mcp/connectors/app.modovalle/modovalle">Glama</a></p>',
  ].join("\n");

  return renderCatalogShell({
    locale,
    title,
    description,
    esPath: MCP_PAGE_PATHS.es,
    enPath: MCP_PAGE_PATHS.en,
    assetsHtml: assetsHtml + MCP_COPY_SCRIPT,
    jsonLd: [],
    mainHtml,
  });
}
