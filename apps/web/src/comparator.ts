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
import { formatCnmcQrError, parseCnmcQrUrl, type CnmcQrData } from "./lib/cnmc-qr.js";
import { formatPdfQrError, formatPdfScanProgress, isPdfFile } from "./lib/qr-pdf-scan.js";

inject();

const root = document.getElementById("comparator-app");
if (root) {
  const locale: Locale = root.dataset.locale === "en" ? "en" : "es";
  const catalogUrl = root.dataset.catalog ?? "/data/comparator-catalog.json";
  let state: ComparatorState = parseComparatorQuery(window.location.search);
  let hydrated: HydratedComparatorData | null = null;
  let showAll = false;
  let copyTimer: number | undefined;
  let qrOpen = false;
  let qrResult: CnmcQrData | null = null;
  let qrError: string | null = null;
  let camStream: MediaStream | null = null;
  let camRaf = 0;
  let qrBusy = false;

  function setQrBusy(busy: boolean) {
    qrBusy = busy;
    const input = root?.querySelector<HTMLInputElement>('input[name="qrFile"]');
    if (input) input.disabled = busy;
    const label = root?.querySelector<HTMLElement>("#cmp-qr-file-label");
    if (label) label.classList.toggle("is-busy", busy);
  }

  function setQrStatus(msg: string) {
    qrError = msg || null;
    const el = root?.querySelector<HTMLElement>("#cmp-qr-status");
    if (el) el.textContent = msg;
  }

  function stopCamera() {
    if (camRaf) {
      window.cancelAnimationFrame(camRaf);
      camRaf = 0;
    }
    if (camStream) {
      for (const track of camStream.getTracks()) track.stop();
      camStream = null;
    }
    const wrap = root?.querySelector<HTMLElement>("#cmp-qr-cam");
    const video = wrap?.querySelector<HTMLVideoElement>("video");
    if (video) video.srcObject = null;
    if (wrap) wrap.hidden = true;
    const btn = root?.querySelector<HTMLButtonElement>("#cmp-qr-cam-btn");
    if (btn) btn.textContent = locale === "es" ? "Usar cámara" : "Use camera";
  }

  window.addEventListener("pagehide", stopCamera);

  function applyQrText(raw: string) {
    const res = parseCnmcQrUrl(raw);
    if (!res.ok) {
      setQrStatus(formatCnmcQrError(res.error, locale));
      return;
    }
    const d = res.data;
    state = {
      ...state,
      mode: "luz",
      powerP1: d.powerP1,
      powerP2: d.powerP2,
      annualElecKwh: d.annualElecKwh,
      useSplit: true,
      pctP1: d.pctP1,
      pctP2: d.pctP2,
      pctP3: d.pctP3,
      ...(d.territory ? { territory: d.territory } : {}),
    };
    qrResult = d;
    qrError = null;
    qrOpen = true;
    showAll = false;
    fullRender();
  }

  async function startCamera() {
    if (camStream) {
      stopCamera();
      return;
    }
    const es = locale === "es";
    if (!navigator.mediaDevices?.getUserMedia) {
      setQrStatus(
        es
          ? "Tu navegador no permite usar la cámara aquí. Sube una imagen o pega el enlace del QR."
          : "Camera access is not available in this browser. Upload an image or paste the QR link.",
      );
      return;
    }
    setQrStatus(es ? "Abriendo cámara..." : "Opening camera...");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
    } catch (err: unknown) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setQrStatus(
          es
            ? "Permiso de cámara denegado. Puedes subir una imagen o pegar el enlace del QR."
            : "Camera permission denied. You can upload an image or paste the QR link.",
        );
      } else {
        setQrStatus(
          es
            ? "No se pudo acceder a la cámara. Sube una imagen o pega el enlace del QR."
            : "Could not access the camera. Upload an image or paste the QR link.",
        );
      }
      return;
    }

    camStream = stream;
    const wrap = root?.querySelector<HTMLElement>("#cmp-qr-cam");
    const video = wrap?.querySelector<HTMLVideoElement>("video");
    const btn = root?.querySelector<HTMLButtonElement>("#cmp-qr-cam-btn");
    if (!wrap || !video) {
      stopCamera();
      return;
    }
    video.srcObject = stream;
    wrap.hidden = false;
    if (btn) btn.textContent = es ? "Detener cámara" : "Stop camera";
    setQrStatus(es ? "Apunta al código QR de tu factura..." : "Point at your bill's QR code...");

    try {
      await video.play();
      const { decodeQrFromVideo } = await import("./lib/qr-decode.js");
      const canvas = document.createElement("canvas");
      let lastScan = 0;
      const tick = (now: number) => {
        if (!camStream) return;
        if (now - lastScan >= 200 && video.readyState >= 2) {
          lastScan = now;
          void decodeQrFromVideo(video, canvas).then((raw) => {
            if (!camStream) return;
            if (raw) {
              stopCamera();
              applyQrText(raw);
            }
          });
        }
        camRaf = window.requestAnimationFrame(tick);
      };
      camRaf = window.requestAnimationFrame(tick);
    } catch {
      stopCamera();
      setQrStatus(
        es
          ? "Error al iniciar el lector de cámara. Sube una imagen o pega el enlace del QR."
          : "Could not start the camera scanner. Upload an image or paste the QR link.",
      );
    }
  }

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
    stopCamera();
    root.innerHTML = renderComparatorApp(state, hydrated, locale, {
      drawerOpen,
      advOpen,
      showAll,
      qrOpen,
      qrResult,
      qrError,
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
        stopCamera();
        if (nextMode !== "luz") {
          qrOpen = false;
          qrError = null;
        }
        state = { ...state, mode: nextMode };
        showAll = false;
        fullRender();
      }
      return;
    }

    if (target.dataset.preset) {
      const preset = HOUSEHOLD_PRESETS.find((p) => p.id === target.dataset.preset);
      if (preset) {
        qrResult = null;
        state = { ...state, ...preset.patch };
        showAll = false;
        fullRender();
      }
      return;
    }

    if (target.dataset.action === "toggle-qr") {
      if (qrOpen) stopCamera();
      qrOpen = !qrOpen;
      qrError = null;
      fullRender();
      return;
    }

    if (target.dataset.action === "qr-camera") {
      void startCamera();
      return;
    }

    if (target.dataset.action === "qr-apply") {
      const input = root.querySelector<HTMLInputElement>('input[name="qrUrl"]');
      applyQrText(input?.value ?? "");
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
      case "qrFile": {
        if (ev.type !== "change") return;
        const input = el as HTMLInputElement;
        const file = input.files?.[0];
        if (!file || qrBusy) return;
        const es = locale === "es";
        setQrBusy(true);
        if (isPdfFile(file)) {
          setQrStatus(formatPdfScanProgress(locale));
          void import("./lib/qr-pdf.js")
            .then(({ decodeCnmcQrFromPdfFile }) =>
              decodeCnmcQrFromPdfFile(file, (page, total) => {
                setQrStatus(formatPdfScanProgress(locale, page, total));
              }),
            )
            .then((res) => {
              setQrBusy(false);
              input.value = "";
              if (res.ok) {
                applyQrText(res.raw);
              } else if (res.nonCnmcRaw) {
                applyQrText(res.nonCnmcRaw);
              } else {
                setQrStatus(formatPdfQrError(res.error, locale));
              }
            })
            .catch(() => {
              setQrBusy(false);
              input.value = "";
              setQrStatus(formatPdfQrError("invalid_pdf", locale));
            });
          return;
        }
        setQrStatus(es ? "Leyendo imagen..." : "Reading image...");
        void import("./lib/qr-decode.js")
          .then(({ decodeQrFromFile }) => decodeQrFromFile(file))
          .then((raw) => {
            setQrBusy(false);
            input.value = "";
            if (!raw) {
              setQrStatus(
                es
                  ? "No se encontró ningún código QR en la imagen."
                  : "No QR code found in that image.",
              );
              return;
            }
            applyQrText(raw);
          })
          .catch(() => {
            setQrBusy(false);
            input.value = "";
            setQrStatus(es ? "No se pudo leer esa imagen." : "Could not read that image.");
          });
        return;
      }
      default:
        return;
    }

    showAll = false;
    updateResultsOnly();
  };

  root.addEventListener("keydown", (ev) => {
    const el = ev.target as HTMLInputElement | null;
    if (ev.key === "Enter" && el?.name === "qrUrl") {
      ev.preventDefault();
      applyQrText(el.value);
    }
  });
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
