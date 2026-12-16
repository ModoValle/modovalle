/** UI strings for the two site locales. Spanish is the default. */

export type Locale = "es" | "en";
export const LOCALES: readonly Locale[] = ["es", "en"];

export interface Strings {
  htmlLang: string;
  title: string;
  metaDescription: string;
  skip: string;
  home: string;
  navLabel: string;
  navAbout: string;
  navMcp: string;
  navRetailers: string;
  langSwitcherLabel: string;
  langNames: Record<Locale, string>;
  githubButton: string;
  heroEyebrow: string;
  heroTitle: string;
  heroLead: string;
  heroCtaRetailers: string;
  heroCtaData: string;
  curveTitle: string;
  curveDesc: string;
  curveValle: string;
  curveHours: [string, string, string, string, string];
  curveAxis: string;
  statsLabel: string;
  statReviewed: string;
  statWithPrices: string;
  statFree: string;
  statsNoteNoData: string;
  statsNoteUnavailable: string;
  aboutTitle: string;
  aboutFreeTitle: string;
  aboutFree: string;
  aboutOpenTitle: string;
  aboutOpenBefore: string;
  aboutOpenAfter: string;
  aboutFixTitle: string;
  aboutFixBefore: string;
  aboutFixIssue: string;
  aboutFixOr: string;
  aboutFixPr: string;
  aboutFixAfter: string;
  aboutDailyTitle: string;
  aboutDaily: string;
  mcpTitle: string;
  mcpText: string;
  comingSoon: string;
  retailersTitle: string;
  retailersIntroBefore: string;
  retailersIntroAfter: string;
  emptyState: string;
  emptyUnavailable: string;
  emptyLink: string;
  search: string;
  searchPlaceholder: string;
  filterAll: string;
  colRetailer: string;
  colSells: string;
  colPrices: string;
  colMembership: string;
  colArea: string;
  colSource: string;
  countOne: string;
  countMany: string;
  countFiltered: string;
  noneMatch: string;
  yes: string;
  no: string;
  unclear: string;
  unclearReasons: Record<string, string>;
  noPublicPrices: string;
  notApplicable: string;
  unknown: string;
  feeSuffix: string;
  sourceLabels: Record<"prices" | "evidence" | "website", string>;
  censusNote: string;
  scopeNames: Record<string, string>;
  legendSummary: string;
  legendSells: string;
  legendPrices: string;
  legendMembership: string;
  legendArea: string;
  legendUnknown: string;
  disclaimerTitle: string;
  disclaimer: string;
  footerData: string;
  footerLicense: string;
}

const scopeEs: Record<string, string> = {
  N: "Nacional",
  P: "Peninsular",
  p: "Peninsular",
  AL: "Alicante",
  AN: "Andorra",
  AR: "Aragón",
  B: "Barcelona",
  CAT: "Cataluña",
  GE: "Girona",
  MU: "Murcia",
  RI: "La Rioja",
  T: "Tarragona",
  V: "Comunitat Valenciana",
  "INT FR": "Intercambio con Francia",
  SB: "Sistema balear",
  GC: "Gran Canaria",
  TG: "Tenerife–La Gomera",
  FL: "Fuerteventura–Lanzarote",
  PA: "La Palma",
  HI: "El Hierro",
  CE: "Ceuta",
  ML: "Melilla",
};

const scopeEn: Record<string, string> = {
  N: "National",
  P: "Peninsular",
  p: "Peninsular",
  AL: "Alicante",
  AN: "Andorra",
  AR: "Aragón",
  B: "Barcelona",
  CAT: "Catalonia",
  GE: "Girona",
  MU: "Murcia",
  RI: "La Rioja",
  T: "Tarragona",
  V: "Valencian Community",
  "INT FR": "Exchange with France",
  SB: "Balearic system",
  GC: "Gran Canaria",
  TG: "Tenerife–La Gomera",
  FL: "Fuerteventura–Lanzarote",
  PA: "La Palma",
  HI: "El Hierro",
  CE: "Ceuta",
  ML: "Melilla",
};

