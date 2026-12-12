# API Test Report — Multi Therapy (`eidbc.com`)

**Test Date:** 2026-12-12

## Automated Unit & RBAC Tests (`node --test tests/*.test.js`)
- `tests/admin-management-system.test.js` — **5/5 PASS**
- `tests/admin-password-system.test.js` — **4/4 PASS** (includes MX check, Resend rejection handling, zero OTP leakage, session version invalidation)
- `tests/security-auth-p0-1.test.js` — **7/7 PASS** (session tampering, IDOR, ownership, CORS)
- **Total:** **16/16 PASS** (`0` fail, `0` skipped, duration ~1.1s)

## Live Endpoint Matrix & Baseline Latency (`https://www.eidbc.com/`)
| Endpoint | Expected | Actual | Latency / Notes |
| :--- | :---: | :---: | :--- |
| `/` | 200 | **200** | 272 ms |
| `/admin-login` | 200 | **200** | 222 ms |
| `/patient-login` | 200 | **200** | 206 ms |
| `/doctor-login` | 200 | **200** | 217 ms |
| `/api/cms/public` | 200 | **200** | 1,537 ms (TiDB cross-region + 74 `cms_pages` rows) |
| `/api/admin/content` (unauth) | 401 | **401** | RBAC enforced |
| `/api/admin/broadcast` (unauth) | 401 | **401** | RBAC enforced |
| `/api/admin/inquiries` (unauth) | 401 | **401** | RBAC enforced |
| `/api/admin/users` (unauth) | 401 | **401** | RBAC enforced |
| `/api/admin/profile` (unauth) | 401 | **401** | RBAC enforced |
| `/api/patients` (unauth) | 401 | **401** | Auth enforced |
| `/api/appointments` (unauth) | 401 | **401** | Auth enforced |
| `/api/profile` (unauth) | 401 | **401** | Auth enforced |
| `POST /api/remove-profile-photo` (unauth) | 401 | **401** | BUG-002 fix verified live |
| `POST /api/login` (`admin123`/`doctor123`/`patient123`/`!RESET_REQUIRED!`) | 401 | **401** | BUG-001 fix verified live |

## Performance Optimization Opportunity
- `/api/cms/public` took `1,537 ms`. Add short-TTL `Cache-Control: s-maxage=60, stale-while-revalidate=300` on Vercel Edge and project only required columns.
