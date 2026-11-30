# Security Summary

Handshake Scout enforces defense-in-depth across Firestore authorization rules, server-side API authentication, outbound network validation, file-system confinement, and secret isolation:

1. **Firestore Rules Hardening (`/firestore.rules`)**:
   - **Global Default-Deny & Verified Ownership**: Every collection defaults to `allow read, write: if false` and requires `request.auth != null && request.auth.token.email_verified == true`. All user-owned records enforce `ownerId == request.auth.uid`, immutable `ownerId` and `createdAt` timestamps, and strict server-time `request.time` validation.
   - **Administrator Registry (`/admins/{adminUid}`)**: Role assignments require verified admin privileges (`isAdmin()`), restrict `create` to `grantedBy == request.auth.uid`, forbid in-place `update`, and prevent admins from revoking their own admin record (`adminUid != request.auth.uid`).
   - **Strict Field & Schema Allowlists**: Every collection enforces `.keys().hasAll(...)` and `.keys().hasOnly(...)`, plus update `.diff(existing()).affectedKeys().hasOnly(...)` allowlists. `aiProviders` enforces the 9-state operational model (`UNCONFIGURED`, `CONFIGURED`, `UNTESTED`, `HEALTHY`, `DEGRADED`, `RATE_LIMITED`, `QUOTA_EXHAUSTED`, `AUTH_FAILED`, `UNAVAILABLE`), and `outreachMessages.conversationHistory` validates entry structure and string limits.
   - **Append-Only Audit Trails**: `executionLogs` and `selfConfigReports` forbid `update` and `delete`.

2. **Server API Bearer Authentication & Throttling (`/server/auth.ts`)**:
   - Every `/api/*` endpoint (except `/api/health`) is protected by `requireAuth`, which verifies Firebase ID tokens (`RS256` against Google's X.509 certificates), checks `aud`, `iss`, `exp`, `iat`, and `sub`, and rejects unverified emails (`403`) or missing/malformed tokens (`401`).
   - Mutating AI, browser, outreach, and self-configuration endpoints apply per-user `rateLimit` buckets (`429` on burst exhaustion).

3. **SSRF & Path Traversal Protection (`/server/security.ts`, `/server/browserEngine.ts`, `/server/aiProviders.ts`)**:
   - `assertSafePublicUrl` rejects non-HTTP(S) schemes, blocks internal/metadata hostnames (`localhost`, `metadata.google.internal`, `.local`, `.internal`), rejects private/reserved/loopback/link-local IPv4 and IPv6 ranges, and validates resolved DNS A/AAAA records before outbound `fetch` or Playwright Chromium navigation.
   - `allowLoopback: true` is permitted solely for the operator's server-side `OLLAMA_BASE_URL` environment setting; client-supplied custom endpoints and browser navigation URLs always enforce strict public-only SSRF blocking.
   - `resolveSafeUserPath` confines browser downloads and file uploads strictly inside per-user `/tmp/handshake-scout-downloads/<safeUid>` directories.

4. **Secret Isolation & Durable Execution Journal (`/server/aiProviders.ts`, `/server/backgroundRunner.ts`)**:
   - API keys and SMTP secrets (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `HUGGINGFACE_API_KEY`, `OPENAI_COMPATIBLE_API_KEY`, `SMTP_PASS`) remain exclusively in server environment variables; inventory endpoints expose boolean configuration status and placeholder detection without leaking secret values.
   - Background job persistence uses atomic temp-file-and-rename writes inside `.scout-data/background-jobs.json` (excluded from Git via `.gitignore`) with worker lease locks and non-duplicating startup recovery.

## PoC Verification

All core security, failover, persistence, and browser controls are exercised by automated verification and rules linting:

1. **Firestore Security Rules Validation & Deployment**:
   - Linted with `npx eslint firestore.rules` (using `@firebase/eslint-plugin-security-rules`) — zero errors.
   - Deployed directly to Firebase project `gen-lang-client-0030196053` via `deploy_firebase`.

2. **TypeScript & Frontend/Backend Build Verification**:
   - `npm run lint` (`tsc --noEmit`) — zero type errors across frontend React components and Node.js Express backend modules.
   - `npm run build` (`vite build`) — clean production bundle compilation.

3. **Automated Backend, Security & Live Runtime Suite (`npx tsx --test tests/verification.test.ts`)**:
   - **Express Auth Middleware PoC**: Spawns an Express server binding `requireAuth` on an ephemeral port and asserts HTTP `401` on requests with missing `Authorization: Bearer` headers and malformed JWT payloads.
   - **SSRF & Scoped Loopback PoC**: Asserts `assertSafePublicUrl` rejects `http://127.0.0.1:3000`, `http://localhost:8080`, `http://169.254.169.254/latest/meta-data/`, and `http://10.0.0.5`, while permitting `http://127.0.0.1:11434` only when `{ allowLoopback: true }` is explicitly supplied.
   - **AI Failover, Error Classification, Circuit Breaker & Zero-Budget PoC**: Verifies `classifyProviderError` (`401` -> `AUTH_FAILED`, `429` -> `RATE_LIMITED`, `insufficient_quota` -> `QUOTA_EXHAUSTED`, `503` -> `DEGRADED`), rate-limit header extraction, `generateWithRouting` failover (`gemini` -> `groq` -> `openrouter`), subsequent `OPEN` circuit breaker skip, and zero-budget guardrail blocking of non-free `PAYG`/`UNVERIFIED` providers.
   - **Durable Restart Recovery PoC**: Simulates an interrupted 2-step job (step 1 `COMPLETED`, step 2 `RUNNING`) persisted to an isolated temp journal, invokes `recoverInterruptedJobs()`, and asserts step 1 is never duplicated while step 2 resumes from `PENDING` to `COMPLETED` with `RECOVERED` audit checkpoints and recorded `providerSwitches`.
   - **Live Playwright Chromium & Env Audit**: Verifies Playwright Chromium executable detection, live tab creation, in-browser SSRF block against `http://127.0.0.1:3000`, live `https://example.com` navigation probe, and honest `UNCONFIGURED` reporting for missing API keys.
