import { inject } from "@vercel/analytics";
import "./styles.css";

// Vercel Web Analytics (cookieless). Loads /_vercel/insights/script.js on Vercel.
inject();

// Copy-to-clipboard button for the MCP URL. Shown only when the browser supports it.
const copyButton = document.querySelector<HTMLButtonElement>("button.copy-button");
if (copyButton && navigator.clipboard) {
  copyButton.hidden = false;
  const status = document.querySelector<HTMLElement>(".copy-status");
  let timer: number | undefined;
  copyButton.addEventListener("click", () => {
    const value = copyButton.dataset.copy ?? "";
    navigator.clipboard
      .writeText(value)
      .then(
        () => {
          copyButton.classList.add("is-copied");
          if (status) status.textContent = copyButton.dataset.copied ?? "";
        },
        () => {
          if (status) status.textContent = copyButton.dataset.failed ?? "";
        },
      )
      .finally(() => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          copyButton.classList.remove("is-copied");
          if (status) status.textContent = "";
        }, 2000);
      });
  });
}
