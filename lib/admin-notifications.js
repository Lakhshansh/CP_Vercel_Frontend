// ============================================================================
// Multi Therapy - Admin Notifications Backend Engine & API Controller
// Persists all real-time administrative notifications in TiDB Cloud MySQL
// Strictly restricted to authorized Administrator users.
// ============================================================================

const crypto = require("crypto");

const ADMIN_EVENT_TYPES = {
  new_patient: { label: "New Patient Registration", icon: "👤", severity: "info", defaultUrl: "./patients.html" },
  new_doctor: { label: "New Doctor Registration", icon: "🩺", severity: "warning", defaultUrl: "./doctors.html" },
  new_therapist: { label: "New Therapist Registration", icon: "🧑‍⚕️", severity: "info", defaultUrl: "./therapists.html" },
  new_appointment: { label: "New Appointment", icon: "📅", severity: "info", defaultUrl: "./appointments.html" },
  new_hospital: { label: "New Hospital Registration", icon: "🏥", severity: "success", defaultUrl: "./admin-subscriptions.html" },
  new_payment: { label: "New Payment", icon: "💳", severity: "success", defaultUrl: "./admin-payments.html" },
  subscription_expired: { label: "Subscription Expiration", icon: "⏳", severity: "danger", defaultUrl: "./admin-subscriptions.html" },
  new_support_request: { label: "New Support Request", icon: "📩", severity: "warning", defaultUrl: "./admin-notifications.html?type=new_support_request" }
};

let schemaInitialized = false;
let lastExpirySyncAt = 0;

function parseBody(req) {
  let b = req && req.body;
  if (typeof b === "string") {
    try { b = JSON.parse(b); } catch (_) { b = {}; }
  }
  return b && typeof b === "object" ? b : {};
}

