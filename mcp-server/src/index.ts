import { loadConfig } from "./config.js";
import { createApp } from "./http.js";

const config = loadConfig();
const app = createApp(config);

if (!config.authToken && !["127.0.0.1", "localhost", "::1"].includes(config.host)) {
  console.warn("WARNING: listening on a non-loopback host without MCP_AUTH_TOKEN. Anyone who can reach this port can upload PDFs.");
}

app.listen(config.port, config.host, () => {
  console.log(`QP MCP server listening on http://${config.host}:${config.port}/mcp (API: ${config.apiBaseUrl})`);
});
