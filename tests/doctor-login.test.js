const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

process.env.SESSION_SECRET = process.env.SESSION_SECRET || "test-session-secret-for-doctor-login";

function hashScrypt(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024
  });
  return `scrypt:32768:8:1$${salt}$${derived.toString("hex")}`;
}

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    getHeader(k) {
      return this.headers[k.toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    }
  };
  return res;
}

function withMockedDoctorDb(doctorFixture, fn) {
  const mysql = require("mysql2/promise");
  const origCreateConnection = mysql.createConnection;
  mysql.createConnection = async () => ({
    async query(sql, params) {
      const q = String(sql);
      if (q.includes("FROM users WHERE LOWER(username)")) {
        const id = String(params[0] || "").toLowerCase();
        if (doctorFixture && (id === doctorFixture.email.toLowerCase() || id === doctorFixture.username.toLowerCase())) {
          return [[doctorFixture.userRow]];
        }
        return [[]];
      }
      if (q.includes("FROM doctors WHERE user_id = ?")) {
        return [doctorFixture ? [doctorFixture.doctorRow] : []];
      }
      if (q.includes("FROM patients WHERE user_id = ?")) {
        return [[]];
      }
      return [[]];
    },
    async execute() {
      return [[]];
    },
    async end() {}
  });

  return Promise.resolve()
    .then(fn)
    .finally(() => {
      mysql.createConnection = origCreateConnection;
    });
}

test("Doctor Login: verified doctor succeeds with scrypt hash, sets mt_session cookie, and redirects to doctor-home.html", async () => {
  const loginHandler = require("../api/login");
  const password = "StrongDocPassword!9";
  const fixture = {
    email: "verified.doc@example.com",
    username: "verified_doc",
    userRow: {
      user_id: 9001,
      username: "verified_doc",
      email: "verified.doc@example.com",
      password: hashScrypt(password),
      role: "Doctor",
      account_status: "active",
      doctor_name: "Dr. Verified",
      doctor_specialization: "Neurology"
    },
    doctorRow: {
      doctor_id: 7001,
      user_id: 9001,
      name: "Dr. Verified",
      specialization: "Neurology",
      email: "verified.doc@example.com",
      otp_verified: 1,
      verification_status: "Verified"
    }
  };

  await withMockedDoctorDb(fixture, async () => {
    const req = {
      method: "POST",
      url: "/api/login",
      headers: { "content-type": "application/json", "x-forwarded-proto": "https" },
      body: { username: "  VERIFIED.DOC@example.com ", password, role: "doctor", portal: "doctor" }
    };
    const res = createMockRes();
    await loginHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.redirect_url, "doctor-home.html");
    assert.equal(res.body.user.role, "Doctor");
    assert.ok(String(res.getHeader("set-cookie") || "").includes("mt_session="));

    // Wrong password rejected with 401
    const badReq = {
      method: "POST",
      url: "/api/login",
      headers: { "content-type": "application/json" },
      body: { username: "verified.doc@example.com", password: "WrongPassword123", role: "doctor", portal: "doctor" }
    };
    const badRes = createMockRes();
    await loginHandler(badReq, badRes);
    assert.equal(badRes.statusCode, 401);
    assert.equal(badRes.body.success, false);
  });
});

test("Doctor Login: blocks unverified email OTP and pending Admin verification with 403", async () => {
  const loginHandler = require("../api/login");
  const password = "StrongDocPassword!9";
  const baseUser = {
    user_id: 9002,
    username: "pending_doc",
    email: "pending.doc@example.com",
    password: hashScrypt(password),
    role: "Doctor",
    account_status: "active"
  };

  // Case 1: OTP not verified
  await withMockedDoctorDb(
    {
      email: baseUser.email,
      username: baseUser.username,
      userRow: baseUser,
      doctorRow: { doctor_id: 7002, user_id: 9002, email: baseUser.email, otp_verified: 0, verification_status: "Pending Verification" }
    },
    async () => {
      const res = createMockRes();
      await loginHandler(
        { method: "POST", url: "/api/login", headers: {}, body: { username: baseUser.email, password, portal: "doctor" } },
        res
      );
      assert.equal(res.statusCode, 403);
      assert.equal(res.body.error, "email_not_verified");
    }
  );

  // Case 2: OTP verified, pending Admin verification
  await withMockedDoctorDb(
    {
      email: baseUser.email,
      username: baseUser.username,
      userRow: baseUser,
      doctorRow: { doctor_id: 7002, user_id: 9002, email: baseUser.email, otp_verified: 1, verification_status: "Pending Verification" }
    },
    async () => {
      const res = createMockRes();
      await loginHandler(
        { method: "POST", url: "/api/login", headers: {}, body: { username: baseUser.email, password, portal: "doctor" } },
        res
      );
      assert.equal(res.statusCode, 403);
      assert.equal(res.body.error, "doctor_pending_verification");
    }
  );
});
