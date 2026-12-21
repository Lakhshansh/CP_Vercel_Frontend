// ============================================================================
// Multi Therapy - Centralized Admin CMS, Pages, Therapists, Hospitals,
// Audit Logs, Notification Templates & Super Admin Settings API
// Dispatched via api/admin-stats.js to stay within Vercel Hobby 12-fn limit.
// ============================================================================

const crypto = require("crypto");
const https = require("https");

function parseBody(req) {
  let b = req.body;
  if (typeof b === "string") {
    try { b = JSON.parse(b); } catch (_) { b = {}; }
  }
  return b && typeof b === "object" ? b : {};
}

function isSuperAdminUser(authUser) {
  const raw = String((authUser && (authUser.rawRole || authUser.role)) || "").trim().toLowerCase();
  return raw === "superadmin" || raw === "super_admin";
}

function sanitizeCmsHtml(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<(iframe|object|embed|form|input|button|meta|link|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(iframe|object|embed|form|input|meta|link)[^>]*\/?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "blocked:")
    .replace(/data\s*:\s*text\/html/gi, "blocked:")
    .trim();
}

function sanitizeStructuredContent(input = {}) {
  const safeUrl = (u) => {
    const s = String(u || "").trim();
    if (!s) return "";
    if (/^(https?:\/\/|\/|\.\/|#)/i.test(s) && !/javascript:/i.test(s)) return s.slice(0, 300);
    return "";
  };
  return {
    heading: String(input.heading || "").trim().slice(0, 180),
    subheading: String(input.subheading || "").trim().slice(0, 400),
    cta_text: String(input.cta_text || "").trim().slice(0, 80),
    cta_url: safeUrl(input.cta_url),
    banner_image: safeUrl(input.banner_image),
    body_html: sanitizeCmsHtml(String(input.body_html || "").slice(0, 12000))
  };
}

async function recordAuditLog(conn, adminUser, action, entityType, entityId = null, details = null, req = null) {
  if (!conn) return;
  try {
    const ip = req && req.headers
      ? String(req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || "").split(",")[0].trim().slice(0, 64)
      : null;
    await conn.query(
      `INSERT INTO admin_audit_logs (admin_user_id, admin_username, admin_role, action, entity_type, entity_id, details, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        adminUser && adminUser.user_id ? Number(adminUser.user_id) : null,
        String((adminUser && adminUser.username) || "admin").slice(0, 100),
        String((adminUser && (adminUser.rawRole || adminUser.role)) || "admin").slice(0, 32),
        String(action || "admin_action").slice(0, 100),
        entityType ? String(entityType).slice(0, 64) : null,
        entityId != null ? String(entityId).slice(0, 64) : null,
        details ? JSON.stringify(details) : null,
        ip || null
      ]
    );
  } catch (_) {}
}

// ---------------------------------------------------------------------------
// 1. ALL PAGES MANAGEMENT (/api/admin/pages)
// ---------------------------------------------------------------------------
async function handleAdminPagesRoutes(req, res, conn, adminUser) {
  const query = req.query || {};
  const body = parseBody(req);
  const pageId = query.id ? parseInt(query.id, 10) : (body.page_id ? parseInt(body.page_id, 10) : null);

  if (req.method === "GET") {
    if (pageId) {
      const [[page]] = await conn.query("SELECT * FROM cms_pages WHERE page_id = ? LIMIT 1", [pageId]);
      if (!page) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Page not found." });
      }
      const [revisions] = await conn.query(
        "SELECT revision_id, page_id, version_num, seo_title, seo_description, status, created_by, note, created_at, content_json FROM cms_page_revisions WHERE page_id = ? ORDER BY version_num DESC LIMIT 20",
        [pageId]
      );
      await conn.end();
      return res.status(200).json({ success: true, page, revisions: revisions || [] });
    }

    const search = String(query.search || "").trim().toLowerCase();
    const category = String(query.category || "all").trim();
    const status = String(query.status || "all").trim().toLowerCase();
    const limit = Math.min(100, Math.max(5, parseInt(query.limit || "30", 10) || 30));
    const pageNum = Math.max(1, parseInt(query.page || "1", 10) || 1);
    const offset = (pageNum - 1) * limit;

    let where = "WHERE 1=1";
    const params = [];
    if (category && category !== "all") {
      where += " AND category = ?";
      params.push(category);
    }
    if (status && status !== "all") {
      where += " AND LOWER(status) = ?";
      params.push(status);
    }
    if (search) {
      where += " AND (LOWER(title) LIKE ? OR LOWER(slug) LIKE ? OR LOWER(route_url) LIKE ?)";
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    const [[{ total }]] = await conn.query(`SELECT COUNT(*) AS total FROM cms_pages ${where}`, params);
    const [rows] = await conn.query(
      `SELECT page_id, slug, title, category, route_url, seo_title, seo_description, visibility, status, draft_content, published_content, updated_by, published_at, updated_at
       FROM cms_pages ${where}
       ORDER BY category ASC, title ASC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    const [catCounts] = await conn.query("SELECT category, COUNT(*) AS cnt FROM cms_pages GROUP BY category ORDER BY category ASC");
    await conn.end();
    return res.status(200).json({
      success: true,
      pages: rows || [],
      total: Number(total || 0),
      page: pageNum,
      limit,
      categories: catCounts || []
    });
  }

  if (req.method === "PUT") {
    if (!pageId) {
      await conn.end();
      return res.status(400).json({ success: false, message: "page_id is required." });
    }
    const [[existing]] = await conn.query("SELECT * FROM cms_pages WHERE page_id = ? LIMIT 1", [pageId]);
    if (!existing) {
      await conn.end();
      return res.status(404).json({ success: false, message: "Page not found." });
    }

    const title = String(body.title || existing.title).trim().slice(0, 180);
    const seoTitle = String(body.seo_title != null ? body.seo_title : (existing.seo_title || "")).trim().slice(0, 255);
    const seoDesc = String(body.seo_description != null ? body.seo_description : (existing.seo_description || "")).trim().slice(0, 500);
    const visibility = ["public", "auth", "hidden"].includes(String(body.visibility || "").toLowerCase())
      ? String(body.visibility).toLowerCase()
      : existing.visibility;
    const sanitizedContent = sanitizeStructuredContent(body.content || {});

    await conn.query(
      `UPDATE cms_pages
       SET title = ?, seo_title = ?, seo_description = ?, visibility = ?, draft_content = ?, updated_by = ?
       WHERE page_id = ?`,
      [title, seoTitle, seoDesc, visibility, JSON.stringify(sanitizedContent), adminUser.username || "admin", pageId]
    );

    const [[maxVer]] = await conn.query("SELECT COALESCE(MAX(version_num), 0) AS m FROM cms_page_revisions WHERE page_id = ?", [pageId]);
    const nextVer = Number(maxVer?.m || 0) + 1;
    await conn.query(
      `INSERT INTO cms_page_revisions (page_id, version_num, content_json, seo_title, seo_description, status, created_by, note)
       VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)`,
      [pageId, nextVer, JSON.stringify(sanitizedContent), seoTitle, seoDesc, adminUser.username || "admin", String(body.note || "Saved draft").slice(0, 255)]
    );

    await recordAuditLog(conn, adminUser, "cms_page_draft_saved", "cms_page", pageId, { slug: existing.slug, version: nextVer }, req);
    const [[updated]] = await conn.query("SELECT * FROM cms_pages WHERE page_id = ? LIMIT 1", [pageId]);
    await conn.end();
    return res.status(200).json({ success: true, page: updated, version_num: nextVer, message: "Page draft saved with revision history." });
  }

  if (req.method === "POST") {
    const action = String(body.action || query.op || "").toLowerCase();
    if (!pageId) {
      await conn.end();
      return res.status(400).json({ success: false, message: "page_id is required." });
    }
    const [[existing]] = await conn.query("SELECT * FROM cms_pages WHERE page_id = ? LIMIT 1", [pageId]);
    if (!existing) {
      await conn.end();
      return res.status(404).json({ success: false, message: "Page not found." });
    }

    if (action === "publish") {
      const contentToPublish = existing.draft_content || existing.published_content || "{}";
      await conn.query(
        "UPDATE cms_pages SET published_content = ?, status = 'published', published_at = NOW(), updated_by = ? WHERE page_id = ?",
        [typeof contentToPublish === "string" ? contentToPublish : JSON.stringify(contentToPublish), adminUser.username || "admin", pageId]
      );
      const [[maxVer]] = await conn.query("SELECT COALESCE(MAX(version_num), 0) AS m FROM cms_page_revisions WHERE page_id = ?", [pageId]);
      await conn.query(
        `INSERT INTO cms_page_revisions (page_id, version_num, content_json, seo_title, seo_description, status, created_by, note)
         VALUES (?, ?, ?, ?, ?, 'published', ?, 'Published to live CMS')`,
        [pageId, Number(maxVer?.m || 0) + 1, typeof contentToPublish === "string" ? contentToPublish : JSON.stringify(contentToPublish), existing.seo_title, existing.seo_description, adminUser.username || "admin"]
      );
      await recordAuditLog(conn, adminUser, "cms_page_published", "cms_page", pageId, { slug: existing.slug }, req);
      await conn.end();
      return res.status(200).json({ success: true, message: `Page "${existing.title}" published.` });
    }

    if (action === "unpublish") {
      await conn.query("UPDATE cms_pages SET status = 'draft', updated_by = ? WHERE page_id = ?", [adminUser.username || "admin", pageId]);
      await recordAuditLog(conn, adminUser, "cms_page_unpublished", "cms_page", pageId, { slug: existing.slug }, req);
      await conn.end();
      return res.status(200).json({ success: true, message: `Page "${existing.title}" moved to draft.` });
    }

    if (action === "restore") {
      const revId = parseInt(body.revision_id, 10);
      const [[rev]] = await conn.query("SELECT * FROM cms_page_revisions WHERE revision_id = ? AND page_id = ? LIMIT 1", [revId, pageId]);
      if (!rev) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Revision not found." });
      }
      const cJson = typeof rev.content_json === "string" ? rev.content_json : JSON.stringify(rev.content_json || {});
      await conn.query(
        "UPDATE cms_pages SET draft_content = ?, published_content = ?, seo_title = ?, seo_description = ?, status = 'published', published_at = NOW(), updated_by = ? WHERE page_id = ?",
        [cJson, cJson, rev.seo_title, rev.seo_description, adminUser.username || "admin", pageId]
      );
      await recordAuditLog(conn, adminUser, "cms_page_restored", "cms_page", pageId, { slug: existing.slug, revision_id: revId, version_num: rev.version_num }, req);
      await conn.end();
      return res.status(200).json({ success: true, message: `Restored revision v${rev.version_num} for "${existing.title}".` });
    }

    await conn.end();
    return res.status(400).json({ success: false, message: "Unsupported page action." });
  }

  await conn.end();
  return res.status(405).json({ success: false, message: "Method not allowed." });
}

// ---------------------------------------------------------------------------
// 2. WEBSITE CONTENT & SETTINGS (/api/admin/content & /api/cms/public)
// ---------------------------------------------------------------------------
async function handleAdminContentRoutes(req, res, conn, adminUser) {
  const body = parseBody(req);
  if (req.method === "GET") {
    const [rows] = await conn.query("SELECT setting_key, setting_group, setting_value, is_published, updated_by, updated_at FROM cms_site_settings WHERE setting_key != 'site_announcement_json' ORDER BY setting_group ASC, setting_key ASC");
    await conn.end();
    return res.status(200).json({ success: true, settings: rows || [] });
  }

  if (req.method === "PUT" || req.method === "POST") {
    const entries = Array.isArray(body.settings) ? body.settings : [];
    if (!entries.length) {
      await conn.end();
      return res.status(400).json({ success: false, message: "settings array is required." });
    }
    for (const item of entries) {
      const k = String(item.setting_key || "").trim().replace(/[^a-z0-9_]/gi, "").slice(0, 100);
      if (!k) continue;
      const grp = String(item.setting_group || "general").trim().slice(0, 64);
      const val = sanitizeCmsHtml(String(item.setting_value || "").slice(0, 15000));
      const pub = item.is_published === false || item.is_published === 0 ? 0 : 1;
      await conn.query(
        `INSERT INTO cms_site_settings (setting_key, setting_group, setting_value, is_published, updated_by)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE setting_group = VALUES(setting_group), setting_value = VALUES(setting_value), is_published = VALUES(is_published), updated_by = VALUES(updated_by)`,
        [k, grp, val, pub, adminUser.username || "admin"]
      );
    }
    await recordAuditLog(conn, adminUser, "cms_content_updated", "cms_site_settings", String(entries.length), { keys: entries.map((e) => e.setting_key) }, req);
    await conn.end();
    return res.status(200).json({ success: true, message: "Website content saved." });
  }

  await conn.end();
  return res.status(405).json({ success: false, message: "Method not allowed." });
}

async function handlePublicCmsRoutes(req, res, conn) {
  if (res && typeof res.setHeader === "function") {
    res.setHeader("Cache-Control", "no-store, max-age=0");
  }
  if (!conn) {
    return res.status(200).json({ success: true, settings: {}, pages: [], announcement: null });
  }
  try {
    const [settingsRows] = await conn.query("SELECT setting_key, setting_group, setting_value FROM cms_site_settings WHERE is_published = 1");
    const [pagesRows] = await conn.query("SELECT slug, title, route_url, visibility, seo_title, seo_description, published_content FROM cms_pages WHERE status = 'published' AND visibility = 'public'");
    await conn.end();
    const settings = {};
    (settingsRows || []).forEach((r) => { settings[r.setting_key] = r.setting_value; });
    let announcement = null;
    if (settings.site_announcement_json) {
      try {
        const parsed = JSON.parse(settings.site_announcement_json);
        if (parsed && parsed.status === "published" && (parsed.title || parsed.message)) {
          announcement = parsed;
        }
      } catch (_) {}
      delete settings.site_announcement_json;
    }
    if (!announcement && settings.site_announcement && String(settings.site_announcement).trim()) {
      announcement = {
        id: "setting",
        title: "",
        message: String(settings.site_announcement).trim(),
        link: "",
        date: "",
        status: "published"
      };
    }
    return res.status(200).json({ success: true, settings, pages: pagesRows || [], announcement });
  } catch (_) {
    if (conn) try { await conn.end(); } catch (__) {}
    return res.status(200).json({ success: true, settings: {}, pages: [], announcement: null });
  }
}

// ---------------------------------------------------------------------------
// 3. THERAPIST MANAGEMENT (/api/admin/therapists)
// ---------------------------------------------------------------------------
async function handleAdminTherapistsRoutes(req, res, conn, adminUser) {
  const query = req.query || {};
  const body = parseBody(req);

  if (req.method === "GET") {
    const search = String(query.search || "").trim().toLowerCase();
    const statusFilter = String(query.status || "all").trim().toLowerCase();
    const [rows] = await conn.query(
      `SELECT t.therapist_id, t.name, t.specialization, t.qualification, t.contact, t.email, t.user_id,
              COALESCE(t.otp_verified, 0) AS otp_verified,
              COALESCE(t.verification_status, IF(COALESCE(t.otp_verified,0)=1, 'verified', 'pending')) AS verification_status,
              t.rejection_reason,
              COALESCE(t.account_status, 'active') AS account_status,
              t.created_at,
              (SELECT COUNT(DISTINCT ts.patient_id) FROM therapy_sessions ts WHERE ts.therapist_id = t.therapist_id) AS assigned_patients,
              (SELECT COUNT(*) FROM therapy_sessions ts WHERE ts.therapist_id = t.therapist_id) AS total_sessions
       FROM therapists t
       ORDER BY t.therapist_id DESC`
    );
    let therapists = rows || [];
    if (statusFilter !== "all") {
      therapists = therapists.filter((t) => String(t.verification_status || "").toLowerCase() === statusFilter || String(t.account_status || "").toLowerCase() === statusFilter);
    }
    if (search) {
      therapists = therapists.filter((t) =>
        String(t.name || "").toLowerCase().includes(search) ||
        String(t.specialization || "").toLowerCase().includes(search) ||
        String(t.email || "").toLowerCase().includes(search)
      );
    }
    await conn.end();
    return res.status(200).json({ success: true, therapists });
  }

  if (req.method === "PUT" || req.method === "PATCH" || req.method === "POST") {
    const therapistId = parseInt(body.therapist_id || query.id, 10);
    if (!therapistId) {
      await conn.end();
      return res.status(400).json({ success: false, message: "therapist_id is required." });
    }
    const [[existing]] = await conn.query("SELECT * FROM therapists WHERE therapist_id = ? LIMIT 1", [therapistId]);
    if (!existing) {
      await conn.end();
      return res.status(404).json({ success: false, message: "Therapist not found." });
    }

    const action = String(body.action || "").trim().toLowerCase();
    let verificationStatus = body.verification_status
      ? String(body.verification_status).trim().toLowerCase()
      : (action === "verify" ? "verified" : action === "reject" ? "rejected" : (existing.verification_status || "pending"));
    let accountStatus = body.account_status
      ? String(body.account_status).trim().toLowerCase()
      : (action === "suspend" ? "suspended" : action === "reactivate" ? "active" : (existing.account_status || "active"));

    if (!["pending", "verified", "rejected"].includes(verificationStatus)) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Invalid verification_status." });
    }
    if (!["active", "suspended", "inactive"].includes(accountStatus)) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Invalid account_status." });
    }

    const reasonText = String(body.reason || "").trim().slice(0, 500);
    if ((action === "reject" || body.verification_status === "rejected") && !reasonText) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Rejection reason is required." });
    }

    const specialization = body.specialization != null ? String(body.specialization).trim() : existing.specialization;
    const qualification = body.qualification != null ? String(body.qualification).trim() : existing.qualification;
    const otpVerified = verificationStatus === "verified" ? 1 : (verificationStatus === "rejected" ? 0 : existing.otp_verified);
    const rejectionReason = verificationStatus === "rejected"
      ? (reasonText || existing.rejection_reason || "Verification rejected by Admin")
      : (verificationStatus === "verified" ? null : existing.rejection_reason);

    try {
      if (typeof conn.beginTransaction === "function") await conn.beginTransaction();

      await conn.query(
        `UPDATE therapists
         SET verification_status = ?, rejection_reason = ?, account_status = ?, specialization = ?, qualification = ?, otp_verified = ?
         WHERE therapist_id = ?`,
        [verificationStatus, rejectionReason, accountStatus, specialization, qualification, otpVerified, therapistId]
      );

      // Sync account_status & revoke active session for linked non-admin Therapist user accounts
      if (existing.user_id && (body.account_status !== undefined || action === "suspend" || action === "reactivate")) {
        await conn.query(
          `UPDATE users
           SET account_status = ?, session_version = COALESCE(session_version, 1) + 1
           WHERE user_id = ? AND LOWER(COALESCE(role, '')) IN ('therapist', 'physiotherapist')`,
          [accountStatus, existing.user_id]
        );
      }

      await recordAuditLog(conn, adminUser, "therapist_updated", "therapist", therapistId, { verificationStatus, accountStatus, specialization, reason: rejectionReason }, req);
      if (typeof conn.commit === "function") await conn.commit();
    } catch (txErr) {
      if (typeof conn.rollback === "function") {
        try { await conn.rollback(); } catch (_) {}
      }
      await conn.end();
      return res.status(500).json({ success: false, message: "Failed to update therapist status in database." });
    }

    await conn.end();
    return res.status(200).json({
      success: true,
      message: `Therapist updated (${verificationStatus}, ${accountStatus}).`,
      therapist: {
        therapist_id: therapistId,
        verification_status: verificationStatus,
        rejection_reason: rejectionReason,
        account_status: accountStatus,
        otp_verified: otpVerified
      }
    });
  }

  await conn.end();
  return res.status(405).json({ success: false, message: "Method not allowed." });
}