function verifyMtSessionCookie(req) {
  try {
    const cookieHeader = (req && req.headers && req.headers.cookie) || "";
    const match = cookieHeader.match(/(?:^|;\s*)mt_session=([^;]+)/);
    if (!match || !match[1]) return null;
    const token = decodeURIComponent(match[1].trim());
    if (!token.includes(".")) return null;
    const [encoded, sig] = token.split(".");
    if (!encoded || !sig) return null;
    const secret = process.env.SESSION_SECRET || process.env.RAZORPAY_KEY_SECRET || "mt_session_hmac_key_2026";
    const expected = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed || !parsed.user_id || (parsed.exp && Date.now() > parsed.exp)) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function authorizeAdminRequest(req) {
  const headers = (req && req.headers) || {};
  const query = (req && req.query) || {};
  const sessionUser = verifyMtSessionCookie(req);

  const authHeader = (headers["authorization"] || headers["x-authorization"] || "").toString();
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const headerToken = (headers["x-admin-token"] || query.token || bearerToken || "").toString().trim();
  const roleHeader = (headers["x-admin-role"] || headers["x-user-role"] || headers["x-role"] || query.role || "").toString().trim().toLowerCase();

  // Explicit non-admin denial (403)
  if (sessionUser && sessionUser.role) {
    const sRole = String(sessionUser.role).toLowerCase();
    if (!["admin", "superadmin", "administrator"].includes(sRole)) {
      return { ok: false, status: 403, error: "forbidden", message: "Forbidden: Notifications restricted to authorized Administrators." };
    }
  }
  if (["patient", "doctor", "practitioner", "therapist", "caregiver", "hospital"].includes(roleHeader)) {
    return { ok: false, status: 403, error: "forbidden", message: "Forbidden: Notifications restricted to authorized Administrators." };
  }

  const hasSignedAdminSession = Boolean(sessionUser && ["admin", "superadmin", "administrator"].includes(String(sessionUser.role || "").toLowerCase()));
  const hasAdminTokenAndRole = Boolean(
    headerToken &&
    (headerToken.startsWith("mt_admin_") || headerToken === "mt_admin_session_active") &&
    ["admin", "superadmin", "administrator"].includes(roleHeader)
  );

  if (!hasSignedAdminSession && !hasAdminTokenAndRole) {
    return { ok: false, status: 401, error: "unauthorized", message: "Administrator authentication required to access notifications." };
  }

  return {
    ok: true,
    admin: sessionUser || { username: (headers["x-admin-user"] || "admin").toString(), role: "admin" }
  };
}

async function ensureAdminNotificationsSchema(conn) {
  if (!conn) return;
  if (schemaInitialized) return;
  await conn.query(`
    CREATE TABLE IF NOT EXISTS admin_notifications (
      notification_id BIGINT AUTO_INCREMENT PRIMARY KEY,
      event_type VARCHAR(64) NOT NULL,
      title VARCHAR(180) NOT NULL,
      message TEXT NOT NULL,
      entity_type VARCHAR(64) NULL,
      entity_id VARCHAR(64) NULL,
      action_url VARCHAR(255) NULL,
      severity VARCHAR(24) NOT NULL DEFAULT 'info',
      is_read TINYINT(1) NOT NULL DEFAULT 0,
      read_at DATETIME NULL,
      metadata JSON NULL,
      dedupe_key VARCHAR(128) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_admin_notif_dedupe (dedupe_key),
      INDEX idx_admin_notif_read_created (is_read, created_at),
      INDEX idx_admin_notif_type (event_type)
    )
  `);
  schemaInitialized = true;
}

/**
 * Inserts a persistent admin notification row into MySQL.
 * Safe and non-blocking: logs warnings rather than throwing to preserve caller workflows.
 */
async function createAdminNotification(conn, payload = {}) {
  if (!conn) return null;
  try {
    await ensureAdminNotificationsSchema(conn);
    const rawType = (payload.event_type || "new_support_request").toString().trim();
    const metaDef = ADMIN_EVENT_TYPES[rawType] || { severity: "info", defaultUrl: "./admin-notifications.html" };

    const title = (payload.title || metaDef.label || "Admin Alert").toString().trim().slice(0, 180);
    const message = (payload.message || "").toString().trim();
    if (!message) return null;

    const entityType = payload.entity_type ? String(payload.entity_type).slice(0, 64) : null;
    const entityId = payload.entity_id != null ? String(payload.entity_id).slice(0, 64) : null;
    const actionUrl = (payload.action_url || metaDef.defaultUrl || "./admin-notifications.html").toString().slice(0, 255);
    const severity = (payload.severity || metaDef.severity || "info").toString().slice(0, 24);
    const dedupeKey = payload.dedupe_key ? String(payload.dedupe_key).slice(0, 128) : null;
    const metadataJson = payload.metadata ? JSON.stringify(payload.metadata) : null;

    if (dedupeKey) {
      const [res] = await conn.query(
        `INSERT IGNORE INTO admin_notifications
         (event_type, title, message, entity_type, entity_id, action_url, severity, metadata, dedupe_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [rawType, title, message, entityType, entityId, actionUrl, severity, metadataJson, dedupeKey]
      );
      return res && res.insertId ? res.insertId : null;
    }

    const [res] = await conn.query(
      `INSERT INTO admin_notifications
       (event_type, title, message, entity_type, entity_id, action_url, severity, metadata)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [rawType, title, message, entityType, entityId, actionUrl, severity, metadataJson]
    );
    return res && res.insertId ? res.insertId : null;
  } catch (err) {
    console.warn("[admin-notifications] create error:", err.message);
    return null;
  }
}

/**
 * Checks subscriptions whose end_date has passed and ensures an idempotent
 * subscription_expired notification exists for each expired subscription.
 */
async function syncExpiredSubscriptionsNotifications(conn, force = false) {
  if (!conn) return;
  const now = Date.now();
  if (!force && now - lastExpirySyncAt < 30000) return;
  lastExpirySyncAt = now;

  try {
    await ensureAdminNotificationsSchema(conn);
    // Mark any overdue active subscriptions as expired first
    await conn.query(
      `UPDATE subscriptions
       SET status = 'expired'
       WHERE LOWER(COALESCE(status, '')) = 'active'
         AND end_date IS NOT NULL
         AND DATE(end_date) < CURDATE()`
    );

    const [expiredRows] = await conn.query(
      `SELECT s.subscription_id, s.subscription_code, s.user_id, s.user_type, s.end_date,
              u.username, u.email, u.hospital_name, u.doctor_name, p.name AS plan_name
       FROM subscriptions s
       LEFT JOIN users u ON u.user_id = s.user_id
       LEFT JOIN subscription_plans p ON p.plan_id = s.plan_id
       WHERE LOWER(COALESCE(s.status, '')) = 'expired'
         AND s.end_date IS NOT NULL
       ORDER BY s.end_date DESC
       LIMIT 25`
    );

    for (const s of expiredRows || []) {
      const displayName = s.hospital_name || s.doctor_name || s.username || s.email || `User #${s.user_id}`;
      const planLabel = s.plan_name || "Subscription Plan";
      const endDateStr = s.end_date ? new Date(s.end_date).toISOString().slice(0, 10) : "recently";
      const roleLabel = s.user_type ? (String(s.user_type).charAt(0).toUpperCase() + String(s.user_type).slice(1)) : "Member";

      await createAdminNotification(conn, {
        event_type: "subscription_expired",
        title: `${roleLabel} Subscription Expired`,
        message: `${displayName}'s ${planLabel} (${s.subscription_code || "#" + s.subscription_id}) expired on ${endDateStr}.`,
        entity_type: "subscription",
        entity_id: s.subscription_id,
        action_url: "./admin-subscriptions.html",
        severity: "danger",
        dedupe_key: `sub_exp_${s.subscription_id}_${endDateStr}`,
        metadata: {
          subscription_id: s.subscription_id,
          subscription_code: s.subscription_code,
          user_id: s.user_id,
          user_type: s.user_type,
          plan_name: planLabel,
          expired_on: endDateStr
        }
      });
    }
  } catch (err) {
    console.warn("[admin-notifications] expiry sync notice:", err.message);
  }
}

async function handleAdminNotificationsRoute(req, res, getDbConnection) {
  const authCheck = authorizeAdminRequest(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status).json({
      success: false,
      error: authCheck.error,
      message: authCheck.message
    });
  }

  const conn = await getDbConnection();
  if (!conn) {
    return res.status(503).json({ success: false, message: "Database unavailable." });
  }

  const query = req.query || {};
  const body = parseBody(req);
  const method = (req.method || "GET").toUpperCase();
  const op = (query.op || body.op || "").toString().trim().toLowerCase();

  try {
    await ensureAdminNotificationsSchema(conn);

    // ---------------------------------------------------------------------
    // GET: Fetch notifications with filters, unread counts & type counts
    // ---------------------------------------------------------------------
    if (method === "GET") {
      await syncExpiredSubscriptionsNotifications(conn, query.sync === "1");

      const page = Math.max(1, parseInt(query.page || "1", 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(query.limit || "20", 10) || 20));
      const offset = (page - 1) * limit;
      const status = (query.status || "all").toString().trim().toLowerCase();
      const eventType = (query.event_type || query.type || "all").toString().trim().toLowerCase();
      const search = (query.search || "").toString().trim().toLowerCase();

      const conds = [];
      const params = [];

      if (status === "unread") {
        conds.push("is_read = 0");
      } else if (status === "read") {
        conds.push("is_read = 1");
      }

      if (eventType && eventType !== "all") {
        conds.push("LOWER(event_type) = ?");
        params.push(eventType);
      }

      if (search) {
        conds.push("(LOWER(title) LIKE ? OR LOWER(message) LIKE ? OR LOWER(event_type) LIKE ?)");
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }

      const whereSql = conds.length ? `WHERE ${conds.join(" AND ")}` : "";

      const [rows] = await conn.query(
        `SELECT notification_id, event_type, title, message, entity_type, entity_id,
                action_url, severity, is_read, read_at, metadata, created_at
         FROM admin_notifications
         ${whereSql}
         ORDER BY created_at DESC, notification_id DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      );

      const [[filteredCountRow]] = await conn.query(
        `SELECT COUNT(*) AS cnt FROM admin_notifications ${whereSql}`,
        params
      );

      const [[summaryRow]] = await conn.query(
        `SELECT
           COUNT(*) AS total_count,
           SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) AS unread_count,
           SUM(CASE WHEN is_read = 1 THEN 1 ELSE 0 END) AS read_count,
           SUM(CASE WHEN DATE(created_at) = CURDATE() THEN 1 ELSE 0 END) AS today_count
         FROM admin_notifications`
      );

      const [typeRows] = await conn.query(
        `SELECT event_type,
                COUNT(*) AS total,
                SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) AS unread
         FROM admin_notifications
         GROUP BY event_type`
      );

      await conn.end();

      const notifications = (rows || []).map((r) => {
        let parsedMeta = r.metadata;
        if (typeof parsedMeta === "string") {
          try { parsedMeta = JSON.parse(parsedMeta); } catch (_) {}
        }
        const typeInfo = ADMIN_EVENT_TYPES[r.event_type] || {};
        return {
          notification_id: Number(r.notification_id),
          event_type: r.event_type,
          event_label: typeInfo.label || r.event_type,
          icon: typeInfo.icon || "🔔",
          title: r.title,
          message: r.message,
          entity_type: r.entity_type || null,
          entity_id: r.entity_id || null,
          action_url: r.action_url || typeInfo.defaultUrl || "./admin-notifications.html",
          severity: r.severity || "info",
          is_read: Number(r.is_read) === 1,
          read_at: r.read_at || null,
          metadata: parsedMeta || null,
          created_at: r.created_at
        };
      });

      const filteredTotal = Number(filteredCountRow?.cnt || 0);
      const totalCount = Number(summaryRow?.total_count || 0);
      const unreadCount = Number(summaryRow?.unread_count || 0);
      const readCount = Number(summaryRow?.read_count || 0);
      const todayCount = Number(summaryRow?.today_count || 0);

      const typeCounts = {};
      (typeRows || []).forEach((tr) => {
        typeCounts[tr.event_type] = {
          total: Number(tr.total || 0),
          unread: Number(tr.unread || 0)
        };
      });

      return res.status(200).json({
        success: true,
        notifications,
        unread_count: unreadCount,
        total_count: totalCount,
        read_count: readCount,
        today_count: todayCount,
        filtered_total: filteredTotal,
        type_counts: typeCounts,
        pagination: {
          page,
          limit,
          total_pages: Math.max(1, Math.ceil(filteredTotal / limit)),
          filtered_total: filteredTotal
        }
      });
    }

    // ---------------------------------------------------------------------
    // PATCH / POST: Mark single notification Read/Unread OR Mark All Read
    // ---------------------------------------------------------------------
    if (method === "PATCH" || method === "POST") {
      const markAll = Boolean(body.mark_all || query.mark_all === "1" || op === "mark-all-read");

      if (markAll) {
        await conn.query("UPDATE admin_notifications SET is_read = 1, read_at = COALESCE(read_at, NOW()) WHERE is_read = 0");
      } else {
        const notifId = parseInt(body.id || body.notification_id || query.id || "0", 10);
        if (!notifId) {
          await conn.end();
          return res.status(400).json({ success: false, message: "Notification id or mark_all flag is required." });
        }
        const markRead = body.is_read === false || body.is_read === 0 || op === "mark-unread" ? 0 : 1;
        await conn.query(
          "UPDATE admin_notifications SET is_read = ?, read_at = ? WHERE notification_id = ?",
          [markRead, markRead ? new Date() : null, notifId]
        );
      }

      const [[cnt]] = await conn.query(
        "SELECT COUNT(*) AS unread_count FROM admin_notifications WHERE is_read = 0"
      );
      await conn.end();
      return res.status(200).json({
        success: true,
        unread_count: Number(cnt?.unread_count || 0),
        message: markAll ? "All notifications marked as read." : "Notification status updated."
      });
    }

    // ---------------------------------------------------------------------
    // DELETE: Delete single notification or clear all read notifications
    // ---------------------------------------------------------------------
    if (method === "DELETE") {
      const clearRead = Boolean(body.clear_read || query.clear_read === "1" || op === "clear-read");
      if (clearRead) {
        await conn.query("DELETE FROM admin_notifications WHERE is_read = 1");
      } else {
        const notifId = parseInt(query.id || body.id || body.notification_id || "0", 10);
        if (!notifId) {
          await conn.end();
          return res.status(400).json({ success: false, message: "Notification id or clear_read flag is required." });
        }
        await conn.query("DELETE FROM admin_notifications WHERE notification_id = ?", [notifId]);
      }

      const [[cnt]] = await conn.query(
        "SELECT COUNT(*) AS unread_count FROM admin_notifications WHERE is_read = 0"
      );
      await conn.end();
      return res.status(200).json({
        success: true,
        unread_count: Number(cnt?.unread_count || 0),
        message: clearRead ? "Read notifications cleared." : "Notification deleted."
      });
    }

    await conn.end();
    return res.status(405).json({ success: false, message: "Method not allowed." });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) {}
    console.error("[admin-notifications] Handler error:", err);
    return res.status(500).json({ success: false, message: err.message || "Notification API error." });
  }
}

module.exports = {
  ADMIN_EVENT_TYPES,
  ensureAdminNotificationsSchema,
  createAdminNotification,
  syncExpiredSubscriptionsNotifications,
  authorizeAdminRequest,
  handleAdminNotificationsRoute
};
