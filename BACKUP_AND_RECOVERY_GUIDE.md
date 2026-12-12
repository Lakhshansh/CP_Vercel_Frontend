# Backup & Recovery Guide — `cerebral_palsy_db` (TiDB Cloud)

1. **Automated Backups:** Enable TiDB Cloud scheduled daily snapshots and retain at least 7–30 days based on operational requirements.
2. **Pre-Migration / Manual Logical Backup:**
   ```bash
   mysqldump -h "$DB_HOST" -P "${DB_PORT:-4000}" -u "$DB_USER" -p"$DB_PASSWORD" \
     --ssl-mode=VERIFY_IDENTITY --single-transaction --routines --triggers \
     "${DB_NAME:-cerebral_palsy_db}" > backup_$(date +%Y%m%d_%H%M).sql
   ```
3. **Staging Restore Verification:** Restore the dump into a separate staging database (`cerebral_palsy_staging`), never production, and verify row counts match `users`, `patients`, `doctors`, `therapists`, `appointments`, `payments`, `subscriptions`, `cms_site_settings`, and `contact_inquiries`.
4. **Incident Rollback:**
   - **Code rollback:** Revert or redeploy the previous known-good Vercel deployment from the Vercel Dashboard.
   - **Session revocation:** Bump `users.session_version` (or rotate `SESSION_SECRET`) to immediately invalidate all active `mt_session` cookies.
5. **Security Note:** Store backup files encrypted at rest; never commit `.sql` dumps or `.env` files to Git.