// ---------------------------------------------------------------------------
// 4. HOSPITALS & CLINICS DIRECTORY (/api/admin/hospitals)
// ---------------------------------------------------------------------------
async function handleAdminHospitalsRoutes(req, res, conn) {
  if (req.method !== "GET") {
    await conn.end();
    return res.status(405).json({ success: false, message: "Method not allowed." });
  }
  const [rows] = await conn.query(
    `SELECT u.user_id, u.username, u.role, u.hospital_name, u.hospital_address, u.city, u.state,
            u.email, u.phone, u.registration_number, COALESCE(u.account_status, 'active') AS account_status, u.created_at,
            (SELECT s.status FROM subscriptions s WHERE s.user_id = u.user_id ORDER BY s.subscription_id DESC LIMIT 1) AS subscription_status
     FROM users u
     WHERE LOWER(COALESCE(u.role,'')) IN ('hospital','clinic') OR (u.hospital_name IS NOT NULL AND u.hospital_name != '')
     ORDER BY u.user_id DESC`
  );
  await conn.end();
  return res.status(200).json({ success: true, hospitals: rows || [] });
}

// ---------------------------------------------------------------------------
// 5. ADMIN AUDIT LOGS (/api/admin/audit-logs)
// ---------------------------------------------------------------------------
async function handleAdminAuditLogsRoutes(req, res, conn) {
  if (req.method !== "GET") {
    await conn.end();
    return res.status(405).json({ success: false, message: "Method not allowed." });
  }
  const query = req.query || {};
  const limit = Math.min(100, Math.max(10, parseInt(query.limit || "40", 10) || 40));
  const page = Math.max(1, parseInt(query.page || "1", 10) || 1);
  const offset = (page - 1) * limit;
  const search = String(query.search || "").trim().toLowerCase();

  let where = "WHERE 1=1";
  const params = [];
  if (search) {
    where += " AND (LOWER(admin_username) LIKE ? OR LOWER(action) LIKE ? OR LOWER(COALESCE(entity_type,'')) LIKE ?)";
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }

  const [[{ total }]] = await conn.query(`SELECT COUNT(*) AS total FROM admin_audit_logs ${where}`, params);
  const [logs] = await conn.query(
    `SELECT log_id, admin_user_id, admin_username, admin_role, action, entity_type, entity_id, details, ip_address, created_at
     FROM admin_audit_logs ${where}
     ORDER BY log_id DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  await conn.end();
  return res.status(200).json({ success: true, logs: logs || [], total: Number(total || 0), page, limit });
}

// ---------------------------------------------------------------------------
// 6. SUPER ADMIN SECURITY & WEBSITE SETTINGS (/api/admin/settings)
// ---------------------------------------------------------------------------
async function handleAdminSettingsRoutes(req, res, conn, adminUser) {
  if (req.method === "GET") {
    const [rows] = await conn.query("SELECT setting_key, setting_group, setting_value, updated_by, updated_at FROM cms_site_settings WHERE setting_group IN ('security','platform')");
    await conn.end();
    return res.status(200).json({ success: true, is_super_admin: isSuperAdminUser(adminUser), settings: rows || [] });
  }

  if (req.method === "PUT") {
    if (!isSuperAdminUser(adminUser)) {
      await conn.end();
      return res.status(403).json({
        success: false,
        error: "super_admin_required",
        message: "Forbidden: Only Super Admin can modify sensitive administrative and security settings."
      });
    }
    const body = parseBody(req);
    const items = Array.isArray(body.settings) ? body.settings : [];
    for (const item of items) {
      const k = String(item.setting_key || "").trim().replace(/[^a-z0-9_]/gi, "").slice(0, 100);
      if (!k) continue;
      await conn.query(
        `INSERT INTO cms_site_settings (setting_key, setting_group, setting_value, is_published, updated_by)
         VALUES (?, 'security', ?, 0, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
        [k, String(item.setting_value || "").slice(0, 500), adminUser.username || "superadmin"]
      );
    }
    await recordAuditLog(conn, adminUser, "superadmin_settings_updated", "cms_site_settings", "security", { count: items.length }, req);
    await conn.end();
    return res.status(200).json({ success: true, message: "Security settings updated." });
  }

  await conn.end();
  return res.status(405).json({ success: false, message: "Method not allowed." });
}

