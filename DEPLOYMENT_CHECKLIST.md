# Deployment Checklist — Multi Therapy (`eidbc.com`)

- [x] Vercel Hobby 12-function limit verified (`12/12` files in `api/`).
- [x] `vercel.json` parsed cleanly; `96/96` rewrites point to valid targets.
- [x] `76/76` JavaScript files pass `node -c`.
- [x] `16/16` automated tests pass (`node --test tests/*.test.js`).
- [x] `npm audit` reports `0` vulnerabilities.
- [x] Admin recovery email migrated to `eidbc.admin@gmail.com` (verified MX + live Resend OTP delivery).
- [x] Hardcoded login backdoors & unauthenticated photo deletion fixed and verified live (`ba441eb`).
- [x] GitHub Actions CI workflow added (`.github/workflows/ci.yml`).
- [ ] Confirm `SESSION_SECRET`, `DB_PASSWORD`, `RESEND_API_KEY`, `EMAIL_FROM` (`noreply@eidbc.com`), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and Cloudinary vars are all set in Vercel Production & Preview.
- [ ] Rotate TiDB `DB_PASSWORD` and remove hardcoded fallback literals (BUG-010).
- [ ] Add `Content-Security-Policy` header in `vercel.json` (BUG-011).
- [ ] Complete staging backup/restore drill, Playwright E2E suite, and k6 load test.
