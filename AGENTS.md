# Agentic Engineering Protocols

> [!IMPORTANT]
> This repository inherits and extends the global engineering protocols defined in the central [Core Agentic Protocols (AGENTS.core.md)](AGENTS.core.md).
> All contributors and AI agents must adhere to the core guidelines plus the project-specific extensions documented below.

# Repository Instructions

## Security & Secret Hygiene (Non-Negotiable)

- **Never expose secrets:** Never hardcode, commit, log, or include real `NTFY_TOPIC`, `TEST_SECRET`, `MARKET_API_KEY`, Cloudflare API tokens, or any other credentials or PII in any tracked file (`src/`, `test/`, `wrangler.jsonc`, `.dev.vars.example`, docs, or commit messages).
- **Approved secret storage only:**
  - Production secrets must only be set via `wrangler secret put <NAME>`.
  - Local secrets must only live in gitignored `.dev.vars` (never remove `.dev.vars`, `.dev.vars.*`, `.env`, or `.env.*` from `.gitignore`).
- **No secrets in URLs or logs:** Never pass secrets or API keys in URL query parameters (such as `?secret=` or `?apikey=`) — always use HTTP headers (`Authorization` or `X-Test-Secret`), and never log secret values, private ntfy topic names, or full auth headers in `console.*` output or HTTP responses.
- **Test fixtures:** Use obvious dummy placeholders only in tests (e.g., `"my-private-topic"`, `"super-secret-token"`).
- **Pre-commit check:** Before committing or pushing, inspect staged changes (`git diff --cached`) to confirm no secrets, private topics, or `.dev.vars` files are included.
