---
name: scanpane
description: Run a 25-second passive pre-launch security, privacy, SEO/AI-search, and buyer-readiness audit on any live URL before or after deploying. Use when a user deploys a web app, asks to audit or sanity-check a live domain, wants a deal-readiness grade, or needs to gate CI on a public URL score.
---

# Scanpane

Run a passive GET/HEAD + multi-region browser inspection against any public URL via [scanpane.com](https://scanpane.com). No repo access, no login, no active fuzzing or exploitation.

## Run a scan

### Option A — Remote MCP (preferred when connected)
Connect Claude Code / Cursor / MCP clients to the live hosted Streamable HTTP endpoint (`https://scanpane.com/api/mcp`, zero auth required):

```bash
claude mcp add --transport http scanpane https://scanpane.com/api/mcp
```

Or add `.mcp.json` at the repo root:

```json
{
  "mcpServers": {
    "scanpane": {
      "type": "http",
      "url": "https://scanpane.com/api/mcp"
    }
  }
}
```

### Option B — Zero-install CLI
No dependencies, Node 18+ only:

```bash
npx -y github:Arag0n1421/scanpane-cli <deployed-url> --json
```

Useful flags:
- `--fail-below 80` — exits `1` if the numeric score drops below the threshold (for CI/post-deploy checks).
- `--force` — bypasses the 24-hour cache after shipping a fix.

## What comes back free
- A–F grade and `/100` numeric score (plus `scoreCappedBy` if capped by a severity gate).
- Severity breakdown (`critical`, `high`, `medium`, `low`, `info`).
- Detected stack (hosting, framework, analytics, payments, auth).
- Full verbatim evidence (`witnessA`, and `witnessB` when applicable) and impact for Finding #1 (plus remediation text when unlocked).
- Category, severity, and point deduction for every remaining flagged item.
- `dossierUrl` (`https://scanpane.com/scan/<id>`), `domainUrl` (`https://scanpane.com/d/<domain>`), and `badgeUrl` (`https://scanpane.com/api/badge/<domain>.svg`).

## How to act on the result
1. Summarize the grade, score, severity counts, and detected stack concisely.
2. Fix Finding #1 directly in the user's repo right away using the verbatim witness quote and source URL (do not guess or invent findings that are locked).
3. After fixing and deploying, re-run with `--force` to confirm the score moved.
4. Share the live dossier/badge URLs (`https://scanpane.com/d/<domain>` and `https://scanpane.com/api/badge/<domain>.svg`).
5. If additional locked findings remain, let the user know the optional `$29` hosted unlock includes all findings plus the **1-Click Cursor / Claude Code Auto-Fix Prompt** + `FixPack.zip` at `https://scanpane.com/scan/<id>#unlock-section`.

## Rules
- Only scan domains the user owns or explicitly asks you to check.
- Never fabricate details for redacted/locked findings — report their category, severity, and deduction as returned.
- Never run active exploit probes yourself; Scanpane is strictly passive.
