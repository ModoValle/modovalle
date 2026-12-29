import { isbot } from "isbot";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ANALYTICS_USER_AGENT,
  analyticsEnabled,
  buildUmamiEvents,
  extractMcpEvents,
  normalizeClientToken,
  sendUmamiEvents,
  trackMcpRequest,
} from "./analytics.js";

const UA = "Claude-User/1.0 (secret-device-id 12345)";

describe("MCP analytics", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("is disabled when UMAMI_WEBSITE_ID is unset or empty", () => {
    expect(analyticsEnabled({})).toBe(false);
    expect(analyticsEnabled({ UMAMI_WEBSITE_ID: "  " })).toBe(false);
    expect(analyticsEnabled({ UMAMI_WEBSITE_ID: "site-1" })).toBe(true);
  });

  it("makes no network call when disabled", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("UMAMI_WEBSITE_ID", "");
    trackMcpRequest(JSON.stringify({ method: "tools/list" }), UA, 200, 5);
    await new Promise((r) => setTimeout(r, 10));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("extracts metadata only and never tool arguments", () => {
    const body = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "estimate_annual_electricity_cost",
        arguments: { postal_code: "28001", cups: "ES0000000000000000XX", email: "a@b.c" },
      },
    };
    const events = extractMcpEvents(body, UA, 200, 12.4);
    expect(events).toEqual([
      {
        method: "tools/call",
        tool: "estimate_annual_electricity_cost",
        prompt: null,
        client: "claude",
        status: 200,
        duration_ms: 12,
      },
    ]);
    const json = JSON.stringify(buildUmamiEvents(events, { UMAMI_WEBSITE_ID: "site-1" }));
    for (const secret of ["28001", "ES0000", "a@b.c", "secret-device-id", "arguments"]) {
      expect(json).not.toContain(secret);
    }
  });

  it("handles batches and prompt names", () => {
    const events = extractMcpEvents(
      [
        { method: "initialize", params: { clientInfo: { name: "cursor-vscode", version: "1" } } },
        {
          method: "prompts/get",
          params: { name: "compare_gas_tariffs", arguments: { x: "private" } },
        },
        { id: 3, result: {} },
      ],
      null,
      200,
      1,
    );
    expect(events.map((e) => [e.method, e.prompt, e.client])).toEqual([
      ["initialize", null, "cursor"],
      ["prompts/get", "compare_gas_tariffs", "unknown"],
    ]);
    expect(JSON.stringify(events)).not.toContain("private");
  });

  it("replaces unsafe names and maps unknown clients", () => {
    const [e] = extractMcpEvents(
      { method: "tools/call", params: { name: "my email is a@b.c and more" } },
      "Mozilla/5.0 someone",
      200,
      1,
    );
    expect(e?.tool).toBe("other");
    expect(normalizeClientToken(undefined)).toBe("unknown");
    expect(normalizeClientToken("ChatGPT")).toBe("chatgpt");
  });

  it("sends a generic User-Agent and swallows failures", async () => {
    const ok = vi.fn(() => Promise.resolve(new Response("{}")));
    const events = buildUmamiEvents(extractMcpEvents({ method: "tools/list" }, UA, 200, 1), {
      UMAMI_WEBSITE_ID: "site-1",
    });
    await sendUmamiEvents(events, {}, ok);
    const init = (ok.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)["User-Agent"]).toBe(ANALYTICS_USER_AGENT);
    const failing = vi.fn(() => Promise.reject(new Error("down")));
    await expect(sendUmamiEvents(events, {}, failing)).resolves.toBeUndefined();
  });

  it("uses a User-Agent that Umami's bot detection accepts", () => {
    expect(isbot(ANALYTICS_USER_AGENT)).toBe(false);
    expect(isbot("modovalle-mcp/1.0 (+https://modovalle.app)")).toBe(true);
  });

  it("logs at debug level when Umami discards an event", async () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => undefined);
    try {
      const events = buildUmamiEvents(extractMcpEvents({ method: "tools/list" }, UA, 200, 1), {
        UMAMI_WEBSITE_ID: "site-1",
      });
      const dropped = vi.fn(() => Promise.resolve(new Response('{"beep":"boop"}')));
      await sendUmamiEvents(events, {}, dropped);
      expect(debug).toHaveBeenCalledTimes(1);
      expect(debug).toHaveBeenCalledWith(
        "[modovalle] analytics: Umami discarded an event as bot traffic",
      );

      debug.mockClear();
      const stored = vi.fn(() => Promise.resolve(new Response('{"sessionId":"test"}')));
      await sendUmamiEvents(events, {}, stored);
      const invalid = vi.fn(() => Promise.resolve(new Response("not json")));
      await expect(sendUmamiEvents(events, {}, invalid)).resolves.toBeUndefined();
      await sendUmamiEvents(events, {}, stored);
      expect(debug).not.toHaveBeenCalled();
    } finally {
      debug.mockRestore();
    }
  });

  it("never throws on malformed bodies", () => {
    vi.stubEnv("UMAMI_WEBSITE_ID", "site-1");
    expect(() => trackMcpRequest("{not json", UA, 400, 1)).not.toThrow();
    expect(() => trackMcpRequest(null, null, 200, 1)).not.toThrow();
  });
});
