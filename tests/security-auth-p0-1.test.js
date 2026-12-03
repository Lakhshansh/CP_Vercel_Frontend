const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

// Ephemeral test-only signing secret (never uses or exposes real secrets)
const TEST_SECRET = crypto.randomBytes(32).toString("hex");
process.env.SESSION_SECRET = TEST_SECRET;
process.env.RAZORPAY_KEY_SECRET = TEST_SECRET;

// Seed realistic in-memory mock tables (zero real DB connections or mutations)
const MOCK_USERS = [
  { user_id: 1, username: "admin", role: "admin", email: "admin@example.test", phone: "9000000001" },
  { user_id: 10, username: "patient_a", role: "patient", email: "pata@example.test", phone: "9000000010" },
  { user_id: 11, username: "patient_b", role: "patient", email: "patb@example.test", phone: "9000000011" },
  { user_id: 20, username: "doctor_a", role: "doctor", email: "doca@example.test", phone: "9000000020", doctor_name: "Dr. Alice" },
  { user_id: 21, username: "doctor_b", role: "doctor", email: "docb@example.test", phone: "9000000021", doctor_name: "Dr. Bob" },
  { user_id: 30, username: "therapist_a", role: "therapist", email: "thera@example.test", phone: "9000000030" }
];

const MOCK_PATIENTS = [
  { patient_id: 101, user_id: 10, name: "Patient A", age: 8, gender: "Male", contact: "9111111110", email: "pata@example.test" },
  { patient_id: 102, user_id: 11, name: "Patient B", age: 9, gender: "Female", contact: "9111111111", email: "patb@example.test" }
];

const MOCK_DOCTORS = [
  { doctor_id: 201, user_id: 20, name: "Dr. Alice", specialization: "Pediatric Neuro", contact: "9222222220", email: "doca@example.test", consultation_fee: 1500, verification_status: "Verified", otp_verified: 1 },
  { doctor_id: 202, user_id: 21, name: "Dr. Bob", specialization: "Orthopedics", contact: "9222222221", email: "docb@example.test", consultation_fee: 1800, verification_status: "Verified", otp_verified: 1 }
];

const MOCK_THERAPISTS = [
  { therapist_id: 301, user_id: 30, name: "Therapist One", specialization: "Physiotherapy", contact: "9333333330", email: "thera@example.test", otp_verified: 1 }
];

const MOCK_APPOINTMENTS = [
  {
    appointment_id: 501, patient_id: 101, doctor_id: 201, user_id: 10,
    appointment_date: "2026-12-10", appointment_time: "10:00",
    reason: "Assessment", status: "Paid – Pending Doctor Approval", payment_status: "Paid",
    consultation_fee: 1500, razorpay_order_id: "order_501", razorpay_payment_id: "pay_501"
  },
  {
    appointment_id: 502, patient_id: 102, doctor_id: 202, user_id: 11,
    appointment_date: "2026-12-11", appointment_time: "11:00",
    reason: "Followup", status: "Paid – Pending Doctor Approval", payment_status: "Paid",
    consultation_fee: 1800, razorpay_order_id: "order_502", razorpay_payment_id: "pay_502"
  }
];

