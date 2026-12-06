const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const dns = require("node:dns");
const https = require("node:https");
const { EventEmitter } = require("node:events");

const TEST_SECRET = crypto.randomBytes(32).toString("hex");
process.env.SESSION_SECRET = TEST_SECRET;
process.env.RAZORPAY_KEY_SECRET = TEST_SECRET;
process.env.RESEND_API_KEY = "re_test_mock_key";

let mockResendResponse = { statusCode: 200, body: { id: "email_mock_123" } };

dns.promises.resolveMx = async (domain) => {
  if (domain === "nomx.invalid") {
    const err = new Error(`queryMx ENODATA ${domain}`);
    err.code = "ENODATA";
    throw err;
  }
  return [{ exchange: `mail.${domain}`, priority: 10 }];
};

https.request = (_url, _opts, cb) => {
  const req = new EventEmitter();
  req.write = () => {};
  req.end = () => {
    const res = new EventEmitter();
    res.statusCode = mockResendResponse.statusCode;
    cb(res);
    process.nextTick(() => {
      res.emit("data", JSON.stringify(mockResendResponse.body));
      res.emit("end");
    });
  };
  return req;
};

function scryptHash(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(pw, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt:32768:8:1$${salt}$${derived.toString("hex")}`;
}

const USERS = [
  { user_id: 1, username: "superadmin", password: scryptHash("SuperPass1"), role: "SuperAdmin", email: "super@test.org", doctor_name: "Super Admin", session_version: 1, account_status: "active", is_verified: 1 },
  { user_id: 2, username: "admin2", password: scryptHash("AdminPass1"), role: "Admin", email: "admin2@test.org", doctor_name: "Admin Two", session_version: 1, account_status: "active", is_verified: 1 },
  { user_id: 3, username: "admin_nomx", password: scryptHash("AdminPass1"), role: "Admin", email: "admin@nomx.invalid", doctor_name: "Admin NoMX", session_version: 1, account_status: "active", is_verified: 1 },
  { user_id: 10, username: "patient1", password: scryptHash("PatPass1"), role: "Patient", email: "pat@test.org", session_version: 1 }
];
const SETUP_TOKENS = [];
const RESET_OTPS = [];

function createStatefulMockConn() {
  const exec = async (rawSql, params = []) => {
    const sql = rawSql.replace(/\s+/g, " ").trim();
    if (sql.startsWith("CREATE TABLE") || sql.startsWith("ALTER TABLE")) return [{ affectedRows: 0 }];
    if (sql.startsWith("INSERT INTO admin_audit_logs")) return [{ insertId: 1, affectedRows: 1 }];

    if (sql.includes("FROM users WHERE (LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)) AND LOWER(role) IN")) {
      const q = String(params[0] || "").toLowerCase();
      return [USERS.filter((u) => (u.username.toLowerCase() === q || u.email.toLowerCase() === q) && ["admin", "superadmin"].includes(u.role.toLowerCase()))];
    }
    if (sql.includes("FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)")) {
      const e = String(params[0] || "").toLowerCase(), un = String(params[1] || "").toLowerCase();
      return [USERS.filter((u) => u.email.toLowerCase() === e || u.username.toLowerCase() === un)];
    }
    if (sql.includes("INSERT INTO users (username, password, role, email, doctor_name")) {
      const id = USERS.length + 100;
      USERS.push({ user_id: id, username: params[0], password: params[1], role: params[2], email: params[3], doctor_name: params[4], account_status: "pending_setup", is_verified: 0, session_version: 1 });
      return [{ insertId: id, affectedRows: 1 }];
    }
    if (sql.includes("FROM users WHERE user_id = ?")) {
      return [USERS.filter((u) => u.user_id === Number(params[0]))];
    }
    if (sql.startsWith("UPDATE admin_setup_tokens SET used_at = NOW() WHERE user_id = ?")) {
      SETUP_TOKENS.filter((t) => t.user_id === Number(params[0]) && !t.used_at).forEach((t) => { t.used_at = new Date().toISOString(); });
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith("UPDATE admin_setup_tokens SET used_at = NOW() WHERE token_id = ?")) {
      const t = SETUP_TOKENS.find((x) => x.token_id === Number(params[0]));
      if (t) t.used_at = new Date().toISOString();
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith("INSERT INTO admin_setup_tokens")) {
      const tid = SETUP_TOKENS.length + 1;
      SETUP_TOKENS.push({ token_id: tid, user_id: Number(params[0]), token_hash: params[1], expires_at: Number(params[2]), created_by: params[3], used_at: null });
      return [{ insertId: tid, affectedRows: 1 }];
    }
    if (sql.includes("FROM admin_setup_tokens t JOIN users u")) {
      const th = params[0];
      const t = SETUP_TOKENS.find((x) => x.token_hash === th);
      if (!t) return [[]];
      const u = USERS.find((x) => x.user_id === t.user_id);
      return [[{ ...t, username: u.username, email: u.email, doctor_name: u.doctor_name, role: u.role }]];
    }
    if (sql.startsWith("UPDATE users SET password = ?, account_status = 'active'")) {
      const u = USERS.find((x) => x.user_id === Number(params[1]));
      if (u) { u.password = params[0]; u.account_status = "active"; u.is_verified = 1; u.session_version = (u.session_version || 1) + 1; }
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith("UPDATE users SET password = ?, session_version = ? WHERE user_id = ?")) {
      const u = USERS.find((x) => x.user_id === Number(params[2]));
      if (u) { u.password = params[0]; u.session_version = Number(params[1]); }
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith("UPDATE users SET password = ?, session_version = COALESCE(session_version, 1) + 1 WHERE user_id = ?")) {
      const u = USERS.find((x) => x.user_id === Number(params[1]));
      if (u) { u.password = params[0]; u.session_version = (u.session_version || 1) + 1; }
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("SELECT created_at FROM password_reset_otps WHERE email = ?")) {
      return [RESET_OTPS.filter((r) => r.email === params[0])];
    }
    if (sql.startsWith("REPLACE INTO password_reset_otps") || sql.startsWith("INSERT INTO password_reset_otps")) {
      const idx = RESET_OTPS.findIndex((r) => r.email === params[0]);
      const rec = { email: params[0], user_id: Number(params[1]), role: params[2], otp_hash: params[3], reset_token: params[4], verified_token: null, expires_at: Number(params[5]), attempts: 0, created_at: Number(params[6]) };
      if (idx >= 0) RESET_OTPS[idx] = rec; else RESET_OTPS.push(rec);
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("FROM password_reset_otps WHERE reset_token = ?")) {
      return [RESET_OTPS.filter((r) => r.reset_token === params[0])];
    }
    if (sql.startsWith("UPDATE password_reset_otps SET attempts = ?")) {
      const r = RESET_OTPS.find((x) => x.email === params[1]);
      if (r) r.attempts = Number(params[0]);
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith("UPDATE password_reset_otps SET verified_token = ?")) {
      const r = RESET_OTPS.find((x) => x.email === params[1]);
      if (r) { r.verified_token = params[0]; r.otp_hash = ""; }
      return [{ affectedRows: 1 }];
    }
    if (sql.includes("FROM password_reset_otps WHERE verified_token = ?")) {
      return [RESET_OTPS.filter((r) => r.verified_token === params[0])];
    }
    if (sql.startsWith("DELETE FROM password_reset_otps WHERE email = ?")) {
      const i = RESET_OTPS.findIndex((r) => r.email === params[0]);
      if (i >= 0) RESET_OTPS.splice(i, 1);
      return [{ affectedRows: 1 }];
    }
    return [[]];
  };
  return { query: exec, execute: exec, end: async () => {} };
}

const mysqlPath = require.resolve("mysql2/promise");
require.cache[mysqlPath] = {
  id: mysqlPath, filename: mysqlPath, loaded: true,
  exports: { createConnection: async () => createStatefulMockConn() }
};

const adminStatsHandler = require("../api/admin-stats");
const adminLoginHandler = require("../api/admin-login");
const recovery = require("../lib/password-recovery");

function signCookie(payload) {
  const encoded = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 3600_000 })).toString("base64url");
  const sig = crypto.createHmac("sha256", TEST_SECRET).update(encoded).digest("base64url");
  return `mt_session=${encodeURIComponent(`${encoded}.${sig}`)}`;
}

async function call(handler, { method = "GET", url = "/", query = {}, body = {}, cookie = "" } = {}) {
  const req = { method, url, query, body, headers: cookie ? { cookie } : {} };
  let status = 200, payload = null;
  const headers = {};
  const res = {
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(c) { status = c; return this; },
    json(d) { payload = d; return this; },
    send(d) { payload = d; return this; },
    end() { return this; }
  };
  await handler(req, res);
  return { status, body: payload, headers };
}

test("First-time Admin password creation: Super Admin invite, token verification, one-time use, and RBAC", async () => {
  const superCookie = signCookie({ user_id: 1, username: "superadmin", role: "superadmin", sv: 1 });
  const regularAdminCookie = signCookie({ user_id: 2, username: "admin2", role: "admin", sv: 1 });
  const patCookie = signCookie({ user_id: 10, username: "patient1", role: "patient", sv: 1 });

  // Public & regular Admin & Patient cannot issue setup invites
  assert.equal((await call(adminStatsHandler, { method: "POST", url: "/api/admin/setup-password?action=invite", query: { action: "setup-password", op: "invite" }, body: { email: "newadmin@test.org", username: "newadmin" } })).status, 401);
  assert.equal((await call(adminStatsHandler, { method: "POST", url: "/api/admin/setup-password?action=invite", query: { action: "setup-password", op: "invite" }, body: { email: "newadmin@test.org", username: "newadmin" }, cookie: patCookie })).status, 403);
  assert.equal((await call(adminStatsHandler, { method: "POST", url: "/api/admin/setup-password?action=invite", query: { action: "setup-password", op: "invite" }, body: { email: "newadmin@test.org", username: "newadmin" }, cookie: regularAdminCookie })).status, 403);

  // Super Admin creates one-time setup token
  const inv = await call(adminStatsHandler, {
    method: "POST", url: "/api/admin/setup-password", query: { action: "setup-password", op: "invite" },
    body: { action: "invite", username: "newadmin", email: "newadmin@test.org", full_name: "New Admin", role: "Admin" },
    cookie: superCookie
  });
  assert.equal(inv.status, 201);
  const token = inv.body.setup_token;
  assert.ok(token);

  // Verify token returns non-sensitive identity info
  const ver = await call(adminStatsHandler, { method: "GET", url: "/api/admin/setup-password", query: { action: "setup-password", token } });
  assert.equal(ver.status, 200);
  assert.equal(ver.body.valid, true);
  assert.equal(ver.body.password, undefined);

  // Wrong email fails identity verification (403)
  assert.equal((await call(adminStatsHandler, {
    method: "POST", url: "/api/admin/setup-password", query: { action: "setup-password" },
    body: { token, email: "wrong@test.org", password: "StrongPass1", confirm_password: "StrongPass1" }
  })).status, 403);

  // Matching email + strong password succeeds (200)
  const done = await call(adminStatsHandler, {
    method: "POST", url: "/api/admin/setup-password", query: { action: "setup-password" },
    body: { token, email: "newadmin@test.org", password: "StrongPass1", confirm_password: "StrongPass1" }
  });
  assert.equal(done.status, 200);

  // One-time token reuse rejected (400)
  assert.equal((await call(adminStatsHandler, { method: "GET", url: "/api/admin/setup-password", query: { action: "setup-password", token } })).status, 400);

  // Login using newly created Admin password succeeds
  const loginRes = await call(adminLoginHandler, {
    method: "POST", url: "/api/admin-login",
    body: { username: "newadmin", password: "StrongPass1" }
  });
  assert.equal(loginRes.status, 200);
});

test("Admin Forgot Password: OTP verification, wrong/expired OTP, role boundary, and login with new password", async () => {
  // Patient portal must NOT trigger OTP record for Admin account
  await call(recovery.handleForgotPasswordRequest, {
    method: "POST", url: "/api/forgot-password",
    body: { identifier: "admin2@test.org", portal: "patient" }
  });
  assert.equal(RESET_OTPS.length, 0);

  // Admin portal generates OTP record for Admin account
  const fRes = await call(recovery.handleForgotPasswordRequest, {
    method: "POST", url: "/api/forgot-password",
    body: { identifier: "admin2@test.org", portal: "admin" }
  });
  assert.equal(fRes.status, 200);
  assert.equal(RESET_OTPS.length, 1);

  // Inject known OTP hash to test incorrect vs expired vs valid OTP cleanly
  const knownOtp = "654321";
  RESET_OTPS[0].otp_hash = crypto.createHash("sha256").update(knownOtp).digest("hex");

  // Incorrect OTP -> 400
  const badOtp = await call(recovery.handleVerifyResetOtp, {
    method: "POST", url: "/api/verify-reset-otp",
    body: { reset_token: RESET_OTPS[0].reset_token, otp_code: "000000" }
  });
  assert.equal(badOtp.status, 400);
  assert.equal(RESET_OTPS[0].attempts, 1);

  // Expired OTP -> 400 and deletes expired record
  const savedRec = { ...RESET_OTPS[0] };
  RESET_OTPS[0].expires_at = Date.now() - 5000;
  const expOtp = await call(recovery.handleVerifyResetOtp, {
    method: "POST", url: "/api/verify-reset-otp",
    body: { reset_token: savedRec.reset_token, otp_code: knownOtp }
  });
  assert.equal(expOtp.status, 400);
  assert.equal(RESET_OTPS.length, 0);

  // Restore valid non-expired OTP record and verify
  RESET_OTPS.push(savedRec);
  const okOtp = await call(recovery.handleVerifyResetOtp, {
    method: "POST", url: "/api/verify-reset-otp",
    body: { reset_token: RESET_OTPS[0].reset_token, otp_code: knownOtp }
  });
  assert.equal(okOtp.status, 200);
  const vToken = okOtp.body.verified_token;

  // Unauthorized portal reset attempt (missing portal=admin) -> 403
  assert.equal((await call(recovery.handleResetPassword, {
    method: "POST", url: "/api/reset-password",
    body: { verified_token: vToken, password: "ResetPass99", confirm_password: "ResetPass99" }
  })).status, 403);

  // Authorized Admin reset -> 200 + increments session_version
  const oldSv = USERS.find((u) => u.user_id === 2).session_version;
  const okReset = await call(recovery.handleResetPassword, {
    method: "POST", url: "/api/reset-password",
    body: { verified_token: vToken, portal: "admin", password: "ResetPass99", confirm_password: "ResetPass99" }
  });
  assert.equal(okReset.status, 200);
  assert.equal(USERS.find((u) => u.user_id === 2).session_version, oldSv + 1);

  // Old password rejected, new password succeeds
  assert.equal((await call(adminLoginHandler, { method: "POST", url: "/api/admin-login", body: { username: "admin2", password: "AdminPass1" } })).status, 401);
  assert.equal((await call(adminLoginHandler, { method: "POST", url: "/api/admin-login", body: { username: "admin2", password: "ResetPass99" } })).status, 200);
});

test("Admin Forgot Password enforces MX check, provider acceptance, and zero OTP leakage", async () => {
  // 1. Domain with no MX record -> 422
  const noMxRes = await call(recovery.handleForgotPasswordRequest, {
    method: "POST", url: "/api/forgot-password",
    body: { identifier: "admin@nomx.invalid", portal: "admin" }
  });
  assert.equal(noMxRes.status, 422);
  assert.equal(noMxRes.body.success, false);
  assert.equal(noMxRes.body.reset_token, undefined);

  // 2. Resend rejects send (403) -> 502 and cleans up OTP record
  mockResendResponse = { statusCode: 403, body: { message: "The resend domain is not verified." } };
  const rejRes = await call(recovery.handleForgotPasswordRequest, {
    method: "POST", url: "/api/forgot-password",
    body: { identifier: "admin2@test.org", portal: "admin" }
  });
  assert.equal(rejRes.status, 502);
  assert.equal(rejRes.body.success, false);
  assert.equal(rejRes.body.reset_token, undefined);
  assert.equal(RESET_OTPS.length, 0);

  // 3. Missing RESEND_API_KEY -> 503 and cleans up OTP record
  const prevKey = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  const noKeyRes = await call(recovery.handleForgotPasswordRequest, {
    method: "POST", url: "/api/forgot-password",
    body: { identifier: "admin2@test.org", portal: "admin" }
  });
  process.env.RESEND_API_KEY = prevKey;
  mockResendResponse = { statusCode: 200, body: { id: "email_mock_123" } };
  assert.equal(noKeyRes.status, 503);
  assert.equal(noKeyRes.body.success, false);
  assert.equal(RESET_OTPS.length, 0);
});

test("Change Password invalidates old session_version tokens", async () => {
  const curSv = USERS.find((u) => u.user_id === 2).session_version;
  const staleCookie = signCookie({ user_id: 2, username: "admin2", role: "admin", sv: curSv });

  const chg = await call(adminStatsHandler, {
    method: "POST", url: "/api/admin/profile", query: { action: "admin-profile" },
    body: { action: "change-password", current_password: "ResetPass99", new_password: "ChangedPass2", confirm_password: "ChangedPass2" },
    cookie: staleCookie
  });
  assert.equal(chg.status, 200);

  // Re-using old staleCookie (old sv) must fail with 401
  const staleRetry = await call(adminStatsHandler, {
    method: "POST", url: "/api/admin/profile", query: { action: "admin-profile" },
    body: { action: "change-password", current_password: "ChangedPass2", new_password: "ChangedPass3", confirm_password: "ChangedPass3" },
    cookie: staleCookie
  });
  assert.equal(staleRetry.status, 401);
});
