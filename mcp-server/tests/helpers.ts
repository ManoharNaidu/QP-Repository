import http from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeApi {
  url: string;
  papers: any[];
  requests: { method: string; url: string; contentType?: string; body: string }[];
  forceStatus?: { status: number; body: unknown };
  close: () => Promise<void>;
}

/** Fake of the QP backend: GET /api/download filters papers; POST /api/upload stores a paper. */
export const startFakeApi = async (): Promise<FakeApi> => {
  const state: FakeApi = { url: "", papers: [], requests: [], close: async () => {} };
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("latin1");
      state.requests.push({ method: req.method!, url: req.url!, contentType: req.headers["content-type"], body });
      const send = (status: number, json: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(json)); };
      if (state.forceStatus) return send(state.forceStatus.status, state.forceStatus.body);
      const u = new URL(req.url!, "http://x");
      if (req.method === "GET" && u.pathname === "/api/download") {
        const q = Object.fromEntries(u.searchParams);
        const keys = ["module", "branch", "academicYear", "year", "semester", "cycle", "courseCode"];
        const hits = state.papers.filter((p) => keys.every((k) => !q[k] || p[k] === q[k]));
        return send(200, { success: true, papers: hits, pagination: { page: 1, pageSize: 10, totalItems: hits.length, totalPages: 1 }, filters: q });
      }
      if (req.method === "POST" && u.pathname === "/api/upload") {
        const field = (n: string) => new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`).exec(body)?.[1] ?? "";
        const paper = { module: field("module"), branch: field("branch"), academicYear: field("academicYear"), year: field("year"), semester: field("semester"), cycle: field("cycle"), courseCode: field("courseCode"), fileUrl: "https://cdn.example/x.pdf" };
        state.papers.push(paper);
        return send(201, { success: true, message: "File uploaded successfully", url: paper.fileUrl, paper });
      }
      send(404, { error: "not found" });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  state.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  state.close = () => new Promise((r) => server.close(() => r()));
  return state;
};
