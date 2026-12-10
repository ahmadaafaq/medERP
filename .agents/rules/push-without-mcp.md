---
trigger: always_on
description: Strictly exclude MCP Server and AI-Helper code when pushing changes unless the user explicitly grants permission.
---

# Push Without MCP Server Rule (Mandatory Until Explicitly Allowed)

> **STRICT POLICY**: Whenever committing or pushing code in `eng-erp` (to `unicampus-erp` or any remote branch), **DO NOT** include MCP Server or AI-Helper code, dependencies, env settings, or UI entry points until the user explicitly states they allow pushing MCP Server.

## 1. Excluded Files & Hunks (Do Not Commit or Push by Default)
Exclude all of the following from every commit/push unless explicitly authorized by the user:
- **Backend MCP / AI-Helper module & deps:**
  - `backend/src/ai-helper/`
  - `AiHelperModule` import and registration in `backend/src/app.module.ts`
  - `@modelcontextprotocol/sdk` in `backend/package.json` and `backend/package-lock.json`
  - AI-Helper/MCP env config blocks (`mcp`, `ollama`, `groq`, `llm`, `qdrant`, `MCP_SERVER_URL`, `MCP_INTERNAL_KEY`) in `backend/src/config/configuration.ts`, `backend/src/config/joi.validation.ts`, and `.env.example`
- **Frontend AI-Helper pages, components & navigation:**
  - `frontend/app/dashboard/ai-helper/`
  - `frontend/components/ai-helper/`
  - AI-Helper button/route overrides in `frontend/components/Header.tsx` (preserve the existing Theme Switcher button), `frontend/app/dashboard/layout.tsx`, and `frontend/lib/routeRegistry.ts`
- **Local workspace backups, secrets & sibling MCP pointers:**
  - `.env`, `.env.*` (except clean `.env.example` without MCP entries)
  - `BackendCloud/`, `FrontEndCloud/`, `*.tsbuildinfo`, and `MCP-SERVER` entries in `backend/src/notifications/eng-erp.code-workspace`

## 2. Mandatory Clean-Push Procedure
When asked to push changes while local MCP/AI-Helper files exist in the working directory:
1. **Preserve Local Files:** Do **not** delete local MCP/AI-Helper files on disk unless the user explicitly asks to delete them.
2. **Isolate Push Tree:** Use a clean temporary `git worktree` (based on the latest `origin/<branch>`) containing only the approved non-MCP changes.
3. **Verify Zero MCP Leakage:** Run `git grep` on the staged worktree to confirm zero `ai-helper`, `AiHelperModule`, or `@modelcontextprotocol/sdk` references are present.
4. **Verify Build Without MCP:** Run `npm run build` in `backend/` (and `npm run build` in `frontend/` when frontend code is modified) inside the clean tree before pushing so the deployed branch builds and runs cleanly on its own.
5. **Clean Up:** Remove any temporary worktree/junctions cleanly after `git push`.

## 3. Re-Enabling MCP Push
Only include MCP Server / AI-Helper code in a commit or push when the user explicitly authorizes it in the conversation (for example: *"allow pushing MCP server"* or *"include AI-Helper in this push"*).
