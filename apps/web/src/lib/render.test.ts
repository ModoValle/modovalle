import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { areaLabel, membershipLabel, pricesLabel, sellsLabel } from "./present.js";
import { EMPTY_STATE_TEXT, renderRetailers } from "./render.js";
import { normaliseRetailer, type RawRetailer, type Retailer } from "./retailers.js";

async function fixtureRetailers(): Promise<Retailer[]> {
  const url = new URL("../test/fixtures/retailers.example.json", import.meta.url);
  const data = JSON.parse(await readFile(url, "utf8")) as RawRetailer[];
  return data.map(normaliseRetailer).filter((r): r is Retailer => r !== null);
}

function byName(retailers: Retailer[], name: string): Retailer {
  const found = retailers.find((r) => r.name === name);
  if (!found) throw new Error(`missing ${name}`);
  return found;
}

describe("labels", () => {
  it("maps sells_to_households to households and prices columns", async () => {
    const all = await fixtureRetailers();
    const energy = byName(all, "Example Energy");
    const sample = byName(all, "Sample Power");
    const demo = byName(all, "Demo Luz <script>");
    const business = byName(all, "Placeholder Electric");

    expect(sellsLabel(energy).text).toBe("Yes");
    expect(pricesLabel(energy).text).toBe("Yes");

    expect(sellsLabel(sample).text).toBe("Yes");
    expect(pricesLabel(sample).text).toBe("No public prices");

    expect(sellsLabel(demo).text).toBe("Unclear (website down)");
    expect(pricesLabel(demo).text).toBe("Unclear");

    expect(sellsLabel(business).text).toBe("No");
    expect(pricesLabel(business).text).toBe("Unknown");
  });

  it("shows Unknown for missing values, never No", () => {
    const missing = normaliseRetailer({ id: "m", name: "Missing" });
    if (!missing) throw new Error("normalise failed");
    expect(sellsLabel(missing).text).toBe("Unknown");
    expect(pricesLabel(missing).text).toBe("Unknown");
    expect(membershipLabel(missing).text).toBe("Unknown");
    expect(areaLabel(missing).text).toBe("Unknown");

    const nullRequired = normaliseRetailer({
      id: "n",
      name: "Null required",
      membership_required: { required: null, fee: null, notes: null },
    });
    if (!nullRequired) throw new Error("normalise failed");
    expect(membershipLabel(nullRequired).text).toBe("Unknown");
  });

  it("shows membership and area", async () => {
    const all = await fixtureRetailers();
    const coop = byName(all, "Example Cooperative");
    expect(membershipLabel(coop).text).toBe("Yes (10 € fee)");
    expect(areaLabel(coop)).toEqual({ text: "Example Town, Example Village", fromScope: false });

    const energy = byName(all, "Example Energy");
    expect(areaLabel(energy)).toEqual({ text: "N (National)", fromScope: true });

    const sample = byName(all, "Sample Power");
    expect(membershipLabel(sample).text).toBe("No");
    expect(areaLabel(sample).text).toBe("P (Peninsular), SB (Balearic Islands)");

    // Unknown scope codes are kept as written in the census.
    expect(areaLabel(coop).fromScope).toBe(false);
    const regional = normaliseRetailer({ id: "r", name: "R", scope: ["V"] });
    if (!regional) throw new Error("normalise failed");
    expect(areaLabel(regional)).toEqual({ text: "V", fromScope: true });
  });
});

describe("renderRetailers", () => {
  it("renders the empty state with a link to the data repository", () => {
    const html = renderRetailers({ status: "empty", retailers: [], message: "" });
    expect(html).toContain(EMPTY_STATE_TEXT);
    expect(html).toContain('href="https://github.com/ModoValle/data"');
    expect(html).not.toContain("<table");
  });

  it("renders one row per retailer and escapes HTML", async () => {
    const retailers = await fixtureRetailers();
    const html = renderRetailers({ status: "ok", retailers, message: "" });
    expect(html.match(/<tr data-search=/g)).toHaveLength(retailers.length);
    expect(html).toContain("Demo Luz &lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("(CNMC scope)");
    expect(html).toContain('id="retailer-filters" role="search" hidden');
  });
});
