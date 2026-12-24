#!/usr/bin/env node
import { createServer as createHttpServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { MaximoClient, loadConfig, q } from "./maximo.js";

const client = new MaximoClient(loadConfig());

const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] });
const fail = (e: unknown) => ({
  isError: true,
  content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }],
});
const guard = async (fn: () => Promise<unknown>) => {
  try { return ok(await fn()); } catch (e) { return fail(e); }
};
const requireWrites = () => {
  if (!client.allowWrites) throw new Error("Write tools are disabled. Set MAXIMO_ALLOW_WRITES=true to enable.");
};

function buildServer(): McpServer {
  const server = new McpServer({ name: "maximo-76-oslc-mcp-server", version: "1.0.0" });
  const WO_SELECT = "wonum,description,status,siteid,assetnum,location,wopriority,worktype,reportdate,targstartdate,targcompdate";
  const ASSET_SELECT = "assetnum,description,status,siteid,location,manufacturer,serialnum,installdate";

  server.tool("get_work_order", "Get a work order by number and site.",
    { wonum: z.string(), siteid: z.string() },
    ({ wonum, siteid }) => guard(() => client.query("wo", `wonum=${q(wonum)} and siteid=${q(siteid)}`, "*", 1)));

  server.tool("search_work_orders", "Search work orders by optional status, asset, site, or description text.",
    {
      status: z.string().optional().describe("e.g. WAPPR, APPR, INPRG, COMP, CLOSE"),
      assetnum: z.string().optional(),
      siteid: z.string().optional(),
      text: z.string().optional().describe("Matches description"),
      limit: z.number().int().min(1).max(100).default(20),
    },
    ({ status, assetnum, siteid, text, limit }) => guard(() => {
      const c: string[] = [];
      if (status) c.push(`status=${q(status)}`);
      if (assetnum) c.push(`assetnum=${q(assetnum)}`);
      if (siteid) c.push(`siteid=${q(siteid)}`);
      if (text) c.push(`description like "%${text.replace(/["\\%]/g, "")}%"`);
      return client.query("wo", c.join(" and ") || undefined, WO_SELECT, limit);
    }));

  server.tool("get_asset", "Get an asset by number and site.",
    { assetnum: z.string(), siteid: z.string() },
    ({ assetnum, siteid }) => guard(() => client.query("asset", `assetnum=${q(assetnum)} and siteid=${q(siteid)}`, "*", 1)));

  server.tool("search_assets", "Search assets by optional site, location, status, or description text.",
    {
      siteid: z.string().optional(),
      location: z.string().optional(),
      status: z.string().optional().describe("e.g. OPERATING, NOT READY, DECOMMISSIONED"),
      text: z.string().optional(),
      limit: z.number().int().min(1).max(100).default(20),
    },
    ({ siteid, location, status, text, limit }) => guard(() => {
      const c: string[] = [];
      if (siteid) c.push(`siteid=${q(siteid)}`);
      if (location) c.push(`location=${q(location)}`);
      if (status) c.push(`status=${q(status)}`);
      if (text) c.push(`description like "%${text.replace(/["\\%]/g, "")}%"`);
      return client.query("asset", c.join(" and ") || undefined, ASSET_SELECT, limit);
    }));

  server.tool("get_inventory_balance", "Get inventory balances for an item, optionally by storeroom/site.",
    { itemnum: z.string(), siteid: z.string().optional(), location: z.string().optional().describe("Storeroom") },
    ({ itemnum, siteid, location }) => guard(() => {
      const c = [`itemnum=${q(itemnum)}`];
      if (siteid) c.push(`siteid=${q(siteid)}`);
      if (location) c.push(`location=${q(location)}`);
      return client.query("invbal", c.join(" and "), "itemnum,location,siteid,binnum,curbal,physcnt", 50);
    }));

  server.tool("create_service_request", "Create a service request (requires MAXIMO_ALLOW_WRITES=true).",
    {
      description: z.string(),
      siteid: z.string(),
      assetnum: z.string().optional(),
      location: z.string().optional(),
      reportedby: z.string().optional(),
    },
    (args) => guard(async () => { requireWrites(); return client.create("sr", args); }));

  server.tool("update_work_order_status", "Change a work order's status (requires MAXIMO_ALLOW_WRITES=true).",
    { wonum: z.string(), siteid: z.string(), status: z.string().describe("e.g. APPR, INPRG, COMP, CLOSE"), memo: z.string().optional() },
    ({ wonum, siteid, status, memo }) => guard(async () => {
      requireWrites();
      const found = (await client.query("wo", `wonum=${q(wonum)} and siteid=${q(siteid)}`, "href", 1)) as {
        member?: { href?: string }[];
      };
      const href = found.member?.[0]?.href;
      if (!href) throw new Error(`Work order ${wonum} not found in site ${siteid}.`);
      return client.update("wo", href.split("/").pop()!, { status, ...(memo ? { memo } : {}) });
    }));

  const PM_SELECT = "pmnum,description,status,siteid,assetnum,location,frequency,frequnit,nextdate,lastcompdate,jpnum";
  const LABOR_SELECT = "laborcode,displayname,status,orgid,worksite,supervisor,crewid";
  const PO_SELECT = "ponum,description,status,siteid,vendor,orderdate,requireddate,totalcost,currencycode,purchaseagent";
  const PR_SELECT = "prnum,description,status,siteid,vendor,issuedate,requireddate,totalcost,requestedby";
  const like = (s: string) => `like "%${s.replace(/["\\%]/g, "")}%"`;

  server.tool("search_pms", "Search preventive maintenance (PM) records by site, asset, status, or description.",
    {
      siteid: z.string().optional(),
      assetnum: z.string().optional(),
      status: z.string().optional().describe("e.g. ACTIVE, DRAFT, INACTIVE"),
      text: z.string().optional(),
      limit: z.number().int().min(1).max(100).default(20),
    },
    ({ siteid, assetnum, status, text, limit }) => guard(() => {
      const c: string[] = [];
      if (siteid) c.push(`siteid=${q(siteid)}`);
      if (assetnum) c.push(`assetnum=${q(assetnum)}`);
      if (status) c.push(`status=${q(status)}`);
      if (text) c.push(`description ${like(text)}`);
      return client.query("pm", c.join(" and ") || undefined, PM_SELECT, limit);
    }));

  server.tool("get_pm", "Get a preventive maintenance record by PM number and site.",
    { pmnum: z.string(), siteid: z.string() },
    ({ pmnum, siteid }) => guard(() => client.query("pm", `pmnum=${q(pmnum)} and siteid=${q(siteid)}`, "*", 1)));

  server.tool("search_labor", "Search labor records by name, craft/organization, or status.",
    {
      orgid: z.string().optional(),
      status: z.string().optional().describe("e.g. ACTIVE, INACTIVE"),
      text: z.string().optional().describe("Matches display name"),
      limit: z.number().int().min(1).max(100).default(20),
    },
    ({ orgid, status, text, limit }) => guard(() => {
      const c: string[] = [];
      if (orgid) c.push(`orgid=${q(orgid)}`);
      if (status) c.push(`status=${q(status)}`);
      if (text) c.push(`displayname ${like(text)}`);
      return client.query("labor", c.join(" and ") || undefined, LABOR_SELECT, limit);
    }));

  server.tool("get_labor", "Get a labor record by labor code.",
    { laborcode: z.string(), orgid: z.string().optional() },
    ({ laborcode, orgid }) => guard(() =>
      client.query("labor", `laborcode=${q(laborcode)}` + (orgid ? ` and orgid=${q(orgid)}` : ""), "*", 1)));

  server.tool("search_purchase_orders", "Search purchase orders by site, vendor, status, or description.",
    {
      siteid: z.string().optional(),
      vendor: z.string().optional(),
      status: z.string().optional().describe("e.g. WAPPR, APPR, CLOSE"),
      text: z.string().optional(),
      limit: z.number().int().min(1).max(100).default(20),
    },
    ({ siteid, vendor, status, text, limit }) => guard(() => {
      const c: string[] = [];
      if (siteid) c.push(`siteid=${q(siteid)}`);
      if (vendor) c.push(`vendor=${q(vendor)}`);
      if (status) c.push(`status=${q(status)}`);
      if (text) c.push(`description ${like(text)}`);
      return client.query("po", c.join(" and ") || undefined, PO_SELECT, limit);
    }));

  server.tool("get_purchase_order", "Get a purchase order (with lines) by PO number and site.",
    { ponum: z.string(), siteid: z.string() },
    ({ ponum, siteid }) => guard(() => client.query("po", `ponum=${q(ponum)} and siteid=${q(siteid)}`, "*", 1)));

  server.tool("search_purchase_requisitions", "Search purchase requisitions by site, vendor, status, or description.",
    {
      siteid: z.string().optional(),
      vendor: z.string().optional(),
      status: z.string().optional(),
      text: z.string().optional(),
      limit: z.number().int().min(1).max(100).default(20),
    },
    ({ siteid, vendor, status, text, limit }) => guard(() => {
      const c: string[] = [];
      if (siteid) c.push(`siteid=${q(siteid)}`);
      if (vendor) c.push(`vendor=${q(vendor)}`);
      if (status) c.push(`status=${q(status)}`);
      if (text) c.push(`description ${like(text)}`);
      return client.query("pr", c.join(" and ") || undefined, PR_SELECT, limit);
    }));

  server.tool("query_object_structure", "Read-only query of any Maximo 7.6 object structure (e.g. MXWO, or a custom one). Use for fields or records the other tools don't cover.",
    {
      objectStructure: z.string().regex(/^[A-Za-z0-9_]+$/).describe("Object structure name, e.g. MXWO"),
      where: z.string().optional().describe('OSLC where clause, e.g. status="APPR" and siteid="BEDFORD"'),
      select: z.string().default("*").describe("Comma-separated attributes, or *"),
      limit: z.number().int().min(1).max(100).default(20),
    },
    ({ objectStructure, where, select, limit }) => guard(() => client.query(objectStructure, where, select, limit)));

  return server;
}

const transport = (process.env.MCP_TRANSPORT ?? "stdio").toLowerCase();

if (transport === "http") {
  // Stateless Streamable HTTP: a fresh server + transport per request.
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? "127.0.0.1";
  const token = process.env.MCP_AUTH_TOKEN; // optional bearer token protecting this endpoint

  const http = createHttpServer(async (req, res) => {
    if (req.url !== "/mcp") {
      res.writeHead(404).end("Not found");
      return;
    }
    if (token && req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401).end("Unauthorized");
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" }).end("Method not allowed");
      return;
    }
    try {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const server = buildServer();
      const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on("close", () => { void t.close(); void server.close(); });
      await server.connect(t);
      await t.handleRequest(req, res, body);
    } catch (e) {
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: e instanceof Error ? e.message : "Internal error" }, id: null }));
    }
  });
  http.listen(port, host, () => console.error(`Maximo MCP (HTTP) listening on http://${host}:${port}/mcp`));
} else {
  await buildServer().connect(new StdioServerTransport());
}
