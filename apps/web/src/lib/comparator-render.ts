/**
 * Pure HTML renderer for the Option B interactive tariff comparator (ES & EN).
 * Used both for build-time pre-rendering and live client-side updates.
 */
import type {
  Breakdown,
  DualElectricityLeg,
  DualGasLeg,
  EstimateResult,
  GasCostBreakdown,
  GasEstimateResult,
  GasToll,
} from "@modovalle/calculator/engine";
import { escapeHtml } from "./html.js";
import type { Locale } from "./i18n.js";
import type { HydratedComparatorData } from "./comparator-catalog.js";
import { retailerBadges } from "./retailer-scope.js";
import { localizeSurplusNote } from "./surplus-notes.js";
import type { CnmcQrData } from "./cnmc-qr.js";
import {
  HOUSEHOLD_PRESETS,
  computeComparatorResults,
  detectActivePreset,
  effectiveGasToll,
  type ComparatorMode,
  type ComparatorState,
  type UiTerritory,
} from "./comparator-state.js";

const INITIAL_LIMIT = 15;

/** Presets shown for a mode: solar presets only apply when electricity is compared. */
export function visiblePresets(mode: ComparatorMode) {
  return HOUSEHOLD_PRESETS.filter(
    (p) => mode !== "gas" || (p.id !== "solar" && p.id !== "solar_battery"),
  );
}

export function comparatorPath(locale: Locale): string {
  return locale === "es" ? "/comparador/" : "/en/comparator/";
}

function tariffLinkPath(
  locale: Locale,
  supply: "electricity" | "gas",
  retailerId: string,
  tariffId: string,
): string {
  if (locale === "es") {
    return `/tarifas/${supply === "electricity" ? "luz" : "gas"}/${retailerId}/${tariffId}/`;
  }
  return `/en/tariffs/${supply}/${retailerId}/${tariffId}/`;
}

function formatEur(n: number, locale: Locale): string {
  const clean = Math.abs(n) < 0.005 ? 0 : n;
  const nf = new Intl.NumberFormat(locale === "es" ? "es-ES" : "en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${nf.format(clean)}&nbsp;€`;
}

function formatEur0(n: number, locale: Locale): string {
  const nf = new Intl.NumberFormat(locale === "es" ? "es-ES" : "en-GB", {
    maximumFractionDigits: 0,
  });
  return `${nf.format(Math.round(n))}&nbsp;€`;
}

function formatInt(n: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "es" ? "es-ES" : "en-GB", {
    maximumFractionDigits: 0,
  }).format(Math.round(n));
}

function formatNum(n: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "es" ? "es-ES" : "en-GB", {
    maximumFractionDigits: 2,
  }).format(n);
}

const TERRITORY_LABELS: Record<Locale, Record<UiTerritory, string>> = {
  es: {
    peninsula: "Península",
    baleares: "Baleares",
    canarias: "Canarias",
    ceuta_melilla: "Ceuta y Melilla",
  },
  en: {
    peninsula: "Mainland Spain",
    baleares: "Balearic Islands",
    canarias: "Canary Islands",
    ceuta_melilla: "Ceuta & Melilla",
  },
};

const EXCLUSION_LABELS: Record<Locale, Record<string, string>> = {
  es: {
    indexed: "indexadas: el precio cambia cada hora, no hay un total anual fijo",
    flat_fee: "cuota fija mensual: no dependen del consumo",
    unsupported_pricing_type: "tipo de precio que la calculadora aún no admite",
    unusual: "condiciones poco habituales (autoconsumo colectivo, requisitos especiales…)",
    unsupported_energy_periods: "periodos de energía no estándar",
    requires_period_consumption:
      "tarifas con discriminación horaria (activa el reparto por periodos)",
    missing_ex_tax_prices: "la comercializadora no publica los precios sin impuestos",
    not_published_required_field: "faltan precios obligatorios publicados",
    unknown_mandatory_fees: "cargos obligatorios no publicados",
    unknown_mandatory_fees_tax_regime: "no se sabe qué impuestos llevan sus cargos obligatorios",
    outside_territory: "la comercializadora no opera en el territorio elegido",
    discontinued: "tarifas descatalogadas",
    missing_toll_band: "no publican precio para el peaje seleccionado",
    unknown_tax_treatment: "no está claro si sus precios llevan impuestos",
  },
  en: {
    indexed: "indexed: prices change hourly, so no fixed annual total can be guaranteed",
    flat_fee: "flat monthly fee: independent of actual kWh usage",
    unsupported_pricing_type: "pricing type not yet supported by the calculator",
    unusual: "unusual terms (collective self-consumption, special eligibility…)",
    unsupported_energy_periods: "non-standard energy periods",
    requires_period_consumption: "time-of-use tariffs (enable period split to compare them)",
    missing_ex_tax_prices: "retailer does not publish ex-tax prices",
    not_published_required_field: "required price fields are not published",
    unknown_mandatory_fees: "mandatory fees are not published",
    unknown_mandatory_fees_tax_regime: "tax regime for mandatory fees is unclear",
    outside_territory: "retailer does not serve the selected territory",
    discontinued: "discontinued tariffs",
    missing_toll_band: "no published price for the selected gas toll band",
    unknown_tax_treatment: "published tax treatment is unclear",
  },
};

function pricingLabel(pricingType: string | null, locale: Locale): string {
  const es = locale === "es";
  if (pricingType === "fixed") return es ? "Precio fijo" : "Fixed price";
  if (pricingType === "time_of_use") return es ? "3 periodos" : "3 periods";
  if (pricingType === "regulated_tur") return es ? "TUR regulada" : "Regulated TUR";
  return pricingType ?? (es ? "Otro" : "Other");
}

