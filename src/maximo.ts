export type AuthMode = "maxauth" | "basic" | "apikey";

/** Logical record types -> Maximo 7.6 OSLC object structure names (override with MAXIMO_OS_MAP). */
export const DEFAULT_OS: Record<string, string> = {
  wo: "MXWO",
  asset: "MXASSET",
  pm: "MXPM",
  labor: "MXLABOR",
  po: "MXPO",
  pr: "MXPR",
  sr: "MXSR",
  invbal: "MXINVBAL",
};

export interface MaximoConfig {
  baseUrl: string;
  authMode: AuthMode;
  user?: string;
  password?: string;
  apiKey?: string;
  apiPath: "oslc" | "api";
  allowWrites: boolean;
  os: Record<string, string>;
}

export function loadConfig(): MaximoConfig {
  const baseUrl = (process.env.MAXIMO_URL ?? "").replace(/\/+$/, "").replace(/\/maximo$/i, "");
  if (!baseUrl) throw new Error("MAXIMO_URL environment variable is required.");

  const authMode = ((process.env.MAXIMO_AUTH ?? "maxauth").toLowerCase()) as AuthMode;
  if (!["maxauth", "basic", "apikey"].includes(authMode)) {
    throw new Error("MAXIMO_AUTH must be one of: maxauth, basic, apikey.");
  }
  const user = process.env.MAXIMO_USER;
  const password = process.env.MAXIMO_PASSWORD;
  const apiKey = process.env.MAXIMO_API_KEY;
  if (authMode === "apikey" && !apiKey) throw new Error("MAXIMO_API_KEY is required when MAXIMO_AUTH=apikey.");
  if (authMode !== "apikey" && (!user || !password)) {
    throw new Error(`MAXIMO_USER and MAXIMO_PASSWORD are required when MAXIMO_AUTH=${authMode}.`);
  }

  const apiPath = (process.env.MAXIMO_API_PATH ?? "oslc").toLowerCase();
  if (apiPath !== "oslc" && apiPath !== "api") throw new Error("MAXIMO_API_PATH must be 'oslc' or 'api'.");

  let overrides: Record<string, string> = {};
  if (process.env.MAXIMO_OS_MAP) {
    try { overrides = JSON.parse(process.env.MAXIMO_OS_MAP); }
    catch { throw new Error('MAXIMO_OS_MAP must be JSON, e.g. {"wo":"MXAPIWODETAIL"}.'); }
  }

  return {
    baseUrl, authMode, user, password, apiKey,
    apiPath: apiPath as "oslc" | "api",
    allowWrites: process.env.MAXIMO_ALLOW_WRITES === "true",
    os: { ...DEFAULT_OS, ...overrides },
  };
}

export class MaximoClient {
  constructor(private cfg: MaximoConfig) {}

  get allowWrites() {
    return this.cfg.allowWrites;
  }

  /** Resolve a logical key ("wo") or pass through a raw object structure name. */
  private os(key: string): string {
    return this.cfg.os[key] ?? key;
  }

  private authHeaders(): Record<string, string> {
    const { authMode, user, password, apiKey } = this.cfg;
    if (authMode === "apikey") return { apikey: apiKey! };
    const token = Buffer.from(`${user}:${password}`).toString("base64");
    return authMode === "basic" ? { Authorization: `Basic ${token}` } : { MAXAUTH: token };
  }

  private async request(path: string, init: RequestInit = {}): Promise<unknown> {
    const res = await fetch(`${this.cfg.baseUrl}/maximo/${this.cfg.apiPath}/${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...this.authHeaders(),
        ...(init.headers ?? {}),
      },
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Maximo ${res.status} ${res.statusText}: ${text.slice(0, 500)}`);
    }
    if (!text) return { ok: true, status: res.status, location: res.headers.get("location") };
    try { return JSON.parse(text); }
    catch { throw new Error(`Maximo returned a non-JSON response (is the login page being returned? check auth mode): ${text.slice(0, 200)}`); }
  }

  /** Query an object structure. `os` is a logical key (wo, asset, ...) or a raw object structure name. */
  query(os: string, where: string | undefined, select: string, pageSize: number): Promise<unknown> {
    const p = new URLSearchParams({ lean: "1", "oslc.select": select, "oslc.pageSize": String(pageSize) });
    if (where) p.set("oslc.where", where);
    return this.request(`os/${this.os(os)}?${p.toString()}`);
  }

  create(os: string, body: unknown): Promise<unknown> {
    return this.request(`os/${this.os(os)}?lean=1`, { method: "POST", body: JSON.stringify(body) });
  }

  /** Merge-update a record by its resource id (the last path segment of its href). */
  update(os: string, id: string, body: unknown): Promise<unknown> {
    return this.request(`os/${this.os(os)}/${encodeURIComponent(id)}?lean=1`, {
      method: "POST",
      headers: { "x-method-override": "PATCH", patchtype: "MERGE" },
      body: JSON.stringify(body),
    });
  }
}

/** Escape a value for use inside an oslc.where string literal. */
export const q = (v: string) => `"${v.replace(/["\\]/g, "")}"`;
