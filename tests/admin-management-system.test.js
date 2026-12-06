const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const TEST_SECRET = crypto.randomBytes(32).toString("hex");
process.env.SESSION_SECRET = TEST_SECRET;

const MOCK_PAGES = [
  { page_id: 1, slug: "index", title: "Index", category: "A. Public Pages", route_url: "/", seo_title: "Home", seo_description: "Desc", visibility: "public", status: "published", draft_content: "{\"heading\":\"Home\"}", published_content: "{\"heading\":\"Home\"}" }
];
const MOCK_REVS = [
  { revision_id: 11, page_id: 1, version_num: 1, content_json: "{\"heading\":\"Home v1\"}", seo_title: "Home", seo_description: "Desc", status: "published", created_by: "admin", note: "Initial" }
];

function createMockConn() {
  const exec = async (rawSql, params = []) => {
    const sql = rawSql.replace(/\s+/g, " ").trim();
    if (sql.includes("FROM cms_pages WHERE page_id = ?")) return [MOCK_PAGES.filter((p) => p.page_id === Number(params[0]))];
    if (sql.includes("FROM cms_page_revisions WHERE revision_id = ?")) return [MOCK_REVS.filter((r) => r.revision_id === Number(params[0]))];
    if (sql.includes("FROM cms_page_revisions WHERE page_id = ?")) return [MOCK_REVS];
    if (sql.includes("SELECT COUNT(*) AS total FROM cms_pages")) return [[{ total: MOCK_PAGES.length }]];
    if (sql.includes("FROM cms_pages")) return [MOCK_PAGES];
    if (sql.includes("FROM cms_site_settings")) return [[{ setting_key: "homepage_banner_title", setting_group: "homepage", setting_value: "Banner", is_published: 1 }]];
    if (sql.includes("FROM therapists t")) return [[{ therapist_id: 1, name: "T1", specialization: "Physio", verification_status: "pending", account_status: "active", assigned_patients: 2, total_sessions: 5 }]];
    if (sql.includes("FROM therapists WHERE therapist_id = ?")) return [[{ therapist_id: 1, name: "T1", specialization: "Physio", verification_status: "pending", account_status: "active", otp_verified: 0 }]];
    if (sql.includes("SELECT user_id, username, role, email, phone, doctor_name")) return [[{ user_id: 1, username: "admin", role: "admin", email: "admin@test.org", phone: "9876543210", doctor_name: "Multi Therapy Admin", designation: "Chief Admin", bio: "Platform lead", profile_photo: null, account_status: "active", is_verified: 1, last_login_at: "2026-12-05", created_at: "2026-10-01" }]];
    if (sql.includes("SELECT user_id, password FROM users")) return [[{ user_id: 1, password: crypto.scryptSync("CurrentPass123", "salt1234", 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString("hex") }]];
    if (sql.includes("FROM users WHERE LOWER(email)")) return [[]];
    if (sql.includes("FROM users WHERE user_id = ?")) return [[{ user_id: 2, username: "doc1", email: "doc@test", role: "Doctor" }]];
    if (sql.includes("FROM users WHERE")) return [[]];
    if (sql.includes("FROM payments WHERE")) return [[{ payment_id: 1, payment_code: "PAY-1", user_id: 10, amount: 100, currency: "INR", status: "captured", razorpay_order_id: "=cmd|calc", razorpay_payment_id: "pay_1", created_at: "2026-12-03" }]];
    if (sql.includes("FROM admin_audit_logs")) return [[{ log_id: 1, admin_username: "admin", admin_role: "admin", action: "test", created_at: "2026-12-03" }]];
    if (sql.includes("SELECT COUNT(*) AS total FROM")) return [[{ total: 1 }]];
    return [{ insertId: 10, affectedRows: 1 }];
  };
  return { query: exec, execute: exec, end: async () => {} };
}

const mysqlPath = require.resolve("mysql2/promise");
require.cache[mysqlPath] = {
  id: mysqlPath, filename: mysqlPath, loaded: true,
  exports: { createConnection: async () => createMockConn() }
};

const adminStatsHandler = require("../api/admin-stats");
const { sanitizeCmsHtml } = require("../lib/admin-cms-api");

function signCookie(payload) {
  const encoded = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 3600_000 })).toString("base64url");
  const sig = crypto.createHmac("sha256", TEST_SECRET).update(encoded).digest("base64url");
  return `mt_session=${encodeURIComponent(`${encoded}.${sig}`)}`;
}

async function callApi(url, { method = "GET", query = {}, body = {}, cookie = "" } = {}) {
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
  await adminStatsHandler(req, res);
  return { status, body: payload, headers };
}

const COOKIE_PATIENT = signCookie({ user_id: 10, username: "pat", role: "Patient" });
const COOKIE_ADMIN = signCookie({ user_id: 1, username: "admin", role: "admin" });
const COOKIE_SUPERADMIN = signCookie({ user_id: 1, username: "superadmin", role: "superadmin" });