function permLabel(perm: boolean | null, months: number | null, locale: Locale): string {
  const es = locale === "es";
  if (perm === false) return es ? "Sin permanencia" : "No lock-in";
  if (perm === true) {
    if (months) return es ? `Permanencia ${months} meses` : `${months}-month lock-in`;
    return es ? "Con permanencia" : "Lock-in";
  }
  return es ? "Permanencia sin confirmar" : "Lock-in unconfirmed";
}

function deltaText(diff: number, locale: Locale): string {
  if (Math.abs(diff) < 0.5) return "= #1";
  if (diff < 0) return "-" + formatEur0(-diff, locale) + "/" + (locale === "es" ? "año" : "yr");
  return `+${formatEur0(diff, locale)}/${locale === "es" ? "año" : "yr"}`;
}

function tollBadgeText(toll: GasToll | null, auto: boolean, locale: Locale): string {
  const es = locale === "es";
  if (!toll) {
    return es
      ? "Más de 50.000 kWh/año (fuera de peajes domésticos RL.1–RL.3)"
      : "Over 50,000 kWh/yr (outside domestic RL.1–RL.3 bands)";
  }
  const code = toll.toUpperCase().replace("RL", "RL.");
  const range =
    toll === "rl1"
      ? es
        ? "hasta 5.000 kWh/año"
        : "up to 5,000 kWh/yr"
      : toll === "rl2"
        ? es
          ? "5.001–15.000 kWh/año"
          : "5,001–15,000 kWh/yr"
        : es
          ? "15.001–50.000 kWh/año"
          : "15,001–50,000 kWh/yr";
  if (auto) {
    return es ? `Peaje ${code} deducido (${range})` : `Auto-selected ${code} (${range})`;
  }
  return es ? `Peaje ${code} manual (${range})` : `Manual ${code} (${range})`;
}

function renderElectricityBreakdown(
  b: Breakdown,
  locale: Locale,
  includeTaxes: boolean,
  small = false,
  surplusNote: string | null = null,
): string {
  const es = locale === "es";
  const note = surplusNote
    ? '<p class="cmp-bd-note">' + escapeHtml(localizeSurplusNote(surplusNote, locale)) + "</p>"
    : "";
  const rows: [string, number][] = [
    [es ? "Potencia" : "Power", b.power_eur],
    [es ? "Energía" : "Energy", b.energy_eur],
  ];
  if (b.mandatory_fees_eur > 0) {
    rows.push([es ? "Cargos obligatorios" : "Mandatory fees", b.mandatory_fees_eur]);
  }
  if (b.surplus_credit_eur > 0) {
    rows.push([es ? "Excedentes solares" : "Solar surplus", -b.surplus_credit_eur]);
  }
  if (includeTaxes && b.iee_eur !== null) {
    rows.push([es ? "Impuesto eléctrico" : "Electricity tax (IEE)", b.iee_eur]);
  }
  if (includeTaxes && b.indirect_tax_eur !== null) {
    rows.push([es ? "Impuesto indirecto" : "VAT / IGIC / IPSI", b.indirect_tax_eur]);
  }
  return (
    `<dl class="cmp-bd${small ? " cmp-bd-small" : ""}">` +
    rows
      .map(
        ([k, v]) =>
          `<div><dt>${escapeHtml(k)}</dt><dd class="mono">${formatEur(v, locale)}</dd></div>`,
      )
      .join("") +
    "</dl>" +
    note
  );
}

function renderGasBreakdown(
  b: GasCostBreakdown,
  locale: Locale,
  includeTaxes: boolean,
  small = false,
): string {
  const es = locale === "es";
  const rows: [string, number][] = [
    [es ? "Término fijo" : "Fixed term", b.fixed_annual_eur],
    [es ? "Energía" : "Energy", b.variable_annual_eur],
  ];
  if (b.mandatory_fees_annual_eur > 0) {
    rows.push([es ? "Cargos obligatorios" : "Mandatory fees", b.mandatory_fees_annual_eur]);
  }
  if (includeTaxes && b.ieh_eur !== null) {
    rows.push([es ? "Impuesto hidrocarburos" : "Hydrocarbon tax (IEH)", b.ieh_eur]);
  }
  if (includeTaxes && b.vat_eur !== null) {
    rows.push([es ? "IVA (21 %)" : "VAT (21%)", b.vat_eur]);
  }
  return (
    `<dl class="cmp-bd${small ? " cmp-bd-small" : ""}">` +
    rows
      .map(
        ([k, v]) =>
          `<div><dt>${escapeHtml(k)}</dt><dd class="mono">${formatEur(v, locale)}</dd></div>`,
      )
      .join("") +
    "</dl>"
  );
}

function renderLinks(
  locale: Locale,
  supply: "electricity" | "gas",
  retailerId: string,
  tariffId: string,
  url: string | null,
): string {
  const es = locale === "es";
  const detail = `<a href="${tariffLinkPath(locale, supply, retailerId, tariffId)}">${es ? "Ver ficha" : "Tariff details"}</a>`;
  const official = url
    ? ` · <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${es ? "Web oficial" : "Official site"} ↗</a>`
    : "";
  return `<p class="cmp-links">${detail}${official}</p>`;
}

function renderExcluded(
  excludedCount: number,
  candidates: number,
  comparableCount: number,
  reasons: Record<string, number>,
  supply: "electricity" | "gas",
  locale: Locale,
): string {
  if (excludedCount <= 0) return "";
  const es = locale === "es";
  const items = Object.entries(reasons)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const summary = es
    ? `<span class="mono">${excludedCount}</span> tarifas ${supply === "gas" ? "de gas " : ""}no entran en el ranking · por qué`
    : `<span class="mono">${excludedCount}</span> ${supply === "gas" ? "gas " : ""}tariffs excluded from ranking · why`;
  const intro = es
    ? `Solo comparamos tarifas con precios publicados y un total anual calculable sin inventar datos. De ${candidates} tarifas, ${comparableCount} son comparables con tu perfil.`
    : `We only compare tariffs with published prices and a deterministic annual total — no values are invented. Out of ${candidates} tariffs, ${comparableCount} are comparable for your profile.`;
  const labels = EXCLUSION_LABELS[locale];
  const lis = items
    .map(([k, n]) => `<li><span class="mono">${n}</span> — ${escapeHtml(labels[k] ?? k)}</li>`)
    .join("");
  return `<details class="cmp-excluded"><summary>${summary}</summary><p>${escapeHtml(intro)}</p><ul>${lis}</ul></details>`;
}

