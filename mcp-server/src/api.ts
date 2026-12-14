import type { Config } from "./config.js";
import type { SearchInput } from "./schemas.js";

export class ApiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = "ApiError";
  }
}

export interface Paper {
  _id?: string;
  module: string;
  branch: string;
  academicYear: string;
  year: string;
  semester: string;
  cycle: string;
  courseCode: string;
  fileUrl: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface SearchResult {
  papers: Paper[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
  filters: Record<string, string>;
}

export interface UploadResult {
  url: string;
  paper: Paper;
}

const explain = (status: number, serverMessage: string): string => {
  switch (status) {
    case 400:
      return `Rejected by the API (400): ${serverMessage}`;
    case 403:
      return `Blocked by the API's protection (403: ${serverMessage}). The server's IP/User-Agent may need to be allowlisted in Arcjet.`;
    case 429:
      return "Rate limit exceeded (429). Wait about 10 seconds and retry.";
    default:
      return `API error (${status}): ${serverMessage}`;
  }
};

/**
 * Minimal client for the two endpoints this server is allowed to use:
 * GET /api/download (read) and POST /api/upload (create).
 */
export class QpApiClient {
  constructor(private readonly config: Pick<Config, "apiBaseUrl" | "requestTimeoutMs">) {}

  private async request(path: string, init: RequestInit): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(`${this.config.apiBaseUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(this.config.requestTimeoutMs),
      });
    } catch (err) {
      if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
        throw new ApiError(`API request timed out after ${this.config.requestTimeoutMs} ms (the service may be waking up; retry).`);
      }
      throw new ApiError(`Could not reach the API: ${err instanceof Error ? err.message : String(err)}`);
    }

    const text = await res.text();
    let body: any;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = undefined;
    }
    if (!res.ok) {
      const msg = body?.error ?? body?.message ?? (text.slice(0, 200) || res.statusText);
      throw new ApiError(explain(res.status, String(msg)), res.status);
    }
    if (body === undefined) throw new ApiError("API returned a non-JSON response.", res.status);
    return body;
  }

  /** GET /api/download with optional filters. */
  async searchPapers(input: Partial<SearchInput>): Promise<SearchResult> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(input)) {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    }
    const body: any = await this.request(`/api/download?${qs.toString()}`, { method: "GET", headers: { accept: "application/json" } });
    return { papers: body.papers ?? [], pagination: body.pagination, filters: body.filters };
  }

  /** POST /api/upload (multipart). Caller must have verified no duplicate exists. */
  async uploadPaper(fields: Record<string, string>, file: Blob, filename: string): Promise<UploadResult> {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append("file", file, filename);
    const body: any = await this.request("/api/upload", { method: "POST", body: form, headers: { accept: "application/json" } });
    return { url: body.url, paper: body.paper };
  }
}
