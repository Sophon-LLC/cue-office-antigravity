# Security Policy — `Sophon-LLC/cue-office-antigravity`

## Supported Versions

Security fixes are released on the latest `1.x` version (`v1.14.5`) of the Cue Office Google Antigravity Partner Plugin.

## Security Architecture & Trust Boundaries

- **100% Offline, Zero-Egress Execution:** The bundled `cue-office` MCP server (`scripts/sophon-mcp-server.mjs`) and its zero-dependency Node.js engine (`scripts/lib/src/`) inspect Word (`.docx`), Excel (`.xlsx`), PowerPoint (`.pptx`), PDF (`.pdf`), and UTF-8 text strictly on the local machine. It never opens outbound network sockets, uploads user files, or transmits telemetry.
- **Strictly Read-Only (`readOnlyHint: true`):** All 17 bundled MCP tools never overwrite or mutate source files on disk. `sanitize_ooxml_for_sharing` runs as an in-memory transform (never overwriting the source document).
- **Zero-Egress SEP-1865 MCP App UI (`ui://cue-office/inspector.html`):** The bundled `<140 KiB` interactive inspector enforces empty CSP `connectDomains: []`, `resourceDomains: []`, `frameDomains: []`, `baseUriDomains: []`, zero `eval`/`Function`, and zero `innerHTML` sinks.
- **Zero-Echo & Zero-Reinjection Guarantees:** PII/secret findings (`SOPHON-PII-001..008`) emit masked previews only; prompt-injection findings (`SOPHON-INJ-001..006`) and redline audits (`SOPHON-REDLINE-001..006`) emit defanged, untrusted-data-enveloped output to prevent indirect prompt reinjection.
- **Full Security Architecture & Threat Model:** [https://cueoffice.ai/docs/security](https://cueoffice.ai/docs/security) (raw Markdown: [https://cueoffice.ai/docs/security.md](https://cueoffice.ai/docs/security.md))

## Reporting a Vulnerability

Please report security vulnerabilities privately to **feedback@sophoninc.com** with reproduction steps, affected tool/skill names, and minimal synthetic test files (do not send confidential customer documents).

- **RFC 9116 `security.txt` (3 public hosts):**
  - `https://cueoffice.ai/.well-known/security.txt`
  - `https://mcp.cueoffice.ai/.well-known/security.txt`
  - `https://sophon-llc.github.io/.well-known/security.txt`
- **Public Support Page:** [https://cueoffice.ai/support](https://cueoffice.ai/support)