export function profileSummaryLine(state: ComparatorState, locale: Locale): string {
  const es = locale === "es";
  const ter = TERRITORY_LABELS[locale][state.territory];
  const tax = state.includeTaxes
    ? es
      ? "con impuestos"
      : "taxes included"
    : es
      ? "sin impuestos"
      : "ex-tax";
  if (state.mode === "gas") {
    const toll = effectiveGasToll(state);
    const tollStr = toll ? toll.toUpperCase().replace("RL", "RL.") : "RL.?";
    return `${formatInt(state.annualGasKwh, locale)} kWh/${es ? "año" : "yr"} · ${tollStr} · ${ter} · ${tax}`;
  }
  if (state.mode === "dual") {
    const toll = effectiveGasToll(state);
    const tollStr = toll ? toll.toUpperCase().replace("RL", "RL.") : "RL.?";
    return `${es ? "Luz" : "Elec"} ${formatNum(state.powerP1, locale)} kW · ${formatInt(state.annualElecKwh, locale)} kWh · Gas ${formatInt(state.annualGasKwh, locale)} kWh (${tollStr}) · ${tax}`;
  }
  const splitStr = state.useSplit
    ? ` (${state.pctP1}/${state.pctP2}/${state.pctP3} %)`
    : es
      ? " (solo precio fijo)"
      : " (flat only)";
  return `${formatNum(state.powerP1, locale)} kW · ${formatInt(state.annualElecKwh, locale)} kWh/${es ? "año" : "yr"}${splitStr} · ${ter} · ${tax}`;
}

function renderDualLegs(
  elec: DualElectricityLeg,
  gas: DualGasLeg,
  displayNames: ReadonlyMap<string, string>,
  includeTaxes: boolean,
  locale: Locale,
): string {
  const es = locale === "es";
  const eRet = displayNames.get(elec.retailer_id) ?? elec.retailer_id;
  const gRet = displayNames.get(gas.retailer_id) ?? gas.retailer_id;
  const yr = es ? "año" : "yr";
  return `<div class="cmp-legs">
    <div class="cmp-leg">
      <p class="cmp-leg-k">${es ? "Luz (2.0TD)" : "Electricity (2.0TD)"}</p>
      <p class="cmp-leg-name"><strong>${escapeHtml(eRet)}</strong> · ${escapeHtml(elec.name ?? elec.tariff_id)}</p>
      <p class="mono cmp-leg-total">${formatEur(elec.total_annual_eur, locale)}/${yr}</p>
      ${renderElectricityBreakdown(elec.breakdown, locale, includeTaxes, true)}
      ${renderLinks(locale, "electricity", elec.retailer_id, elec.tariff_id, elec.url)}
    </div>
    <div class="cmp-leg">
      <p class="cmp-leg-k">${es ? "Gas" : "Gas"} (${gas.toll_used.toUpperCase().replace("RL", "RL.")})</p>
      <p class="cmp-leg-name"><strong>${escapeHtml(gRet)}</strong> · ${escapeHtml(gas.name ?? gas.tariff_id)}</p>
      <p class="mono cmp-leg-total">${formatEur(gas.total_annual_eur, locale)}/${yr}</p>
      ${renderGasBreakdown(gas.breakdown, locale, includeTaxes, true)}
      ${renderLinks(locale, "gas", gas.retailer_id, gas.tariff_id, gas.url)}
    </div>
  </div>`;
}

