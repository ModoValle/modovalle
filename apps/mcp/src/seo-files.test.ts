import { readFile } from "node:fs/promises";
import http from "node:http";
import { resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startLocalServer } from "./local-server.js";

const publicDir = resolve(import.meta.dirname, "../../web/.vercel/output/static");

let baseUrl = "";
let close: () => Promise<void> = () => Promise.resolve();

beforeAll(async () => {
  const { server, url } = await startLocalServer({ staticDir: publicDir });
  baseUrl = url;
  close = () =>
    new Promise((resolveClose) => {
      server.close(() => resolveClose());
      server.closeAllConnections();
    });
});

afterAll(async () => {
  await close();
});

interface Result {
  status: number;
  type: string;
  cacheControl: string;
  body: Buffer;
}

/** fetch() ignores a custom Host header, so requests use node:http. */
function get(path: string, host?: string): Promise<Result> {
  return new Promise((resolveResult, reject) => {
    const target = new URL(baseUrl);
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path,
        headers: host ? { host } : {},
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolveResult({
            status: res.statusCode ?? 0,
            type: String(res.headers["content-type"] ?? ""),
            cacheControl: String(res.headers["cache-control"] ?? ""),
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("robots.txt and sitemap.xml", () => {
  it("serves the website robots.txt with the sitemap", async () => {
    for (const host of ["modovalle.app", "modovalle.vercel.app"]) {
      const res = await get("/robots.txt", host);
      expect(res.status).toBe(200);
      expect(res.type).toMatch(/^text\/plain/);
      const text = res.body.toString("utf8");
      expect(text).toContain("User-agent: *");
      expect(text).toContain("Allow: /");
      expect(text).toContain("Sitemap: https://modovalle.app/sitemap.xml");
    }
  });

  it("serves an allow-all robots.txt without a sitemap on the MCP host", async () => {
    const res = await get("/robots.txt", "mcp.modovalle.app");
    expect(res.status).toBe(200);
    expect(res.type).toMatch(/^text\/plain/);
    const text = res.body.toString("utf8");
    expect(text).toContain("User-agent: *");
    expect(text).toContain("Allow: /");
    expect(text).not.toMatch(/Sitemap:/i);
    expect(text).not.toMatch(/Disallow:\s*\S/);
  });

  it("keeps the MCP endpoint on the MCP host root", async () => {
    const res = await get("/", "mcp.modovalle.app");
    expect(res.type).toMatch(/json/);
    expect(res.cacheControl).toBe("no-store");
  });

  it("serves a sitemap with both languages and hreflang alternates", async () => {
    const res = await get("/sitemap.xml", "modovalle.app");
    expect(res.status).toBe(200);
    expect(res.type).toMatch(/xml/);
    const xml = res.body.toString("utf8");
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    const urls = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1] ?? "");
    expect(urls.length).toBeGreaterThanOrEqual(2);
    const locs = urls.map((u) => /<loc>(.*?)<\/loc>/.exec(u)?.[1]);
    expect(locs).toContain("https://modovalle.app/");
    expect(locs).toContain("https://modovalle.app/en/");
    const homeEs = urls.find((u) => u.includes("<loc>https://modovalle.app/</loc>")) ?? "";
    expect(homeEs).toContain(
      '<xhtml:link rel="alternate" hreflang="es" href="https://modovalle.app/" />',
    );
    expect(homeEs).toContain(
      '<xhtml:link rel="alternate" hreflang="en" href="https://modovalle.app/en/" />',
    );
  });
});

describe("icons", () => {
  it("has a favicon.ico with 16, 32 and 48 px images", async () => {
    const ico = await readFile(resolve(publicDir, "favicon.ico"));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    const sizes = [];
    for (let i = 0; i < count; i += 1) sizes.push(ico[6 + 16 * i] || 256);
    expect(sizes.sort((a, b) => a - b)).toEqual([16, 32, 48]);
  });

  it("has a 180 px apple-touch-icon.png", async () => {
    const png = await readFile(resolve(publicDir, "apple-touch-icon.png"));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(180);
    expect(png.readUInt32BE(20)).toBe(180);
  });

  it("serves both icons", async () => {
    const ico = await get("/favicon.ico");
    expect(ico.status).toBe(200);
    expect(ico.type).toMatch(/^(image\/x-icon|image\/vnd\.microsoft\.icon)/);
    const apple = await get("/apple-touch-icon.png");
    expect(apple.status).toBe(200);
    expect(apple.type).toBe("image/png");
  });
});