function sanitizeAnnouncementLink(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^(https?:\/\/|\/|\.\/)/i.test(s) && !/javascript:/i.test(s)) {
    return s.slice(0, 300);
  }
  return "";
}

function escapeHtmlBasic(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sendSingleResendEmail(apiKey, sender, toEmail, subject, html) {
  return new Promise((resolve) => {
    const postData = JSON.stringify({ from: sender, to: [toEmail], subject, html });
    const req = https.request(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(postData)
        },
        timeout: 8000
      },
      (resp) => {
        let raw = "";
        resp.on("data", (c) => (raw += c));
        resp.on("end", () => {
          let parsed = null;
          try { parsed = raw ? JSON.parse(raw) : null; } catch (_) {}
          if (resp.statusCode >= 200 && resp.statusCode < 300 && parsed && parsed.id) {
            resolve({ ok: true, id: parsed.id });
          } else {
            const msg = (parsed && (parsed.message || parsed.error)) || `HTTP ${resp.statusCode}`;
            resolve({ ok: false, statusCode: resp.statusCode, error: msg });
          }
        });
      }
    );
    req.on("error", (err) => resolve({ ok: false, error: err.message }));
    req.on("timeout", () => { req.destroy(); resolve({ ok: false, error: "Request timed out" }); });
    req.write(postData);
    req.end();
  });
}

