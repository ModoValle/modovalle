/** Rotates the English headline word, letting its width follow the current word. */
export function startEnglishHeroSwap(): void {
  if (document.documentElement.lang !== "en") return;
  const boxes = [...document.querySelectorAll<HTMLElement>(".hero-phrase .swap-words")];
  if (boxes.length === 0) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let timer: number | undefined;

  const reset = () => {
    for (const box of boxes) {
      box.style.removeProperty("width");
      delete box.dataset.word;
    }
  };

  const rotate = () => {
    for (const box of boxes) {
      if (box.getClientRects().length === 0) continue;
      const from = box.getBoundingClientRect().width;
      const next = box.dataset.word === "b" ? "a" : "b";
      box.style.transition = "none";
      box.style.removeProperty("width");
      box.dataset.word = next;
      const to = box.getBoundingClientRect().width;
      box.style.width = from + "px";
      // Commit the starting width before enabling the transition.
      void box.offsetWidth;
      box.style.removeProperty("transition");
      box.style.width = to + "px";
      const finish = (event: TransitionEvent) => {
        if (event.target !== box || event.propertyName !== "width") return;
        box.removeEventListener("transitionend", finish);
        box.style.removeProperty("width");
      };
      box.addEventListener("transitionend", finish);
    }
  };

  const sync = () => {
    if (timer !== undefined) window.clearInterval(timer);
    timer = undefined;
    reset();
    if (!reduced.matches) timer = window.setInterval(rotate, 3500);
  };
  reduced.addEventListener("change", sync);
  sync();
}