const es: Strings = {
  htmlLang: "es",
  title: "modovalle · compara tarifas de luz para el hogar",
  metaDescription:
    "modovalle es un proyecto gratuito para comparar tarifas de luz domésticas, primero como MCP.",
  skip: "Saltar al contenido",
  home: "modovalle, inicio",
  navLabel: "Principal",
  navAbout: "Qué es",
  navMcp: "MCP",
  navRetailers: "Comercializadoras",
  langSwitcherLabel: "Idioma",
  langNames: { es: "Español", en: "English" },
  githubButton: "Ver en GitHub",
  heroEyebrow: "Comparador de tarifas de luz · MCP",
  heroTitle: "Encuentra tu tarifa de luz en horas valle",
  heroLead:
    "modovalle es un proyecto gratuito para comparar tarifas de luz domésticas, pensado primero para usarse desde tu asistente de IA mediante MCP.",
  heroCtaRetailers: "Ver comercializadoras",
  heroCtaData: "Explorar los datos",
  curveTitle: "Precio de la luz a lo largo de un día",
  curveDesc:
    "Ilustración de la curva de precio de la luz durante un día: el precio es más bajo de madrugada, en las horas valle, y sube en las horas punta de la mañana y de la tarde.",
  curveValle: "valle",
  curveHours: ["00 h", "06 h", "12 h", "18 h", "24 h"],
  curveAxis: "Hora del día",
  statsLabel: "modovalle en cifras",
  statReviewed: "Comercializadoras revisadas",
  statWithPrices: "Con precios publicados",
  statFree: "Gratis, para siempre",
  statsNoteNoData:
    "Todavía no hay datos publicados en ModoValle/data; las cifras aparecerán con los primeros datos.",
  statsNoteUnavailable:
    "No se pudieron cargar los datos al generar esta página; las cifras aparecerán en la próxima actualización.",
  aboutTitle: "¿Qué es modovalle?",
  aboutFreeTitle: "Gratis.",
  aboutFree: "Usar modovalle no cuesta nada.",
  aboutOpenTitle: "Datos abiertos.",
  aboutOpenBefore: "Los datos de comercializadoras y tarifas están en ",
  aboutOpenAfter: " en GitHub, con licencia ",
  aboutFixTitle: "Cualquiera puede corregir los datos.",
  aboutFixBefore: "¿Has visto un dato erróneo o desactualizado? Abre una ",
  aboutFixIssue: "issue",
  aboutFixOr: " o un ",
  aboutFixPr: "pull request",
  aboutFixAfter: " en ModoValle/data con el valor correcto y un enlace a la fuente.",
  aboutDailyTitle: "Los datos se actualizan cada día.",
  aboutDaily: "",
  mcpTitle: "Conecta el MCP",
  mcpText:
    "Estamos creando un servidor MCP remoto para que puedas comparar tarifas desde tu asistente de IA.",
  comingSoon: "Próximamente",
  retailersTitle: "Comercializadoras de luz",
  retailersIntroBefore:
    "Comercializadoras del censo público de la CNMC, con lo que dicen sus propias webs. Los datos se actualizan cada día desde ",
  retailersIntroAfter: ".",
  emptyState:
    "La lista de comercializadoras aparecerá aquí en cuanto se publiquen los primeros datos en ModoValle/data.",
  emptyUnavailable: " No se pudieron cargar los datos al generar esta página.",
  emptyLink: "Ver ModoValle/data en GitHub",
  search: "Buscar",
  searchPlaceholder: "Nombre o zona",
  filterAll: "Todas",
  colRetailer: "Comercializadora",
  colSells: "Vende a hogares",
  colPrices: "Publica precios",
  colMembership: "Requiere ser socio",
  colArea: "Zona",
  colSource: "Fuente",
  countOne: "1 comercializadora",
  countMany: "{n} comercializadoras",
  countFiltered: "{visible} de {total} comercializadoras",
  noneMatch: "Ninguna comercializadora coincide con estos filtros.",
  yes: "Sí",
  no: "No",
  unclear: "Sin determinar",
  unclearReasons: {
    website_down: "la web no funciona",
    no_website: "no se ha encontrado web",
    launching: "todavía está empezando",
    not_stated: "su web no lo indica",
  },
  noPublicPrices: "Sin precios públicos",
  notApplicable: "No aplica",
  unknown: "Sin datos",
  feeSuffix: " € de cuota",
  sourceLabels: { prices: "Precios", evidence: "Fuente", website: "Web" },
  censusNote: "(censo CNMC)",
  scopeNames: scopeEs,
  legendSummary: "Cómo leer esta lista",
  legendSells: "Si la comercializadora vende luz a hogares, según su propia web.",
  legendPrices:
    "«Sí» significa que vende a hogares y publica sus precios. «Sin precios públicos» significa que vende a hogares pero no publica precios en su web. «No aplica» significa que no vende a hogares.",
  legendMembership:
    "Si hay que hacerse socio para contratar, por ejemplo en una cooperativa. Se indica la cuota de socio cuando consta.",
  legendArea:
    "La zona de servicio que indica la web de la comercializadora. Si la web no lo dice, se muestra la zona del censo de la CNMC, marcada como «(censo CNMC)». Los códigos del censo cuyo significado no se conoce se muestran tal como aparecen en el censo.",
  legendUnknown: "El valor no se conoce o aún no se ha revisado. No significa «no».",
  disclaimerTitle: "Aviso",
  disclaimer:
    "Los datos se ofrecen solo con fines informativos. Comprueba siempre el precio vigente con la comercializadora antes de firmar un contrato.",
  footerData: "Datos en GitHub",
  footerLicense: "CC BY 4.0",
};

