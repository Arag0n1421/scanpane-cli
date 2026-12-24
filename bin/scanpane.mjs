#!/usr/bin/env node

import process from "node:process";

const API_BASE = (process.env.SCANPANE_API_BASE || "https://scanpane.com").replace(/\/+$/, "");
const SITE_BASE = (process.env.SCANPANE_SITE_BASE || "https://scanpane.com").replace(/\/+$/, "");
const CLI_VERSION = "0.1.0";
const POLL_INTERVAL_MS = 1500;
const REQUEST_TIMEOUT_MS = 15000;
const DEFAULT_MAX_WAIT_SEC = 90;
const LOCKED_FIX_PLACEHOLDER = "Unlock full report to inspect paste-ready fix";
const LOCKED_WITNESS_PLACEHOLDER = "Unlock full report to inspect verbatim witness";

const HELP_TEXT = `scanpane v${CLI_VERSION}
Passive 25-second pre-launch trust, privacy, security & buyer-readiness check.

Usage:
  scanpane <domain-or-url> [options]

Options:
  --json                 Print machine-readable JSON to stdout (no spinner)
  --fail-below <0-100>   Exit with code 1 if numeric score is below threshold
  --force                Bypass the 24h server-side cache
  --timeout <seconds>    Max time to wait for scan completion (default: ${DEFAULT_MAX_WAIT_SEC})
  --no-color             Disable ANSI colors
  -v, --version          Print version
  -h, --help             Show this help

Examples:
  scanpane scanpane.com
  npx github:Arag0n1421/scanpane-cli myapp.com --fail-below 80
  scanpane https://myapp.com --json --force

Exit codes:
  0  Scan succeeded (and passed --fail-below, if set)
  1  Score below --fail-below threshold, scan failed, or network/API error
  2  Invalid arguments
`;

function parseArgs(argv) {
  const opts = {
    target: null,
    json: false,
    failBelow: null,
    force: false,
    timeoutSec: DEFAULT_MAX_WAIT_SEC,
    noColor: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "-v" || arg === "--version") {
      opts.version = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--force") {
      opts.force = true;
    } else if (arg === "--no-color") {
      opts.noColor = true;
    } else if (arg === "--fail-below") {
      const raw = argv[++i];
      if (raw === undefined || raw.trim() === "") {
        return { error: "Missing value for --fail-below (expected 0-100)." };
      }
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        return { error: `Invalid --fail-below value "${raw}". Expected a number from 0 to 100.` };
      }
      opts.failBelow = num;
    } else if (arg.startsWith("--fail-below=")) {
      const raw = arg.slice("--fail-below=".length);
      const num = Number(raw);
      if (raw.trim() === "" || !Number.isFinite(num) || num < 0 || num > 100) {
        return { error: `Invalid --fail-below value "${raw}". Expected a number from 0 to 100.` };
      }
      opts.failBelow = num;
    } else if (arg === "--timeout") {
      const raw = argv[++i];
      const num = Number(raw);
      if (!raw || !Number.isFinite(num) || num < 5 || num > 300) {
        return { error: `Invalid --timeout value "${raw ?? ""}". Expected 5-300 seconds.` };
      }
      opts.timeoutSec = num;
    } else if (arg.startsWith("--timeout=")) {
      const raw = arg.slice("--timeout=".length);
      const num = Number(raw);
      if (!raw || !Number.isFinite(num) || num < 5 || num > 300) {
        return { error: `Invalid --timeout value "${raw}". Expected 5-300 seconds.` };
      }
      opts.timeoutSec = num;
    } else if (arg.startsWith("-")) {
      return { error: `Unknown option: ${arg}` };
    } else if (!opts.target) {
      opts.target = arg.trim();
    } else {
      return { error: `Unexpected extra argument: ${arg}` };
    }
  }

  return opts;
}

