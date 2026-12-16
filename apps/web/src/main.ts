import "./styles.css";

/** Client-side search and filters for the retailer table. Progressive enhancement. */
function setupFilters(): void {
  const form = document.querySelector<HTMLFormElement>("#retailer-filters");
  const table = document.querySelector<HTMLTableElement>("table.retailers");
  if (!form || !table) return;

  const search = form.querySelector<HTMLInputElement>("#retailer-search");
  const households = form.querySelector<HTMLSelectElement>("#filter-households");
  const prices = form.querySelector<HTMLSelectElement>("#filter-prices");
  const membership = form.querySelector<HTMLSelectElement>("#filter-membership");
  const count = document.querySelector<HTMLElement>("#retailer-count");
  const none = document.querySelector<HTMLElement>("#retailer-none");
  const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>("tbody tr"));

  const apply = (): void => {
    const query = (search?.value ?? "").trim().toLowerCase();
    let visible = 0;
    for (const row of rows) {
      const matches =
        (query === "" || (row.dataset.search ?? "").includes(query)) &&
        (!households?.value || row.dataset.households === households.value) &&
        (!prices?.value || row.dataset.prices === prices.value) &&
        (!membership?.value || row.dataset.membership === membership.value);
      row.hidden = !matches;
      if (matches) visible += 1;
    }
    if (count) {
      count.textContent =
        visible === rows.length
          ? `${rows.length} retailer${rows.length === 1 ? "" : "s"}`
          : `${visible} of ${rows.length} retailers`;
    }
    if (none) none.hidden = visible !== 0;
  };

  form.hidden = false;
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("input", apply);
  form.addEventListener("change", apply);
}

setupFilters();
