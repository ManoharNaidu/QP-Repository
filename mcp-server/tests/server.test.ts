import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { loadConfig, type Config } from "../src/config.js";
import { createApp } from "../src/http.js";
import { startFakeApi, type FakeApi } from "./helpers.js";

let fake: FakeApi;
let dir: string;
let pdfPath: string;
let config: Config;
let httpServer: ReturnType<ReturnType<typeof createApp>["listen"]>;
let mcpUrl: URL;

const fields = { module: "Bachelor", branch: "CSE", academicYear: "2nd Year", year: "2024", semester: "End", cycle: "Jan-Jun", courseCode: "cs20001" };

const connect = async (headers: Record<string, string> = {}) => {
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(mcpUrl, { requestInit: { headers } }));
  return client;
};
const call = async (name: string, args: Record<string, unknown>) => {
  const client = await connect();
  try { return (await client.callTool({ name, arguments: args })) as any; } finally { await client.close(); }
};

beforeAll(async () => {
  fake = await startFakeApi();
  dir = await mkdtemp(join(tmpdir(), "qp-"));
  pdfPath = join(dir, "paper.pdf");
  await writeFile(pdfPath, "%PDF-1.4\n%fake\n");
  config = loadConfig({ QP_API_BASE_URL: fake.url, QP_UPLOAD_DIR: dir, MCP_PORT: "3000" } as any);
  httpServer = createApp(config).listen(0, "127.0.0.1");
  await new Promise((r) => httpServer.once("listening", r));
  mcpUrl = new URL(`http://127.0.0.1:${(httpServer.address() as AddressInfo).port}/mcp`);
});
afterAll(async () => { httpServer.close(); await fake.close(); });
beforeEach(() => { fake.papers.length = 0; fake.requests.length = 0; fake.forceStatus = undefined; });

describe("tool surface", () => {
  it("exposes only search and upload (no update/delete)", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name).sort()).toEqual(["search_question_papers", "upload_question_paper"]);
    const search = tools.find((t) => t.name === "search_question_papers")!;
    expect(search.annotations?.readOnlyHint).toBe(true);
    const upload = tools.find((t) => t.name === "upload_question_paper")!;
    expect(upload.annotations?.destructiveHint).toBe(false);
    expect((upload.inputSchema as any).required.sort()).toEqual(["academicYear", "branch", "courseCode", "cycle", "file_path", "module", "semester", "year"]);
  });
});

describe("search_question_papers", () => {
  it("passes filters and returns slim results", async () => {
    fake.papers.push({ ...fields, courseCode: "CS20001", fileUrl: "https://cdn/a.pdf", extractedText: "BIG", _id: "1" });
    const r = await call("search_question_papers", { courseCode: "cs20001", branch: "CSE" });
    expect(r.isError).toBeFalsy();
    expect(fake.requests[0].url).toBe("/api/download?branch=CSE&courseCode=CS20001");
    expect(r.structuredContent.papers).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain("BIG");
  });
  it("reports no matches", async () => {
    const r = await call("search_question_papers", {});
    expect(r.content[0].text).toBe("No question papers matched.");
  });
  it("rejects invalid enum values", async () => {
    const r = await call("search_question_papers", { branch: "XYZ" });
    expect(r.isError).toBe(true);
  });
  it("maps 403 and 429 to clear errors", async () => {
    fake.forceStatus = { status: 403, body: { error: "Bot detected" } };
    expect((await call("search_question_papers", {})).content[0].text).toMatch(/allowlisted/);
    fake.forceStatus = { status: 429, body: { error: "Rate limit exceeded" } };
    expect((await call("search_question_papers", {})).content[0].text).toMatch(/Rate limit/);
  });
});