export function renderComparatorResults(
  state: ComparatorState,
  hydrated: HydratedComparatorData,
  locale: Locale,
  showAll = false,
): string {
  const es = locale === "es";
  const results = computeComparatorResults(state, hydrated.dataset);
  const computed = results.main;
  const badgesFor = (retailerId: string): string =>
    retailerBadges(hydrated.dataset.byId.get(retailerId)?.record, locale)
      .map((b) => '<span class="tag tag-scope">' + escapeHtml(b) + "</span>")
      .join("");
  const regionalHead =
    '<p class="cmp-sec-label">' +
    (es ? "Ámbito local o autonómico" : "Regional & local tariffs") +
    '</p><p class="muted cmp-regional-note">' +
    (es
      ? "Solo se pueden contratar en una comunidad autónoma o localidad. De más barata a más cara; la diferencia es respecto a la mejor opción nacional."
      : "Only available in one region or town. Cheapest first; differences are against the best national option.") +
    "</p>";
  const displayNames = hydrated.displayNames;

  if (computed.data.error) {
    return `<div class="cmp-empty"><p><strong>${es ? "No se puede calcular con estos datos" : "Cannot calculate with these inputs"}</strong></p><p class="muted">${escapeHtml(computed.data.message)}</p></div>`;
  }

  // --- DUAL MODE ---
  if (computed.mode === "dual") {
    const d = computed.data;
    type Pair = (typeof d.same_retailer_rankings)[number];
    const best = d.best_separate;
    const headCount = es
      ? `${d.electricity_comparable_count} luz · ${d.gas_comparable_count} gas · ${d.comparable_same_retailer_count} con ambas`
      : `${d.electricity_comparable_count} elec · ${d.gas_comparable_count} gas · ${d.comparable_same_retailer_count} with both`;
    const territoryNote =
      state.territory === "canarias" || state.territory === "ceuta_melilla"
        ? `<p class="cmp-note">${
            es
              ? "El gas natural canalizado solo está disponible en Península y Baleares; el cálculo dual usa impuestos de Península/Baleares."
              : "Piped natural gas is only available in Mainland Spain and the Balearic Islands; dual estimates use Mainland/Balearic tax rates."
          }</p>`
        : "";

    if (!best && d.same_retailer_rankings.length === 0) {
      return `${territoryNote}<div class="cmp-empty"><p>${es ? "No hay combinaciones comparables con estos filtros." : "No comparable combinations match these filters."}</p></div>`;
    }

    const headTitle = best
      ? es
        ? `Mejor combinación: ${formatEur(best.total_annual_eur, locale)}/año`
        : `Best combination: ${formatEur(best.total_annual_eur, locale)}/yr`
      : es
        ? "Combinaciones disponibles"
        : "Available combinations";

    let html = `${territoryNote}<div class="cmp-res-head"><p><strong>${headTitle}</strong></p><p class="muted mono cmp-res-meta">${headCount}</p></div>`;

    if (best) {
      const eRet = displayNames.get(best.electricity.retailer_id) ?? best.electricity.retailer_id;
      const gRet = displayNames.get(best.gas.retailer_id) ?? best.gas.retailer_id;
      html += `<p class="cmp-sec-label">${es ? "Más barato por separado" : "Cheapest split (2 retailers)"}</p>
      <article class="cmp-card cmp-card-first">
        <div class="cmp-card-top">
          <div>
            <h3>${escapeHtml(eRet)} + ${escapeHtml(gRet)}</h3>
            <p class="cmp-sub">${
              best.same_retailer
                ? es
                  ? "Ambos suministros coinciden en la misma comercializadora"
                  : "Both supplies happen to be with the same retailer"
                : es
                  ? "Luz y gas con comercializadoras distintas"
                  : "Electricity and gas with separate retailers"
            }</p>
          </div>
          <div class="cmp-price-col">
            <div class="cmp-y mono">${formatEur(best.total_annual_eur, locale)}</div>
            <div class="cmp-m mono">${formatEur(best.total_annual_eur / 12, locale)}/${es ? "mes" : "mo"}</div>
            <div class="cmp-m"><span class="tag tag-solid">${es ? "Mejor combinación" : "Best split"}</span></div>
          </div>
        </div>
        ${renderDualLegs(best.electricity, best.gas, displayNames, state.includeTaxes, locale)}
      </article>`;
    }

    if (d.same_retailer_rankings.length > 0) {
      const visible = showAll
        ? d.same_retailer_rankings
        : d.same_retailer_rankings.slice(0, INITIAL_LIMIT);
      html += `<p class="cmp-sec-label">${es ? "Luz y gas con la misma comercializadora" : "Electricity and gas with the same retailer"}</p>`;
      html += visible.map((pair, i) => renderPairCard(pair, i)).join("");
    }
    function renderPairCard(pair: Pair, i: number): string {
      {
        const rName = displayNames.get(pair.retailer_id) ?? pair.retailer_name ?? pair.retailer_id;
        const delta =
          pair.delta_vs_best_separate_eur === null
            ? ""
            : pair.delta_vs_best_separate_eur < -0.5
              ? `<div class="cmp-m cmp-delta">-${formatEur0(Math.abs(pair.delta_vs_best_separate_eur), locale)}/${es ? "año" : "yr"}</div>`
              : `<div class="cmp-m cmp-delta">${deltaText(pair.delta_vs_best_separate_eur, locale)}</div>`;
        const dualBadge = pair.uses_dual_bundle
          ? `<span class="tag tag-solid">${es ? "Pack dual" : "Dual bundle"}</span>`
          : "";
        return `<article class="cmp-card">
            <div class="cmp-card-top">
              <div>
                <h3><span class="mono">${i + 1}</span> ${escapeHtml(rName)}</h3>
                <p class="cmp-sub">${es ? "Luz" : "Elec"}: ${escapeHtml(pair.electricity.name ?? pair.electricity.tariff_id)} (${formatEur0(pair.electricity.total_annual_eur, locale)}) · Gas: ${escapeHtml(pair.gas.name ?? pair.gas.tariff_id)} (${formatEur0(pair.gas.total_annual_eur, locale)})</p>
                ${dualBadge || badgesFor(pair.retailer_id) ? `<p class="cmp-tags">${dualBadge}${badgesFor(pair.retailer_id)}</p>` : ""}
              </div>
              <div class="cmp-price-col">
                <div class="cmp-y mono">${formatEur(pair.total_annual_eur, locale)}</div>
                <div class="cmp-m mono">${formatEur(pair.total_annual_eur / 12, locale)}/${es ? "mes" : "mo"}</div>
                ${delta}
              </div>
            </div>
            <details class="cmp-more-bd"><summary>${es ? "Ver desglose y enlaces" : "Show breakdown & links"}</summary>${renderDualLegs(pair.electricity, pair.gas, displayNames, state.includeTaxes, locale)}</details>
          </article>`;
      }
    }
    if (d.same_retailer_rankings.length > 0) {
      const firstSame = d.same_retailer_rankings[0];
      if (
        best &&
        firstSame &&
        firstSame.delta_vs_best_separate_eur !== null &&
        firstSame.delta_vs_best_separate_eur > 0
      ) {
        html += `<p class="muted cmp-dual-footnote">${
          es
            ? `Contratar todo con una sola comercializadora cuesta como mínimo ${formatEur0(firstSame.delta_vs_best_separate_eur, locale)} más al año, aunque simplifica a una sola factura. Los packs duales solo se desbloquean con la misma comercializadora.`
            : `Using a single retailer costs at least ${formatEur0(firstSame.delta_vs_best_separate_eur, locale)} more per year, though you only manage one contract. Dual-bundle tariffs are only unlocked within the same retailer.`
        }</p>`;
      }
      if (!showAll && d.same_retailer_rankings.length > INITIAL_LIMIT) {
        html += `<p class="cmp-show-all-wrap"><button type="button" class="cmp-btn" data-action="show-all">${
          es
            ? `Ver las ${d.same_retailer_rankings.length} comercializadoras`
            : `Show all ${d.same_retailer_rankings.length} retailers`
        }</button></p>`;
      }
    }
    let regionalHtml = "";
    const all = results.dualAll;
    if (all && all.mode === "dual" && !all.data.error && all.data.best_separate) {
      const ab = all.data.best_separate;
      if (!best || ab.total_annual_eur < best.total_annual_eur - 0.5) {
        const aE = displayNames.get(ab.electricity.retailer_id) ?? ab.electricity.retailer_id;
        const aG = displayNames.get(ab.gas.retailer_id) ?? ab.gas.retailer_id;
        const tags = [
          ...new Set([badgesFor(ab.electricity.retailer_id), badgesFor(ab.gas.retailer_id)]),
        ].join("");
        regionalHtml += `<article class="cmp-card">
          <div class="cmp-card-top">
            <div>
              <h3>${escapeHtml(aE)} + ${escapeHtml(aG)}</h3>
              <p class="cmp-sub">${es ? "Combinación más barata incluyendo ámbito local o autonómico" : "Cheapest split including regional & local retailers"}</p>
              ${tags ? `<p class="cmp-tags">${tags}</p>` : ""}
            </div>
            <div class="cmp-price-col">
              <div class="cmp-y mono">${formatEur(ab.total_annual_eur, locale)}</div>
              <div class="cmp-m mono">${formatEur(ab.total_annual_eur / 12, locale)}/${es ? "mes" : "mo"}</div>
              ${best ? `<div class="cmp-m cmp-delta">${deltaText(ab.total_annual_eur - best.total_annual_eur, locale)}</div>` : ""}
            </div>
          </div>
          <details class="cmp-more-bd"><summary>${es ? "Ver desglose y enlaces" : "Show breakdown & links"}</summary>${renderDualLegs(ab.electricity, ab.gas, displayNames, state.includeTaxes, locale)}</details>
        </article>`;
      }
    }
    const regDual = results.regional;
    if (regDual && regDual.mode === "dual" && !regDual.data.error) {
      const pairs = showAll
        ? regDual.data.same_retailer_rankings
        : regDual.data.same_retailer_rankings.slice(0, INITIAL_LIMIT);
      regionalHtml += pairs.map((pair, i) => renderPairCard(pair, i)).join("");
    }
    if (regionalHtml)
      html += `<section class="cmp-regional">${regionalHead}${regionalHtml}</section>`;
    return html;
  }

  // --- LUZ OR GAS MODE ---
  const isGas = computed.mode === "gas";
  const supply = isGas ? "gas" : "electricity";
  const list = computed.data.results;
  const median = computed.median;
  const taxNote =
    !isGas && computed.mode === "luz" && state.includeTaxes && !computed.data.taxes.applied
      ? `<p class="cmp-note">${
          es
            ? "Nota: el tipo de IPSI en Ceuta no está confirmado en el catálogo, por lo que los importes mostrados están sin impuestos indirectos."
            : "Note: Ceuta IPSI rate is not confirmed in the catalog, so figures shown exclude indirect tax."
        }</p>`
      : isGas && (state.territory === "canarias" || state.territory === "ceuta_melilla")
        ? `<p class="cmp-note">${
            es
              ? "El gas natural canalizado solo existe en Península y Baleares; se aplican los impuestos de Península y Baleares."
              : "Piped natural gas is only available in Mainland Spain and the Balearic Islands; Mainland/Balearic tax rates are applied."
          }</p>`
        : "";

  if (list.length === 0) {
    return `${taxNote}<div class="cmp-empty"><p>${
      es
        ? "Ninguna tarifa coincide con estos filtros."
        : "No comparable tariffs match these filters."
    }</p></div>${renderRegionalSection(null)}${renderExcluded(
      computed.data.excluded_count,
      computed.data.candidates,
      computed.data.comparable_count,
      computed.data.excluded_by_reason,
      supply,
      locale,
    )}`;
  }

  const bestTotal = list[0]?.breakdown.total_annual_eur ?? 0;
  const visible = showAll ? list : list.slice(0, INITIAL_LIMIT);

  const headerLine = es
    ? `<strong>${computed.data.comparable_count} tarifas comparadas</strong>, de más barata a más cara`
    : `<strong>${computed.data.comparable_count} comparable tariffs</strong>, cheapest first`;
  const medianStr =
    median !== null ? `${es ? "mediana" : "median"} ${formatEur(median, locale)}` : "";

  const cardsHtml = visible.map((item, i) => renderCard(item, i, bestTotal, true)).join("");

  function renderCard(
    item: EstimateResult | GasEstimateResult,
    i: number,
    baseline: number,
    ranked: boolean,
  ): string {
    {
      const rName = displayNames.get(item.retailer_id) ?? item.retailer_id;
      const total = item.breakdown.total_annual_eur;
      const diff = total - baseline;
      const bdHtml = isGas
        ? renderGasBreakdown(item.breakdown as GasCostBreakdown, locale, state.includeTaxes)
        : renderElectricityBreakdown(
            item.breakdown as Breakdown,
            locale,
            state.includeTaxes,
            false,
            state.surplusKwh > 0 ? (item as EstimateResult).surplus_note : null,
          );
      const bodyBd =
        i < 3
          ? bdHtml
          : `<details class="cmp-more-bd"><summary>${es ? "Ver desglose" : "Show breakdown"}</summary>${bdHtml}</details>`;
      return `<article class="cmp-card${ranked && i === 0 ? " cmp-card-first" : ""}">
        <div class="cmp-card-top">
          <div>
            <h3><span class="mono">#${i + 1}</span> ${escapeHtml(item.brand ?? rName)}</h3>
            <p class="cmp-sub">${escapeHtml(item.name ?? item.tariff_id)}</p>
            <p class="cmp-tags"><span class="tag">${escapeHtml(pricingLabel(item.pricing_type, locale))}</span><span class="tag">${escapeHtml(permLabel(item.permanence, item.permanence_months, locale))}</span>${badgesFor(item.retailer_id)}</p>
          </div>
          <div class="cmp-price-col">
            <div class="cmp-y mono">${formatEur(total, locale)}</div>
            <div class="cmp-m mono">${formatEur(total / 12, locale)}/${es ? "mes" : "mo"}</div>
            ${
              ranked && i === 0
                ? `<div class="cmp-m"><span class="tag tag-solid">${es ? "Mejor opción" : "Best option"}</span></div>`
                : `<div class="cmp-m cmp-delta">${deltaText(diff, locale)}</div>`
            }
          </div>
        </div>
        ${bodyBd}
        ${renderLinks(locale, supply, item.retailer_id, item.tariff_id, item.url)}
      </article>`;
    }
  }

  function renderRegionalSection(baseline: number | null): string {
    const reg = results.regional;
    if (!reg || reg.mode === "dual" || reg.data.error) return "";
    const rl: (EstimateResult | GasEstimateResult)[] = reg.data.results;
    if (rl.length === 0) return "";
    const base = baseline ?? rl[0]?.breakdown.total_annual_eur ?? 0;
    const rv = showAll ? rl : rl.slice(0, INITIAL_LIMIT);
    const more =
      !showAll && rl.length > INITIAL_LIMIT
        ? `<p class="cmp-show-all-wrap"><button type="button" class="cmp-btn" data-action="show-all">${
            es ? `Ver las ${rl.length} tarifas locales` : `Show all ${rl.length} regional tariffs`
          }</button></p>`
        : "";
    return `<section class="cmp-regional">${regionalHead}${rv.map((it, i) => renderCard(it, i, base, false)).join("")}${more}</section>`;
  }

  const showAllBtn =
    !showAll && list.length > INITIAL_LIMIT
      ? `<p class="cmp-show-all-wrap"><button type="button" class="cmp-btn" data-action="show-all">${
          es ? `Ver las ${list.length} tarifas` : `Show all ${list.length} tariffs`
        }</button></p>`
      : "";

  return `${taxNote}<div class="cmp-res-head"><p>${headerLine}</p><p class="muted mono cmp-res-meta">${medianStr}</p></div>${cardsHtml}${showAllBtn}${renderRegionalSection(bestTotal)}${renderExcluded(
    computed.data.excluded_count,
    computed.data.candidates,
    computed.data.comparable_count,
    computed.data.excluded_by_reason,
    supply,
    locale,
  )}`;
}

