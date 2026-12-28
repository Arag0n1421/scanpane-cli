# scanpane

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-arag0n1421-scanpane-cli-4b8353ec/badge.svg)](https://www.tensorblock.co/mcp/servers/github-arag0n1421-scanpane-cli-4b8353ec)

[![Scanpane Deal-Readiness](https://scanpane.com/api/badge/scanpane.com.svg)](https://scanpane.com/d/scanpane.com)
[![Arag0n1421/scanpane-cli MCP server](https://glama.ai/mcp/servers/Arag0n1421/scanpane-cli/badges/score.svg)](https://glama.ai/mcp/servers/Arag0n1421/scanpane-cli)
[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/arag0n1421/scanpane-cli)
[![License: MIT](https://img.shields.io/badge/license-MIT-0A0A0C.svg)](./LICENSE)

Zero-dependency CLI, agent Skill, and MCP client for [scanpane.com](https://scanpane.com). Point it at a live URL after you deploy to get a passive 25-second A–F deal-readiness grade, severity counts, detected stack, verbatim proof for the top finding, and an optional CI exit-code gate.

Node 18+ built-in `fetch` only. No `node_modules`. Runs in ~2 seconds via `npx`.

## CLI

```bash
npx -y github:Arag0n1421/scanpane-cli myapp.com
```

Common flags:

```bash
# Machine-readable JSON for agents & scripts
npx -y github:Arag0n1421/scanpane-cli myapp.com --json

# Fail CI (exit 1) if score drops below 80
npx -y github:Arag0n1421/scanpane-cli myapp.com --fail-below 80

# Bypass the 24h cache after shipping a fix
npx -y github:Arag0n1421/scanpane-cli myapp.com --force
```

Options: `--json`, `--fail-below <0-100>`, `--force`, `--timeout <5-300>`, `--no-color`, `-v, --version`, `-h, --help`.

Exit codes: `0` pass, `1` below `--fail-below` threshold or scan/API error, `2` bad CLI arguments.

## Remote MCP (Claude Code, Cursor & MCP Clients)

The hosted remote MCP endpoint at `https://scanpane.com/api/mcp` is live (Streamable HTTP, zero auth required) and exposes `scan_website` and `get_scan_status`:

```bash
claude mcp add --transport http scanpane https://scanpane.com/api/mcp
```

Or drop `.mcp.json` into your project:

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

## Stdio & Docker MCP Server

Run locally over `stdio` (`npx` or Docker) without an API key:

```json
{
  "mcpServers": {
    "scanpane": {
      "command": "npx",
      "args": ["-y", "--package=github:Arag0n1421/scanpane-cli", "scanpane-mcp"]
    }
  }
}
```

Or build and run with Docker ([`Dockerfile`](./Dockerfile)):

```bash
docker build -t scanpane-mcp .
docker run -i --rm scanpane-mcp
```

Listed on [Glama MCP Servers](https://glama.ai/mcp/servers/Arag0n1421/scanpane-cli), [Glama MCP Connectors](https://glama.ai/mcp/connectors), and [mcpservers.org](https://mcpservers.org/servers/arag0n1421/scanpane-cli).

## Agent Skill (Claude Code, Cursor, Codex, Antigravity)

```bash
npx skills add Arag0n1421/scanpane-cli
```

Both root [`SKILL.md`](./SKILL.md) and [`skills/scanpane/SKILL.md`](./skills/scanpane/SKILL.md) are included. For Cursor rules, copy [`.cursor/rules/scanpane.mdc`](./.cursor/rules/scanpane.mdc) into your repo.

## GitHub Actions gate

See [`.github/workflows/example-scanpane-gate.yml`](./.github/workflows/example-scanpane-gate.yml):

```yaml
- uses: actions/setup-node@v4
  with:
    node-version: "22"

- name: Scanpane deal-readiness gate
  run: npx -y github:Arag0n1421/scanpane-cli "${{ vars.SCAN_URL }}" --fail-below 80 --force
```

## Live README badge

```markdown
[![Scanpane Deal-Readiness](https://scanpane.com/api/badge/YOURDOMAIN.COM.svg)](https://scanpane.com/d/YOURDOMAIN.COM)
```

`/d/<domain>` redirects to the latest completed dossier. The SVG caches for 5 minutes.

## Free CLI/API vs. paid hosted report

This repo is MIT-licensed client code calling the public Scanpane API (`POST /api/scan`, `GET /api/scan/:id`). The scanner backend itself is hosted and closed-source.

| Included | Free CLI / API / Skill ($0) | Full Report + FixPack ($29 one-time) |
| --- | --- | --- |
| A–F grade & `/100` score | Yes | Yes |
| Severity counts (`Critical`–`Info`) | Yes | Yes |
| Detected stack (host, framework, analytics, payments, auth) | Yes | Yes |
| Verbatim evidence & impact for Finding #1 | Yes | Yes |
| Remaining flagged categories, severities & deductions | Yes | Yes |
| `--json` output & `--fail-below` CI gate | Yes | Yes |
| Live SVG badge & shareable `/d/<domain>` link | Yes | Yes |
| Verbatim evidence for all remaining findings | — | Yes |
| Paste-ready remediation, **1-Click Cursor / Claude Code Auto-Fix Prompt** & `FixPack.zip` | — | Yes |
| 3-region pricing check, security policy config & legal redlines | — | Yes |

The optional `$29` hosted unlock includes all locked findings with verbatim proof plus the **1-Click Cursor / Claude Code Auto-Fix Prompt** + `FixPack.zip`. Pro Deep Audit ($99) and Agency 10-Pack ($249) are documented at [scanpane.com/llms.txt](https://scanpane.com/llms.txt).

## Scope

Passive only. Scanpane reads publicly reachable HTTP responses, headers, DNS records, legal pages, and client-side assets. It does not log in, touch your repo, brute-force, or run active exploit probes.