async function sendAnnouncementEmails(conn, targetRole, { title, message, link, date }) {
  const resendApiKey = process.env.RESEND_API_KEY || "";
  const sender = process.env.EMAIL_FROM || process.env.RESEND_FROM_EMAIL || "Multi Therapy <onboarding@resend.dev>";
  if (!resendApiKey) {
    return {
      attempted: false,
      total: 0,
      sent: 0,
      failed: 0,
      status: "not_configured",
      error: "RESEND_API_KEY is not configured."
    };
  }

  let recipients = [];
  try {
    let sql = "SELECT DISTINCT email FROM users WHERE email IS NOT NULL AND email != ''";
    const params = [];
    if (targetRole && targetRole !== "all") {
      sql += " AND LOWER(role) = ?";
      params.push(targetRole);
    }
    sql += " LIMIT 25";
    const [uRows] = await conn.query(sql, params);
    recipients = (uRows || [])
      .map((r) => String(r.email || "").trim().toLowerCase())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  } catch (e) {
    return { attempted: false, total: 0, sent: 0, failed: 0, status: "query_error", error: e.message };
  }

  if (!recipients.length) {
    return {
      attempted: false,
      total: 0,
      sent: 0,
      failed: 0,
      status: "no_recipients",
      error: "No matching user email addresses found for the selected target role."
    };
  }

  const safeTitle = escapeHtmlBasic(title);
  const safeMsg = escapeHtmlBasic(message);
  const safeDate = escapeHtmlBasic(date || new Date().toISOString().slice(0, 10));
  const linkHtml = link
    ? `<p style="margin:18px 0 0;"><a href="${escapeHtmlBasic(link)}" style="display:inline-block;background:#1266D5;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">View Details</a></p>`
    : "";
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#0B2B50;color:#fff;padding:20px 24px;">
        <h2 style="margin:0;font-size:18px;">Multi Therapy Announcement</h2>
        <div style="font-size:12px;color:#93c5fd;margin-top:4px;">${safeDate}</div>
      </div>
      <div style="padding:24px;background:#fff;color:#1e293b;">
        <h3 style="margin:0 0 10px;color:#0B2B50;">${safeTitle}</h3>
        <p style="margin:0;line-height:1.6;">${safeMsg}</p>
        ${linkHtml}
      </div>
    </div>`;

  let sent = 0;
  let failed = 0;
  const errors = [];
  for (const toEmail of recipients) {
    const r = await sendSingleResendEmail(resendApiKey, sender, toEmail, `Multi Therapy: ${title}`, html);
    if (r.ok) {
      sent++;
    } else {
      failed++;
      if (errors.length < 3) errors.push(`${toEmail}: ${r.error}`);
    }
  }

  const status = sent > 0 && failed === 0 ? "delivered" : sent > 0 ? "partial" : "failed";
  return { attempted: true, total: recipients.length, sent, failed, status, errors };
}

async function syncActiveAnnouncementSetting(conn, adminUser, announcementObj) {
  if (announcementObj && announcementObj.status === "published") {
    const flatText = announcementObj.title
      ? `${announcementObj.title}: ${announcementObj.message}`
      : announcementObj.message;
    await conn.query(
      `INSERT INTO cms_site_settings (setting_key, setting_group, setting_value, is_published, updated_by)
       VALUES ('site_announcement', 'announcement', ?, 1, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), is_published = 1, updated_by = VALUES(updated_by)`,
      [flatText, adminUser.username || "admin"]
    );
    await conn.query(
      `INSERT INTO cms_site_settings (setting_key, setting_group, setting_value, is_published, updated_by)
       VALUES ('site_announcement_json', 'announcement', ?, 1, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), is_published = 1, updated_by = VALUES(updated_by)`,
      [JSON.stringify(announcementObj), adminUser.username || "admin"]
    );
  } else {
    await conn.query(
      `INSERT INTO cms_site_settings (setting_key, setting_group, setting_value, is_published, updated_by)
       VALUES ('site_announcement', 'announcement', '', 0, ?)
       ON DUPLICATE KEY UPDATE setting_value = '', is_published = 0, updated_by = VALUES(updated_by)`,
      [adminUser.username || "admin"]
    );
    await conn.query(
      `INSERT INTO cms_site_settings (setting_key, setting_group, setting_value, is_published, updated_by)
       VALUES ('site_announcement_json', 'announcement', '', 0, ?)
       ON DUPLICATE KEY UPDATE setting_value = '', is_published = 0, updated_by = VALUES(updated_by)`,
      [adminUser.username || "admin"]
    );
  }
}

function parseAnnouncementRow(row) {
  let meta = {};
  if (row && row.metadata) {
    try { meta = typeof row.metadata === "string" ? JSON.parse(row.metadata) : row.metadata; } catch (_) {}
  }
  return {
    id: row.notification_id,
    title: row.title || "",
    message: meta.raw_message || String(row.message || "").replace(/^\[Target:[^\]]+\]\s*/i, ""),
    target_role: meta.target_role || row.entity_id || "all",
    link: meta.link || (row.action_url && row.action_url !== "./admin-notifications.html" ? row.action_url : ""),
    status: meta.status || "published",
    date: meta.date || (row.created_at ? new Date(row.created_at).toISOString().slice(0, 10) : ""),
    email_delivery: meta.email_delivery || null,
    created_at: row.created_at
  };
}

// ---------------------------------------------------------------------------
// 7. NOTIFICATION TEMPLATES & ROLE ANNOUNCEMENTS (/api/admin/broadcast)
// ---------------------------------------------------------------------------
async function handleAdminBroadcastRoutes(req, res, conn, adminUser) {
  const body = parseBody(req);
  if (req.method === "GET") {
    const [templates] = await conn.query("SELECT * FROM notification_templates ORDER BY template_id DESC");
    const [annRows] = await conn.query(
      `SELECT notification_id, title, message, entity_id, action_url, metadata, created_at
       FROM admin_notifications
       WHERE entity_type IN ('website_announcement', 'broadcast')
       ORDER BY notification_id DESC
       LIMIT 30`
    );
    await conn.end();
    return res.status(200).json({
      success: true,
      email_configured: Boolean(process.env.RESEND_API_KEY),
      templates: templates || [],
      announcements: (annRows || []).map(parseAnnouncementRow)
    });
  }

  if (req.method === "POST") {
    const announcementId = body.announcement_id ? Number(body.announcement_id) : null;
    const title = sanitizeCmsHtml(String(body.title || "").trim()).slice(0, 180);
    const message = sanitizeCmsHtml(String(body.message || "").trim()).slice(0, 2000);
    const targetRole = String(body.target_role || "all").trim().toLowerCase();
    const link = sanitizeAnnouncementLink(body.link);
    const status = String(body.status || "published").trim().toLowerCase() === "draft" ? "draft" : "published";
    const dateStr = String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 20);
    const saveAsBanner = body.save_as_announcement !== false;

    if (!title || !message) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Title and message are required." });
    }

    let savedId = announcementId;
    const emailDelivery = status === "published"
      ? await sendAnnouncementEmails(conn, targetRole, { title, message, link, date: dateStr })
      : { attempted: false, total: 0, sent: 0, failed: 0, status: "skipped_draft" };

    const metadataObj = {
      target_role: targetRole,
      raw_message: message,
      link,
      status,
      date: dateStr,
      channel: emailDelivery.sent > 0 ? "in_app_and_email" : "in_app",
      email_delivery: emailDelivery
    };

    if (savedId) {
      await conn.query(
        `UPDATE admin_notifications
         SET title = ?, message = ?, entity_type = 'website_announcement', entity_id = ?, action_url = ?, metadata = ?
         WHERE notification_id = ?`,
        [title, `[Target: ${targetRole}] ${message}`, targetRole, link || "./admin-notifications.html", JSON.stringify(metadataObj), savedId]
      );
    } else {
      const [ins] = await conn.query(
        `INSERT INTO admin_notifications (event_type, title, message, entity_type, entity_id, action_url, severity, metadata)
         VALUES ('new_support_request', ?, ?, 'website_announcement', ?, ?, 'info', ?)`,
        [title, `[Target: ${targetRole}] ${message}`, targetRole, link || "./admin-notifications.html", JSON.stringify(metadataObj)]
      );
      savedId = ins && ins.insertId ? ins.insertId : Date.now();
    }

    if (saveAsBanner) {
      await syncActiveAnnouncementSetting(
        conn,
        adminUser,
        status === "published" ? { id: savedId, title, message, link, date: dateStr, status: "published" } : null
      );
    }

    await recordAuditLog(conn, adminUser, "notification_broadcast_created", "website_announcement", String(savedId), { title, targetRole, status, emailDelivery }, req);
    await conn.end();
    return res.status(announcementId ? 200 : 201).json({
      success: true,
      announcement: { id: savedId, title, message, link, target_role: targetRole, status, date: dateStr },
      publish_status: status,
      delivery_status: emailDelivery.status,
      email_sent: emailDelivery.sent > 0,
      email_delivery: emailDelivery,
      message: status === "published"
        ? "Announcement saved and published to the live website."
        : "Announcement saved as draft."
    });
  }

  if (req.method === "PATCH") {
    const id = Number(body.announcement_id || (req.query && req.query.id));
    const action = String(body.action || "").trim().toLowerCase();
    if (!id) {
      await conn.end();
      return res.status(400).json({ success: false, message: "announcement_id is required." });
    }
    const [rows] = await conn.query(
      "SELECT notification_id, title, message, entity_id, action_url, metadata, created_at FROM admin_notifications WHERE notification_id = ? LIMIT 1",
      [id]
    );
    if (!rows || !rows.length) {
      await conn.end();
      return res.status(404).json({ success: false, message: "Announcement not found." });
    }
    const existing = parseAnnouncementRow(rows[0]);
    const nextStatus = action === "unpublish" ? "unpublished" : action === "publish" ? "published" : existing.status;
    const nextTitle = body.title !== undefined ? sanitizeCmsHtml(String(body.title).trim()).slice(0, 180) : existing.title;
    const nextMessage = body.message !== undefined ? sanitizeCmsHtml(String(body.message).trim()).slice(0, 2000) : existing.message;
    const nextLink = body.link !== undefined ? sanitizeAnnouncementLink(body.link) : existing.link;
    const nextDate = existing.date || new Date().toISOString().slice(0, 10);

    let prevMeta = {};
    try { prevMeta = rows[0].metadata ? (typeof rows[0].metadata === "string" ? JSON.parse(rows[0].metadata) : rows[0].metadata) : {}; } catch (_) {}
    const nextMeta = { ...prevMeta, raw_message: nextMessage, link: nextLink, status: nextStatus, date: nextDate };

    await conn.query(
      "UPDATE admin_notifications SET title = ?, message = ?, action_url = ?, metadata = ? WHERE notification_id = ?",
      [nextTitle, `[Target: ${existing.target_role}] ${nextMessage}`, nextLink || "./admin-notifications.html", JSON.stringify(nextMeta), id]
    );

    await syncActiveAnnouncementSetting(
      conn,
      adminUser,
      nextStatus === "published" ? { id, title: nextTitle, message: nextMessage, link: nextLink, date: nextDate, status: "published" } : null
    );

    await recordAuditLog(conn, adminUser, `announcement_${nextStatus}`, "website_announcement", String(id), { nextTitle, nextStatus }, req);
    await conn.end();
    return res.status(200).json({
      success: true,
      announcement: { id, title: nextTitle, message: nextMessage, link: nextLink, target_role: existing.target_role, status: nextStatus, date: nextDate },
      message: nextStatus === "published" ? "Announcement published to live website." : "Announcement unpublished and removed from live website."
    });
  }

  if (req.method === "DELETE") {
    const id = Number(body.announcement_id || (req.query && req.query.id));
    if (!id) {
      await conn.end();
      return res.status(400).json({ success: false, message: "announcement_id is required." });
    }
    await conn.query("DELETE FROM admin_notifications WHERE notification_id = ? AND entity_type IN ('website_announcement', 'broadcast')", [id]);
    const [curRows] = await conn.query("SELECT setting_value FROM cms_site_settings WHERE setting_key = 'site_announcement_json' LIMIT 1");
    if (curRows && curRows.length && curRows[0].setting_value) {
      try {
        const cur = JSON.parse(curRows[0].setting_value);
        if (Number(cur.id) === id) {
          await syncActiveAnnouncementSetting(conn, adminUser, null);
        }
      } catch (_) {}
    }
    await recordAuditLog(conn, adminUser, "announcement_deleted", "website_announcement", String(id), {}, req);
    await conn.end();
    return res.status(200).json({ success: true, message: "Announcement deleted." });
  }

  if (req.method === "PUT") {
    const key = String(body.template_key || "").trim().replace(/[^a-z0-9_]/gi, "").slice(0, 80);
    const title = String(body.title || "").trim().slice(0, 180);
    const tmplBody = String(body.body || "").trim().slice(0, 4000);
    const targetRole = String(body.target_role || "all").trim().slice(0, 40);
    if (!key || !title || !tmplBody) {
      await conn.end();
      return res.status(400).json({ success: false, message: "template_key, title, and body are required." });
    }
    await conn.query(
      `INSERT INTO notification_templates (template_key, title, body, target_role, updated_by)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), body = VALUES(body), target_role = VALUES(target_role), updated_by = VALUES(updated_by)`,
      [key, title, tmplBody, targetRole, adminUser.username || "admin"]
    );
    await recordAuditLog(conn, adminUser, "notification_template_saved", "notification_template", key, { targetRole }, req);
    await conn.end();
    return res.status(200).json({ success: true, message: "Notification template saved." });
  }

  await conn.end();
  return res.status(405).json({ success: false, message: "Method not allowed." });
}

// ---------------------------------------------------------------------------
// 8. ADMIN PROFILE & SECURITY MANAGEMENT (/api/admin/profile)
// ---------------------------------------------------------------------------
function verifyPasswordCompat(password, storedHash) {
  if (!password || !storedHash) return false;
  try {
    if (storedHash.startsWith("scrypt:")) {
      const parts = storedHash.split("$");
      if (parts.length === 3) {
        const [method, salt, expectedHash] = parts;
        const [, N, r, p] = method.split(":");
        const derived = crypto.scryptSync(password, salt, 64, {
          N: parseInt(N, 10) || 32768,
          r: parseInt(r, 10) || 8,
          p: parseInt(p, 10) || 1,
          maxmem: 64 * 1024 * 1024
        });
        return derived.toString("hex") === expectedHash;
      }
    } else if (storedHash.startsWith("pbkdf2:sha256:")) {
      const parts = storedHash.split("$");
      if (parts.length === 3) {
        const [, iterations] = parts[0].split(":");
        const salt = parts[1];
        const expectedHash = parts[2];
        const derived = crypto.pbkdf2Sync(password, salt, parseInt(iterations, 10) || 260000, 32, "sha256");
        return derived.toString("hex") === expectedHash;
      }
    }
  } catch (_) {}
  return false;
}

function hashScrypt(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const N = 32768, r = 8, p = 1, keylen = 64;
  const derived = crypto.scryptSync(password, salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt:${N}:${r}:${p}$${salt}$${derived.toString("hex")}`;
}

