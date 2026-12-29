/**
 * Privacy-first, metadata-only usage analytics for MCP requests via Umami Cloud.
 *
 * Active only when UMAMI_WEBSITE_ID is set. Only the JSON-RPC method, tool or
 * prompt name, a short client token, the HTTP status and the duration are sent.
 * Tool arguments, headers such as Authorization or cookies, raw User-Agent
 * strings and IP addresses are never read into the payload.
 */

export const DEFAULT_UMAMI_ENDPOINT = "https://cloud.umami.is/api/send";
export const DEFAULT_UMAMI_HOSTNAME = "mcp.modovalle.app";
export const ANALYTICS_TIMEOUT_MS = 1500;
/** Stable, browser-like User-Agent: Umami drops events whose User-Agent isbot flags as a bot. */
export const ANALYTICS_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 ModoValleMCP/1.0";

export interface AnalyticsEnv {
  UMAMI_WEBSITE_ID?: string;
  UMAMI_ENDPOINT?: string;
  UMAMI_HOSTNAME?: string;
}

export interface McpEventData {
  method: string;
  tool: string | null;
  prompt: string | null;
  client: string;
  status: number;
  duration_ms: number;
}

export interface UmamiEvent {
  type: "event";
  payload: {
    website: string;
    hostname: string;
    url: string;
    name: string;
    data: McpEventData;
  };
}

type Rec = Record<string, unknown>;

function isRec(v: unknown): v is Rec {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Keeps short identifier-like names; anything else becomes "other". */
function safeName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t) return null;
  return /^[A-Za-z0-9_.:/-]{1,64}$/.test(t) ? t : "other";
}

const CLIENT_PATTERNS: [RegExp, string][] = [
  [/claude/i, "claude"],
  [/cursor/i, "cursor"],
  [/chatgpt|openai/i, "chatgpt"],
  [/visual studio code|vscode/i, "vscode"],
  [/mcp/i, "mcp-client"],
];

/** Maps a User-Agent to a short known client token; never returns the raw value. */
export function normalizeClientToken(userAgent: string | null | undefined): string {
  if (!userAgent) return "unknown";
  for (const [re, token] of CLIENT_PATTERNS) if (re.test(userAgent)) return token;
  return "unknown";
}

function normalizeClientName(name: unknown): string | null {
  if (typeof name !== "string" || !name.trim()) return null;
  const token = normalizeClientToken(name);
  if (token !== "unknown") return token;
  return safeName(name.trim().toLowerCase().replace(/\s+/g, "-"));
}

/** Extracts metadata-only events from a JSON-RPC body (single object or batch). Never throws. */
export function extractMcpEvents(
  body: unknown,
  userAgent: string | null | undefined,
  status: number,
  durationMs: number,
): McpEventData[] {
  try {
    const messages = Array.isArray(body) ? body : [body];
    const events: McpEventData[] = [];
    for (const msg of messages.slice(0, 20)) {
      if (!isRec(msg) || typeof msg.method !== "string") continue;
      const method = safeName(msg.method) ?? "other";
      const params = isRec(msg.params) ? msg.params : {};
      const tool = method === "tools/call" ? safeName(params.name) : null;
      const prompt = method === "prompts/get" ? safeName(params.name) : null;
      const clientInfo = isRec(params.clientInfo) ? params.clientInfo : null;
      const client =
        (method === "initialize" && clientInfo ? normalizeClientName(clientInfo.name) : null) ??
        normalizeClientToken(userAgent);
      events.push({
        method,
        tool,
        prompt,
        client,
        status,
        duration_ms: Math.max(0, Math.round(durationMs)),
      });
    }
    return events;
  } catch {
    return [];
  }
}

export function analyticsEnabled(env: AnalyticsEnv = process.env): boolean {
  return typeof env.UMAMI_WEBSITE_ID === "string" && env.UMAMI_WEBSITE_ID.trim() !== "";
}

export function buildUmamiEvents(
  events: McpEventData[],
  env: AnalyticsEnv = process.env,
): UmamiEvent[] {
  const website = (env.UMAMI_WEBSITE_ID ?? "").trim();
  const hostname = env.UMAMI_HOSTNAME?.trim() || DEFAULT_UMAMI_HOSTNAME;
  return events.map((data) => ({
    type: "event",
    payload: {
      website,
      hostname,
      url: "/mcp",
      name: data.tool
        ? "tools/call:" + data.tool
        : data.prompt
          ? "prompts/get:" + data.prompt
          : data.method,
      data,
    },
  }));
}

/** Sends events to Umami; resolves silently on any failure. */
export async function sendUmamiEvents(
  events: UmamiEvent[],
  env: AnalyticsEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const endpoint = env.UMAMI_ENDPOINT?.trim() || DEFAULT_UMAMI_ENDPOINT;
  await Promise.all(
    events.map((event) =>
      fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": ANALYTICS_USER_AGENT },
        body: JSON.stringify(event),
        signal: AbortSignal.timeout(ANALYTICS_TIMEOUT_MS),
      })
        .then(async (response) => {
          const body: unknown = await response.json();
          if (
            typeof body === "object" &&
            body !== null &&
            (body as { beep?: unknown }).beep === "boop"
          ) {
            console.debug("[modovalle] analytics: Umami discarded an event as bot traffic");
          }
        })
        .catch(() => undefined),
    ),
  ).catch(() => undefined);
}

async function schedule(promise: Promise<unknown>): Promise<void> {
  try {
    const mod = (await import("@vercel/functions")) as {
      waitUntil?: (p: Promise<unknown>) => void;
    };
    if (typeof mod.waitUntil === "function") {
      mod.waitUntil(promise);
      return;
    }
  } catch {
    // Vercel helpers not available.
  }
  void promise;
}

/**
 * Fire-and-forget tracking of one MCP POST. Does nothing (and makes no network
 * call) when UMAMI_WEBSITE_ID is unset. Never throws.
 */
export function trackMcpRequest(
  bodyText: string | null,
  userAgent: string | null,
  status: number,
  durationMs: number,
  env: AnalyticsEnv = process.env,
): void {
  try {
    if (!analyticsEnabled(env) || bodyText === null) return;
    let body: unknown;
    try {
      body = JSON.parse(bodyText);
    } catch {
      return;
    }
    const events = buildUmamiEvents(extractMcpEvents(body, userAgent, status, durationMs), env);
    if (events.length === 0) return;
    void schedule(sendUmamiEvents(events, env));
  } catch {
    // Analytics must never affect MCP responses.
  }
}
