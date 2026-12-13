import type { IncomingMessage, ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const WIDGET_URI = "ui://widget/quote-v1.html";
function loadWidgetHtml(): string {
  for (const p of [path.join(ROOT_DIR, "public", "widget.html"), path.join(process.cwd(), "public", "widget.html")]) {
    try { return readFileSync(p, "utf8"); } catch { /* try next */ }
  }
  throw new Error("public/widget.html not found");
}
const WIDGET_HTML = loadWidgetHtml();

// 占位价（演示用，非门店正式价格）：正式使用前替换为本店价格。
const PRICES = {
  cabinetPerProjectionM2: { particle: 598, multilayer: 698 },
  boardThicknessCoeff: { 18: 1, 25: 1.15 },
  doorPerM2: 3380,
  hingeEach: 88, // 进口铰链
  handleEach: 120, // 反弹器/拉手
  drawerEach: 980,
  lightPerMeter: 230,
  expandedCoeff: 3.8, // 展开面积 = 投影面积 × 3.8
} as const;

const CABINET_TYPES = ["衣柜", "橱柜", "鞋柜", "电视柜", "书柜", "餐边柜", "阳台柜"] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;
const roundYuan = (n: number) => Math.round(n);

function calculateQuote(input: {
  cabinetType: (typeof CABINET_TYPES)[number];
  widthMm: number;
  heightMm: number;
  depthMm: number;
  quantity: number;
  material: "particle" | "multilayer";
  boardThicknessMm: 18 | 25;
  drawers: number;
  includeDoor: boolean;
  includeLight: boolean;
}) {
  const projectionArea = round2((input.widthMm * input.heightMm) / 1_000_000 * input.quantity);
  const expandedArea = round2(projectionArea * PRICES.expandedCoeff);
  const doorLeaves = input.includeDoor
    ? Math.max(1, Math.ceil(input.widthMm / 500)) * input.quantity
    : 0;
  const hinges = doorLeaves * 6;
  const lightMeters = input.includeLight ? round2(projectionArea) : 0;

  const cabinetUnit = roundYuan(
    PRICES.cabinetPerProjectionM2[input.material] *
      PRICES.boardThicknessCoeff[input.boardThicknessMm]
  );

  const lines = [
    { name: "柜体（投影面积）", quantity: projectionArea, unit: "㎡", unitPrice: cabinetUnit, amount: roundYuan(projectionArea * cabinetUnit) },
    ...(input.includeDoor
      ? [
          { name: "柜门（展开面积）", quantity: projectionArea, unit: "㎡", unitPrice: PRICES.doorPerM2, amount: roundYuan(projectionArea * PRICES.doorPerM2) },
          { name: "铰链（进口）", quantity: hinges, unit: "只", unitPrice: PRICES.hingeEach, amount: hinges * PRICES.hingeEach },
          { name: "反弹器/拉手", quantity: doorLeaves, unit: "只", unitPrice: PRICES.handleEach, amount: doorLeaves * PRICES.handleEach },
        ]
      : []),
    ...(input.drawers > 0
      ? [{ name: "抽屉", quantity: input.drawers, unit: "个", unitPrice: PRICES.drawerEach, amount: input.drawers * PRICES.drawerEach }]
      : []),
    ...(lightMeters > 0
      ? [{ name: "灯光系统", quantity: lightMeters, unit: "米", unitPrice: PRICES.lightPerMeter, amount: roundYuan(lightMeters * PRICES.lightPerMeter) }]
      : []),
  ];

  return {
    store: "朴拙Pozu全屋定制中心",
    cabinetType: input.cabinetType,
    sizeMm: { width: input.widthMm, height: input.heightMm, depth: input.depthMm },
    quantity: input.quantity,
    material: input.material === "particle" ? "颗粒板" : "多层板",
    boardThicknessMm: input.boardThicknessMm,
    projectionArea,
    expandedArea,
    doorLeaves,
    lines,
    total: lines.reduce((sum, l) => sum + l.amount, 0),
    placeholderPrices: true,
    note: "演示占位价，非正式报价；最终以确认下单图纸的结算数量为准。",
  };
}

export function createAppServer(): McpServer {
  const server = new McpServer({ name: "pozu-quote", version: "0.1.0" });

  registerAppResource(server, "quote-widget", WIDGET_URI, {}, async () => ({
    contents: [
      {
        uri: WIDGET_URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: WIDGET_HTML,
        _meta: {
          ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [] } },
          "openai/widgetDescription": "朴拙Pozu全屋定制报价界面：输入柜类、尺寸、材质后显示报价明细（占位价演示）。",
        },
      },
    ],
  }));

  registerAppTool(
    server,
    "calculate_quote",
    {
      title: "全屋定制报价",
      description:
        "Use this when the user wants a whole-house custom cabinet quote （衣柜/橱柜/鞋柜/电视柜/书柜/餐边柜/阳台柜） from dimensions in millimetres. Returns projection/expanded area and an itemised total using placeholder demo prices.",
      inputSchema: {
        cabinetType: z.enum(CABINET_TYPES).default("衣柜"),
        widthMm: z.number().min(100).max(10000).default(1800),
        heightMm: z.number().min(100).max(4000).default(2400),
        depthMm: z.number().min(100).max(1200).default(600),
        quantity: z.number().int().min(1).max(50).default(1),
        material: z.enum(["particle", "multilayer"]).default("multilayer"),
        boardThicknessMm: z.union([z.literal(18), z.literal(25)]).default(18),
        drawers: z.number().int().min(0).max(50).default(2),
        includeDoor: z.boolean().default(true),
        includeLight: z.boolean().default(true),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
      _meta: {
        ui: { resourceUri: WIDGET_URI },
        "openai/toolInvocation/invoking": "正在算价",
        "openai/toolInvocation/invoked": "报价已生成",
      },
    },
    async (input) => {
      const quote = calculateQuote(input);
      return {
        content: [
          {
            type: "text" as const,
            text: `${quote.cabinetType} ${quote.sizeMm.width}×${quote.sizeMm.height}×${quote.sizeMm.depth}mm，投影面积${quote.projectionArea}㎡，展开面积约${quote.expandedArea}㎡，合计¥${quote.total.toLocaleString("zh-CN")}（占位价演示，非正式报价）。`,
          },
        ],
        structuredContent: { quote },
        _meta: { "openai/outputTemplate": WIDGET_URI },
      };
    }
  );

  return server;
}

export async function handleMcpRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!req.url) { res.writeHead(400).end("Missing URL"); return; }
  const url = new URL(req.url, "http://" + (req.headers.host ?? "localhost"));
  const isMcpRoute = url.pathname === "/mcp" || url.pathname.startsWith("/mcp/") || url.pathname.startsWith("/api/mcp");
  if (req.method === "OPTIONS" && isMcpRoute) {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "content-type, mcp-session-id",
      "Access-Control-Expose-Headers": "Mcp-Session-Id",
    });
    res.end();
    return;
  }
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/api/mcp")) {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end("朴拙Pozu全屋定制报价 MCP server");
    return;
  }
  if (isMcpRoute && req.method && ["GET", "POST", "DELETE"].includes(req.method)) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
    const server = createAppServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (error) {
      console.error("Failed to handle MCP request:", error);
      if (!res.headersSent) res.writeHead(500).end("Internal server error");
    }
    return;
  }
  res.writeHead(404).end("Not Found");
}
