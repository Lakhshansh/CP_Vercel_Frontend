# Bug Tracker — Multi Therapy (`eidbc.com`)

| Bug ID | Severity | Affected File / Endpoint | Issue & Root Cause | Status |
| :--- | :--- | :--- | :--- | :--- |
| BUG-001 | Critical | `api/login.js` | Hardcoded mock accounts (`admin123`, `doctor123`, `patient123`), empty-password demo backdoor, and plain-text comparison (`password === storedHash`). | **FIXED & VERIFIED LIVE (`ba441eb`)** |
| BUG-002 | Critical | `api/remove-profile-photo.js` | Unauthenticated endpoint allowed deleting any user's profile photo/Cloudinary asset via supplied `user_id`/`username`/`public_id`; paired wildcard CORS `*` with credentials. | **FIXED & VERIFIED LIVE (`ba441eb`)** |
| BUG-003 | Critical | `api/login.js` | `buildSessionCookieHeader()` embedded 2.77 MB base64 `profile_photo` inside `mt_session` cookie, crashing Vercel with `500 FUNCTION_INVOCATION_FAILED`. | **FIXED & VERIFIED LIVE (`70ceec9`)** |
| BUG-004 | High | `lib/password-recovery.js` | Ignored Resend failure return value, returned `200 OK` falsely, logged plaintext OTP when key missing, and used `onboarding@resend.dev` fallback. | **FIXED & VERIFIED LIVE (`a3e15a4`, `92754c4`)** |
| BUG-005 | High | `users` (`user_id = 1`) | Admin account used `admin@multitherapy.org` (no MX records). Migrated to `eidbc.admin@gmail.com`, old password revoked, `session_version` bumped to `2`. | **FIXED & VERIFIED LIVE** |
| BUG-006 | High | `admin-content.html`, `js/admin-content.js`, `lib/admin-cms-api.js`, `js/footer.js` | Missing preview modal, confirmation, error handling, Announcement CRUD, Resend status tracking, and public CMS rendering. | **FIXED & VERIFIED LIVE (`f41ce2a`, `d0f1dd4`)** |
| BUG-007 | Medium | `api/upload-photo.js` | Paired `Access-Control-Allow-Origin: *` with `Access-Control-Allow-Credentials: true`. | **FIXED (`ba441eb`)** |
| BUG-008 | Medium | `js/api.js`, `js/login.js` | Object errors rendered literally as `[object Object]` on Patient Login. | **FIXED & VERIFIED LIVE (`70ceec9`)** |
| BUG-009 | Medium | `admin-inquiries.html`, `js/admin-inquiries.js`, `js/sidebar.js` | No Admin UI/API existed for `contact_inquiries` (3 real rows waiting); Plans/Coupons/Invoices/Revenue pages were missing from sidebar. | **FIXED & VERIFIED LIVE (`9fe0b8f`)** |
| BUG-010 | High | `api/*.js`, `lib/*.js` | Hardcoded `DB_PASSWORD` and `SESSION_SECRET` (`mt_session_hmac_key_2026`) fallback literals remain in source. | **OPEN (P1)** |
| BUG-011 | Medium | `vercel.json` | No `Content-Security-Policy` header configured. | **FIXED** |
| BUG-012 | Medium | `api/contact.js`, `api/doctor-otp.js`, `api/send-otp.js`, `api/signup.js`, `api/verify-signup-otp.js`, `lib/password-recovery.js` | Public endpoints paired `Access-Control-Allow-Origin: *` with credentials instead of `applyCorsHeaders`. | **FIXED** |
| BUG-013 | Low | `api/*.js`, `lib/password-recovery.js` | TiDB connections use `ssl: { rejectUnauthorized: false }` instead of CA verification. | **OPEN (P2)** |