function createMockConnection() {
  const exec = async (rawSql, params = []) => {
    const sql = rawSql.replace(/\s+/g, " ").trim();

    if (sql.startsWith("ALTER TABLE") || sql.startsWith("CREATE TABLE")) return [{ affectedRows: 0 }];
    if (sql.includes("FROM patients WHERE user_id = ?")) {
      const uid = Number(params[0]);
      return [MOCK_PATIENTS.filter((p) => p.user_id === uid)];
    }
    if (sql.includes("FROM patients WHERE patient_id = ?")) {
      const pid = Number(params[0]);
      return [MOCK_PATIENTS.filter((p) => p.patient_id === pid)];
    }
    if (sql.includes("FROM patients WHERE patient_id IN")) {
      return [[{ cnt: params.length }]];
    }
    if (sql.includes("FROM patients ORDER BY")) {
      return [MOCK_PATIENTS];
    }
    if (sql.includes("FROM doctors WHERE user_id = ?")) {
      const uid = Number(params[0]);
      return [MOCK_DOCTORS.filter((d) => d.user_id === uid)];
    }
    if (sql.includes("FROM doctors WHERE doctor_id = ?")) {
      const did = Number(params[0]);
      return [MOCK_DOCTORS.filter((d) => d.doctor_id === did)];
    }
    if (sql.includes("FROM doctors d LEFT JOIN users u")) {
      return [MOCK_DOCTORS.map((d) => ({ ...d, hospital_name: "Test Hospital", clinic_address: "City", city: "Jaipur" }))];
    }
    if (sql.includes("FROM therapists WHERE user_id = ?")) {
      const uid = Number(params[0]);
      return [MOCK_THERAPISTS.filter((t) => t.user_id === uid)];
    }
    if (sql.includes("FROM therapists WHERE therapist_id = ?")) {
      const tid = Number(params[0]);
      return [MOCK_THERAPISTS.filter((t) => t.therapist_id === tid)];
    }
    if (sql.includes("FROM therapists t LEFT JOIN users u")) {
      return [MOCK_THERAPISTS];
    }
    if (sql.includes("SELECT COUNT(*) AS cnt FROM")) {
      return [[{ cnt: 1 }]];
    }
    if (sql.includes("FROM users WHERE user_id = ?")) {
      const uid = Number(params[0]);
      return [MOCK_USERS.filter((u) => u.user_id === uid)];
    }
    if (sql.includes("FROM users WHERE LOWER(username) = LOWER(?)")) {
      const uname = String(params[0] || "").toLowerCase();
      return [MOCK_USERS.filter((u) => u.username.toLowerCase() === uname)];
    }
    if (sql.includes("FROM appointments a LEFT JOIN doctors d")) {
      const aid = Number(params[0]);
      const a = MOCK_APPOINTMENTS.find((x) => x.appointment_id === aid);
      if (!a) return [[]];
      const d = MOCK_DOCTORS.find((doc) => doc.doctor_id === a.doctor_id) || {};
      return [[{ ...a, doc_name: d.name, doc_contact: d.contact }]];
    }
    if (sql.includes("FROM appointments WHERE appointment_id = ?")) {
      const aid = Number(params[0]);
      return [MOCK_APPOINTMENTS.filter((x) => x.appointment_id === aid)];
    }
    if (sql.includes("FROM appointments WHERE doctor_id = ? AND appointment_date = ?")) {
      return [[]];
    }
    if (sql.includes("FROM appointments a") && sql.includes("LEFT JOIN patients p") && sql.includes("LEFT JOIN doctors d")) {
      let rows = MOCK_APPOINTMENTS.map((a) => {
        const p = MOCK_PATIENTS.find((pt) => pt.patient_id === a.patient_id) || {};
        const d = MOCK_DOCTORS.find((doc) => doc.doctor_id === a.doctor_id) || {};
        return {
          ...a,
          patient_name: p.name,
          raw_patient_phone: p.contact,
          doctor_name: d.name,
          doctor_specialization: d.specialization,
          raw_doctor_phone: d.contact,
          doctor_user_id: d.user_id
        };
      });
      if (sql.includes("AND a.appointment_id = ?")) {
        const aid = Number(params[0]);
        rows = rows.filter((r) => r.appointment_id === aid);
      } else if (sql.includes("AND (a.user_id = ?")) {
        const uid = Number(params[0]);
        rows = rows.filter((r) => r.user_id === uid);
      } else if (sql.includes("AND (d.user_id = ?")) {
        const uid = Number(params[0]);
        rows = rows.filter((r) => r.doctor_user_id === uid);
      }
      return [rows];
    }
    if (sql.includes("FROM payments WHERE appointment_id = ?")) {
      return [[{ status: "captured" }]];
    }
    if (sql.startsWith("INSERT INTO")) {
      return [{ insertId: 999, affectedRows: 1 }];
    }
    if (sql.startsWith("UPDATE ") || sql.startsWith("DELETE ")) {
      return [{ affectedRows: 1 }];
    }
    return [[]];
  };

  return {
    query: exec,
    execute: exec,
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    end: async () => {}
  };
}

// Inject mock mysql2/promise before loading handlers
const mysqlPath = require.resolve("mysql2/promise");
require.cache[mysqlPath] = {
  id: mysqlPath,
  filename: mysqlPath,
  loaded: true,
  exports: {
    createConnection: async () => createMockConnection()
  }
};

const adminStatsHandler = require("../api/admin-stats");
const appointmentsHandler = require("../api/appointments");
const profileHandler = require("../api/profile");
const loginHandler = require("../api/login");
const { handleAdminNotificationsRoute } = require("../lib/admin-notifications");
const { applyCorsHeaders } = require("../lib/auth-middleware");

