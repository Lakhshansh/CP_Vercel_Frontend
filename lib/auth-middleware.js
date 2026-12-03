// Shared server-side Authentication, Session Verification, RBAC & Ownership Middleware
// Used across /api/patients, /api/appointments, /api/profile, and /api/therapists
const crypto = require("crypto");

const ADMIN_ROLES = new Set(["admin", "superadmin", "super_admin", "administrator"]);
const CLINICAL_ROLES = new Set(["admin", "doctor", "therapist"]);
const ALLOWED_ORIGINS = new Set([
  "https://www.eidbc.com",
  "https://eidbc.com"
]);

function isAllowedOrigin(origin) {
  if (!origin || typeof origin !== "string") return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  return false;
}

function applyCorsHeaders(req, res, methods = "GET,OPTIONS,POST,PUT,DELETE", extraHeaders = "") {
  const origin = req && req.headers && req.headers.origin;
  if (isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  } else {
    res.setHeader("Access-Control-Allow-Origin", "https://www.eidbc.com");
  }
  res.setHeader("Access-Control-Allow-Methods", methods);
  const baseHeaders = "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization";
  res.setHeader("Access-Control-Allow-Headers", extraHeaders ? `${baseHeaders}, ${extraHeaders}` : baseHeaders);
}

function getSessionSecret() {
  return process.env.SESSION_SECRET || process.env.RAZORPAY_KEY_SECRET || "mt_session_hmac_key_2026";
}

function normalizeRole(rawRole) {
  const r = String(rawRole || "").trim().toLowerCase();
  if (!r) return "";
  if (ADMIN_ROLES.has(r)) return "admin";
  if (r === "doctor" || r === "practitioner") return "doctor";
  if (r === "therapist" || r === "physiotherapist") return "therapist";
  if (r === "patient") return "patient";
  return r;
}

/**
 * Verifies an HMAC-SHA256 signed mt_session token (<base64urlPayload>.<base64urlSig>).
 * Rejects malformed, tampered, or expired tokens.
 */
function verifyMtSessionToken(rawToken) {
  try {
    if (!rawToken || typeof rawToken !== "string") return null;
    const token = rawToken.trim();
    const dotIdx = token.indexOf(".");
    if (dotIdx <= 0 || dotIdx === token.length - 1) return null;

    const encoded = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    if (!encoded || !sig || sig.includes(".")) return null;

    const expected = crypto.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
    if (sig.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;

    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed || !parsed.user_id) return null;
    if (parsed.exp && Date.now() > Number(parsed.exp)) return null;

    return {
      ...parsed,
      user_id: Number(parsed.user_id),
      role: normalizeRole(parsed.role),
      rawRole: parsed.role || ""
    };
  } catch (_) {
    return null;
  }
}

/**
 * Extracts and verifies ONLY cryptographic server-issued sessions:
 * 1. HttpOnly mt_session cookie
 * 2. Optional signed Authorization: Bearer <mt_session_token>
 * Never trusts client-supplied user_id, doctor_id, role, or unverified headers/query params.
 */
function verifyMtSession(req) {
  try {
    const headers = (req && req.headers) || {};
    const cookieHeader = headers.cookie || "";
    const match = cookieHeader.match(/(?:^|;\s*)mt_session=([^;]+)/);
    if (match && match[1]) {
      const cookieToken = decodeURIComponent(match[1].trim());
      const fromCookie = verifyMtSessionToken(cookieToken);
      if (fromCookie) return fromCookie;
    }

    const authHeader = (headers.authorization || headers["x-authorization"] || "").toString();
    if (authHeader.startsWith("Bearer ")) {
      const bearerToken = authHeader.slice(7).trim();
      const fromBearer = verifyMtSessionToken(bearerToken);
      if (fromBearer) return fromBearer;
    }

    return null;
  } catch (_) {
    return null;
  }
}

/**
 * Enforces authentication (HTTP 401) and optional role allowlist (HTTP 403).
 * Returns verified session object or null (after writing response).
 */
function requireAuth(req, res, allowedRoles = null, customMessages = {}) {
  const sessionUser = verifyMtSession(req);
  if (!sessionUser || !sessionUser.user_id || !Number.isFinite(sessionUser.user_id)) {
    res.status(401).json({
      success: false,
      error: "unauthorized",
      message: customMessages.unauthorized || "Authentication required. Please log in with a valid session."
    });
    return null;
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
    const allowedNormalized = allowedRoles.map((r) => normalizeRole(r));
    if (!allowedNormalized.includes(sessionUser.role)) {
      res.status(403).json({
        success: false,
        error: "forbidden",
        message: customMessages.forbidden || "Forbidden: You do not have permission to perform this action."
      });
      return null;
    }
  }

  return sessionUser;
}

/**
 * Resolves all patient_id, doctor_id, and therapist_id records linked to authUser.user_id.
 * Ownership is always derived server-side from the authenticated user_id.
 */
async function resolveOwnedProfileIds(conn, authUser) {
  const out = { patientIds: [], doctorIds: [], therapistIds: [] };
  if (!conn || !authUser || !authUser.user_id) return out;

  try {
    const [pRows] = await conn.query("SELECT patient_id FROM patients WHERE user_id = ?", [authUser.user_id]);
    out.patientIds = (pRows || []).map((r) => Number(r.patient_id)).filter(Number.isFinite);
  } catch (_) {}

  try {
    const [dRows] = await conn.query("SELECT doctor_id FROM doctors WHERE user_id = ?", [authUser.user_id]);
    out.doctorIds = (dRows || []).map((r) => Number(r.doctor_id)).filter(Number.isFinite);
  } catch (_) {}

  try {
    const [tRows] = await conn.query("SELECT therapist_id FROM therapists WHERE user_id = ?", [authUser.user_id]);
    out.therapistIds = (tRows || []).map((r) => Number(r.therapist_id)).filter(Number.isFinite);
  } catch (_) {}

  return out;
}

module.exports = {
  ADMIN_ROLES,
  CLINICAL_ROLES,
  isAllowedOrigin,
  applyCorsHeaders,
  normalizeRole,
  verifyMtSessionToken,
  verifyMtSession,
  requireAuth,
  resolveOwnedProfileIds
};