async function handleAdminProfileRoutes(req, res, conn, adminUser) {
  const body = parseBody(req);
  const uid = Number(adminUser && adminUser.user_id);
  if (!uid) {
    await conn.end();
    return res.status(401).json({ success: false, message: "Authenticated admin session required." });
  }

  if (req.method === "GET") {
    const [[row]] = await conn.query(
      `SELECT user_id, username, role, email, phone, doctor_name, designation, bio,
              profile_photo, cloudinary_public_id,
              COALESCE(account_status, 'active') AS account_status,
              COALESCE(is_verified, 1) AS is_verified,
              last_login_at, created_at
       FROM users
       WHERE user_id = ? LIMIT 1`,
      [uid]
    );
    if (!row) {
      await conn.end();
      return res.status(404).json({ success: false, message: "Admin user record not found." });
    }
    const [activity] = await conn.query(
      `SELECT log_id, action, entity_type, entity_id, details, ip_address, created_at
       FROM admin_audit_logs
       WHERE admin_user_id = ? OR LOWER(admin_username) = LOWER(?)
       ORDER BY log_id DESC LIMIT 25`,
      [uid, row.username || "admin"]
    );
    await conn.end();
    return res.status(200).json({
      success: true,
      profile: {
        user_id: row.user_id,
        admin_id: `ADM-${String(row.user_id).padStart(4, "0")}`,
        username: row.username,
        full_name: row.doctor_name || "Multi Therapy Administrator",
        role: String(row.role || "").toLowerCase().includes("super") ? "Super Admin" : "Administrator",
        email: row.email || "admin@multitherapy.org",
        phone: row.phone || "",
        designation: row.designation || "Platform Administrator",
        bio: row.bio || "",
        profile_photo: row.profile_photo || null,
        account_status: row.account_status || "active",
        is_verified: Number(row.is_verified) === 1,
        last_login_at: row.last_login_at || null,
        created_at: row.created_at || null
      },
      activity: activity || []
    });
  }

  if (req.method === "PUT") {
    const fullName = String(body.full_name || body.name || "").trim().slice(0, 120);
    const email = String(body.email || "").trim().toLowerCase().slice(0, 255);
    const phone = String(body.phone || body.mobile || "").trim().slice(0, 20);
    const designation = String(body.designation || "").trim().slice(0, 120);
    const bio = String(body.bio || "").trim().slice(0, 1000);

    if (!fullName || fullName.length < 2) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Full Name is required (at least 2 characters)." });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Please enter a valid email address." });
    }
    if (phone) {
      const digits = phone.replace(/[\s\-()+]/g, "");
      if (!/^\d{7,15}$/.test(digits)) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Please enter a valid mobile number (7–15 digits)." });
      }
    }

    const [dups] = await conn.query("SELECT user_id FROM users WHERE LOWER(email) = LOWER(?) AND user_id != ? LIMIT 1", [email, uid]);
    if (dups && dups.length > 0) {
      await conn.end();
      return res.status(409).json({ success: false, message: "Email address is already used by another account." });
    }

    await conn.query(
      "UPDATE users SET doctor_name = ?, email = ?, phone = ?, designation = ?, bio = ? WHERE user_id = ?",
      [fullName, email, phone || null, designation || null, bio || null, uid]
    );
    await recordAuditLog(conn, adminUser, "admin_profile_updated", "user", uid, { full_name: fullName, email, designation }, req);
    await conn.end();
    return res.status(200).json({
      success: true,
      message: "Admin profile updated successfully.",
      profile: { user_id: uid, full_name: fullName, email, phone, designation, bio }
    });
  }

  if (req.method === "POST") {
    const action = String(body.action || (req.query && req.query.op) || "").toLowerCase();
    if (action !== "change-password") {
      await conn.end();
      return res.status(400).json({ success: false, message: "Unsupported action." });
    }
    const currentPassword = String(body.current_password || "");
    const newPassword = String(body.new_password || "");
    const confirmPassword = String(body.confirm_password || "");

    if (!currentPassword || !newPassword || !confirmPassword) {
      await conn.end();
      return res.status(400).json({ success: false, message: "All password fields are required." });
    }
    if (newPassword !== confirmPassword) {
      await conn.end();
      return res.status(400).json({ success: false, message: "New password and confirmation do not match." });
    }
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      await conn.end();
      return res.status(400).json({
        success: false,
        message: "New password must be at least 8 characters and include uppercase, lowercase, and a number."
      });
    }
    if (currentPassword === newPassword) {
      await conn.end();
      return res.status(400).json({ success: false, message: "New password must differ from current password." });
    }

    const [[uRow]] = await conn.query("SELECT user_id, password, COALESCE(session_version, 1) AS session_version FROM users WHERE user_id = ? LIMIT 1", [uid]);
    if (uRow && adminUser.sv && Number(uRow.session_version) !== Number(adminUser.sv)) {
      await conn.end();
      return res.status(401).json({ success: false, message: "Session has expired or been invalidated. Please log in again." });
    }
    if (!uRow || !verifyPasswordCompat(currentPassword, uRow.password)) {
      await conn.end();
      return res.status(401).json({ success: false, message: "Current password is incorrect." });
    }

    const newHash = hashScrypt(newPassword);
    const nextSv = Number(uRow.session_version || 1) + 1;
    await conn.query("UPDATE users SET password = ?, session_version = ? WHERE user_id = ?", [newHash, nextSv, uid]);
    await recordAuditLog(conn, adminUser, "admin_password_changed", "user", uid, { changed: true }, req);
    await conn.end();

    // Refresh current session cookie with new session_version while invalidating all older sessions
    const secret = process.env.SESSION_SECRET || process.env.RAZORPAY_KEY_SECRET || "";
    const refreshed = {
      user_id: adminUser.user_id,
      username: adminUser.username || "admin",
      email: adminUser.email || "admin@multitherapy.org",
      role: adminUser.rawRole || adminUser.role || "admin",
      sv: nextSv,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000
    };
    const enc = Buffer.from(JSON.stringify(refreshed)).toString("base64url");
    const sig = crypto.createHmac("sha256", secret).update(enc).digest("base64url");
    const proto = (req && req.headers && req.headers["x-forwarded-proto"]) || "";
    const secureFlag = proto.includes("https") ? "; Secure" : "";
    res.setHeader("Set-Cookie", `mt_session=${encodeURIComponent(enc + "." + sig)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secureFlag}`);

    return res.status(200).json({ success: true, message: "Password updated securely. Other active sessions have been signed out." });
  }

  await conn.end();
  return res.status(405).json({ success: false, message: "Method not allowed." });
}

