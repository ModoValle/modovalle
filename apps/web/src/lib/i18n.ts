/** UI strings for the two site locales. Spanish is the default. */

export type Locale = "es" | "en";
export const LOCALES: readonly Locale[] = ["es", "en"];

export interface Strings {
  htmlLang: string;
  title: string;
  metaDescription: string;
  skip: string;
  home: string;
  langSwitcherLabel: string;
  langNames: Record<Locale, string>;
  /** Sentence about the retailer data, without a count. */
  dataLine: string;
  /** Same sentence with the reviewed count: {n} and, for active counts, nothing else. */
  dataLineCount: string;
  dataLineCountOne: string;
  dataLineActiveCount: string;
  dataLineActiveCountOne: string;
  /** Tariff counts sentence: {e} electricity tariffs and {g} gas tariffs. */
  tariffsLine: string;
  catalogLink: string;
  comparatorLink: string;
  navComparator: string;
  navTariffs: string;
  freeLine: string;
  contributeBefore: string;
  contributeData: string;
  contributeMiddle: string;
  contributeIssues: string;
  contributeOr: string;
  contributePulls: string;
  contributeAfter: string;
  mcpLine: string;
  copyMcpUrl: string;
  copiedMcpUrl: string;
  copyFailedMcpUrl: string;
  footerLicense: string;
  footerDaily: string;
  disclaimer: string;
}

const es: Strings = {
  htmlLang: "es",
  title: "Modo Valle · datos de comercializadoras de luz y gas",
  metaDescription:
    "modovalle recoge datos sobre las comercializadoras de luz y gas domésticas en España. Es gratis y cualquiera puede colaborar.",
  skip: "Saltar al contenido",
  home: "modovalle, inicio",
  langSwitcherLabel: "Idioma",
  langNames: { es: "Español", en: "English" },
  dataLine: "modovalle recoge datos sobre las comercializadoras de luz y gas domésticas en España.",
  dataLineCount:
    "modovalle recoge datos sobre las comercializadoras de luz y gas domésticas en España: hemos revisado {n} comercializadoras del censo de la CNMC.",
  dataLineCountOne:
    "modovalle recoge datos sobre las comercializadoras de luz y gas domésticas en España: hemos revisado 1 comercializadora del censo de la CNMC.",
  dataLineActiveCount:
    "modovalle recoge datos sobre las comercializadoras de luz y gas domésticas en España: hemos revisado {n} comercializadoras activas del censo de la CNMC.",
  dataLineActiveCountOne:
    "modovalle recoge datos sobre las comercializadoras de luz y gas domésticas en España: hemos revisado 1 comercializadora activa del censo de la CNMC.",
  tariffsLine:
    "También recogemos {e} tarifas de luz y {g} de gas, del mercado libre y reguladas (PVPC y TUR).",
  catalogLink: "Ver catálogo de tarifas",
  comparatorLink: "Comparar tarifas",
  navComparator: "Comparador",
  navTariffs: "Tarifas",
  freeLine: "Es gratis.",
  contributeBefore: "Puedes colaborar: los datos están en ",
  contributeData: "ModoValle/data",
  contributeMiddle: " en GitHub. Si ves un dato erróneo o que falta, abre una ",
  contributeIssues: "issue",
  contributeOr: " o un ",
  contributePulls: "pull request",
  contributeAfter: ".",
  mcpLine: "El MCP tiene 10 herramientas para comparar luz, gas o ambos. Su URL es:",
  copyMcpUrl: "Copiar la URL del MCP",
  copiedMcpUrl: "URL copiada",
  copyFailedMcpUrl: "No se ha podido copiar; selecciona la URL para copiarla",
  footerLicense: "CC BY 4.0",
  footerDaily: "Se actualiza a diario",
  disclaimer:
    "Los datos se ofrecen solo con fines informativos. Comprueba siempre el precio vigente con la comercializadora antes de firmar un contrato.",
};

const en: Strings = {
  htmlLang: "en",
  title: "Modo Valle · electricity and gas retailer data",
  metaDescription:
    "modovalle collects data on Spanish household electricity and gas retailers. It is free and anyone can contribute.",
  skip: "Skip to content",
  home: "modovalle home",
  langSwitcherLabel: "Language",
  langNames: { es: "Español", en: "English" },
  dataLine: "modovalle collects data on Spanish household electricity and gas retailers.",
  dataLineCount:
    "modovalle collects data on Spanish household electricity and gas retailers: we have reviewed {n} retailers from the CNMC census.",
  dataLineCountOne:
    "modovalle collects data on Spanish household electricity and gas retailers: we have reviewed 1 retailer from the CNMC census.",
  dataLineActiveCount:
    "modovalle collects data on Spanish household electricity and gas retailers: we have reviewed {n} active retailers from the CNMC census.",
  dataLineActiveCountOne:
    "modovalle collects data on Spanish household electricity and gas retailers: we have reviewed 1 active retailer from the CNMC census.",
  tariffsLine:
    "We also collect {e} electricity tariffs and {g} gas tariffs, free-market and regulated (PVPC and TUR).",
  catalogLink: "Browse tariff directory",
  comparatorLink: "Compare tariffs",
  navComparator: "Comparator",
  navTariffs: "Tariffs",
  freeLine: "It is free.",
  contributeBefore: "You can contribute: the data lives in ",
  contributeData: "ModoValle/data",
  contributeMiddle: " on GitHub. If you spot a wrong or missing value, open an ",
  contributeIssues: "issue",
  contributeOr: " or a ",
  contributePulls: "pull request",
  contributeAfter: ".",
  mcpLine: "The MCP has 10 tools to compare electricity, gas or both. Its URL is:",
  copyMcpUrl: "Copy the MCP URL",
  copiedMcpUrl: "URL copied",
  copyFailedMcpUrl: "Could not copy; select the URL to copy it",
  footerLicense: "CC BY 4.0",
  footerDaily: "Data is updated daily",
  disclaimer:
    "Data is provided for information only. Always check the current price with the retailer before signing a contract.",
};

export const STRINGS: Record<Locale, Strings> = { es, en };

export function localePath(locale: Locale): string {
  return locale === "es" ? "/" : "/en/";
}