function makeSignedSessionCookie(payload) {
  const full = { ...payload, exp: payload.exp || Date.now() + 3600_000 };
  const encoded = Buffer.from(JSON.stringify(full)).toString("base64url");
  const sig = crypto.createHmac("sha256", TEST_SECRET).update(encoded).digest("base64url");
  return `mt_session=${encodeURIComponent(`${encoded}.${sig}`)}`;
}

async function invoke(handler, { method = "GET", url = "/", query = {}, body = {}, headers = {}, cookie = "" } = {}) {
  const req = {
    method,
    url,
    query,
    body,
    headers: {
      ...headers,
      ...(cookie ? { cookie } : {})
    }
  };
  let statusCode = 200;
  let jsonBody = null;
  let rawBody = null;
  const resHeaders = {};
  const res = {
    setHeader(k, v) { resHeaders[k.toLowerCase()] = v; },
    status(code) { statusCode = code; return this; },
    json(data) { jsonBody = data; return this; },
    send(data) { rawBody = data; return this; },
    end() { return this; }
  };
  await handler(req, res);
  return { status: statusCode, body: jsonBody ?? rawBody, headers: resHeaders };
}

const COOKIE_PATIENT_A = makeSignedSessionCookie({ user_id: 10, username: "patient_a", role: "Patient" });
const COOKIE_DOCTOR_A = makeSignedSessionCookie({ user_id: 20, username: "doctor_a", role: "Doctor" });
const COOKIE_ADMIN = makeSignedSessionCookie({ user_id: 1, username: "admin", role: "admin" });

test("Session tokens reject tampered, expired, or spoofed headers (401)", async () => {
  const tampered = COOKIE_ADMIN.slice(0, -3) + "xxx";
  const expired = makeSignedSessionCookie({ user_id: 1, username: "admin", role: "admin", exp: Date.now() - 1000 });

  for (const badCookie of ["", tampered, expired, "admin_logged_in=true"]) {
    const r = await invoke(appointmentsHandler, {
      method: "GET",
      url: "/api/appointments?role=admin&user_id=1",
      headers: { "x-user-id": "1", "x-admin-role": "admin" },
      cookie: badCookie
    });
    assert.equal(r.status, 401);
  }
});

test("/api/patients enforces 401 unauth, strict patient ownership, and admin-only delete", async () => {
  // Unauthenticated
  assert.equal((await invoke(adminStatsHandler, { method: "GET", url: "/api/patients", query: { action: "patients" } })).status, 401);
  assert.equal((await invoke(adminStatsHandler, { method: "POST", url: "/api/patients", query: { action: "patients" }, body: { name: "X", contact: "9999999999" } })).status, 401);
  assert.equal((await invoke(adminStatsHandler, { method: "DELETE", url: "/api/patients/101", query: { action: "patients", id: "101" } })).status, 401);

  // Patient A scoped to self ONLY
  const patList = await invoke(adminStatsHandler, { method: "GET", url: "/api/patients?user_id=11", query: { action: "patients", user_id: "11" }, cookie: COOKIE_PATIENT_A });
  assert.equal(patList.status, 200);
  assert.equal(patList.body.patients.length, 1);
  assert.equal(patList.body.patients[0].patient_id, 101);

  // Patient A IDOR against Patient B -> 403
  assert.equal((await invoke(adminStatsHandler, { method: "GET", url: "/api/patients/102", query: { action: "patients", id: "102" }, cookie: COOKIE_PATIENT_A })).status, 403);
  assert.equal((await invoke(adminStatsHandler, { method: "PUT", url: "/api/patients/102", query: { action: "patients", id: "102" }, body: { name: "Hacked" }, cookie: COOKIE_PATIENT_A })).status, 403);

  // Patient A cannot create/delete patients -> 403
  assert.equal((await invoke(adminStatsHandler, { method: "POST", url: "/api/patients", query: { action: "patients" }, body: { name: "New", contact: "9888888888" }, cookie: COOKIE_PATIENT_A })).status, 403);
  assert.equal((await invoke(adminStatsHandler, { method: "DELETE", url: "/api/patients/101", query: { action: "patients", id: "101" }, cookie: COOKIE_PATIENT_A })).status, 403);

  // Doctor can list, cannot forge user_id on POST, cannot DELETE -> 403
  assert.equal((await invoke(adminStatsHandler, { method: "GET", url: "/api/patients", query: { action: "patients" }, cookie: COOKIE_DOCTOR_A })).status, 200);
  assert.equal((await invoke(adminStatsHandler, { method: "POST", url: "/api/patients", query: { action: "patients" }, body: { name: "P", contact: "9999999999", user_id: 10 }, cookie: COOKIE_DOCTOR_A })).status, 403);
  assert.equal((await invoke(adminStatsHandler, { method: "DELETE", url: "/api/patients/101", query: { action: "patients", id: "101" }, cookie: COOKIE_DOCTOR_A })).status, 403);

  // Admin can delete
  assert.equal((await invoke(adminStatsHandler, { method: "DELETE", url: "/api/patients/101", query: { action: "patients", id: "101" }, cookie: COOKIE_ADMIN })).status, 200);
});

