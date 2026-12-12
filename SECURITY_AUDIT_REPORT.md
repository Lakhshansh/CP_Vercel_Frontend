# Security Audit Report — Multi Therapy (`eidbc.com`)

**Audit Date:** 2026-12-12 | **Scope:** `api/*.js`, `lib/*.js`, `vercel.json`, `npm audit`, live `https://www.eidbc.com/`

## Verified Security Controls
- **Dependency Vulnerabilities (`npm audit`):** `0` vulnerabilities (`info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0`).
- **SQL Injection Scan:** `0` interpolated SQL strings (`query(\`...\${...}\`)` / `execute(\`...\${...}\`)`) in `api/*.js` and `lib/*.js`.
- **Authentication & Password Storage:** Fixed BUG-001 (`api/login.js` no longer accepts `admin123`, `doctor123`, `patient123`, empty-password demos, or plain-text equality). Only `scrypt:` / `pbkdf2:sha256:` hashes accepted. `usersWithoutActiveHash: 0` in TiDB.
- **Session & RBAC:** `mt_session` HttpOnly cookie with HMAC-SHA256 signature and `session_version` revocation. Live probes confirmed `401` on all unauthenticated protected endpoints (`/api/admin/*`, `/api/patients`, `/api/appointments`, `/api/profile`, `/api/remove-profile-photo`).
- **Live Security Headers (`https://www.eidbc.com/`):**
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
  - `Strict-Transport-Security: max-age=63072000`
- **XSS / CMS Sanitization:** `sanitizeCmsHtml` strips `<script>`, `<iframe>`, event handlers, `javascript:`, and `data:text/html`. CSV reports neutralize formula injection.

## Open Security Findings (Action Required)
1. **BUG-010 (High / P1):** Hardcoded fallback literals for `DB_PASSWORD` and `SESSION_SECRET` (`mt_session_hmac_key_2026`) remain in `api/*.js` and `lib/*.js`. Rotate TiDB password after confirming Vercel env vars, and fail closed if env vars are absent.
2. **BUG-011 (Medium / P2):** `Content-Security-Policy` header is missing (`csp: false`).
3. **BUG-012 (Medium / P2):** `api/contact.js`, `api/doctor-otp.js`, `api/send-otp.js`, `api/signup.js`, `api/verify-signup-otp.js`, and `lib/password-recovery.js` still emit `Access-Control-Allow-Origin: *`.
4. **BUG-013 (Low / P2):** TiDB SSL uses `rejectUnauthorized: false`.

## Tools Not Run in This Environment
- `OWASP ZAP`, `Semgrep`, `Bandit`, `Gitleaks`, `pip-audit`, `Trivy` (not installed / Python Flask backend lives outside `CP_Vercel_Frontend`).
