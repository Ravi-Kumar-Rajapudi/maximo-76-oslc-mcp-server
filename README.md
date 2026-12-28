[![M8ven Score](https://m8ven.ai/badge/mcp/ravi-kumar-rajapudi-maximo-76-oslc-mcp-server-w3jf98?v=29bcff59f670320982d3993947d2de92)](https://m8ven.ai/mcp/ravi-kumar-rajapudi-maximo-76-oslc-mcp-server-w3jf98?s=readme)

<p align="center">
  <img src="docs/banner.svg" alt="Maximo 7.6 (OSLC) MCP Server" width="100%">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/maximo-76-oslc-mcp-server"><img alt="npm" src="https://img.shields.io/npm/v/maximo-76-oslc-mcp-server?color=1b6ca8"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green"></a>
  <img alt="MCP" src="https://img.shields.io/badge/MCP-server-0f2b46">
  <img alt="Maximo" src="https://img.shields.io/badge/Maximo-7.6.x-1b6ca8">
  <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D18-339933">
  <img alt="Status" src="https://img.shields.io/badge/status-experimental-orange">
</p>

# Maximo 7.6 (OSLC) MCP Server

An [MCP (Model Context Protocol)](https://modelcontextprotocol.io) server for **IBM Maximo 7.6.x**, built on the classic **OSLC REST API** (`/maximo/oslc/os/...`). It lets AI assistants such as Claude and GitHub Copilot answer questions about your Maximo data in plain language: open work orders on an asset, active PMs, labor, inventory balances, purchase orders and more.

Many organizations still run Maximo 7.6 on-premises, with username/password or LTPA-style authentication and no MAS. This server is built for that world. It supports native (`MAXAUTH`), HTTP Basic and API-key authentication, and every object structure name can be overridden for customized systems.

Read-only by default. Write actions only work when you explicitly enable them.

MCP registry name: `io.github.Ravi-Kumar-Rajapudi/maximo-76-oslc-mcp-server`

> **Status: experimental.** Built against the documented Maximo 7.6 OSLC API but not yet validated against every 7.6.x fix pack or custom configuration. Attribute and object structure names can vary. Please [open an issue](https://github.com/Ravi-Kumar-Rajapudi/maximo-76-oslc-mcp-server/issues) if something fails. Test write tools only in a non-production environment.
>
> Running **Maximo Application Suite (MAS)** instead? Use [maximo-mas-mcp-server](https://github.com/Ravi-Kumar-Rajapudi/maximo-mas-mcp-server).

---

## Table of contents

- [How it works](#how-it-works)
- [Maximo 7.6 vs MAS](#maximo-76-vs-mas)
- [Tools](#tools)
- [Quick start](#quick-start)
- [Authentication](#authentication)
- [Configuration](#configuration)
- [Client setup](#client-setup)
- [Customizing object structures](#customizing-object-structures)
- [Streamable HTTP mode](#streamable-http-mode)
- [Example prompts](#example-prompts)
- [Request flow](#request-flow)
- [Write protection](#write-protection)
- [Query syntax and filters](#query-syntax-and-filters)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Roadmap](#roadmap)
- [License](#license)

---

## How it works

<p align="center">
  <img src="docs/architecture.svg" alt="Architecture: AI client to Maximo 7.6 MCP server to Maximo OSLC API" width="100%">
</p>

```mermaid
flowchart LR
    U["User"] --> C["AI client<br/>(MCP client)"]
    C <-->|"MCP over stdio<br/>or Streamable HTTP"| S["Maximo 7.6 MCP Server"]
    S -->|"HTTPS + MAXAUTH / Basic / apikey"| M["Maximo 7.6<br/>/maximo/oslc/os/..."]
    M --> D[("Maximo database")]
```

The AI client discovers the server's tools over MCP. When you ask a question, the model chooses a tool and arguments. The server validates them, builds an OSLC query, calls Maximo with your credentials, and returns the JSON result.

## Maximo 7.6 vs MAS

| | **This server (Maximo 7.6)** | MAS server |
|---|---|---|
| REST path | `/maximo/oslc/os/<OS>` (optionally `/maximo/api/os/<OS>`) | `/maximo/api/os/<OS>` |
| Default object structures | `MXWO`, `MXASSET`, `MXPM`, `MXLABOR`, `MXPO`, `MXPR`, `MXSR`, `MXINVBAL` | `mxapiwo`, `mxapiasset`, ... |
| Typical auth | `MAXAUTH` header or Basic, API key on 7.6.1+ | API key |
| Hosting | Usually on-premises, often behind a VPN | OpenShift / SaaS |
| Package | `maximo-76-oslc-mcp-server` | `maximo-mas-mcp-server` |

## Tools

15 tools: 13 read, 2 write.

| Tool | Type | Default object structure | Description |
|---|---|---|---|
| `get_work_order` | read | `MXWO` | One work order by `wonum` + `siteid` |
| `search_work_orders` | read | `MXWO` | Filter by status, asset, site, description |
| `get_asset` | read | `MXASSET` | One asset by `assetnum` + `siteid` |
| `search_assets` | read | `MXASSET` | Filter by site, location, status, description |
| `search_pms` | read | `MXPM` | PMs by site, asset, status, description |
| `get_pm` | read | `MXPM` | One PM by `pmnum` + `siteid` |
| `search_labor` | read | `MXLABOR` | Labor by organization, status, name |
| `get_labor` | read | `MXLABOR` | One labor record by `laborcode` |
| `get_inventory_balance` | read | `MXINVBAL` | Item balances by storeroom / site |
| `search_purchase_orders` | read | `MXPO` | POs by site, vendor, status, description |
| `get_purchase_order` | read | `MXPO` | One PO (with lines) by `ponum` + `siteid` |
| `search_purchase_requisitions` | read | `MXPR` | PRs by site, vendor, status, description |
| `query_object_structure` | read | any | Generic read-only query of any object structure, including custom ones |
| `create_service_request` | **write** | `MXSR` | Create a service request |
| `update_work_order_status` | **write** | `MXWO` | Change a work order's status |

All search tools accept an optional `limit` (1 to 100, default 20).

```mermaid
mindmap
  root((Maximo 7.6 MCP))
    Work management
      get_work_order
      search_work_orders
      update_work_order_status
      create_service_request
    Assets
      get_asset
      search_assets
    Maintenance planning
      search_pms
      get_pm
    People
      search_labor
      get_labor
    Materials
      get_inventory_balance
      search_purchase_orders
      get_purchase_order
      search_purchase_requisitions
    Flexible
      query_object_structure
```

## Quick start

1. Create (or choose) a Maximo user with **read-only** access to the object structures above. For API key mode, create the key for that user (7.6.1 and later).
2. Add the server to your MCP client (see [Client setup](#client-setup)).
3. Ask: *"Show the 5 most recent approved work orders at site BEDFORD."*

You need Node.js 18 or newer on the machine that runs the MCP client, and network access from that machine to your Maximo host.

```mermaid
flowchart TD
    A["Create read-only Maximo user"] --> B{"Maximo version / auth"}
    B -- "7.6.1+ with API keys" --> K["MAXIMO_AUTH=apikey"]
    B -- "Native Maximo auth" --> N["MAXIMO_AUTH=maxauth (default)"]
    B -- "App server / LDAP Basic" --> BA["MAXIMO_AUTH=basic"]
    K --> C["Set MAXIMO_URL + credentials in client config"]
    N --> C
    BA --> C
    C --> D{"Need to create or update records?"}
    D -- "No" --> E["Leave writes off (default)"]
    D -- "Yes" --> F["MAXIMO_ALLOW_WRITES=true<br/>(non-production first)"]
    E --> G["Ask questions in plain language"]
    F --> G
```

## Authentication

Choose the mode that matches how your Maximo is configured.

| `MAXIMO_AUTH` | Header sent | Use when |
|---|---|---|
| `maxauth` (default) | `MAXAUTH: base64(user:password)` | Maximo uses native authentication (`mxe.useAppServerSecurity=0`) |
| `basic` | `Authorization: Basic base64(user:password)` | Application-server security, LDAP or other Basic-based login (`mxe.useAppServerSecurity=1`) |
| `apikey` | `apikey: <key>` | Maximo 7.6.1 or later with API keys enabled |

```mermaid
flowchart LR
    R["Outgoing request"] --> M{"MAXIMO_AUTH"}
    M -- "maxauth" --> H1["MAXAUTH header"]
    M -- "basic" --> H2["Authorization: Basic"]
    M -- "apikey" --> H3["apikey header"]
    H1 --> X["Maximo"]
    H2 --> X
    H3 --> X
```

If your site uses **form-based or SSO (SAML / LTPA cookie)** login only, this server can't sign in interactively. Ask your Maximo admin for an integration user that allows `maxauth`, Basic, or an API key.

If Maximo returns an HTML login page instead of JSON, the server reports "non-JSON response" and the auth mode is the first thing to check.

## Configuration

| Variable | Required | Default | Description |
|---|---|---|---|
| `MAXIMO_URL` | yes | | Base URL with host and optional port, e.g. `https://maximo.example.com`. A trailing `/maximo` is removed automatically. |
| `MAXIMO_AUTH` | no | `maxauth` | `maxauth`, `basic` or `apikey` |
| `MAXIMO_USER` | for maxauth/basic | | Maximo user name |
| `MAXIMO_PASSWORD` | for maxauth/basic | | Maximo password |
| `MAXIMO_API_KEY` | for apikey | | API key |
| `MAXIMO_API_PATH` | no | `oslc` | `oslc` (`/maximo/oslc/...`) or `api` (`/maximo/api/...`, 7.6.1+) |
| `MAXIMO_OS_MAP` | no | | JSON object mapping logical names to object structures, see below |
| `MAXIMO_ALLOW_WRITES` | no | `false` | `true` enables the two write tools |
| `MCP_TRANSPORT` | no | `stdio` | `stdio` or `http` |
| `PORT` / `HOST` | no | `3000` / `127.0.0.1` | HTTP mode bind |
| `MCP_AUTH_TOKEN` | no | | If set, HTTP mode requires `Authorization: Bearer <token>` |

## Client setup

### Claude Desktop

Edit `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "maximo76": {
      "command": "npx",
      "args": ["-y", "maximo-76-oslc-mcp-server"],
      "env": {
        "MAXIMO_URL": "https://maximo.example.com",
        "MAXIMO_AUTH": "maxauth",
        "MAXIMO_USER": "mcpreader",
        "MAXIMO_PASSWORD": "your-password"
      }
    }
  }
}
```

### VS Code (GitHub Copilot)

Add to `.vscode/mcp.json`:

```json
{
  "inputs": [
    { "id": "maximo-pass", "type": "promptString", "description": "Maximo password", "password": true }
  ],
  "servers": {
    "maximo76": {
      "command": "npx",
      "args": ["-y", "maximo-76-oslc-mcp-server"],
      "env": {
        "MAXIMO_URL": "https://maximo.example.com",
        "MAXIMO_AUTH": "maxauth",
        "MAXIMO_USER": "mcpreader",
        "MAXIMO_PASSWORD": "${input:maximo-pass}"
      }
    }
  }
}
```

### Claude Code

```bash
claude mcp add maximo76 \
  --env MAXIMO_URL=https://maximo.example.com \
  --env MAXIMO_USER=mcpreader \
  --env MAXIMO_PASSWORD=your-password \
  -- npx -y maximo-76-oslc-mcp-server
```

### Any other MCP client

Run `npx -y maximo-76-oslc-mcp-server` as a stdio server with the environment variables above, or use [HTTP mode](#streamable-http-mode).

## Customizing object structures

Customized systems often use their own object structures. Map any logical name to yours with `MAXIMO_OS_MAP`:

```json
{ "wo": "MXAPIWODETAIL", "asset": "ZZASSET" }
```

Logical names: `wo`, `asset`, `pm`, `labor`, `po`, `pr`, `sr`, `invbal`.

```mermaid
flowchart LR
    T["Tool call<br/>search_work_orders"] --> L["Logical name: wo"]
    L --> O{"In MAXIMO_OS_MAP?"}
    O -- "Yes" --> C["Custom structure<br/>e.g. MXAPIWODETAIL"]
    O -- "No" --> D["Default: MXWO"]
    C --> U["/maximo/oslc/os/NAME"]
    D --> U
```

The `query_object_structure` tool reads any other object structure directly, so you never have to edit code for one-off needs.

## Streamable HTTP mode

Host the server centrally instead of running it on every machine.

```bash
MCP_TRANSPORT=http PORT=3000 MCP_AUTH_TOKEN=change-me \
MAXIMO_URL=https://maximo.example.com MAXIMO_USER=mcpreader MAXIMO_PASSWORD=... \
npx -y maximo-76-oslc-mcp-server
```

- Endpoint: `POST http://127.0.0.1:3000/mcp` (stateless: a fresh server per request)
- Always set `MCP_AUTH_TOKEN`, and put it behind TLS if it is reachable beyond localhost.
- A host inside your network can reach an on-premises Maximo that your laptop cannot.

```bash
curl -s http://127.0.0.1:3000/mcp \
  -H "Authorization: Bearer change-me" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

```mermaid
flowchart LR
    subgraph Corporate network
      H["Maximo 7.6 MCP Server<br/>MCP_TRANSPORT=http"]
      M["Maximo 7.6"]
      H -->|"MAXAUTH / Basic / apikey"| M
    end
    A1["Client A"] -->|"Bearer token"| P["TLS proxy / VPN"]
    A2["Client B"] -->|"Bearer token"| P
    P --> H
```

## Example prompts

| Ask | Tool(s) used |
|---|---|
| "List open work orders for asset PUMP-1001 at site BEDFORD." | `search_work_orders` |
| "What's the status of work order 1234?" | `get_work_order` |
| "Which assets in location BLDG-A are not operating?" | `search_assets` |
| "Which PMs are active for asset CHILLER-07?" | `search_pms` |
| "Show active labor in organization EAGLENA." | `search_labor` |
| "How many of item 0-0100 are in storeroom CENTRAL?" | `get_inventory_balance` |
| "Show approved purchase orders from vendor ACME." | `search_purchase_orders` |
| "Show the first 10 rows of our custom object structure ZZINSPECT." | `query_object_structure` |
| "Create a service request for a leaking pipe in BLDG-A." | `create_service_request` (writes enabled) |
| "Move work order 1234 to INPRG." | `update_work_order_status` (writes enabled) |

## Request flow

```mermaid
sequenceDiagram
    actor User
    participant Client as AI client
    participant Server as Maximo 7.6 MCP Server
    participant Maximo as Maximo 7.6 OSLC API

    User->>Client: "Open work orders on PUMP-1001?"
    Client->>Server: tools/call search_work_orders {assetnum, status}
    Server->>Server: Validate arguments (zod)
    Server->>Server: Resolve object structure (MXWO) + build oslc.where
    Server->>Maximo: GET /maximo/oslc/os/MXWO?lean=1&oslc.where=... (auth header)
    Maximo-->>Server: JSON members
    Server-->>Client: Tool result (JSON text)
    Client-->>User: Natural-language answer
```

## Write protection

Write tools are checked on every call, not only at startup.

```mermaid
flowchart TD
    R["Tool call received"] --> T{"Write tool?"}
    T -- "No (read)" --> Q["Build query and call Maximo"]
    T -- "Yes" --> W{"MAXIMO_ALLOW_WRITES = true?"}
    W -- "No" --> X["Return error:<br/>writes disabled"]
    W -- "Yes" --> Y["Call Maximo (POST / PATCH merge)"]
    Q --> Z["Return JSON result"]
    Y --> Z
```

`update_work_order_status` first looks up the work order by `wonum` and `siteid`, takes the record ID from the returned `href`, then sends a merge update (`x-method-override: PATCH`, `patchtype: MERGE`). Status changes go through Maximo's normal business rules, so invalid transitions are rejected by Maximo with an error message. Writes run as the configured Maximo user, so its security permissions still apply.

## Query syntax and filters

Search tools build OSLC `where` clauses from the arguments and join them with `and`:

| Arguments | Generated clause |
|---|---|
| `status=APPR`, `siteid=BEDFORD` | `status="APPR" and siteid="BEDFORD"` |
| `text=pump` | `description like "%pump%"` |
| (none) | no `where` clause: first `limit` records |

For `query_object_structure`, pass your own clause, for example `status="APPR" and siteid="BEDFORD"`, and a comma-separated `select` list (or `*`).

Notes:
- In the generic tool, `where` is sent to Maximo as written. It is read-only, and Maximo enforces the user's permissions.
- In the other tools, quotes, backslashes and `%` are stripped from values.
- Valid status values come from your Maximo synonym domains. Common work order statuses: `WAPPR`, `APPR`, `INPRG`, `COMP`, `CLOSE`.
- Results use `lean=1`, so property names have no namespace prefix.

## Security

- **Least privilege.** Use a dedicated Maximo user with read-only access. Do not use `maxadmin`.
- **Secrets.** Keep passwords and keys in environment variables or your client's secret store. Never commit them.
- **Writes off by default.** Enable `MAXIMO_ALLOW_WRITES` only where needed, and test in non-production first.
- **Credentials in transit.** `MAXAUTH` and Basic are only base64-encoded, so use HTTPS only. Never point `MAXIMO_URL` at plain `http://` over an untrusted network.
- **HTTP mode.** Set `MCP_AUTH_TOKEN`, use TLS, bind to `127.0.0.1` unless behind a gateway.
- **Data exposure.** Tool results go to the AI model your client uses. Confirm that is allowed under your data policies.
- **TLS.** For a private CA set `NODE_EXTRA_CA_CERTS=/path/to/ca.pem`. Do not disable certificate checks.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `MAXIMO_URL ... required` or user/password errors at startup | Missing environment variables | Set them for your `MAXIMO_AUTH` mode |
| "non-JSON response" | Maximo returned an HTML login page | Switch `MAXIMO_AUTH`, or check `mxe.useAppServerSecurity` |
| `401` / `403` | Wrong credentials, locked user, or missing permission | Verify the login in the Maximo UI; check security group access to the object structure |
| `404` on `/maximo/oslc/os/MXWO` | Object structure missing or not published, or wrong base URL | Check Integration, Object Structures; try `MAXIMO_API_PATH=api`; check `MAXIMO_URL` |
| Error naming an attribute (`BMXAA...`) | A selected field doesn't exist on your version | Edit the `*_SELECT` constants in `src/index.ts`, or use `query_object_structure` with your own `select` |
| Empty result | No matching data or wrong `siteid` / `orgid` | Retry without filters |
| `fetch failed` / certificate error | Private or self-signed certificate | `NODE_EXTRA_CA_CERTS` |
| Can't reach host | VPN / firewall | Run the server on a machine that can reach Maximo (see HTTP mode) |
| Write tool says writes disabled | `MAXIMO_ALLOW_WRITES` is not `true` | Set it and restart |

Test the API directly to separate server problems from Maximo problems (example for `maxauth`):

```bash
curl -H "MAXAUTH: $(printf 'user:password' | base64)" \
  "https://maximo.example.com/maximo/oslc/os/mxwo?lean=1&oslc.pageSize=1&oslc.select=wonum,status"
```

## Development

```bash
git clone https://github.com/Ravi-Kumar-Rajapudi/maximo-76-oslc-mcp-server.git
cd maximo-76-oslc-mcp-server
npm install
npm run build
MAXIMO_URL=... MAXIMO_USER=... MAXIMO_PASSWORD=... npx @modelcontextprotocol/inspector node build/index.js
```

```text
src/
  index.ts      Tool definitions, stdio and HTTP transports
  maximo.ts     Maximo OSLC client, auth modes, object structure mapping
docs/           Images used in this README
server.json     MCP Registry metadata
.github/workflows/
  ci.yml        Build check on every push
  publish.yml   Publish to npm and the MCP Registry on version tags
```

```mermaid
flowchart LR
    A["Edit code"] --> B["Bump version in<br/>package.json and server.json"]
    B --> C["git tag vX.Y.Z and push"]
    C --> D["GitHub Actions: build"]
    D --> E["npm publish"]
    E --> F["mcp-publisher publish"]
    F --> G["Listed in MCP Registry"]
```

## Roadmap

- [ ] Tests against a Maximo 7.6 test system
- [ ] Session-cookie / LTPA login support
- [ ] More object structures (locations, contracts, job plans, failure codes)
- [ ] Attachments and work logs
- [ ] Pagination cursors for large result sets

Contributions and issues are welcome.

## License

[MIT](LICENSE) © Ravi Kumar Rajapudi

*This project is not affiliated with or endorsed by IBM. Maximo is a trademark of IBM.*
