/** Client-side hydration and live interaction for /comparador/ and /en/comparator/. */
import { inject } from "@vercel/analytics";
import "./styles.css";
import type { Locale } from "./lib/i18n.js";
import {
  hydrateComparatorDataset,
  type ComparatorPayload,
  type HydratedComparatorData,
} from "./lib/comparator-catalog.js";
import {
  HOUSEHOLD_PRESETS,
  detectActivePreset,
  effectiveGasToll,
  parseComparatorQuery,
  serializeComparatorQuery,
  type ComparatorMode,
  type ComparatorState,
  type UiTerritory,
} from "./lib/comparator-state.js";
import {
  profileSummaryLine,
  renderComparatorApp,
  renderComparatorResults,
} from "./lib/comparator-render.js";

inject();

const root = document.getElementById("comparator-app");
if (root) {
  const locale: Locale = root.dataset.locale === "en" ? "en" : "es";
  const catalogUrl = root.dataset.catalog ?? "/data/comparator-catalog.json";
  let state: ComparatorState = parseComparatorQuery(window.location.search);
  let hydrated: HydratedComparatorData | null = null;
  let showAll = false;
  let copyTimer: number | undefined;

  const isMobile = () => window.matchMedia("(max-width: 820px)").matches;

  // Collapse the mobile filter drawer on initial load so results sit above the fold.
  const initialDrawer = root.querySelector<HTMLDetailsElement>(".cmp-drawer");
  if (initialDrawer && isMobile()) {
    initialDrawer.open = false;
  }

  function syncUrl() {
    const query = serializeComparatorQuery(state);
    const next = window.location.pathname + query + window.location.hash;
    window.history.replaceState(null, "", next);
  }

  function updateResultsOnly() {
    if (!hydrated || !root) return;
    const resEl = root.querySelector<HTMLElement>("#cmp-results");
    if (resEl) {
      resEl.innerHTML = renderComparatorResults(state, hydrated, locale, showAll);
    }
    const sumEl = root.querySelector<HTMLElement>("#cmp-drawer-sum");
    if (sumEl) {
      sumEl.textContent = profileSummaryLine(state, locale);
    }
    const activePreset = detectActivePreset(state);
    for (const btn of root.querySelectorAll<HTMLButtonElement>("button[data-preset]")) {
      btn.setAttribute("aria-pressed", btn.dataset.preset === activePreset ? "true" : "false");
    }
    const tollEl = root.querySelector<HTMLElement>("#cmp-toll-note");
    if (tollEl) {
      const toll = effectiveGasToll(state);
      const es = locale === "es";
      if (!toll) {
        tollEl.textContent = es
          ? "Más de 50.000 kWh/año (fuera de peajes domésticos RL.1–RL.3)"
          : "Over 50,000 kWh/yr (outside domestic RL.1–RL.3 bands)";
      } else {
        const code = toll.toUpperCase().replace("RL", "RL.");
        tollEl.textContent =
          state.gasToll === "auto"
            ? es
              ? `Peaje ${code} deducido`
              : `Auto-selected ${code}`
            : es
              ? `Peaje ${code} manual`
              : `Manual ${code}`;
      }
    }
    syncUrl();
  }

  function fullRender(keepDrawerOpen?: boolean, keepAdvOpen?: boolean) {
    if (!hydrated || !root) return;
    const drawerOpen =
      keepDrawerOpen ?? root.querySelector<HTMLDetailsElement>(".cmp-drawer")?.open ?? !isMobile();
    const advOpen =
      keepAdvOpen ?? root.querySelector<HTMLDetailsElement>(".cmp-adv")?.open ?? false;
    root.innerHTML = renderComparatorApp(state, hydrated, locale, {
      drawerOpen,
      advOpen,
      showAll,
    });
    syncUrl();
  }

  function parseInputNum(raw: string, min: number, max: number): number | null {
    const n = Number(raw.replace(",", "."));
    if (!Number.isFinite(n) || n < min || n > max) return null;
    return n;
  }

  root.addEventListener("click", (ev) => {
    const target = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>("button");
    if (!target) return;

    if (target.dataset.mode) {
      const nextMode = target.dataset.mode as ComparatorMode;
      if (nextMode !== state.mode) {
        state = { ...state, mode: nextMode };
        showAll = false;
        fullRender();
      }
      return;
    }

    if (target.dataset.preset) {
      const preset = HOUSEHOLD_PRESETS.find((p) => p.id === target.dataset.preset);
      if (preset) {
        state = { ...state, ...preset.patch };
        showAll = false;
        fullRender();
      }
      return;
    }

    if (target.dataset.action === "show-all") {
      showAll = true;
      updateResultsOnly();
      return;
    }

    if (target.dataset.action === "copy-link") {
      syncUrl();
      const url = window.location.href;
      const es = locale === "es";
      const orig = es ? "Copiar enlace" : "Copy link";
      const done = es ? "Enlace copiado" : "Link copied";
      const status = root.querySelector<HTMLElement>("#cmp-copy-status");
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(
          () => {
            target.textContent = done;
            if (status) status.textContent = done;
            window.clearTimeout(copyTimer);
            copyTimer = window.setTimeout(() => {
              target.textContent = orig;
              if (status) status.textContent = "";
            }, 2000);
          },
          () => {
            if (status) status.textContent = url;
          },
        );
      }
    }
  });

  const handleFieldChange = (ev: Event) => {
    const el = ev.target as HTMLInputElement | HTMLSelectElement | null;
    if (!el || !el.name) return;

    switch (el.name) {
      case "powerP1": {
        const n = parseInputNum(el.value, 0.1, 15);
        if (n === null) return;
        const linked = state.powerP2 === state.powerP1;
        state = { ...state, powerP1: n, powerP2: linked ? n : state.powerP2 };
        if (linked) {
          const p2Input = root.querySelector<HTMLInputElement>('input[name="powerP2"]');
          if (p2Input) p2Input.value = String(n);
        }
        break;
      }
      case "powerP2": {
        const n = parseInputNum(el.value, 0.1, 15);
        if (n === null) return;
        state = { ...state, powerP2: n };
        break;
      }
      case "annualElecKwh": {
        const n = parseInputNum(el.value, 1, 50000);
        if (n === null) return;
        state = { ...state, annualElecKwh: n };
        break;
      }
      case "annualGasKwh": {
        const n = parseInputNum(el.value, 1, 100000);
        if (n === null) return;
        state = { ...state, annualGasKwh: n };
        break;
      }
      case "surplusKwh": {
        const n = parseInputNum(el.value, 0, 30000);
        if (n === null) return;
        state = { ...state, surplusKwh: n };
        break;
      }
      case "pctP1": {
        const n = parseInputNum(el.value, 0, 100);
        if (n === null) return;
        state = { ...state, pctP1: n };
        break;
      }
      case "pctP2": {
        const n = parseInputNum(el.value, 0, 100);
        if (n === null) return;
        state = { ...state, pctP2: n };
        break;
      }
      case "pctP3": {
        const n = parseInputNum(el.value, 0, 100);
        if (n === null) return;
        state = { ...state, pctP3: n };
        break;
      }
      case "useSplit": {
        const checked = (el as HTMLInputElement).checked;
        state = { ...state, useSplit: checked };
        const fs = root.querySelector<HTMLFieldSetElement>(".cmp-plv-set");
        if (fs) fs.disabled = !checked;
        break;
      }
      case "territory": {
        state = { ...state, territory: el.value as UiTerritory };
        break;
      }
      case "gasToll": {
        state = { ...state, gasToll: el.value as ComparatorState["gasToll"] };
        break;
      }
      case "includeTaxes": {
        state = { ...state, includeTaxes: (el as HTMLInputElement).checked };
        break;
      }
      case "noPermanence": {
        state = { ...state, noPermanence: (el as HTMLInputElement).checked };
        break;
      }
      case "fixedOnly": {
        state = { ...state, fixedOnly: (el as HTMLInputElement).checked };
        break;
      }
      case "nationalOnly": {
        state = { ...state, nationalOnly: (el as HTMLInputElement).checked };
        break;
      }
      default:
        return;
    }

    showAll = false;
    updateResultsOnly();
  };

  root.addEventListener("input", handleFieldChange);
  root.addEventListener("change", handleFieldChange);

  fetch(catalogUrl)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<ComparatorPayload>;
    })
    .then((payload) => {
      hydrated = hydrateComparatorDataset(payload);
      // Re-render if URL carried custom query params so shared links restore immediately.
      if (window.location.search) {
        fullRender(!isMobile(), false);
      }
    })
    .catch((err: unknown) => {
      console.error("[modovalle] Failed to load comparator catalog:", err);
    });
}
