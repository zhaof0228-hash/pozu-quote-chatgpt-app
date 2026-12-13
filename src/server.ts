import { createServer } from "node:http";
import { handleMcpRequest } from "./app.js";

const port = Number(process.env.PORT ?? "8787");
createServer((req, res) => { void handleMcpRequest(req, res); }).listen(port, () => {
  console.log("Pozu Quote MCP server listening on http://localhost:" + port + "/mcp");
});
