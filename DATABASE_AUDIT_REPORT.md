# Database Audit Report — `cerebral_palsy_db` (TiDB Cloud MySQL)

**Audit Date:** 2026-12-12 | **Mode:** Read-only inspection (no production data modified during audit)

## Summary Metrics
- **Total Tables:** `39`
- **Foreign Keys Verified:** `24`
- **Duplicate User Emails:** `0` (`dupEmails: []`)
- **Users Without Active Hash:** `0`

## Live Table Row Counts
| Table | Rows | Table | Rows |
| :--- | ---: | :--- | ---: |
| `users` | 4 | `patients` | 4 |
| `doctors` | 0 | `therapists` | 3 |
| `caregivers` | 0 | `doctor_documents` | 0 |
| `appointments` | 3 | `therapy_sessions` | 0 |
| `exercises` | 16 | `therapist_exercise_assignments` | 0 |
| `progress_reports` | 0 | `contact_inquiries` | 3 |
| `cms_pages` | 74 | `cms_page_revisions` | 0 |
| `cms_site_settings` | 14 | `admin_notifications` | 7 |
| `notification_templates` | 3 | `admin_audit_logs` | 19 |
| `subscriptions` | 9 | `subscription_plans` | 10 |
| `subscription_features` | 6 | `subscription_invoices` | 7 |
| `subscription_audit_logs` | 1 | `subscription_coupons` | 0 |
| `subscription_refunds` | 0 | `payments` | 12 |
| `payment_transactions` | 5 | `payment_webhook_events` | 0 |
| `signup_otps` | 5 | `password_reset_otps` | 0 |
| `user_images` | 1 | `login_otps` / `doctor_login_otps` | 0 |
| `admin_setup_tokens` | 0 | `doctor_reviews` / `ratings` / `reports` / `moderation_logs` | 0 |

## Recommendations
- Consolidate duplicated `mysql.createConnection` logic into a shared `lib/db.js` with CA verification.
- Periodically prune expired rows in `signup_otps`.
- Execute a backup + staging restore drill before public launch (not performed in this session).