test("/api/appointments enforces 401 unauth, ignores spoofed IDs/roles, and verifies doctor ownership", async () => {
  // Unauthenticated blocked across endpoints
  assert.equal((await invoke(appointmentsHandler, { method: "GET", url: "/api/appointments" })).status, 401);
  assert.equal((await invoke(appointmentsHandler, { method: "GET", url: "/api/appointments/doctor-contact", query: { action: "doctor-contact", appointment_id: "501", user_id: "10" }, headers: { "x-user-id": "10" } })).status, 401);
  assert.equal((await invoke(appointmentsHandler, { method: "POST", url: "/api/appointments?action=accept", query: { action: "accept" }, body: { appointment_id: 501, doctor_id: 201 } })).status, 401);

  // Public doctor directory remains accessible
  assert.equal((await invoke(appointmentsHandler, { method: "GET", url: "/api/doctors/public", query: { action: "public-doctors" } })).status, 200);

  // Patient A only sees own appointment; IDOR on appt 502 -> 403
  const patAppts = await invoke(appointmentsHandler, { method: "GET", url: "/api/appointments?role=admin&user_id=11", query: { role: "admin", user_id: "11" }, cookie: COOKIE_PATIENT_A });
  assert.equal(patAppts.status, 200);
  assert.equal(patAppts.body.appointments.length, 1);
  assert.equal(patAppts.body.appointments[0].appointment_id, 501);
  assert.equal((await invoke(appointmentsHandler, { method: "GET", url: "/api/appointments?id=502", query: { id: "502" }, cookie: COOKIE_PATIENT_A })).status, 403);

  // Doctor contact reveal: Patient A gets own paid appt -> 200; Patient B's appt -> 403; Doctor role -> 403
  assert.equal((await invoke(appointmentsHandler, { method: "GET", url: "/api/appointments/doctor-contact", query: { action: "doctor-contact", appointment_id: "501" }, cookie: COOKIE_PATIENT_A })).status, 200);
  assert.equal((await invoke(appointmentsHandler, { method: "GET", url: "/api/appointments/doctor-contact", query: { action: "doctor-contact", appointment_id: "502" }, cookie: COOKIE_PATIENT_A })).status, 403);
  assert.equal((await invoke(appointmentsHandler, { method: "GET", url: "/api/appointments/doctor-contact", query: { action: "doctor-contact", appointment_id: "501" }, cookie: COOKIE_DOCTOR_A })).status, 403);

  // Create order blocks forged patient_id / user_id
  assert.equal((await invoke(appointmentsHandler, {
    method: "POST", url: "/api/appointments?action=create-order", query: { action: "create-order" },
    body: { patient_id: 102, user_id: 11, doctor_id: 201, appointment_date: "2026-12-20", appointment_time: "10:00" },
    cookie: COOKIE_PATIENT_A
  })).status, 403);

  // Verify payment & fail payment enforce appointment ownership
  assert.equal((await invoke(appointmentsHandler, {
    method: "POST", url: "/api/appointments?action=fail-payment", query: { action: "fail-payment" },
    body: { appointment_id: 502, razorpay_order_id: "order_502" },
    cookie: COOKIE_PATIENT_A
  })).status, 403);
  const validTestSig = crypto.createHmac("sha256", TEST_SECRET).update("order_502|pay_x").digest("hex");
  assert.equal((await invoke(appointmentsHandler, {
    method: "POST", url: "/api/appointments?action=verify-payment", query: { action: "verify-payment" },
    body: { appointment_id: 502, razorpay_order_id: "order_502", razorpay_payment_id: "pay_x", razorpay_signature: validTestSig },
    cookie: COOKIE_PATIENT_A
  })).status, 403);

  // Doctor listing is scoped to Doctor's own appointments; IDOR on Doctor B's appt 502 -> 403
  const docAppts = await invoke(appointmentsHandler, { method: "GET", url: "/api/appointments", cookie: COOKIE_DOCTOR_A });
  assert.equal(docAppts.status, 200);
  assert.equal(docAppts.body.appointments.length, 1);
  assert.equal(docAppts.body.appointments[0].appointment_id, 501);
  assert.equal((await invoke(appointmentsHandler, { method: "GET", url: "/api/appointments?id=502", query: { id: "502" }, cookie: COOKIE_DOCTOR_A })).status, 403);

  // Admin listing sees all appointments
  const adminAppts = await invoke(appointmentsHandler, { method: "GET", url: "/api/appointments", cookie: COOKIE_ADMIN });
  assert.equal(adminAppts.status, 200);
  assert.equal(adminAppts.body.appointments.length, 2);

  // Accept / Reject / Complete: Patient blocked (403); Doctor A blocked on Doctor B's appt 502 or spoofed doctor_id -> 403; Doctor A owns 501 -> 200
  assert.equal((await invoke(appointmentsHandler, { method: "POST", url: "/api/appointments?action=accept", query: { action: "accept" }, body: { appointment_id: 501 }, cookie: COOKIE_PATIENT_A })).status, 403);
  assert.equal((await invoke(appointmentsHandler, { method: "POST", url: "/api/appointments?action=accept", query: { action: "accept" }, body: { appointment_id: 502, doctor_id: 202 }, cookie: COOKIE_DOCTOR_A })).status, 403);
  assert.equal((await invoke(appointmentsHandler, { method: "POST", url: "/api/appointments?action=complete", query: { action: "complete" }, body: { appointment_id: 501, doctor_id: 202 }, cookie: COOKIE_DOCTOR_A })).status, 403);
  assert.equal((await invoke(appointmentsHandler, { method: "POST", url: "/api/appointments?action=accept", query: { action: "accept" }, body: { appointment_id: 501 }, cookie: COOKIE_DOCTOR_A })).status, 200);
  assert.equal((await invoke(appointmentsHandler, { method: "POST", url: "/api/appointments?action=reject", query: { action: "reject" }, body: { appointment_id: 502 }, cookie: COOKIE_ADMIN })).status, 200);
});