function makeStyle(disabled) {
  const useColor =
    !disabled &&
    !process.env.NO_COLOR &&
    (Boolean(process.env.FORCE_COLOR) || Boolean(process.stdout.isTTY));

  const wrap = (code) => (str) => (useColor ? `\x1b[${code}m${str}\x1b[0m` : str);

  return {
    bold: wrap("1"),
    dim: wrap("2"),
    red: wrap("31"),
    green: wrap("32"),
    yellow: wrap("33"),
    cyan: wrap("36"),
    inv: wrap("7"),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        "User-Agent": `scanpane-cli/${CLI_VERSION} (+https://github.com/Arag0n1421/scanpane-cli)`,
        Accept: "application/json",
        ...(options.headers || {}),
      },
    });

    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }

    return { ok: res.ok, status: res.status, headers: res.headers, data, raw: text };
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new Error(`Request timed out after ${REQUEST_TIMEOUT_MS / 1000}s: ${url}`);
    }
    throw new Error(`Network error reaching ${url}: ${err?.message || String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

function createSpinner(enabled) {
  const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  let idx = 0;
  let lastLine = "";
  const isTTY = enabled && Boolean(process.stderr.isTTY);

  return {
    update(message, pct) {
      if (!enabled) return;
      const pctStr = typeof pct === "number" ? `${String(pct).padStart(3)}%` : "   ";
      if (isTTY) {
        const frame = frames[idx++ % frames.length];
        const line = `\r${frame} [${pctStr}] ${message}`.slice(0, (process.stderr.columns || 100) - 1);
        process.stderr.write(`\x1b[2K${line}`);
      } else if (message !== lastLine) {
        lastLine = message;
        process.stderr.write(`[${pctStr}] ${message}\n`);
      }
    },
    clear() {
      if (isTTY) {
        process.stderr.write("\r\x1b[2K");
      }
    },
    fail(message) {
      this.clear();
      if (enabled) {
        process.stderr.write(`Error: ${message}\n`);
      }
    },
  };
}

function wrapText(text, width, indent = "") {
  const cleaned = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const words = cleaned.split(" ");
  const lines = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= width) {
      current += ` ${word}`;
    } else {
      lines.push(indent + current);
      current = word;
    }
  }
  if (current) lines.push(indent + current);
  return lines;
}

function severityLabel(severity, s) {
  const key = String(severity || "info").toUpperCase();
  if (key === "CRITICAL") return s.red(s.bold(key));
  if (key === "HIGH") return s.red(key);
  if (key === "MEDIUM") return s.yellow(key);
  if (key === "LOW") return s.cyan(key);
  return s.dim(key);
}

function gradeBadge(grade, s) {
  const g = String(grade || "?").toUpperCase();
  if (g === "A" || g === "B") return s.green(s.bold(`GRADE ${g}`));
  if (g === "C") return s.yellow(s.bold(`GRADE ${g}`));
  return s.red(s.bold(`GRADE ${g}`));
}

function formatStackParts(stack) {
  if (!stack || typeof stack !== "object") return [];
  const parts = [];
  const host = stack.hosting || stack.server;
  if (host) parts.push(`Host: ${host}`);
  if (stack.framework) parts.push(`Framework: ${stack.framework}`);
  if (Array.isArray(stack.analytics) && stack.analytics.length > 0) {
    parts.push(`Analytics: ${stack.analytics.join(", ")}`);
  }
  if (Array.isArray(stack.payments) && stack.payments.length > 0) {
    parts.push(`Payments: ${stack.payments.join(", ")}`);
  }
  if (stack.auth) parts.push(`Auth: ${stack.auth}`);
  if (stack.support) parts.push(`Support: ${stack.support}`);
  if (stack.hasMcp) parts.push("MCP: detected");
  return parts;
}

function partitionFindings(findings) {
  const list = Array.isArray(findings) ? findings : [];
  if (list.length === 0) return { topFinding: null, remaining: [] };
  const unlockedIdx = list.findIndex((f) => !f.redacted);
  const topIdx = unlockedIdx >= 0 ? unlockedIdx : 0;
  const topFinding = list[topIdx];
  const remaining = list.filter((_, i) => i !== topIdx);
  return { topFinding, remaining };
}

function buildJsonOutput(scan, cached, failBelow) {
  const { topFinding, remaining } = partitionFindings(scan.findings);
  const dossierUrl = `${SITE_BASE}/scan/${scan.id}`;
  const score = typeof scan.score === "number" ? scan.score : null;

  const output = {
    id: scan.id,
    url: scan.url,
    domain: scan.domain,
    status: scan.status,
    cached: Boolean(cached),
    grade: scan.grade ?? null,
    score,
    scoreCappedBy: scan.scoreCappedBy ?? null,
    unlocked: Boolean(scan.unlocked),
    counts: scan.counts ?? { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
    stack: scan.stack ?? null,
    topFinding: topFinding
      ? {
          id: topFinding.id,
          severity: topFinding.severity,
          category: topFinding.category,
          title: topFinding.title,
          summary: topFinding.summary,
          impact: topFinding.impact,
          deduction: topFinding.deduction ?? 0,
          witnessA: topFinding.witnessA ?? null,
          witnessB: topFinding.witnessB ?? null,
          fix: topFinding.fix ?? null,
          redacted: Boolean(topFinding.redacted),
        }
      : null,
    remainingFindings: remaining.map((f) => ({
      id: f.id,
      severity: f.severity,
      category: f.category,
      title: f.title,
      deduction: f.deduction ?? 0,
      redacted: Boolean(f.redacted),
    })),
    dossierUrl,
    domainUrl: `${SITE_BASE}/d/${scan.domain}`,
    badgeUrl: `${SITE_BASE}/api/badge/${scan.domain}.svg`,
    unlockUrl: `${dossierUrl}#unlock-section`,
    completedAt: scan.completedAt ?? null,
  };

  if (failBelow !== null) {
    output.gate = {
      threshold: failBelow,
      passed: score !== null && score >= failBelow,
    };
  }

  return output;
}