describe("upload_question_paper", () => {
  it("uploads a new paper after the duplicate check", async () => {
    const r = await call("upload_question_paper", { file_path: pdfPath, ...fields });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent.url).toBe("https://cdn.example/x.pdf");
    expect(fake.requests.map((q) => q.method)).toEqual(["GET", "POST"]);
    expect(fake.requests[1].contentType).toMatch(/multipart\/form-data/);
    expect(fake.requests[1].body).toContain('name="courseCode"\r\n\r\nCS20001');
    expect(fake.requests[1].body).toContain("%PDF-1.4");
  });
  it("refuses to overwrite an existing paper and does not POST", async () => {
    fake.papers.push({ ...fields, courseCode: "CS20001", fileUrl: "https://cdn/old.pdf" });
    const r = await call("upload_question_paper", { file_path: pdfPath, ...fields });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/already exists/);
    expect(fake.requests.some((q) => q.method === "POST")).toBe(false);
  });
  it.each(["module", "branch", "academicYear", "year", "semester", "cycle", "courseCode", "file_path"])("rejects when %s is missing, without calling the API", async (missing) => {
    const args: Record<string, unknown> = { file_path: pdfPath, ...fields };
    delete args[missing];
    const r = await call("upload_question_paper", args);
    expect(r.isError).toBe(true);
    expect(fake.requests).toHaveLength(0);
  });
  it("rejects a bad course code", async () => {
    const r = await call("upload_question_paper", { file_path: pdfPath, ...fields, courseCode: "C123" });
    expect(r.isError).toBe(true);
    expect(fake.requests).toHaveLength(0);
  });
  it("rejects non-PDF content, wrong extension, missing file and paths outside QP_UPLOAD_DIR", async () => {
    const fakePdf = join(dir, "bad.pdf"); await writeFile(fakePdf, "not a pdf");
    const txt = join(dir, "a.txt"); await writeFile(txt, "%PDF-1.4");
    const other = await mkdtemp(join(tmpdir(), "qp-other-")); const outside = join(other, "x.pdf"); await writeFile(outside, "%PDF-1.4");
    const sub = join(dir, "sub"); await mkdir(sub);
    for (const [p, re] of [[fakePdf, /missing %PDF/], [txt, /Only .pdf/], [join(dir, "nope.pdf"), /not found/], [outside, /inside the configured upload directory/], [sub, /not a regular file|Only .pdf/]] as const) {
      const r = await call("upload_question_paper", { file_path: p, ...fields });
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(re);
    }
    expect(fake.requests).toHaveLength(0);
  });
  it("enforces the size cap", async () => {
    const small = createApp({ ...config, maxUploadBytes: 4 }).listen(0, "127.0.0.1");
    await new Promise((r) => small.once("listening", r));
    const client = new Client({ name: "t", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(small.address() as AddressInfo).port}/mcp`)));
    const r: any = await client.callTool({ name: "upload_question_paper", arguments: { file_path: pdfPath, ...fields } });
    await client.close(); small.close();
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/limit is 4 bytes/);
  });
  it("surfaces backend 400 errors", async () => {
    // duplicate check passes (GET), then POST fails
    const orig = fake.forceStatus;
    const r1 = await call("upload_question_paper", { file_path: pdfPath, ...fields });
    expect(r1.isError).toBeFalsy();
    fake.papers.length = 0;
    fake.forceStatus = { status: 400, body: { success: false, error: "Invalid or missing module" } };
    const r2 = await call("upload_question_paper", { file_path: pdfPath, ...fields });
    expect(r2.isError).toBe(true);
    fake.forceStatus = orig;
  });
});

describe("HTTP hardening", () => {
  it("rejects disallowed Origin headers", async () => {
    const res = await fetch(mcpUrl, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
    expect(res.status).toBe(403);
  });
  it("requires the bearer token when MCP_AUTH_TOKEN is set", async () => {
    const secured = createApp({ ...config, authToken: "s3cret" }).listen(0, "127.0.0.1");
    await new Promise((r) => secured.once("listening", r));
    const url = `http://127.0.0.1:${(secured.address() as AddressInfo).port}/mcp`;
    expect((await fetch(url, { method: "POST", body: "{}", headers: { "content-type": "application/json" } })).status).toBe(401);
    expect((await fetch(url, { method: "POST", body: "{}", headers: { "content-type": "application/json", authorization: "Bearer wrong" } })).status).toBe(401);
    const client = new Client({ name: "t", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: "Bearer s3cret" } } }));
    expect((await client.listTools()).tools).toHaveLength(2);
    await client.close(); secured.close();
  });
  it("GET /mcp is 405 (stateless)", async () => {
    expect((await fetch(mcpUrl)).status).toBe(405);
  });
});
