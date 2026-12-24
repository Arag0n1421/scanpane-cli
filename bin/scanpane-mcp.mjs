#!/usr/bin/env node
/**
 * Scanpane Stdio MCP Server (JSON-RPC 2.0 over stdin/stdout)
 * Zero external dependencies (Node 18+).
 * Handles MCP introspection (initialize, ping, tools/list, resources/list, prompts/list)
 * locally and forwards tools/call requests to https://scanpane.com/api/mcp.
 */

const REMOTE_MCP_URL =
  (process.env.SCANPANE_MCP_URL || "https://scanpane.com/api/mcp").trim();

const SUPPORTED_VERSIONS = new Set(["2025-06-18", "2025-03-26", "2024-11-05"]);
const DEFAULT_VERSION = "2025-03-26";

const TOOLS = [
  {
    name: "scan_website",
    description:
      "Run a 25-second passive pre-launch trust, privacy (GDPR), browser-security, SEO/AEO/GEO, and buyer-readiness audit on any public website URL. Zero login, zero repo access, passive GET/HEAD & DNS only. Returns A-F grade, numeric score, severity breakdown, stack snapshot, verbatim proof of the #1 finding, and a direct link to the full dossier & 1-Click Auto-Fix Prompt.",
    annotations: {
      title: "Passive Website Deal-Readiness Scan",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description:
            "Public domain or HTTPS URL to inspect (e.g. 'myapp.com' or 'https://myapp.com').",
        },
        force: {
          type: "boolean",
          description:
            "Set true after deploying fixes to bypass the 24-hour domain cache.",
          default: false,
        },
      },
      required: ["url"],
    },
  },
  {
    name: "get_scan_status",
    description:
      "Fetch an existing Scanpane passive audit dossier by its scan ID, returning the A-F grade, score, severity counts, #1 unlocked finding proof, and dossier URL.",
    annotations: {
      title: "Get Scanpane Dossier by ID",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        scanId: {
          type: "string",
          description: "The Scanpane scan UUID.",
        },
      },
      required: ["scanId"],
    },
  },
];

let useContentLengthFraming = false;

function sendMessage(msg) {
  const json = JSON.stringify(msg);
  if (useContentLengthFraming) {
    const byteLen = Buffer.byteLength(json, "utf8");
    process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

async function handleRpc(rpc) {
  if (!rpc || typeof rpc !== "object") return;
  const hasId = Object.prototype.hasOwnProperty.call(rpc, "id");
  const id = rpc.id ?? null;
  const method = typeof rpc.method === "string" ? rpc.method : "";

  if (!hasId || method.startsWith("notifications/")) {
    return;
  }

  if (rpc.jsonrpc !== "2.0" || !method) {
    sendMessage({
      jsonrpc: "2.0",
      id,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
    });
    return;
  }

  if (method === "initialize") {
    const reqVer =
      rpc.params && typeof rpc.params.protocolVersion === "string"
        ? rpc.params.protocolVersion
        : DEFAULT_VERSION;
    const protocolVersion = SUPPORTED_VERSIONS.has(reqVer)
      ? reqVer
      : DEFAULT_VERSION;

    sendMessage({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
          prompts: { listChanged: false },
        },
        serverInfo: {
          name: "scanpane-mcp",
          version: "0.1.1",
        },
        instructions:
          "Use scan_website to passively audit any live public URL after deployment or before launch. Fix the #1 unlocked finding directly in code, and share the https://scanpane.com/scan/<id> link if the user wants all locked findings + the 1-Click Auto-Fix Prompt & FixPack.zip.",
      },
    });
    return;
  }

  if (method === "ping") {
    sendMessage({ jsonrpc: "2.0", id, result: {} });
    return;
  }

  if (method === "tools/list") {
    sendMessage({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    return;
  }

  if (method === "resources/list") {
    sendMessage({ jsonrpc: "2.0", id, result: { resources: [] } });
    return;
  }

  if (method === "resources/templates/list") {
    sendMessage({ jsonrpc: "2.0", id, result: { resourceTemplates: [] } });
    return;
  }

  if (method === "prompts/list") {
    sendMessage({ jsonrpc: "2.0", id, result: { prompts: [] } });
    return;
  }

  if (method === "tools/call") {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 90_000);
      try {
        const res = await fetch(REMOTE_MCP_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "User-Agent": "scanpane-mcp-stdio/0.1.1",
          },
          body: JSON.stringify(rpc),
          signal: controller.signal,
        });
        const payload = await res.json();
        sendMessage({
          jsonrpc: "2.0",
          id,
          ...(payload.result !== undefined
            ? { result: payload.result }
            : {
                error: payload.error || {
                  code: -32603,
                  message: `Upstream HTTP ${res.status}`,
                },
              }),
        });
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      sendMessage({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [
            {
              type: "text",
              text: `Network error calling ${REMOTE_MCP_URL}: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        },
      });
    }
    return;
  }

  sendMessage({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}

let rawBuffer = Buffer.alloc(0);

function drainBuffer() {
  while (rawBuffer.length > 0) {
    // Skip leading CR/LF whitespace when not inside Content-Length header
    const firstPreview = rawBuffer.subarray(0, Math.min(32, rawBuffer.length)).toString("utf8");
    if (/^Content-Length:/i.test(firstPreview)) {
      useContentLengthFraming = true;
      const sepIdx = rawBuffer.indexOf("\r\n\r\n");
      if (sepIdx === -1) return;
      const headerStr = rawBuffer.subarray(0, sepIdx).toString("utf8");
      const m = headerStr.match(/Content-Length:\s*(\d+)/i);
      if (!m) {
        rawBuffer = rawBuffer.subarray(sepIdx + 4);
        continue;
      }
      const len = Number.parseInt(m[1], 10);
      const bodyStart = sepIdx + 4;
      if (rawBuffer.length < bodyStart + len) return;
      const jsonStr = rawBuffer.subarray(bodyStart, bodyStart + len).toString("utf8");
      rawBuffer = rawBuffer.subarray(bodyStart + len);
      try {
        const parsed = JSON.parse(jsonStr);
        void handleRpc(parsed);
      } catch {
        sendMessage({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        });
      }
      continue;
    }

    const nlIdx = rawBuffer.indexOf("\n");
    if (nlIdx === -1) return;
    const line = rawBuffer.subarray(0, nlIdx).toString("utf8").trim();
    rawBuffer = rawBuffer.subarray(nlIdx + 1);
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      void handleRpc(parsed);
    } catch {
      sendMessage({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
    }
  }
}

process.stdin.on("data", (chunk) => {
  rawBuffer = Buffer.concat([rawBuffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
  drainBuffer();
});

process.stdin.resume();
