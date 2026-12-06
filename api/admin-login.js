// Serverless function for Vercel: /api/admin-login
// Dedicated, secure authentication endpoint for the Multi Therapy Online Administration Portal
const crypto = require("crypto");
const { applyCorsHeaders } = require("../lib/auth-middleware");
const { recordAuditLog } = require("../lib/admin-cms-api");
let mysql = null;
try {
  mysql = require("mysql2/promise");
} catch (e) {
  mysql = null;
}

/**
 * Verifies password against Werkzeug-generated scrypt / pbkdf2 hash or plain string
 */
function verifyPassword(password, storedHash) {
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
        const derived = crypto.pbkdf2Sync(
          password,
          salt,
          parseInt(iterations, 10) || 260000,
          32,
          "sha256"
        );
        return derived.toString("hex") === expectedHash;
      }
    }
  } catch (err) {
    console.warn("[admin-login] Hash verification error:", err.message);
  }

  return false;
}

async function getDbConnection() {
  if (!mysql) return null;
  const host = process.env.DB_HOST || "gateway01.ap-northeast-1.prod.aws.tidbcloud.com";
  const user = process.env.DB_USER || "4EUekCnG6wabVPE.root";
  const password = process.env.DB_PASSWORD || "HA8jMiinRaOyEdgP";
  const database = process.env.DB_NAME || "cerebral_palsy_db";
  const port = parseInt(process.env.DB_PORT || "4000", 10);

  try {
    return await mysql.createConnection({
      host,
      user,
      password,
      database,
      port,
      ssl: { rejectUnauthorized: false },
      connectTimeout: 8000
    });
  } catch (err) {
    console.warn("[admin-login] TiDB connection failed:", err.message);
    return null;
  }
}

module.exports = async function handler(req, res) {
  applyCorsHeaders(req, res, "GET,OPTIONS,PATCH,DELETE,POST,PUT");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed. Use POST." });
  }

  try {
    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch (e) {}
    }
    body = body || {};

    const usernameInput = (body.username || body.email || "").toString().trim();
    const passwordInput = (body.password || "").toString();

    if (!usernameInput || !passwordInput) {
      return res.status(400).json({
        success: false,
        message: "Admin username/email and password are required."
      });
    }

    const normalizedInput = usernameInput.toLowerCase();
    let user = null;
    let db = await getDbConnection();

    if (db) {
      try {
        const [rows] = await db.query(
          "SELECT user_id, username, email, password, role, doctor_name, profile_photo, COALESCE(session_version, 1) AS session_version FROM users WHERE (LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)) AND LOWER(role) IN ('admin', 'superadmin') LIMIT 1",
          [usernameInput, usernameInput]
        );
        if (rows && rows.length > 0) {
          user = rows[0];
        } else {
          // Cross-role verification: Check if user exists with another role
          const [crossRows] = await db.query(
            "SELECT user_id, username, email, role FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?) LIMIT 1",
            [usernameInput, usernameInput]
          );
          if (crossRows && crossRows.length > 0) {
            const foundRole = crossRows[0].role || "User";
            return res.status(403).json({
              success: false,
              error: "unauthorized_role",
              message: "Unauthorized: Access restricted to Administrators only. Please use the correct login portal."
            });
          }
        }
      } catch (dbErr) {
        console.error("[admin-login] Database query error:", dbErr.message);
      } finally {
        await db.end();
      }
    }

    // Verify password against DB user hash (no hardcoded fallback credential)
    let passwordValid = false;
    if (user && user.password) {
      passwordValid = verifyPassword(passwordInput, user.password);
    }

    if (!passwordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid administrative credentials."
      });
    }

    // Record real last_login_at and admin_login audit event (non-blocking)
    try {
      const logDb = await getDbConnection();
      if (logDb) {
        await logDb.execute("UPDATE users SET last_login_at = NOW() WHERE user_id = ?", [user.user_id]).catch(() => {});
        await recordAuditLog(logDb, { user_id: user.user_id, username: user.username, role: user.role }, "admin_login", "user", user.user_id, { portal: "admin" }, req);
        await logDb.end();
      }
    } catch (_) {}

    // Authentication Success - set signed HttpOnly admin session cookie
    const sessionSecret = process.env.SESSION_SECRET || process.env.RAZORPAY_KEY_SECRET || "mt_session_hmac_key_2026";
    const resolvedAdminRole = String(user.role || "").toLowerCase() === "superadmin" ? "superadmin" : "admin";
    const sessionPayload = {
      user_id: user.user_id || 1,
      username: user.username || "admin",
      email: user.email || "admin@multitherapy.org",
      role: resolvedAdminRole,
      sv: Number(user.session_version || 1),
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000
    };
    const encodedSession = Buffer.from(JSON.stringify(sessionPayload)).toString("base64url");
    const sessionSig = crypto.createHmac("sha256", sessionSecret).update(encodedSession).digest("base64url");
    const proto = (req && req.headers && req.headers["x-forwarded-proto"]) || "";
    const secureFlag = proto.includes("https") ? "; Secure" : "";
    res.setHeader(
      "Set-Cookie",
      `mt_session=${encodeURIComponent(encodedSession + "." + sessionSig)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${secureFlag}`
    );

    return res.status(200).json({
      success: true,
      message: "Authentication successful! Redirecting to Administration Dashboard...",
      redirect_url: "admin-dashboard.html",
      user: {
        user_id: user.user_id,
        username: user.username,
        email: user.email || "admin@multitherapy.org",
        name: user.doctor_name || "Multi Therapy Administrator",
        role: "admin",
        profile_photo: user.profile_photo || null
      },
      token: "mt_admin_token_" + Buffer.from(Date.now().toString()).toString("base64")
    });

  } catch (err) {
    console.error("[admin-login] Server error:", err);
    return res.status(500).json({
      success: false,
      message: "An internal error occurred during admin authentication."
    });
  }
};
