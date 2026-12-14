import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ApiError, QpApiClient } from "./api.js";
import type { Config } from "./config.js";
import { searchShape, searchSchema, uploadShape, uploadSchema } from "./schemas.js";
import { loadPdf, UploadValidationError } from "./upload.js";

const ok = (text: string, structured?: Record<string, unknown>): CallToolResult => ({
  content: [{ type: "text", text }],
  ...(structured ? { structuredContent: structured } : {}),
});

const fail = (err: unknown): CallToolResult => {
  const message =
    err instanceof ApiError || err instanceof UploadValidationError
      ? err.message
      : `Unexpected error: ${err instanceof Error ? err.message : String(err)}`;
  return { isError: true, content: [{ type: "text", text: message }] };
};

/**
 * Builds an McpServer exposing exactly two tools: search (read) and upload (create).
 * No update or delete tools exist.
 */
export const createMcpServer = (config: Config, api = new QpApiClient(config)): McpServer => {
  const server = new McpServer({ name: "qp-repository", version: "1.0.0" });

  server.registerTool(
    "search_question_papers",
    {
      title: "Search question papers",
      description:
        "List question papers, optionally filtered by module, branch, academicYear, year, semester, cycle and courseCode. " +
        "All filters are optional; results are paginated. Each paper includes a fileUrl (PDF link).",
      inputSchema: searchShape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const input = searchSchema.parse(args);
        const result = await api.searchPapers(input);
        const slim = result.papers.map((p) => ({
          module: p.module, branch: p.branch, academicYear: p.academicYear, year: p.year,
          semester: p.semester, cycle: p.cycle, courseCode: p.courseCode, fileUrl: p.fileUrl,
        }));
        const { page, totalPages, totalItems } = result.pagination;
        const lines = slim.map((p) => `- ${p.courseCode} | ${p.module} ${p.branch} | ${p.academicYear} | ${p.year} ${p.semester} (${p.cycle}) | ${p.fileUrl}`);
        const text = totalItems === 0
          ? "No question papers matched."
          : `Showing page ${page}/${totalPages} (${totalItems} total):\n${lines.join("\n")}`;
        return ok(text, { papers: slim, pagination: result.pagination });
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "upload_question_paper",
    {
      title: "Upload a question paper",
      description:
        "Create a NEW question paper record from a local PDF. ALL fields are required: file_path, module, branch, academicYear, year, semester, cycle, courseCode. " +
        "Ask the user for any missing value; never guess. Refuses if a paper with the same module/branch/academicYear/year/semester/cycle/courseCode already exists (no overwrite).",
      inputSchema: uploadShape,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const { file_path, ...fields } = uploadSchema.parse(args);
        const pdf = await loadPdf(file_path, { uploadDir: config.uploadDir, maxBytes: config.maxUploadBytes });

        // Create-only guard: the backend upserts, so refuse if this exact paper exists.
        const existing = await api.searchPapers({ ...fields, pageSize: 1 });
        if (existing.pagination.totalItems > 0) {
          const e = existing.papers[0];
          return fail(new UploadValidationError(
            `A paper for ${fields.courseCode} (${fields.module}, ${fields.branch}, ${fields.academicYear}, ${fields.year} ${fields.semester}, ${fields.cycle}) already exists: ${e?.fileUrl ?? "no URL"}. Not uploaded (overwriting is not allowed).`,
          ));
        }

        const result = await api.uploadPaper(fields, pdf.blob, pdf.filename);
        return ok(`Uploaded ${fields.courseCode}. File URL: ${result.url}`, { url: result.url, paper: result.paper });
      } catch (err) {
        if (err instanceof Error && err.name === "ZodError") {
          return fail(new UploadValidationError(`Invalid input: ${err.message}`));
        }
        return fail(err);
      }
    },
  );

  return server;
};