test("Unauthorized & non-admin roles blocked (401/403) across all new Admin endpoints", async () => {
  for (const [url, action] of [
    ["/api/admin/pages", "pages"],
    ["/api/admin/content", "content"],
    ["/api/admin/therapists", "admin-therapists"],
    ["/api/admin/hospitals", "hospitals"],
    ["/api/admin/audit-logs", "audit-logs"],
    ["/api/admin/settings", "settings"],
    ["/api/admin/broadcast", "broadcast"],
    ["/api/admin/reports", "reports"]
  ]) {
    assert.equal((await callApi(url, { query: { action } })).status, 401);
    assert.equal((await callApi(url, { query: { action }, cookie: COOKIE_PATIENT })).status, 403);
  }
  assert.equal((await callApi("/api/cms/public", { query: { action: "cms-public" } })).status, 200);
});

test("Super Admin required for security settings & admin role escalation", async () => {
  const readAsAdmin = await callApi("/api/admin/settings", { query: { action: "settings" }, cookie: COOKIE_ADMIN });
  assert.equal(readAsAdmin.status, 200);
  assert.equal(readAsAdmin.body.is_super_admin, false);

  const writeAsAdmin = await callApi("/api/admin/settings", {
    method: "PUT", query: { action: "settings" },
    body: { settings: [{ setting_key: "maintenance_mode", setting_value: "off" }] },
    cookie: COOKIE_ADMIN
  });
  assert.equal(writeAsAdmin.status, 403);

  const escalateAsAdmin = await callApi("/api/admin/users", {
    method: "PUT", query: { action: "users" },
    body: { user_id: 2, role: "Admin" },
    cookie: COOKIE_ADMIN
  });
  assert.equal(escalateAsAdmin.status, 403);

  const writeAsSuper = await callApi("/api/admin/settings", {
    method: "PUT", query: { action: "settings" },
    body: { settings: [{ setting_key: "maintenance_mode", setting_value: "off" }] },
    cookie: COOKIE_SUPERADMIN
  });
  assert.equal(writeAsSuper.status, 200);
});

test("CMS sanitization strips scripts/XSS and pages publish/restore work", async () => {
  const cleaned = sanitizeCmsHtml('<p>Hello</p><script>alert(1)</script><img src=x onerror="evil()"><a href="javascript:alert(2)">x</a>');
  assert.equal(cleaned.includes("<script"), false);
  assert.equal(cleaned.includes("onerror"), false);
  assert.equal(cleaned.includes("javascript:"), false);
  assert.equal(cleaned.includes("<p>Hello</p>"), true);

  assert.equal((await callApi("/api/admin/pages", { method: "PUT", query: { action: "pages" }, body: { page_id: 1, content: { heading: "Updated" } }, cookie: COOKIE_ADMIN })).status, 200);
  assert.equal((await callApi("/api/admin/pages", { method: "POST", query: { action: "pages" }, body: { action: "publish", page_id: 1 }, cookie: COOKIE_ADMIN })).status, 200);
  assert.equal((await callApi("/api/admin/pages", { method: "POST", query: { action: "pages" }, body: { action: "restore", page_id: 1, revision_id: 11 }, cookie: COOKIE_ADMIN })).status, 200);
});

test("CSV report export neutralizes spreadsheet formula injection", async () => {
  const csvRes = await callApi("/api/admin/reports", {
    method: "GET",
    query: { action: "reports", type: "payments", format: "csv" },
    cookie: COOKIE_ADMIN
  });
  assert.equal(csvRes.status, 200);
  assert.equal(csvRes.body.includes("\"'=cmd|calc\""), true);
});

test("/api/admin/profile enforces 401/403, updates profile, and verifies password changes", async () => {
  assert.equal((await callApi("/api/admin/profile", { query: { action: "admin-profile" } })).status, 401);
  assert.equal((await callApi("/api/admin/profile", { query: { action: "admin-profile" }, cookie: COOKIE_PATIENT })).status, 403);

  const prof = await callApi("/api/admin/profile", { query: { action: "admin-profile" }, cookie: COOKIE_ADMIN });
  assert.equal(prof.status, 200);
  assert.equal(prof.body.profile.password, undefined);
  assert.equal(prof.body.profile.admin_id, "ADM-0001");

  const upd = await callApi("/api/admin/profile", {
    method: "PUT",
    query: { action: "admin-profile" },
    body: { full_name: "Admin Updated", email: "admin@test.org", phone: "+91 9876543210", designation: "Director", bio: "Clinical ops" },
    cookie: COOKIE_ADMIN
  });
  assert.equal(upd.status, 200);

  // Weak password rejected
  assert.equal((await callApi("/api/admin/profile", {
    method: "POST", query: { action: "admin-profile" },
    body: { action: "change-password", current_password: "x", new_password: "weak", confirm_password: "weak" },
    cookie: COOKIE_ADMIN
  })).status, 400);

  // Wrong current password rejected
  assert.equal((await callApi("/api/admin/profile", {
    method: "POST", query: { action: "admin-profile" },
    body: { action: "change-password", current_password: "WrongPass1", new_password: "NewPassword1", confirm_password: "NewPassword1" },
    cookie: COOKIE_ADMIN
  })).status, 401);
});
