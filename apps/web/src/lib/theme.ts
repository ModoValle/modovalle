/** Light/dark theme: applied before first paint, persisted in localStorage. */
import { escapeHtml } from "./html.js";
import type { Locale } from "./i18n.js";

export const THEME_STORAGE_KEY = "modovalle-theme";

/** Blocking inline script for <head>: sets data-theme and color-scheme before render. */
export const THEME_INIT_SCRIPT =
  '<script>(function(){var d=document.documentElement,s=null;try{s=localStorage.getItem("modovalle-theme")}catch(e){}' +
  'var m=window.matchMedia("(prefers-color-scheme: dark)");' +
  'function a(){var t=s==="dark"||s==="light"?s:m.matches?"dark":"light";d.setAttribute("data-theme",t);d.style.colorScheme=t}' +
  "a();" +
  'function c(){var v=null;try{v=localStorage.getItem("modovalle-theme")}catch(e){}s=v;a();u()}' +
  'if(m.addEventListener)m.addEventListener("change",c);' +
  'window.addEventListener("storage",function(e){if(e.key==="modovalle-theme")c()});' +
  'document.addEventListener("DOMContentLoaded",u);' +
  'document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("button[data-theme-set]");if(!b)return;' +
  'var n=b.getAttribute("data-theme-set")==="dark"?"dark":"light";s=n;try{localStorage.setItem("modovalle-theme",n)}catch(x){}a();u()});' +
  'function u(){var dark=d.getAttribute("data-theme")==="dark";var bs=document.querySelectorAll("button[data-theme-set]");' +
  'for(var i=0;i<bs.length;i++){var b=bs[i];b.setAttribute("aria-pressed",(b.getAttribute("data-theme-set")==="dark")===dark?"true":"false")}}' +
  "})()</script>";

const MOON =
  '<svg class="theme-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><path d="M13.5 9.8A5.8 5.8 0 0 1 6.2 2.5a5.8 5.8 0 1 0 7.3 7.3z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
const SUN =
  '<svg class="theme-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M13 3l-1.4 1.4M4.4 11.6L3 13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

export const THEME_LABELS: Record<Locale, { group: string; light: string; dark: string }> = {
  es: { group: "Tema", light: "Claro", dark: "Oscuro" },
  en: { group: "Theme", light: "Light", dark: "Dark" },
};

/** Footer segmented theme switch. aria-pressed is synced by the head script. */
export function renderThemeToggle(locale: Locale): string {
  const l = THEME_LABELS[locale];
  return (
    '<div class="theme-switch" role="group" aria-label="' +
    escapeHtml(l.group) +
    '"><button type="button" class="theme-option" data-theme-set="light" aria-pressed="true">' +
    SUN +
    "<span>" +
    escapeHtml(l.light) +
    '</span></button><button type="button" class="theme-option" data-theme-set="dark" aria-pressed="false">' +
    MOON +
    "<span>" +
    escapeHtml(l.dark) +
    "</span></button></div>"
  );
}

/** Existing Modo Valle mark (public/icon.svg step line), inline so it follows currentColor in dark theme. */
export const BRAND_MARK_SVG =
  '<svg class="brand-mark" viewBox="0 0 512 512" width="36" height="36" aria-hidden="true" focusable="false"><rect x="20" y="20" width="472" height="472" fill="none" stroke="currentColor" stroke-width="28"/><path d="M116 186 H216 V256 H296 V326 H396" fill="none" stroke="currentColor" stroke-width="40" stroke-linecap="square"/></svg>';