const en: Strings = {
  htmlLang: "en",
  title: "modovalle · compare household electricity tariffs",
  metaDescription:
    "modovalle is a free project to compare household electricity tariffs, MCP first.",
  skip: "Skip to content",
  home: "modovalle home",
  navLabel: "Main",
  navAbout: "About",
  navMcp: "MCP",
  navRetailers: "Retailers",
  langSwitcherLabel: "Language",
  langNames: { es: "Español", en: "English" },
  githubButton: "View on GitHub",
  heroEyebrow: "Electricity tariff comparison · MCP",
  heroTitle: "Find your electricity tariff for off-peak hours",
  heroLead:
    "modovalle is a free project to compare household electricity tariffs, built MCP first so you can use it from your AI assistant.",
  heroCtaRetailers: "See retailers",
  heroCtaData: "Explore the data",
  curveTitle: "Electricity price over one day",
  curveDesc:
    "Illustration of the electricity price curve over a day: the price is lowest overnight, in the off-peak (valle) hours, and rises during the morning and evening peaks.",
  curveValle: "valle",
  curveHours: ["00:00", "06:00", "12:00", "18:00", "24:00"],
  curveAxis: "Time of day",
  statsLabel: "modovalle in numbers",
  statReviewed: "Retailers reviewed",
  statWithPrices: "With published prices",
  statFree: "Free, forever",
  statsNoteNoData:
    "No data has been published in ModoValle/data yet; the figures will appear with the first data.",
  statsNoteUnavailable:
    "The data could not be loaded when this page was built; the figures will appear on the next update.",
  aboutTitle: "What is modovalle?",
  aboutFreeTitle: "Free.",
  aboutFree: "modovalle is free to use.",
  aboutOpenTitle: "Open data.",
  aboutOpenBefore: "Retailer and tariff data live in ",
  aboutOpenAfter: " on GitHub, licensed under ",
  aboutFixTitle: "Anyone can fix the data.",
  aboutFixBefore: "Found a wrong or outdated value? Open an ",
  aboutFixIssue: "issue",
  aboutFixOr: " or a ",
  aboutFixPr: "pull request",
  aboutFixAfter: " in ModoValle/data with the correct value and a link to the source.",
  aboutDailyTitle: "Data is updated daily.",
  aboutDaily: "",
  mcpTitle: "Connect the MCP",
  mcpText:
    "modovalle is building a remote MCP server so you can compare tariffs from your AI assistant.",
  comingSoon: "Coming soon",
  retailersTitle: "Electricity retailers",
  retailersIntroBefore:
    "Retailers from the public census of the CNMC, with what their own websites say. Data is updated daily from ",
  retailersIntroAfter: ".",
  emptyState:
    "The retailer list will appear here as soon as the first data is published in ModoValle/data.",
  emptyUnavailable: " The data could not be loaded when this page was built.",
  emptyLink: "See ModoValle/data on GitHub",
  search: "Search",
  searchPlaceholder: "Name or area",
  filterAll: "All",
  colRetailer: "Retailer",
  colSells: "Sells to households",
  colPrices: "Publishes prices",
  colMembership: "Membership required",
  colArea: "Area",
  colSource: "Source",
  countOne: "1 retailer",
  countMany: "{n} retailers",
  countFiltered: "{visible} of {total} retailers",
  noneMatch: "No retailers match these filters.",
  yes: "Yes",
  no: "No",
  unclear: "Unclear",
  unclearReasons: {
    website_down: "website down",
    no_website: "no website found",
    launching: "still launching",
    not_stated: "not stated on its website",
  },
  noPublicPrices: "No public prices",
  notApplicable: "Not applicable",
  unknown: "Unknown",
  feeSuffix: " € fee",
  sourceLabels: { prices: "Prices", evidence: "Source", website: "Website" },
  censusNote: "(CNMC census)",
  scopeNames: scopeEn,
  legendSummary: "How to read this list",
  legendSells: "Whether the retailer sells electricity to households, according to its website.",
  legendPrices:
    "“Yes” means it sells to households and publishes its prices. “No public prices” means it sells to households but does not publish prices on its website. “Not applicable” means the retailer does not sell to households.",
  legendMembership:
    "Whether you must become a member to buy, for example in a cooperative. The membership fee is shown when it is stated.",
  legendArea:
    "The service area stated on the retailer’s website. If the website does not say, the area from the CNMC census is shown instead, marked “(CNMC census)”. Census codes whose meaning is not known are shown as written in the census.",
  legendUnknown: "The value is not known or has not been checked yet. It does not mean “no”.",
  disclaimerTitle: "Disclaimer",
  disclaimer:
    "Data is provided for information only. Always check the current price with the retailer before signing a contract.",
  footerData: "Data on GitHub",
  footerLicense: "CC BY 4.0",
};

export const STRINGS: Record<Locale, Strings> = { es, en };

export function localePath(locale: Locale): string {
  return locale === "es" ? "/" : "/en/";
}