// ---------------------------------------------------------------------------
// 9. FIRST-TIME ADMIN PASSWORD SETUP & INVITATION (/api/admin/setup-password)
// ---------------------------------------------------------------------------
async function handleAdminSetupRoutes(req, res, conn, adminUser = null) {
  const query = req.query || {};
  const body = parseBody(req);
  const subAction = String(query.op || body.action || "").toLowerCase();

  // A. Invite / generate one-time setup token (Super Admin ONLY)
  if (req.method === "POST" && subAction === "invite") {
    if (!adminUser || !isSuperAdminUser(adminUser)) {
      await conn.end();
      return res.status(403).json({
        success: false,
        error: "super_admin_required",
        message: "Forbidden: Only an authorized Super Admin can issue Admin setup invitations."
      });
    }

    const targetUid = body.user_id ? parseInt(body.user_id, 10) : null;
    const email = String(body.email || "").trim().toLowerCase();
    const username = String(body.username || "").trim();
    const fullName = String(body.full_name || body.name || username || "Administrator").trim().slice(0, 120);
    const targetRole = String(body.role || "Admin").toLowerCase() === "superadmin" ? "SuperAdmin" : "Admin";

    let userId = targetUid;
    if (!userId) {
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !username || username.length < 2) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Valid username and email (or user_id) are required." });
      }
      const [existing] = await conn.query(
        "SELECT user_id, role FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?) LIMIT 1",
        [email, username]
      );
      if (existing && existing.length > 0) {
        const exRole = String(existing[0].role || "").toLowerCase();
        if (exRole !== "admin" && exRole !== "superadmin") {
          await conn.end();
          return res.status(409).json({ success: false, message: "Email/username already belongs to a non-Admin account." });
        }
        userId = existing[0].user_id;
      } else {
        // Create pending Admin account with un-usable locked hash until first-time setup completes
        const lockedHash = `locked:${crypto.randomBytes(32).toString("hex")}`;
        const [ins] = await conn.query(
          `INSERT INTO users (username, password, role, email, doctor_name, account_status, is_verified)
           VALUES (?, ?, ?, ?, ?, 'pending_setup', 0)`,
          [username, lockedHash, targetRole, email, fullName]
        );
        userId = ins.insertId;
      }
    } else {
      const [[uRow]] = await conn.query("SELECT user_id, role FROM users WHERE user_id = ? LIMIT 1", [userId]);
      if (!uRow || !["admin", "superadmin"].includes(String(uRow.role || "").toLowerCase())) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Target Admin user not found." });
      }
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;

    await conn.query("UPDATE admin_setup_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL", [userId]);
    await conn.query(
      "INSERT INTO admin_setup_tokens (user_id, token_hash, expires_at, created_by) VALUES (?, ?, ?, ?)",
      [userId, tokenHash, expiresAt, adminUser.username || "superadmin"]
    );
    await recordAuditLog(conn, adminUser, "admin_setup_invited", "user", userId, { targetRole }, req);
    await conn.end();

    return res.status(201).json({
      success: true,
      user_id: userId,
      setup_token: rawToken,
      setup_url: `/admin-setup-password?token=${rawToken}`,
      expires_at: expiresAt,
      message: "One-time Admin password setup link generated (valid for 24 hours)."
    });
  }

  // B. Verify one-time setup token (GET)
  if (req.method === "GET") {
    const rawToken = String(query.token || "").trim();
    if (!rawToken) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Setup token is required." });
    }
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const [[row]] = await conn.query(
      `SELECT t.token_id, t.user_id, t.expires_at, t.used_at, u.username, u.email, u.doctor_name, u.role
       FROM admin_setup_tokens t
       JOIN users u ON u.user_id = t.user_id
       WHERE t.token_hash = ? LIMIT 1`,
      [tokenHash]
    );
    await conn.end();

    if (!row || row.used_at || Date.now() > Number(row.expires_at)) {
      return res.status(400).json({ success: false, message: "Invalid, used, or expired Admin setup token." });
    }
    if (!["admin", "superadmin"].includes(String(row.role || "").toLowerCase())) {
      return res.status(403).json({ success: false, message: "Unauthorized role for Admin setup." });
    }
    return res.status(200).json({
      success: true,
      valid: true,
      username: row.username,
      full_name: row.doctor_name || row.username,
      role: row.role
    });
  }

  // C. Complete first-time Admin password creation (POST with one-time token + email verification)
  if (req.method === "POST") {
    const rawToken = String(body.token || "").trim();
    const verifyEmail = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const confirmPassword = String(body.confirm_password || "");

    if (!rawToken || !verifyEmail || !password || !confirmPassword) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Token, registered email, password, and confirmation are required." });
    }
    if (password !== confirmPassword) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Passwords do not match." });
    }
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
      await conn.end();
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters and include uppercase, lowercase, and a number."
      });
    }

    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const [[row]] = await conn.query(
      `SELECT t.token_id, t.user_id, t.expires_at, t.used_at, u.username, u.email, u.role
       FROM admin_setup_tokens t
       JOIN users u ON u.user_id = t.user_id
       WHERE t.token_hash = ? LIMIT 1`,
      [tokenHash]
    );
    if (!row || row.used_at || Date.now() > Number(row.expires_at)) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Invalid, used, or expired Admin setup token." });
    }
    if (!["admin", "superadmin"].includes(String(row.role || "").toLowerCase())) {
      await conn.end();
      return res.status(403).json({ success: false, message: "Forbidden: Setup token is restricted to Admin accounts." });
    }
    if (String(row.email || "").trim().toLowerCase() !== verifyEmail) {
      await conn.end();
      return res.status(403).json({ success: false, message: "Admin identity verification failed: email does not match invitation." });
    }

    const newHash = hashScrypt(password);
    await conn.query(
      "UPDATE users SET password = ?, account_status = 'active', is_verified = 1, session_version = COALESCE(session_version, 1) + 1 WHERE user_id = ?",
      [newHash, row.user_id]
    );
    await conn.query("UPDATE admin_setup_tokens SET used_at = NOW() WHERE token_id = ?", [row.token_id]);
    await recordAuditLog(conn, { user_id: row.user_id, username: row.username, role: row.role }, "admin_first_password_created", "user", row.user_id, { via: "setup_token" }, req);
    await conn.end();
    return res.status(200).json({
      success: true,
      message: "Admin password created successfully! You can now log in.",
      redirect_url: "admin-login.html"
    });
  }

  await conn.end();
  return res.status(405).json({ success: false, message: "Method not allowed." });
}