function renderReport(scan, cached, opts, gateFailed) {
  const s = makeStyle(opts.noColor);
  const w = 68;
  const hr = s.dim("─".repeat(w));
  const thinHr = s.dim("·".repeat(w));
  const { topFinding, remaining } = partitionFindings(scan.findings);
  const dossierUrl = `${SITE_BASE}/scan/${scan.id}`;
  const totalFindings = Array.isArray(scan.findings) ? scan.findings.length : 0;
  const counts = scan.counts || { critical: 0, high: 0, medium: 0, low: 0, info: 0 };

  const lines = [];
  lines.push("");
  lines.push(hr);
  const tag = cached ? s.dim(" [cached]") : "";
  const scoreStr = typeof scan.score === "number" ? `${scan.score}/100` : "n/a";
  lines.push(` ${s.bold("SCANPANE")}  ${s.bold(scan.domain || scan.url)}${tag}`);
  lines.push(
    ` ${gradeBadge(scan.grade, s)}  ${s.dim("·")}  ${s.bold(scoreStr)}` +
      (scan.scoreCappedBy ? s.dim(`  (capped by ${scan.scoreCappedBy})`) : "")
  );
  lines.push(hr);

  lines.push(
    ` ${s.dim("SEVERITY")}   ` +
      `CRIT ${counts.critical > 0 ? s.red(s.bold(String(counts.critical))) : s.dim("0")}  ` +
      `HIGH ${counts.high > 0 ? s.red(String(counts.high)) : s.dim("0")}  ` +
      `MED ${counts.medium > 0 ? s.yellow(String(counts.medium)) : s.dim("0")}  ` +
      `LOW ${counts.low > 0 ? s.cyan(String(counts.low)) : s.dim("0")}  ` +
      `INFO ${s.dim(String(counts.info ?? 0))}`
  );

  const stackParts = formatStackParts(scan.stack);
  lines.push(
    ` ${s.dim("STACK")}      ${stackParts.length > 0 ? stackParts.join(s.dim("  |  ")) : s.dim("none detected")}`
  );

  if (topFinding) {
    lines.push(thinHr);
    const ded = topFinding.deduction ? s.dim(` (-${topFinding.deduction} pts)`) : "";
    lines.push(
      ` ${s.bold("FINDING #1")}  ${severityLabel(topFinding.severity, s)}  ${s.dim(topFinding.category || "")}${ded}`
    );
    lines.push(` ${s.bold(topFinding.title || topFinding.id)}`);

    if (topFinding.summary && !topFinding.summary.includes(LOCKED_WITNESS_PLACEHOLDER)) {
      lines.push(...wrapText(topFinding.summary, w - 2, " "));
    }
    if (topFinding.impact && !topFinding.impact.includes(LOCKED_WITNESS_PLACEHOLDER)) {
      lines.push(...wrapText(`Impact: ${topFinding.impact}`, w - 2, " "));
    }

    const witnesses = [];
    if (topFinding.witnessA && topFinding.witnessA.quote && !topFinding.witnessA.quote.includes(LOCKED_WITNESS_PLACEHOLDER)) {
      witnesses.push(["Witness A", topFinding.witnessA]);
    }
    if (topFinding.witnessB && topFinding.witnessB.quote && !topFinding.witnessB.quote.includes(LOCKED_WITNESS_PLACEHOLDER)) {
      witnesses.push(["Witness B", topFinding.witnessB]);
    }

    for (const [label, wit] of witnesses) {
      const meta = [wit.label, wit.source].filter(Boolean).join(" · ");
      lines.push(` ${s.dim(`${label} (${meta}):`)}`);
      const rawQuote = String(wit.quote).replace(/\r?\n/g, " ").trim();
      lines.push(...wrapText(`"${rawQuote}"`, w - 4, "   "));
    }

    if (topFinding.fix && topFinding.fix.trim() !== "") {
      if (topFinding.fix.includes(LOCKED_FIX_PLACEHOLDER)) {
        lines.push(` ${s.dim("Fix:")} Paste-ready patch is included in the unlocked report / FixPack.`);
      } else {
        lines.push(` ${s.dim("Fix:")}`);
        lines.push(...wrapText(topFinding.fix, w - 4, "   "));
      }
    }
  } else {
    lines.push(thinHr);
    lines.push(` ${s.green("No findings flagged.")}`);
  }

  if (remaining.length > 0) {
    lines.push(thinHr);
    const lockedCount = remaining.filter((f) => f.redacted).length;
    const header =
      lockedCount > 0
        ? `REMAINING (${remaining.length} additional · ${lockedCount} locked)`
        : `REMAINING (${remaining.length} additional)`;
    lines.push(` ${s.dim(header)}`);
    for (const item of remaining) {
      const rawSev = String(item.severity || "info").toUpperCase();
      const sevPad = " ".repeat(Math.max(0, 8 - rawSev.length));
      const sev = severityLabel(item.severity, s) + sevPad;
      const cat = String(item.category || "other").padEnd(9);
      const ded = item.deduction ? s.dim(` (-${item.deduction})`) : "";
      const lockMark = item.redacted ? s.dim(" [locked]") : "";
      lines.push(`   ${sev}  ${s.dim(cat)}  ${item.title || item.id}${ded}${lockMark}`);
    }
  }

  lines.push(hr);
  lines.push(` → Live shareable dossier: ${dossierUrl}`);
  if (!scan.unlocked && remaining.some((f) => f.redacted)) {
    lines.push(
      ` → Unlock all ${totalFindings} findings + 1-Click Cursor/Claude Auto-Fix Prompt & FixPack.zip ($29 one-time): ${dossierUrl}#unlock-section`
    );
  }
  lines.push("");

  process.stdout.write(lines.join("\n"));

  if (gateFailed) {
    process.stderr.write(
      `Gate failed: score ${scan.score ?? "n/a"} is below --fail-below ${opts.failBelow}\n`
    );
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }
  if (opts.version) {
    process.stdout.write(`${CLI_VERSION}\n`);
    return 0;
  }
  if (opts.error) {
    process.stderr.write(`Error: ${opts.error}\n\nRun "scanpane --help" for usage.\n`);
    return 2;
  }
  if (!opts.target) {
    process.stderr.write(`Error: Missing target domain or URL.\n\nRun "scanpane --help" for usage.\n`);
    return 2;
  }

  const spinner = createSpinner(!opts.json);
  spinner.update(`Queueing passive scan for ${opts.target}...`, 0);

  let startRes;
  try {
    startRes = await fetchJson(`${API_BASE}/api/scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: opts.target, force: opts.force }),
    });
  } catch (err) {
    spinner.fail(err.message);
    return 1;
  }

  if (startRes.status === 429) {
    const retryAfter = startRes.headers.get("retry-after");
    const msg = startRes.data?.error || "Rate limit exceeded.";
    spinner.fail(retryAfter ? `${msg} Retry after ${retryAfter}s.` : `${msg} Please wait and retry.`);
    return 1;
  }

  if (startRes.status === 400) {
    spinner.fail(startRes.data?.error || `Invalid URL: ${opts.target}`);
    return 1;
  }

  if (!startRes.ok || !startRes.data?.id) {
    const detail = startRes.data?.error || `HTTP ${startRes.status}`;
    spinner.fail(`Failed to start scan (${detail}).`);
    return 1;
  }

  const scanId = startRes.data.id;
  const cached = Boolean(startRes.data.cached);
  const deadline = Date.now() + opts.timeoutSec * 1000;
  let scan = null;

  while (Date.now() < deadline) {
    let pollRes;
    try {
      pollRes = await fetchJson(`${API_BASE}/api/scan/${encodeURIComponent(scanId)}`);
    } catch (err) {
      spinner.fail(err.message);
      return 1;
    }

    if (pollRes.status === 429) {
      const waitMs = Math.max(POLL_INTERVAL_MS, (Number(pollRes.headers.get("retry-after")) || 3) * 1000);
      spinner.update("Rate limited while polling, backing off...", null);
      await sleep(waitMs);
      continue;
    }

    if (!pollRes.ok || !pollRes.data) {
      spinner.fail(pollRes.data?.error || `Failed to read scan ${scanId} (HTTP ${pollRes.status}).`);
      return 1;
    }

    scan = pollRes.data;
    if (scan.status === "done") break;
    if (scan.status === "failed") {
      spinner.fail(scan.errorMessage || `Scan ${scanId} failed.`);
      return 1;
    }

    const latest = Array.isArray(scan.progress) && scan.progress.length > 0
      ? scan.progress[scan.progress.length - 1]
      : null;
    spinner.update(latest?.step || "Scanning public surface...", latest?.pct ?? 5);
    await sleep(POLL_INTERVAL_MS);
  }

  if (!scan || scan.status !== "done") {
    spinner.fail(
      `Timed out after ${opts.timeoutSec}s. Check live status at ${SITE_BASE}/scan/${scanId}`
    );
    return 1;
  }

  spinner.clear();

  const gateFailed =
    opts.failBelow !== null && (typeof scan.score !== "number" || scan.score < opts.failBelow);

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(buildJsonOutput(scan, cached, opts.failBelow), null, 2)}\n`);
  } else {
    renderReport(scan, cached, opts, gateFailed);
  }

  return gateFailed ? 1 : 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    process.stderr.write(`Error: ${err?.message || String(err)}\n`);
    process.exitCode = 1;
  });
