export interface Config {
  apiBaseUrl: string;
  requestTimeoutMs: number;
  uploadDir: string | undefined;
  maxUploadBytes: number;
  host: string;
  port: number;
  authToken: string | undefined;
  allowedOrigins: string[];
}

const positiveNumber = (name: string, raw: string | undefined, fallback: number): number => {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`${name} must be a positive number, got "${raw}"`);
  }
  return n;
};

/** Reads and validates configuration from environment variables. */
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => {
  const apiBaseUrl = (env.QP_API_BASE_URL?.trim() || "https://question-paper-repository.onrender.com").replace(/\/+$/, "");
  try {
    new URL(apiBaseUrl);
  } catch {
    throw new Error(`QP_API_BASE_URL is not a valid URL: "${apiBaseUrl}"`);
  }
  return {
    apiBaseUrl,
    requestTimeoutMs: positiveNumber("QP_REQUEST_TIMEOUT_MS", env.QP_REQUEST_TIMEOUT_MS, 60_000),
    uploadDir: env.QP_UPLOAD_DIR?.trim() || undefined,
    maxUploadBytes: positiveNumber("QP_MAX_UPLOAD_MB", env.QP_MAX_UPLOAD_MB, 20) * 1024 * 1024,
    host: env.MCP_HOST?.trim() || "127.0.0.1",
    port: positiveNumber("MCP_PORT", env.MCP_PORT, 3000),
    authToken: env.MCP_AUTH_TOKEN?.trim() || undefined,
    allowedOrigins: (env.MCP_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  };
};