test("/api/profile enforces 401 unauth and prevents cross-user profile read/write", async () => {
  assert.equal((await invoke(profileHandler, { method: "GET", url: "/api/profile?user_id=1&username=admin", query: { user_id: "1", username: "admin" } })).status, 401);
  assert.equal((await invoke(profileHandler, { method: "GET", url: "/api/profile?user_id=20", query: { user_id: "20" }, cookie: COOKIE_PATIENT_A })).status, 403);
  assert.equal((await invoke(profileHandler, { method: "GET", url: "/api/profile?username=doctor_a", query: { username: "doctor_a" }, cookie: COOKIE_PATIENT_A })).status, 403);

  const ownProf = await invoke(profileHandler, { method: "GET", url: "/api/profile", cookie: COOKIE_PATIENT_A });
  assert.equal(ownProf.status, 200);
  assert.equal(ownProf.body.user.user_id, 10);

  assert.equal((await invoke(profileHandler, { method: "POST", url: "/api/profile", body: { user_id: 20, name: "Tampered" }, cookie: COOKIE_PATIENT_A })).status, 403);
  assert.equal((await invoke(profileHandler, { method: "POST", url: "/api/profile", body: { name: "Patient Updated" }, cookie: COOKIE_PATIENT_A })).status, 200);
  assert.equal((await invoke(profileHandler, { method: "GET", url: "/api/profile?user_id=20", query: { user_id: "20" }, cookie: COOKIE_ADMIN })).status, 200);
});