/** One-line explanation shown when annual usage was annualized from a short span. */
export function annualizedNote(days: number, locale: Locale): string {
  return locale === "es"
    ? `Consumo anual estimado a partir de ${days} días, porque la factura no incluye un año completo de historial. Puedes ajustarlo abajo si lo prefieres.`
    : `Annual usage estimated from ${days} days, because the bill does not include a full year of history. You can adjust it below if you prefer.`;
}

/** Compact localized summary of values extracted from a CNMC electricity bill QR. */
export function renderQrSummary(data: CnmcQrData, locale: Locale): string {
  const es = locale === "es";
  const p1 = formatNum(data.powerP1, locale);
  const p2 = formatNum(data.powerP2, locale);
  const powerLine =
    data.powerP1 === data.powerP2
      ? `${es ? "Potencia" : "Power"}: ${p1} kW`
      : `${es ? "Potencia" : "Power"}: ${p1} / ${p2} kW`;
  const kwhLine = `${es ? "Consumo" : "Usage"}: ${formatInt(data.annualElecKwh, locale)} kWh/${es ? "año" : "yr"} (${data.pctP1}/${data.pctP2}/${data.pctP3} %)`;
  const lines = [powerLine, kwhLine];
  if (data.annualized && data.billingDays !== null) {
    lines.push(annualizedNote(data.billingDays, locale));
  }
  if (data.territory && data.territorySource === "cp") {
    lines.push(
      es
        ? `Territorio: ${TERRITORY_LABELS.es[data.territory]} (por código postal)`
        : `Territory: ${TERRITORY_LABELS.en[data.territory]} (from postal code)`,
    );
  }
  const surplusHtml =
    data.hasSurplusEur && data.surplusEur !== null
      ? `<p class="cmp-qr-surplus">${
          es
            ? `Tu factura incluye compensación de excedentes (${formatEur(data.surplusEur, "es")}); introduce tus kWh anuales en Avanzado si quieres estimarla.`
            : `Your bill includes surplus compensation (${formatEur(data.surplusEur, "en")}); enter your annual kWh under Advanced to estimate it.`
        }</p>`
      : "";
  return (
    `<div class="cmp-qr-summary"><p class="cmp-qr-summary-title">${es ? "Datos leídos del QR" : "Read from bill QR"}</p><ul>` +
    lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("") +
    `</ul>${surplusHtml}</div>`
  );
}

