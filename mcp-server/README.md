# QP Repository MCP Server

Read/create-only [MCP](https://modelcontextprotocol.io) server for the
[Question Paper Repository](https://question-paper-repository.onrender.com/) API.
Transport: Streamable HTTP (stateless) at `/mcp`.

## Tools

| Tool | Backend call | Purpose |
|---|---|---|
| `search_question_papers` | `GET /api/download` | List papers, filtered and paginated. Read-only. |
| `upload_question_paper` | `GET /api/download`, then `POST /api/upload` | Create a new paper from a local PDF. |

There are no update or delete tools.

### `search_question_papers` (all optional)
`module` (`Base|Bachelor|Master`), `branch` (`AE|CE|CSE|ECE|EE|ME`), `academicYear` (`1st Year`..`4th Year`),
`year` (4 digits), `semester` (`Mid|End`), `cycle` (`Jan-Jun|Jul-Dec`), `courseCode` (`AB12345`),
`page` (default 1), `pageSize` (default 10, max 50).

### `upload_question_paper` (all required)
`file_path`, `module`, `branch`, `academicYear`, `year`, `semester`, `cycle`, `courseCode`.
Nothing is sent unless every field is valid and the file passes checks: exists, `.pdf`, starts with `%PDF-`,
within the size limit, and inside `QP_UPLOAD_DIR` if set.

**No overwrite.** The backend's `/api/upload` upserts (replaces an existing paper with the same fields).
To stay create-only, the tool first searches for the exact combination and refuses if one exists.
A small race window remains between check and upload; a backend `409` on duplicates would close it.

## Setup

```bash
cd mcp-server
npm install
cp .env.example .env   # optional; or export variables directly
npm run build
npm start              # http://127.0.0.1:3000/mcp
```

Node 20+. For development: `npm run dev`.

### Environment variables

| Variable | Default | Notes |
|---|---|---|
| `QP_API_BASE_URL` | `https://question-paper-repository.onrender.com` | Backend base URL |
| `QP_REQUEST_TIMEOUT_MS` | `60000` | Allows for cold starts |
| `QP_UPLOAD_DIR` | unset | Restrict `file_path` to this folder (recommended) |
| `QP_MAX_UPLOAD_MB` | `20` | Local cap; the backend sets none |
| `MCP_HOST` | `127.0.0.1` | Keep loopback unless `MCP_AUTH_TOKEN` is set |
| `MCP_PORT` | `3000` | |
| `MCP_AUTH_TOKEN` | unset | If set, clients must send `Authorization: Bearer <token>` |
| `MCP_ALLOWED_ORIGINS` | unset | Requests with an `Origin` header must match; no `Origin` is fine |

The server does not load `.env` itself. Export the variables, or run `node --env-file=.env dist/index.js`.

### Backend protection (Arcjet)
The API blocks non-search-engine bots and rate-limits to a burst of 10 requests (refill 5 per 10 s).
Allowlist this server's IP in Arcjet, or you may see `403 Bot detected`. The server reports 403/429 clearly.

## Test

```bash
npm test          # 22 tests: fake API + real MCP client over HTTP
npm run typecheck
```

Manual check with the MCP Inspector:

```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP, URL: http://127.0.0.1:3000/mcp
```

## Connect a client

Claude Code:
```bash
claude mcp add --transport http qp-repository http://127.0.0.1:3000/mcp
# with a token: add --header "Authorization: Bearer <token>"
```

Any client that supports Streamable HTTP: point it at `http://<host>:<port>/mcp`.

Note: `file_path` is read on the machine running this server, so run it where the PDFs are.