test("/api/therapists keeps GET public and locks POST/DELETE to authorized roles", async () => {
  assert.equal((await invoke(appointmentsHandler, { method: "GET", url: "/api/therapists", query: { action: "public-therapists" } })).status, 200);
  assert.equal((await invoke(appointmentsHandler, { method: "POST", url: "/api/therapists", query: { action: "public-therapists" }, body: { name: "Fake", contact: "9999999999" } })).status, 401);
  assert.equal((await invoke(appointmentsHandler, { method: "DELETE", url: "/api/therapists/301", query: { action: "public-therapists", id: "301" } })).status, 401);

  assert.equal((await invoke(appointmentsHandler, { method: "POST", url: "/api/therapists", query: { action: "public-therapists" }, body: { name: "Rogue", contact: "9999999999" }, cookie: COOKIE_PATIENT_A })).status, 403);
  assert.equal((await invoke(appointmentsHandler, { method: "POST", url: "/api/therapists", query: { action: "public-therapists" }, body: { name: "Spoof", contact: "9999999999", user_id: 99 }, cookie: COOKIE_DOCTOR_A })).status, 403);
  assert.equal((await invoke(appointmentsHandler, { method: "POST", url: "/api/therapists", query: { action: "public-therapists" }, body: { name: "Legit Therapist", contact: "9888888888" }, cookie: COOKIE_DOCTOR_A })).status, 201);
  assert.equal((await invoke(appointmentsHandler, { method: "DELETE", url: "/api/therapists/301", query: { action: "public-therapists", id: "301" }, cookie: COOKIE_DOCTOR_A })).status, 403);
  assert.equal((await invoke(appointmentsHandler, { method: "DELETE", url: "/api/therapists/301", query: { action: "public-therapists", id: "301" }, cookie: COOKIE_ADMIN })).status, 200);
});

test("Admin guards reject forgeable headers/tokens (401/403) and /api/auth/session ignores x-user-id", async () => {
  // Forgeable admin bypass attempts on /api/admin/stats must return 401
  const spoofAdminStats = await invoke(adminStatsHandler, {
    method: "GET",
    url: "/api/admin/stats?role=admin&token=12345678",
    query: { role: "admin", token: "12345678" },
    headers: { "x-admin-role": "admin", "x-admin-token": "mt_admin_fake", authorization: "Bearer 12345678" },
    cookie: "admin_logged_in=true"
  });
  assert.equal(spoofAdminStats.status, 401);

  // Patient and Doctor signed sessions must get 403 on /api/admin/stats
  assert.equal((await invoke(adminStatsHandler, { method: "GET", url: "/api/admin/stats", cookie: COOKIE_PATIENT_A })).status, 403);
  assert.equal((await invoke(adminStatsHandler, { method: "GET", url: "/api/admin/stats", cookie: COOKIE_DOCTOR_A })).status, 403);
  assert.equal((await invoke(adminStatsHandler, { method: "GET", url: "/api/admin/stats", cookie: COOKIE_ADMIN })).status, 200);

  // Admin notifications must reject static token + X-Admin-Role spoof (401) and non-admins (403)
  const spoofNotif = await invoke(
    (req, res) => handleAdminNotificationsRoute(req, res, async () => createMockConnection()),
    {
      method: "GET",
      url: "/api/admin/notifications",
      headers: { "x-admin-role": "admin", "x-admin-token": "mt_admin_session_active" }
    }
  );
  assert.equal(spoofNotif.status, 401);
  const patNotif = await invoke(
    (req, res) => handleAdminNotificationsRoute(req, res, async () => createMockConnection()),
    { method: "GET", url: "/api/admin/notifications", cookie: COOKIE_PATIENT_A }
  );
  assert.equal(patNotif.status, 403);

  // /api/auth/session must ignore x-user-id / query.user_id without signed mt_session cookie
  const unauthSession = await invoke(loginHandler, {
    method: "GET",
    url: "/api/auth/session?user_id=1&username=admin",
    query: { action: "session", user_id: "1", username: "admin" },
    headers: { "x-user-id": "1", "x-username": "admin" }
  });
  assert.equal(unauthSession.status, 200);
  assert.equal(unauthSession.body.authenticated, false);
});

test("CORS helper never pairs wildcard '*' with Allow-Credentials and blocks untrusted origins", async () => {
  const resTrusted = await invoke(
    (req, res) => { applyCorsHeaders(req, res); res.status(200).json({ ok: true }); },
    { headers: { origin: "https://www.eidbc.com" } }
  );
  assert.equal(resTrusted.headers["access-control-allow-origin"], "https://www.eidbc.com");
  assert.equal(resTrusted.headers["access-control-allow-credentials"], "true");

  const resEvil = await invoke(
    (req, res) => { applyCorsHeaders(req, res); res.status(200).json({ ok: true }); },
    { headers: { origin: "https://evil.example" } }
  );
  assert.equal(resEvil.headers["access-control-allow-origin"], "https://www.eidbc.com");
  assert.equal(resEvil.headers["access-control-allow-credentials"], undefined);
});