export function renderComparatorApp(
  state: ComparatorState,
  hydrated: HydratedComparatorData,
  locale: Locale,
  opts: {
    drawerOpen?: boolean;
    advOpen?: boolean;
    showAll?: boolean;
    qrOpen?: boolean;
    qrResult?: CnmcQrData | null;
    qrError?: string | null;
  } = {},
): string {
  const es = locale === "es";
  const activePreset = detectActivePreset(state);
  const drawerOpen = opts.drawerOpen ?? true;
  const advOpen = opts.advOpen ?? false;
  const isLuz = state.mode === "luz";
  const isGas = state.mode === "gas";
  const isDual = state.mode === "dual";

  const modes: [ComparatorMode, string][] = [
    ["luz", es ? "Luz" : "Electricity"],
    ["gas", "Gas"],
    ["dual", es ? "Luz + Gas" : "Dual"],
  ];

  const modeSeg =
    `<div class="cmp-seg" role="tablist" aria-label="${es ? "Suministro" : "Supply"}">` +
    modes
      .map(
        ([m, label]) =>
          `<button type="button" role="tab" data-mode="${m}" aria-selected="${m === state.mode ? "true" : "false"}">${label}</button>`,
      )
      .join("") +
    "</div>";

  const qrOpen = isLuz && (opts.qrOpen ?? false);
  const qrHtml = isLuz
    ? `<div class="cmp-qr-wrap">
        <button type="button" class="cmp-btn cmp-qr-toggle" data-action="toggle-qr" aria-expanded="${qrOpen ? "true" : "false"}">${es ? "Leer QR de tu factura" : "Read bill QR"}</button>
        ${
          qrOpen
            ? `<div class="cmp-qr-panel" id="cmp-qr-panel">
                <p class="cmp-qr-privacy">${es ? "Imágenes y PDF se procesan solo en tu navegador. No subimos nada ni guardamos tu CUPS." : "Images and PDFs are processed only in your browser. Nothing is uploaded and your CUPS is discarded."}</p>
                <div class="cmp-qr-actions">
                  <button type="button" class="cmp-btn" data-action="qr-camera" id="cmp-qr-cam-btn">${es ? "Usar cámara" : "Use camera"}</button>
                  <label class="cmp-btn cmp-qr-file-btn" id="cmp-qr-file-label"><input type="file" accept="image/*,application/pdf,.pdf" name="qrFile" class="visually-hidden" />${es ? "Subir imagen o PDF" : "Upload image or PDF"}</label>
                </div>
                <div class="cmp-qr-cam" id="cmp-qr-cam" hidden><video playsinline muted></video></div>
                <label class="cmp-field">${es ? "O pega el enlace del QR de la CNMC" : "Or paste the CNMC QR link"}<div class="cmp-qr-url-row"><input type="text" name="qrUrl" placeholder="https://comparador.cnmc.gob.es/comparador/QRE?..." autocomplete="off" spellcheck="false" /><button type="button" class="cmp-btn" data-action="qr-apply">${es ? "Aplicar" : "Apply"}</button></div></label>
                <p class="cmp-qr-status" id="cmp-qr-status" role="status" aria-live="polite">${opts.qrError ? escapeHtml(opts.qrError) : ""}</p>
                ${opts.qrResult ? renderQrSummary(opts.qrResult, locale) : ""}
              </div>`
            : ""
        }
      </div>`
    : "";

  const presetsHtml =
    `<p class="cmp-k">${es ? "Hogares tipo" : "Household presets"}</p><div class="cmp-presets">` +
    visiblePresets(state.mode)
      .map(
        (p) =>
          `<button type="button" data-preset="${p.id}" aria-pressed="${activePreset === p.id ? "true" : "false"}">${escapeHtml(es ? p.labelEs : p.labelEn)}</button>`,
      )
      .join("") +
    "</div>";

  const toll = effectiveGasToll(state);
  const tollNote = tollBadgeText(toll, state.gasToll === "auto", locale);

  const coreFields = isGas
    ? `<label class="cmp-field">${es ? "Consumo anual de gas (kWh)" : "Annual gas usage (kWh)"}<input class="mono" type="number" name="annualGasKwh" min="1" max="100000" step="100" value="${state.annualGasKwh}" /></label>
       <p class="cmp-toll-note" id="cmp-toll-note">${escapeHtml(tollNote)}</p>`
    : isDual
      ? `<label class="cmp-field">${es ? "Potencia contratada (kW)" : "Contracted power (kW)"}<input class="mono" type="number" name="powerP1" min="0.1" max="15" step="0.1" value="${state.powerP1}" /></label>
         <label class="cmp-field">${es ? "Consumo anual de luz (kWh)" : "Annual electricity usage (kWh)"}<input class="mono" type="number" name="annualElecKwh" min="1" max="50000" step="100" value="${state.annualElecKwh}" /></label>
         <label class="cmp-field">${es ? "Consumo anual de gas (kWh)" : "Annual gas usage (kWh)"}<input class="mono" type="number" name="annualGasKwh" min="1" max="100000" step="100" value="${state.annualGasKwh}" /></label>
         <p class="cmp-toll-note" id="cmp-toll-note">${escapeHtml(tollNote)}</p>`
      : `<label class="cmp-field">${es ? "Potencia contratada (kW)" : "Contracted power (kW)"}<input class="mono" type="number" name="powerP1" min="0.1" max="15" step="0.1" value="${state.powerP1}" /></label>
         <label class="cmp-field">${es ? "Consumo anual (kWh)" : "Annual usage (kWh)"}<input class="mono" type="number" name="annualElecKwh" min="1" max="50000" step="100" value="${state.annualElecKwh}" /></label>`;

  const territorySelect =
    `<label class="cmp-field">${es ? "Territorio" : "Territory"}<select name="territory">` +
    (["peninsula", "baleares", "canarias", "ceuta_melilla"] as const)
      .map(
        (t) =>
          `<option value="${t}"${state.territory === t ? " selected" : ""}>${escapeHtml(TERRITORY_LABELS[locale][t])}</option>`,
      )
      .join("") +
    "</select></label>";

  const advElec = !isGas
    ? `<label class="cmp-field">${es ? "Potencia P2 valle (kW)" : "Off-peak P2 power (kW)"}<input class="mono" type="number" name="powerP2" min="0.1" max="15" step="0.1" value="${state.powerP2}" /></label>
       <label class="cmp-field">${es ? "Excedentes solares (kWh/año)" : "Solar surplus (kWh/yr)"}<input class="mono" type="number" name="surplusKwh" min="0" max="30000" step="100" value="${state.surplusKwh}" /></label>
       <label class="cmp-chk cmp-span2"><input type="checkbox" name="useSplit"${state.useSplit ? " checked" : ""} /> ${es ? "Incluir tarifas de 3 periodos" : "Include 3-period time-of-use tariffs"}</label>
       <fieldset class="cmp-plv-set"${state.useSplit ? "" : " disabled"}>
         <legend>${es ? "Reparto punta / llano / valle (%)" : "Peak / flat / off-peak split (%)"}</legend>
         <div class="cmp-plv">
           <label class="cmp-field">${es ? "Punta" : "Peak"}<input class="mono" type="number" name="pctP1" min="0" max="100" step="1" value="${state.pctP1}" /></label>
           <label class="cmp-field">${es ? "Llano" : "Flat"}<input class="mono" type="number" name="pctP2" min="0" max="100" step="1" value="${state.pctP2}" /></label>
           <label class="cmp-field">${es ? "Valle" : "Off-peak"}<input class="mono" type="number" name="pctP3" min="0" max="100" step="1" value="${state.pctP3}" /></label>
         </div>
       </fieldset>`
    : "";

  const advGas = !isLuz
    ? `<label class="cmp-field cmp-span2">${es ? "Peaje de gas" : "Gas toll band"}<select name="gasToll">
         <option value="auto"${state.gasToll === "auto" ? " selected" : ""}>${es ? "Automático según consumo" : "Auto from usage"}</option>
         <option value="rl1"${state.gasToll === "rl1" ? " selected" : ""}>RL.1 (${es ? "hasta 5.000 kWh" : "up to 5,000 kWh"})</option>
         <option value="rl2"${state.gasToll === "rl2" ? " selected" : ""}>RL.2 (5.001–15.000 kWh)</option>
         <option value="rl3"${state.gasToll === "rl3" ? " selected" : ""}>RL.3 (15.001–50.000 kWh)</option>
       </select></label>`
    : "";

  const advancedHtml = `<details class="cmp-adv"${advOpen ? " open" : ""}>
    <summary>${es ? "Avanzado y filtros" : "Advanced & filters"}</summary>
    <div class="cmp-adv-grid">
      ${advElec}
      ${advGas}
      <label class="cmp-chk cmp-span2"><input type="checkbox" name="noPermanence"${state.noPermanence ? " checked" : ""} /> ${es ? "Solo sin permanencia" : "No lock-in only"}</label>
      <label class="cmp-chk cmp-span2"><input type="checkbox" name="fixedOnly"${state.fixedOnly ? " checked" : ""} /> ${es ? "Solo precio fijo" : "Fixed price only"}</label>
      <label class="cmp-chk cmp-span2"><input type="checkbox" name="nationalOnly"${state.nationalOnly ? " checked" : ""} /> ${es ? "Solo ámbito nacional" : "National coverage only"}</label>
    </div>
  </details>`;

  const lede = isGas
    ? es
      ? "Gas natural para hogares. Calculado con precios publicados, sin inventar datos."
      : "Household natural gas. Calculated from published prices, with no invented values."
    : isDual
      ? es
        ? "Luz y gas para hogares. Compara contratar por separado frente a una sola comercializadora."
        : "Household electricity and gas. Compare splitting retailers against a single-retailer contract."
      : es
        ? "Luz 2.0TD para hogares. Calculado con precios publicados, sin inventar datos."
        : "Household 2.0TD electricity. Calculated from published prices, with no invented values.";

  const dateStr = hydrated.date
    ? new Date(hydrated.date).toLocaleDateString(es ? "es-ES" : "en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : null;
  const dataNote = es
    ? `Datos de ${formatInt(hydrated.retailersCount, locale)} comercializadoras${dateStr ? ` · actualizado el ${dateStr}` : ""}`
    : `Data across ${formatInt(hydrated.retailersCount, locale)} retailers${dateStr ? ` · updated ${dateStr}` : ""}`;

  return `<h1>${es ? "Comparador de tarifas" : "Tariff comparator"}</h1>
  <p class="cmp-lede">${escapeHtml(lede)}</p>
  <div class="cmp-grid">
    <aside class="cmp-aside">
      <details class="cmp-drawer"${drawerOpen ? " open" : ""}>
        <summary>${es ? "Ajustar perfil y filtros" : "Adjust profile & filters"}</summary>
        <p class="cmp-drawer-sum muted mono" id="cmp-drawer-sum">${escapeHtml(profileSummaryLine(state, locale))}</p>
        <div class="cmp-drawer-body">
          ${modeSeg}
          ${qrHtml}
          ${presetsHtml}
          ${coreFields}
          ${territorySelect}
          <label class="cmp-chk"><input type="checkbox" name="includeTaxes"${state.includeTaxes ? " checked" : ""} /> ${es ? "Impuestos incluidos" : "Taxes included"}</label>
          ${advancedHtml}
          <button type="button" class="cmp-btn cmp-share" data-action="copy-link">${es ? "Copiar enlace" : "Copy link"}</button>
          <span class="visually-hidden" id="cmp-copy-status" role="status" aria-live="polite"></span>
        </div>
      </details>
    </aside>
    <section class="cmp-results" id="cmp-results" aria-live="polite">
      ${renderComparatorResults(state, hydrated, locale, opts.showAll ?? false)}
    </section>
  </div>
  <p class="cmp-data-note">${escapeHtml(dataNote)}</p>`;
}