// ---------------------------------------------------------------------------
// 10. CONTACT INQUIRIES & SUPPORT INBOX (/api/admin/inquiries)
// ---------------------------------------------------------------------------
async function handleAdminInquiriesRoutes(req, res, conn, adminUser) {
  const query = req.query || {};
  const body = parseBody(req);

  if (req.method === "GET") {
    const search = String(query.search || "").trim().toLowerCase();
    const statusFilter = String(query.status || "all").trim().toLowerCase();
    const [rows] = await conn.query(
      `SELECT id, name, email, phone, user_type, subject, message, COALESCE(status, 'new') AS status, created_at
       FROM contact_inquiries
       ORDER BY created_at DESC, id DESC
       LIMIT 300`
    );
    await conn.end();
    const all = rows || [];
    const stats = {
      total: all.length,
      new: all.filter((r) => String(r.status).toLowerCase() === "new" || !r.status).length,
      in_progress: all.filter((r) => String(r.status).toLowerCase() === "in_progress").length,
      resolved: all.filter((r) => ["resolved", "closed"].includes(String(r.status).toLowerCase())).length
    };
    const filtered = all.filter((r) => {
      const st = String(r.status || "new").toLowerCase();
      if (statusFilter && statusFilter !== "all" && st !== statusFilter) return false;
      if (search) {
        const hay = `${r.name || ""} ${r.email || ""} ${r.phone || ""} ${r.subject || ""} ${r.message || ""} ${r.user_type || ""}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });
    return res.status(200).json({ success: true, stats, inquiries: filtered });
  }

  if (req.method === "PATCH") {
    const id = Number(body.id || query.id);
    const nextStatus = String(body.status || "").trim().toLowerCase();
    const allowed = ["new", "in_progress", "resolved", "closed"];
    if (!id || !allowed.includes(nextStatus)) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Valid inquiry id and status (new, in_progress, resolved, closed) are required." });
    }
    const [upd] = await conn.query("UPDATE contact_inquiries SET status = ? WHERE id = ?", [nextStatus, id]);
    if (!upd || upd.affectedRows === 0) {
      await conn.end();
      return res.status(404).json({ success: false, message: "Inquiry not found." });
    }
    await recordAuditLog(conn, adminUser, "inquiry_status_updated", "contact_inquiry", String(id), { status: nextStatus }, req);
    await conn.end();
    return res.status(200).json({ success: true, message: `Inquiry marked as ${nextStatus.replace("_", " ")}.` });
  }

  if (req.method === "DELETE") {
    const id = Number(body.id || query.id);
    if (!id) {
      await conn.end();
      return res.status(400).json({ success: false, message: "Inquiry id is required." });
    }
    await conn.query("DELETE FROM contact_inquiries WHERE id = ?", [id]);
    await recordAuditLog(conn, adminUser, "inquiry_deleted", "contact_inquiry", String(id), {}, req);
    await conn.end();
    return res.status(200).json({ success: true, message: "Inquiry deleted." });
  }

  await conn.end();
  return res.status(405).json({ success: false, message: "Method not allowed." });
}

module.exports = {
  isSuperAdminUser,
  sanitizeCmsHtml,
  recordAuditLog,
  handleAdminPagesRoutes,
  handleAdminContentRoutes,
  handlePublicCmsRoutes,
  handleAdminTherapistsRoutes,
  handleAdminHospitalsRoutes,
  handleAdminAuditLogsRoutes,
  handleAdminSettingsRoutes,
  handleAdminBroadcastRoutes,
  handleAdminProfileRoutes,
  handleAdminSetupRoutes,
  handleAdminInquiriesRoutes
};
