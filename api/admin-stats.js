// Serverless function for Vercel: /api/admin-stats
// Dedicated analytics API querying live TiDB Cloud MySQL database
const crypto = require("crypto");
const https = require("https");
const { handleSuperAdminRoutes, handlePublicSubscriptionRoutes } = require("../lib/admin-super-api");
const { createAdminNotification, handleAdminNotificationsRoute } = require("../lib/admin-notifications");
const { requireAuth, CLINICAL_ROLES, applyCorsHeaders } = require("../lib/auth-middleware");
const {
  isSuperAdminUser,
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
} = require("../lib/admin-cms-api");
const { handleAdminReportsRoutes } = require("../lib/admin-reports-api");

function sendDoctorVerificationEmail(toEmail, doctorName, statusType, details = {}) {
  return new Promise((resolve) => {
    const resendApiKey = process.env.RESEND_API_KEY || "";
    const sender = process.env.EMAIL_FROM || process.env.RESEND_FROM_EMAIL || "Multi Therapy <onboarding@resend.dev>";
    if (!toEmail || !resendApiKey) {
      return resolve({ sent: false, error: !toEmail ? "Missing doctor email" : "Missing RESEND_API_KEY" });
    }

    const safeName = doctorName ? (String(doctorName).startsWith("Dr.") ? doctorName : `Dr. ${doctorName}`) : "Doctor";
    const docLabelMap = {
      degree_certificate: "Doctor Degree / Qualification",
      medical_registration: "Medical Registration Certificate",
      identity_proof: "Identity Proof (Aadhaar / PAN / Passport)",
      hospital_certificate: "Hospital / Clinic Certificate"
    };
    const docLabel = docLabelMap[details.docType] || details.docType || "Submitted Document";
    const remarks = details.remarks ? String(details.remarks) : "Document did not meet verification requirements.";

    let subject = "";
    let html = "";

    if (statusType === "verified") {
      subject = "Multi Therapy: Your Doctor Account & Documents are Verified ✓";
      html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background: linear-gradient(135deg, #06172F 0%, #0875F9 100%); color: #ffffff; padding: 20px 24px;">
            <h2 style="margin: 0; font-size: 20px;">✓ Doctor Verification Approved</h2>
            <p style="margin: 4px 0 0; font-size: 13px; color: #cbd5e1;">Multi Therapy Clinical Network</p>
          </div>
          <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
            <p>Dear <strong>${safeName}</strong>,</p>
            <p>Congratulations! All of your required professional documents have been reviewed and <strong>verified by our Admin team</strong>.</p>
            <div style="background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; padding: 12px 16px; border-radius: 8px; margin: 16px 0;">
              <strong>Status:</strong> ✓ Verified Doctor<br>
              Your profile now displays the <strong>Verified Doctor Tick (✓)</strong> and you can proceed with clinical consultations and appointments.
            </div>
            <p><a href="https://www.eidbc.com/doctor-login.html" style="display: inline-block; background: #0875F9; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-weight: bold;">Open Doctor Portal</a></p>
            <p style="font-size: 12px; color: #64748b; margin-top: 20px;">Regards,<br>Multi Therapy Verification Team</p>
          </div>
        </div>`;
    } else if (statusType === "account_removed") {
      subject = "Multi Therapy: Doctor Verification Failed & Account Removed";
      html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background: #991b1b; color: #ffffff; padding: 20px 24px;">
            <h2 style="margin: 0; font-size: 20px;">✕ Doctor Verification Failed</h2>
            <p style="margin: 4px 0 0; font-size: 13px; color: #fecaca;">Multi Therapy Clinical Network</p>
          </div>
          <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
            <p>Dear <strong>${safeName}</strong>,</p>
            <p>Your submitted documents could not be verified by our Admin team, and your doctor registration account has been <strong>removed</strong>.</p>
            <div style="background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; padding: 12px 16px; border-radius: 8px; margin: 16px 0;">
              <strong>Reason:</strong> ${remarks}
            </div>
            <p>If you believe this was in error, please contact Multi Therapy support or re-register with valid credentials.</p>
            <p style="font-size: 12px; color: #64748b; margin-top: 20px;">Regards,<br>Multi Therapy Verification Team</p>
          </div>
        </div>`;
    } else {
      subject = `Multi Therapy: Document Verification Not Approved (${docLabel})`;
      html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background: #b91c1c; color: #ffffff; padding: 20px 24px;">
            <h2 style="margin: 0; font-size: 20px;">Document Verification Not Approved</h2>
            <p style="margin: 4px 0 0; font-size: 13px; color: #fecaca;">Multi Therapy Clinical Network</p>
          </div>
          <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
            <p>Dear <strong>${safeName}</strong>,</p>
            <p>Your verification was <strong>not approved</strong> for the following document:</p>
            <div style="background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; padding: 12px 16px; border-radius: 8px; margin: 16px 0;">
              <strong>Document:</strong> ${docLabel}<br>
              <strong>Admin Remarks:</strong> ${remarks}
            </div>
            <p>Please log in to the Doctor Portal to upload a valid replacement document. Accounts with invalid or unverified credentials may be removed by Admin.</p>
            <p><a href="https://www.eidbc.com/doctor-home.html#doctorDocVerificationSection" style="display: inline-block; background: #0875F9; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-weight: bold;">Review Verification Status</a></p>
            <p style="font-size: 12px; color: #64748b; margin-top: 20px;">Regards,<br>Multi Therapy Verification Team</p>
          </div>
        </div>`;
    }

    const postData = JSON.stringify({ from: sender, to: [toEmail], subject, html });
    const req = https.request(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(postData)
        },
        timeout: 10000
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ sent: true, error: null });
          } else {
            resolve({ sent: false, error: data || `HTTP ${res.statusCode}` });
          }
        });
      }
    );
    req.on("error", (err) => resolve({ sent: false, error: err.message }));
    req.on("timeout", () => { req.destroy(); resolve({ sent: false, error: "Email request timed out" }); });
    req.write(postData);
    req.end();
  });
}
let mysql = null;
try {
  mysql = require("mysql2/promise");
} catch (e) {
  mysql = null;
}

async function getDbConnection() {
  if (!mysql) return null;
  const host = process.env.DB_HOST || "gateway01.ap-northeast-1.prod.aws.tidbcloud.com";
  const user = process.env.DB_USER || "4EUekCnG6wabVPE.root";
  const password = process.env.DB_PASSWORD || "";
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
    console.warn("[admin-stats] TiDB connection failed:", err.message);
    return null;
  }
}

// Fallback labeled demo dataset when database is unreachable
function getLabeledDemoData() {
  return {
    is_live_data: false,
    is_demo_data: true,
    data_source_label: "Demo Analytics (Database Offline)",
    admin_profile: {
      user_id: 1,
      name: "Multi Therapy Administrator",
      username: "admin",
      role: "Administrator",
      email: "admin@multitherapy.org"
    },
    summary: {
      total_patients: 148,
      total_doctors: 24,
      total_therapists: 18,
      total_appointments: 312,
      total_sessions: 428,
      pending_doctors: 4,
      active_subscriptions: 28
    },
    patient_analytics: {
      gender_distribution: { Male: 82, Female: 61, Other: 5 },
      age_demographics: { "0-5 yrs": 42, "6-12 yrs": 68, "13-18 yrs": 26, "19+ yrs": 12 }
    },
    appointment_analytics: {
      completed: 270,
      scheduled: 28,
      cancelled: 14
    },
    monthly_registrations: [
      { month: "Jun 2026", patients: 18, doctors: 3 },
      { month: "Jul 2026", patients: 24, doctors: 4 },
      { month: "Aug 2026", patients: 31, doctors: 5 },
      { month: "Sep 2026", patients: 36, doctors: 6 },
      { month: "Oct 2026", patients: 42, doctors: 7 },
      { month: "Nov 2026", patients: 12, doctors: 2 }
    ],
    therapy_sessions_analytics: {
      completed: 395,
      scheduled: 25,
      in_progress: 8
    },
    recent_activity: [
      { type: "patient", text: "New patient registered: Aarav Sharma", time: "10 mins ago" },
      { type: "doctor", text: "Dr. Lakhshansh Joshi updated profile", time: "2 hours ago" },
      { type: "appointment", text: "Appointment scheduled for Pediatric Assessment", time: "5 hours ago" }
    ],
    recent_appointments: [
      { appointment_id: 501, patient_name: "Aarav Sharma", doctor_name: "Dr. Lakhshansh Joshi", appointment_date: "2026-11-20", appointment_time: "10:30 AM", status: "Scheduled" },
      { appointment_id: 502, patient_name: "Diya Patel", doctor_name: "Dr. Ananya Verma", appointment_date: "2026-11-21", appointment_time: "02:00 PM", status: "Scheduled" },
      { appointment_id: 503, patient_name: "Vihaan Joshi", doctor_name: "Dr. Lakhshansh Joshi", appointment_date: "2026-11-19", appointment_time: "11:15 AM", status: "Completed" }
    ],
    recent_patients: [
      { patient_id: 101, name: "Aarav Sharma", email: "aarav.sharma@example.com", age: 7, gender: "Male", contact: "+91 98765 43210", created_at: new Date().toISOString() },
      { patient_id: 102, name: "Diya Patel", email: "diya.patel@example.com", age: 5, gender: "Female", contact: "+91 98234 56789", created_at: new Date(Date.now() - 86400000).toISOString() },
      { patient_id: 103, name: "Vihaan Joshi", email: "vihaan.joshi@example.com", age: 11, gender: "Male", contact: "+91 94123 45678", created_at: new Date(Date.now() - 172800000).toISOString() }
    ],
    doctor_queue: [
      { doctor_id: 30018, name: "Dr. Lakhshansh Joshi", specialization: "Pediatric Physical Therapist", contact: "+91 98290 12345", email: "dr.joshi@example.com", otp_verified: 0 },
      { doctor_id: 90018, name: "Dr. Ananya Verma", specialization: "Clinical Neurologist", contact: "+91 94140 98765", email: "dr.verma@example.com", otp_verified: 0 }
    ]
  };
}

module.exports = async function handler(req, res) {
  applyCorsHeaders(req, res, "GET,OPTIONS,POST,PUT,DELETE", "X-Admin-Role, X-Admin-Token, X-Admin-User");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  // -------------------------------------------------------------
  // Role-Based Security Guard: Restrict access to authenticated Admin
  // -------------------------------------------------------------
  const action = ((req.query && req.query.action) || "").toString().toLowerCase();
  const reqUrl = (req.url || "").toLowerCase();

  // Allow authenticated Admin, Doctor, or Therapist access for /api/patients
  if (action === "patients" || reqUrl.includes("/api/patients")) {
    return handlePatientsDirectory(req, res);
  }
  if (action === "sub-public" || reqUrl.includes("/api/subscriptions/")) {
    return handlePublicSubscriptionRoutes(req, res, getDbConnection);
  }
  if (action === "my-doctor-docs" || reqUrl.includes("/api/doctor/documents")) {
    if (action === "resubmit-doctor-doc" || reqUrl.includes("/resubmit")) {
      return handleResubmitDoctorDoc(req, res);
    }
    return handleMyDoctorDocs(req, res);
  }
  if (action === "view-doctor-doc" || reqUrl.includes("/doctor-documents/preview")) {
    return handleViewDoctorDoc(req, res);
  }

  if (action === "cms-public" || reqUrl.includes("/api/cms/public")) {
    const pubConn = await getDbConnection();
    return handlePublicCmsRoutes(req, res, pubConn);
  }

  // First-time Admin Password Setup (token-verified GET/POST, or Super Admin invite)
  if (action === "setup-password" || reqUrl.includes("/api/admin/setup-password")) {
    const bodyObj = parseJsonBody(req);
    const subOp = String((req.query && req.query.op) || bodyObj.action || "").toLowerCase();
    let inviter = null;
    if (req.method === "POST" && subOp === "invite") {
      inviter = requireAuth(req, res, ["admin"], {
        unauthorized: "Authentication required to issue Admin setup invitations.",
        forbidden: "Forbidden: Only Super Admin can issue Admin setup invitations."
      });
      if (!inviter) return;
    }
    const sc = await getDbConnection();
    if (!sc) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminSetupRoutes(req, res, sc, inviter);
  }

  // Admin Notifications API (Strictly authorized Admins only)
  if (action === "notifications" || reqUrl.includes("/api/admin/notifications")) {
    return handleAdminNotificationsRoute(req, res, getDbConnection);
  }

  const adminUser = requireAuth(req, res, ["admin"], {
    unauthorized: "Authentication required. Please log in to access administrative statistics.",
    forbidden: "Forbidden: Access restricted to authorized Administrators only."
  });
  if (!adminUser) return;

  // -------------------------------------------------------------
  // Dispatch: Extended Admin Management System Routes
  // -------------------------------------------------------------
  if (action === "pages" || reqUrl.includes("/admin/pages")) {
    const c = await getDbConnection();
    if (!c) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminPagesRoutes(req, res, c, adminUser);
  }
  if (action === "content" || reqUrl.includes("/admin/content")) {
    const c = await getDbConnection();
    if (!c) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminContentRoutes(req, res, c, adminUser);
  }
  if (action === "admin-therapists" || reqUrl.includes("/admin/therapists")) {
    const c = await getDbConnection();
    if (!c) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminTherapistsRoutes(req, res, c, adminUser);
  }
  if (action === "hospitals" || reqUrl.includes("/admin/hospitals")) {
    const c = await getDbConnection();
    if (!c) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminHospitalsRoutes(req, res, c);
  }
  if (action === "audit-logs" || reqUrl.includes("/admin/audit-logs")) {
    const c = await getDbConnection();
    if (!c) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminAuditLogsRoutes(req, res, c);
  }
  if (action === "settings" || reqUrl.includes("/admin/settings")) {
    const c = await getDbConnection();
    if (!c) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminSettingsRoutes(req, res, c, adminUser);
  }
  if (action === "broadcast" || reqUrl.includes("/admin/broadcast")) {
    const c = await getDbConnection();
    if (!c) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminBroadcastRoutes(req, res, c, adminUser);
  }
  if (action === "inquiries" || reqUrl.includes("/admin/inquiries")) {
    const c = await getDbConnection();
    if (!c) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminInquiriesRoutes(req, res, c, adminUser);
  }
  if (action === "reports" || reqUrl.includes("/admin/reports")) {
    const c = await getDbConnection();
    if (!c) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminReportsRoutes(req, res, c);
  }
  if (action === "admin-profile" || reqUrl.includes("/admin/profile")) {
    const c = await getDbConnection();
    if (!c) return res.status(503).json({ success: false, message: "Database unavailable." });
    return handleAdminProfileRoutes(req, res, c, adminUser);
  }

  // -------------------------------------------------------------
  // Dispatch: Admin Users Management (/api/admin/users)
  // -------------------------------------------------------------
  if (action === "users" || reqUrl.includes("/admin/users")) {
    return handleAdminUsers(req, res, adminUser);
  }
  if (action === "doctors" || reqUrl.includes("/api/doctors")) {
    return handleAdminDoctors(req, res);
  }
  if (action === "super-admin" || reqUrl.includes("/api/super-admin") || reqUrl.includes("/api/admin/subscriptions")) {
    return handleSuperAdminRoutes(req, res, getDbConnection);
  }
  if (action === "appointments-audit" || reqUrl.includes("/admin/appointments-audit")) {
    return handleAdminAppointmentsAudit(req, res);
  }
  if (action === "doctor-docs" || reqUrl.includes("/admin/doctor-documents")) {
    if (action === "verify-doctor-doc" || reqUrl.includes("/verify")) {
      return handleVerifyDoctorDoc(req, res);
    }
    return handleAdminDoctorDocs(req, res);
  }
  if (action === "verify-doctor-location" || reqUrl.includes("verify-doctor-location")) {
    return handleVerifyDoctorLocation(req, res);
  }
  if (action === "verify-doctor-account" || reqUrl.includes("verify-doctor-account")) {
    return handleVerifyDoctorAccount(req, res);
  }

  const conn = await getDbConnection();

  if (!conn) {
    return res.status(200).json({
      success: true,
      ...getLabeledDemoData()
    });
  }

  // Optional Date Range & Quick Search filters
  const rawFrom = (req.query && req.query.from ? String(req.query.from) : "").trim();
  const rawTo = (req.query && req.query.to ? String(req.query.to) : "").trim();
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const fromDate = dateRe.test(rawFrom) ? rawFrom : "";
  const toDate = dateRe.test(rawTo) ? rawTo : "";
  if (fromDate && toDate && fromDate > toDate) {
    if (conn) try { await conn.end(); } catch (_) {}
    return res.status(400).json({
      success: false,
      error: "invalid_date_range",
      message: "From Date cannot be later than To Date."
    });
  }
  const buildDateFilter = (col, hasWhere = false) => {
    const clauses = [];
    const params = [];
    if (fromDate) { clauses.push(`${col} >= ?`); params.push(`${fromDate} 00:00:00`); }
    if (toDate) { clauses.push(`${col} <= ?`); params.push(`${toDate} 23:59:59`); }
    if (!clauses.length) return { sql: "", params: [] };
    return { sql: (hasWhere ? " AND " : " WHERE ") + clauses.join(" AND "), params };
  };

  try {
    // 1. KPI Counts with zero-handling
    let totalPatients = 0;
    let totalDoctors = 0;
    let pendingDoctors = 0;
    let totalTherapists = 0;
    let totalAppointments = 0;
    let totalSessions = 0;
    let activeSubscriptions = 0;

    try {
      const df = buildDateFilter("created_at");
      const [[p]] = await conn.query(`SELECT COUNT(*) AS total FROM patients${df.sql}`, df.params);
      totalPatients = p && p.total != null ? Number(p.total) : 0;
    } catch (e) {
      console.warn("[admin-stats] patients count notice:", e.message);
    }

    try {
      const df = buildDateFilter("created_at");
      const [[d]] = await conn.query(`SELECT COUNT(*) AS total FROM doctors${df.sql}`, df.params);
      totalDoctors = d && d.total != null ? Number(d.total) : 0;
    } catch (e) {
      console.warn("[admin-stats] doctors count notice:", e.message);
    }

    try {
      const df = buildDateFilter("created_at", true);
      const [[pd]] = await conn.query(
        `SELECT COUNT(*) AS total FROM doctors WHERE (COALESCE(otp_verified, 0) = 0 OR LOWER(COALESCE(verification_status, 'pending')) NOT IN ('verified', 'approved'))${df.sql}`,
        df.params
      );
      pendingDoctors = pd && pd.total != null ? Number(pd.total) : 0;
    } catch (e) {
      console.warn("[admin-stats] pending doctors count notice:", e.message);
    }

    try {
      const df = buildDateFilter("created_at");
      const [[t]] = await conn.query(`SELECT COUNT(*) AS total FROM therapists${df.sql}`, df.params);
      totalTherapists = t && t.total != null ? Number(t.total) : 0;
    } catch (e) {
      console.warn("[admin-stats] therapists count notice:", e.message);
    }

    try {
      const df = buildDateFilter("created_at");
      const [[a]] = await conn.query(`SELECT COUNT(*) AS total FROM appointments${df.sql}`, df.params);
      totalAppointments = a && a.total != null ? Number(a.total) : 0;
    } catch (e) {
      console.warn("[admin-stats] appointments count notice:", e.message);
    }

    try {
      const df = buildDateFilter("created_at");
      const [[s]] = await conn.query(`SELECT COUNT(*) AS total FROM therapy_sessions${df.sql}`, df.params);
      totalSessions = s && s.total != null ? Number(s.total) : 0;
    } catch (e) {
      console.warn("[admin-stats] sessions count notice:", e.message);
    }

    try {
      const df = buildDateFilter("created_at", true);
      const [[sub]] = await conn.query(`SELECT COUNT(*) AS total FROM subscriptions WHERE LOWER(status) = 'active'${df.sql}`, df.params);
      activeSubscriptions = sub && sub.total != null ? Number(sub.total) : 0;
    } catch (e) {
      try {
        const [[usub]] = await conn.query("SELECT COUNT(*) AS total FROM user_subscriptions WHERE LOWER(status) = 'active'");
        activeSubscriptions = usub && usub.total != null ? Number(usub.total) : 0;
      } catch (e2) {
        activeSubscriptions = 0;
      }
    }

    // 2. Gender Distribution for Patients
    const dfPat = buildDateFilter("created_at");
    const [genderRows] = await conn.query(
      `SELECT COALESCE(gender, 'Unspecified') AS gender, COUNT(*) AS count FROM patients${dfPat.sql} GROUP BY gender`,
      dfPat.params
    );
    const genderDist = {};
    genderRows.forEach(r => { genderDist[r.gender] = r.count; });

    // 3. Appointment Statuses
    const dfAppt = buildDateFilter("created_at");
    const [apptStatusRows] = await conn.query(
      `SELECT COALESCE(status, 'Scheduled') AS status, COUNT(*) AS count FROM appointments${dfAppt.sql} GROUP BY status`,
      dfAppt.params
    );
    const apptStatusDist = {};
    apptStatusRows.forEach(r => { apptStatusDist[r.status] = r.count; });

    // 4. Therapy Session Statuses
    const dfSess = buildDateFilter("created_at");
    const [sessionStatusRows] = await conn.query(
      `SELECT COALESCE(status, 'Completed') AS status, COUNT(*) AS count FROM therapy_sessions${dfSess.sql} GROUP BY status`,
      dfSess.params
    );
    const sessionStatusDist = {};
    sessionStatusRows.forEach(r => { sessionStatusDist[r.status] = r.count; });

    // 5. Recent Patients List
    const [recentPatients] = await conn.query(
      `SELECT patient_id, name, age, gender, contact, email, otp_verified, created_at FROM patients${dfPat.sql} ORDER BY created_at DESC LIMIT 25`,
      dfPat.params
    );

    // 6. Doctor Queue (showing verification status, location, rating & reviews)
    try { await conn.query("ALTER TABLE doctors ADD COLUMN IF NOT EXISTS location_verified TINYINT(1) DEFAULT 0"); } catch (_) {}
    try { await conn.query("ALTER TABLE doctors ADD COLUMN IF NOT EXISTS verification_status VARCHAR(40) DEFAULT 'Pending Verification'"); } catch (_) {}
    const dfDocAlias = buildDateFilter("d.created_at");
    const [doctorQueue] = await conn.query(
      "SELECT d.doctor_id, d.name, d.specialization, d.contact, d.email, d.otp_verified, d.verification_status, " +
      "d.rating, d.reviews_count, COALESCE(d.location_verified, 0) AS location_verified, " +
      "u.city, u.hospital_name, u.hospital_address, d.created_at " +
      `FROM doctors d LEFT JOIN users u ON u.user_id = d.user_id${dfDocAlias.sql} ` +
      "ORDER BY (CASE WHEN LOWER(COALESCE(d.verification_status, '')) = 'verified' THEN 1 ELSE 0 END) ASC, " +
      "COALESCE(d.location_verified, 0) ASC, d.created_at DESC LIMIT 25",
      dfDocAlias.params
    );

    // 7. Recent Appointments
    const dfApptAlias = buildDateFilter("a.created_at");
    const [rawRecentAppts] = await conn.query(
      "SELECT a.appointment_id, a.patient_id, a.doctor_id, " +
      "DATE_FORMAT(a.appointment_date, '%Y-%m-%d') AS appointment_date, " +
      "a.appointment_time, a.status, a.notes, a.created_at, " +
      "p.name AS patient_name, d.name AS doctor_name, t.name AS therapist_name " +
      "FROM appointments a " +
      "LEFT JOIN patients p ON a.patient_id = p.patient_id " +
      "LEFT JOIN doctors d ON a.doctor_id = d.doctor_id " +
      `LEFT JOIN therapists t ON a.doctor_id = t.therapist_id${dfApptAlias.sql} ` +
      "ORDER BY a.created_at DESC LIMIT 25",
      dfApptAlias.params
    );

    // 7b. Therapists & Therapy Sessions lists for Quick Search Tables
    let therapistsList = [];
    try {
      const dfTher = buildDateFilter("created_at");
      const [tList] = await conn.query(
        `SELECT therapist_id, name, specialization, email, COALESCE(verification_status, 'Pending') AS verification_status, COALESCE(account_status, 'active') AS account_status, created_at FROM therapists${dfTher.sql} ORDER BY created_at DESC LIMIT 25`,
        dfTher.params
      );
      therapistsList = tList || [];
    } catch (_) {}

    let therapySessionsList = [];
    try {
      const dfSessAlias = buildDateFilter("ts.created_at");
      const [sList] = await conn.query(
        `SELECT ts.session_id, ts.patient_id, ts.therapist_id, DATE_FORMAT(ts.session_date, '%Y-%m-%d') AS session_date, ts.therapy_type, ts.status, ts.created_at, p.name AS patient_name, t.name AS therapist_name FROM therapy_sessions ts LEFT JOIN patients p ON ts.patient_id = p.patient_id LEFT JOIN therapists t ON ts.therapist_id = t.therapist_id${dfSessAlias.sql} ORDER BY ts.created_at DESC LIMIT 25`,
        dfSessAlias.params
      );
      therapySessionsList = sList || [];
    } catch (_) {}

    const recentAppts = (rawRecentAppts || []).map(a => {
      let resolvedDoctor = a.doctor_name || a.therapist_name || "";
      if (!resolvedDoctor && a.notes) {
        const match = String(a.notes).match(/Specialist:\s*([^|\n]+)/i);
        if (match && match[1]) resolvedDoctor = match[1].trim();
      }
      return {
        ...a,
        doctor_name: resolvedDoctor || null
      };
    });

    // 8. Doctors Specialization Breakdown
    const [specializationRows] = await conn.query(
      "SELECT COALESCE(specialization, 'General') AS specialization, COUNT(*) AS count FROM doctors GROUP BY specialization"
    );
    const specializationDist = {};
    specializationRows.forEach(r => { specializationDist[r.specialization] = r.count; });

    // 9. Build chronological recent activity stream
    const recentActivity = [];
    recentPatients.forEach(p => {
      recentActivity.push({
        type: "patient",
        badge: "Patient",
        badgeClass: "badge-patient",
        text: `New patient registered: ${p.name || 'Unnamed'}`,
        timestamp: p.created_at,
        timeFormatted: p.created_at ? new Date(p.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Recently"
      });
    });

    doctorQueue.forEach(d => {
      recentActivity.push({
        type: "doctor",
        badge: d.otp_verified === 1 ? "Doctor Verified" : "Verification Pending",
        badgeClass: d.otp_verified === 1 ? "badge-verified" : "badge-pending",
        text: `Doctor ${d.name || ''} (${d.specialization || 'Clinical'}) ${d.otp_verified === 1 ? 'is verified' : 'requires credential review'}`,
        timestamp: d.created_at,
        timeFormatted: d.created_at ? new Date(d.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Recently"
      });
    });

    recentAppts.forEach(a => {
      const docLabel = a.doctor_name
        ? (/^(dr\.?|therapist)/i.test(String(a.doctor_name).trim()) ? String(a.doctor_name).trim() : `Dr. ${String(a.doctor_name).trim()}`)
        : "Assigned Specialist";
      recentActivity.push({
        type: "appointment",
        badge: "Appointment",
        badgeClass: "badge-appt",
        text: `Appointment for ${a.patient_name || 'Patient'} with ${docLabel} (${a.status || 'Scheduled'})`,
        timestamp: a.created_at,
        timeFormatted: a.created_at ? new Date(a.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Recently"
      });
    });

    recentActivity.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));

    // Dynamic Monthly Stats calculated directly from TiDB (last 6 months)
    const [patMonthlyRows] = await conn.query(
      "SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym, COUNT(*) AS cnt FROM patients WHERE created_at IS NOT NULL GROUP BY ym"
    );
    const [docMonthlyRows] = await conn.query(
      "SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym, COUNT(*) AS cnt FROM doctors WHERE created_at IS NOT NULL GROUP BY ym"
    );
    const patMonthMap = {};
    (patMonthlyRows || []).forEach(r => { patMonthMap[r.ym] = Number(r.cnt || 0); });
    const docMonthMap = {};
    (docMonthlyRows || []).forEach(r => { docMonthMap[r.ym] = Number(r.cnt || 0); });

    const monthlyRegistrations = [];
    const refNow = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(refNow.getFullYear(), refNow.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const label = d.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
      monthlyRegistrations.push({
        month: label,
        patients: patMonthMap[ym] || 0,
        doctors: docMonthMap[ym] || 0
      });
    }

    // Sanitize patient contact information for clinical privacy
    const sanitizedRecentPatients = recentPatients.map(p => ({
      patient_id: p.patient_id,
      name: p.name,
      age: p.age,
      gender: p.gender,
      contact: p.contact ? String(p.contact).replace(/(\d{2})\d+(\d{2})/, "$1••••$2") : "Protected",
      email: p.email ? String(p.email).replace(/(^.{2})(.*)(@.*$)/, "$1•••$3") : "Protected",
      otp_verified: p.otp_verified,
      created_at: p.created_at
    }));

    let totalUsers = 0;
    let totalHospitals = 0;
    let pendingTherapists = 0;
    let completedAppointments = 0;
    let cancelledAppointments = 0;
    let expiredSubscriptions = 0;
    let totalRevenue = 0;
    let pendingPayments = 0;

    try { const df = buildDateFilter("created_at"); const [[u]] = await conn.query(`SELECT COUNT(*) AS total FROM users${df.sql}`, df.params); totalUsers = Number(u?.total || 0); } catch (_) {}
    try { const df = buildDateFilter("created_at", true); const [[h]] = await conn.query(`SELECT COUNT(*) AS total FROM users WHERE (LOWER(COALESCE(role,'')) IN ('hospital','clinic') OR (hospital_name IS NOT NULL AND hospital_name != ''))${df.sql}`, df.params); totalHospitals = Number(h?.total || 0); } catch (_) {}
    try { const df = buildDateFilter("created_at", true); const [[pt]] = await conn.query(`SELECT COUNT(*) AS total FROM therapists WHERE (COALESCE(otp_verified,0) = 0 OR LOWER(COALESCE(verification_status,'pending')) NOT IN ('verified','approved'))${df.sql}`, df.params); pendingTherapists = Number(pt?.total || 0); } catch (_) {}
    try { const df = buildDateFilter("created_at", true); const [[ca]] = await conn.query(`SELECT COUNT(*) AS total FROM appointments WHERE LOWER(COALESCE(status,'')) LIKE '%complet%'${df.sql}`, df.params); completedAppointments = Number(ca?.total || 0); } catch (_) {}
    try { const df = buildDateFilter("created_at", true); const [[xa]] = await conn.query(`SELECT COUNT(*) AS total FROM appointments WHERE (LOWER(COALESCE(status,'')) LIKE '%cancel%' OR LOWER(COALESCE(status,'')) LIKE '%reject%')${df.sql}`, df.params); cancelledAppointments = Number(xa?.total || 0); } catch (_) {}
    try { const df = buildDateFilter("created_at", true); const [[es]] = await conn.query(`SELECT COUNT(*) AS total FROM subscriptions WHERE LOWER(status) = 'expired'${df.sql}`, df.params); expiredSubscriptions = Number(es?.total || 0); } catch (_) {}
    try { const df = buildDateFilter("created_at", true); const [[rev]] = await conn.query(`SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE LOWER(status) IN ('captured','paid','completed')${df.sql}`, df.params); totalRevenue = Number(rev?.total || 0); } catch (_) {}
    try { const df = buildDateFilter("created_at", true); const [[pp]] = await conn.query(`SELECT COUNT(*) AS total FROM payments WHERE LOWER(status) IN ('created','pending','authorized')${df.sql}`, df.params); pendingPayments = Number(pp?.total || 0); } catch (_) {}

    await conn.end();

    return res.status(200).json({
      success: true,
      is_live_data: true,
      data_source_label: "Live TiDB Cloud Database",
      admin_profile: {
        user_id: adminUser.user_id || 1,
        name: "Multi Therapy Administrator",
        username: adminUser.username || "admin",
        role: isSuperAdminUser(adminUser) ? "Super Admin" : "Administrator",
        email: adminUser.email || "admin@multitherapy.org"
      },
      summary: {
        total_users: totalUsers,
        total_patients: totalPatients,
        total_doctors: totalDoctors,
        total_therapists: totalTherapists,
        total_hospitals: totalHospitals,
        pending_doctors: pendingDoctors,
        pending_therapists: pendingTherapists,
        total_appointments: totalAppointments,
        completed_appointments: completedAppointments,
        cancelled_appointments: cancelledAppointments,
        total_sessions: totalSessions,
        active_subscriptions: activeSubscriptions,
        expired_subscriptions: expiredSubscriptions,
        total_revenue: totalRevenue,
        pending_payments: pendingPayments
      },
      patient_analytics: {
        gender_distribution: genderDist,
        total: totalPatients
      },
      appointment_analytics: {
        statuses: apptStatusDist,
        total: totalAppointments
      },
      therapy_sessions_analytics: {
        statuses: sessionStatusDist,
        total: totalSessions
      },
      therapists_list: therapistsList,
      therapy_sessions_list: therapySessionsList,
      filters: { from: fromDate || null, to: toDate || null },
      doctor_analytics: {
        specializations: specializationDist,
        total: totalDoctors,
        verified: Math.max(0, totalDoctors - pendingDoctors),
        pending: pendingDoctors
      },
      monthly_registrations: monthlyRegistrations,
      recent_activity: recentActivity.slice(0, 10),
      recent_patients: sanitizedRecentPatients,
      doctor_queue: doctorQueue,
      recent_appointments: recentAppts
    });

  } catch (err) {
    console.error("[admin-stats] Query error:", err);
    try { await conn.end(); } catch (e) { }
    return res.status(200).json({
      success: true,
      ...getLabeledDemoData()
    });
  }
};

// ---------------------------------------------------------------------------
// Admin Users Management Handler (/api/admin/users)
// Strictly excludes password / password hash fields from all queries & output
// ---------------------------------------------------------------------------
function hashPasswordScrypt(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const N = 32768, r = 8, p = 1, keylen = 64;
  const derived = crypto.scryptSync(password, salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt:${N}:${r}:${p}$${salt}$${derived.toString("hex")}`;
}

function parseJsonBody(req) {
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  return body && typeof body === "object" ? body : {};
}

async function handleAdminUsers(req, res, adminUser = null) {
  if (!["GET", "POST", "PUT", "DELETE"].includes(req.method)) {
    return res.status(405).json({
      success: false,
      error: "method_not_allowed",
      message: "Method not allowed. Use GET, POST, PUT, or DELETE."
    });
  }

  const conn = await getDbConnection();
  if (!conn) {
    return res.status(503).json({
      success: false,
      error: "database_unavailable",
      message: "Unable to connect to cerebral_palsy_db. Please try again shortly."
    });
  }

  try {
    // -----------------------------------------------------------------------
    // POST: Create New User
    // -----------------------------------------------------------------------
    if (req.method === "POST") {
      const body = parseJsonBody(req);
      const username = (body.username || "").toString().trim();
      const fullName = (body.full_name || body.name || username).toString().trim();
      const email = (body.email || "").toString().trim().toLowerCase();
      const password = (body.password || "").toString();
      const rawRole = (body.role || "Patient").toString().trim();
      const phone = (body.phone || "").toString().trim();
      const specialization = (body.specialization || "").toString().trim();

      if (!username || username.length < 2) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Username must be at least 2 characters." });
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        await conn.end();
        return res.status(400).json({ success: false, message: "A valid email address is required." });
      }
      if (!password || password.length < 6) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Password must be at least 6 characters." });
      }

      const roleMap = { patient: "Patient", doctor: "Doctor", therapist: "Therapist", hospital: "Hospital", admin: "Admin" };
      const normalizedRole = roleMap[rawRole.toLowerCase()] || "Patient";

      const [dups] = await conn.execute(
        "SELECT user_id, username, email FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?) LIMIT 1",
        [username, email]
      );
      if (dups && dups.length > 0) {
        await conn.end();
        const dupField = dups[0].email && dups[0].email.toLowerCase() === email ? "Email" : "Username";
        return res.status(409).json({ success: false, message: `${dupField} already exists.` });
      }

      const pwdHash = hashPasswordScrypt(password);
      const [ins] = await conn.execute(
        `INSERT INTO users (username, email, phone, password, role, hospital_name, doctor_name, doctor_specialization)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [username, email, phone || null, pwdHash, normalizedRole, body.hospital_name || "Multi Therapy Rehabilitation", fullName, specialization || null]
      );
      const newUserId = ins.insertId;

      try {
        if (normalizedRole === "Patient") {
          const [pIns] = await conn.execute(
            `INSERT INTO patients (name, contact, email, user_id, registration_date, otp_verified)
             VALUES (?, ?, ?, ?, CURDATE(), 1)`,
            [fullName, phone || "", email, newUserId]
          );
          await createAdminNotification(conn, {
            event_type: "new_patient",
            title: "New Patient Registration",
            message: `${fullName} (${email}) was registered as a patient.`,
            entity_type: "patient",
            entity_id: pIns?.insertId || newUserId,
            action_url: "./patients.html",
            metadata: { user_id: newUserId, name: fullName, email }
          });
        } else if (normalizedRole === "Doctor") {
          const [dIns] = await conn.execute(
            `INSERT INTO doctors (name, specialization, contact, email, user_id, otp_verified)
             VALUES (?, ?, ?, ?, ?, 1)`,
            [fullName, specialization || "General Rehabilitation", phone || "", email, newUserId]
          );
          await createAdminNotification(conn, {
            event_type: "new_doctor",
            title: "New Doctor Registration",
            message: `${fullName} (${specialization || "General Rehabilitation"}) was added to the medical network.`,
            entity_type: "doctor",
            entity_id: dIns?.insertId || newUserId,
            action_url: "./doctors.html",
            metadata: { user_id: newUserId, name: fullName, email, specialization }
          });
        } else if (normalizedRole === "Therapist") {
          const [tIns] = await conn.execute(
            `INSERT INTO therapists (name, specialization, contact, email, user_id, otp_verified)
             VALUES (?, ?, ?, ?, ?, 1)`,
            [fullName, specialization || "Physical Therapy", phone || "", email, newUserId]
          );
          await createAdminNotification(conn, {
            event_type: "new_therapist",
            title: "New Therapist Registration",
            message: `${fullName} (${specialization || "Physical Therapy"}) joined as a rehabilitation therapist.`,
            entity_type: "therapist",
            entity_id: tIns?.insertId || newUserId,
            action_url: "./therapists.html",
            metadata: { user_id: newUserId, name: fullName, email, specialization }
          });
        } else if (normalizedRole === "Hospital") {
          await createAdminNotification(conn, {
            event_type: "new_hospital",
            title: "New Hospital Registration",
            message: `${body.hospital_name || fullName} (${email}) registered as a partner hospital/clinic.`,
            entity_type: "hospital",
            entity_id: newUserId,
            action_url: "./admin-subscriptions.html",
            metadata: { user_id: newUserId, hospital_name: body.hospital_name || fullName, email }
          });
        }
      } catch (syncErr) {
        console.warn("[admin-users] profile sync notice:", syncErr.message);
      }

      await conn.end();
      return res.status(201).json({
        success: true,
        message: `${normalizedRole} user created successfully.`,
        user: {
          user_id: Number(newUserId),
          username,
          full_name: fullName,
          email,
          role: normalizedRole,
          account_status: "Active"
        }
      });
    }

    // -----------------------------------------------------------------------
    // PUT: Update User
    // -----------------------------------------------------------------------
    if (req.method === "PUT") {
      const body = parseJsonBody(req);
      const userId = parseInt(body.user_id, 10);
      if (!userId) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Valid user_id is required." });
      }

      const [existing] = await conn.execute(
        "SELECT user_id, username, email, role FROM users WHERE user_id = ? LIMIT 1",
        [userId]
      );
      if (!existing || existing.length === 0) {
        await conn.end();
        return res.status(404).json({ success: false, message: "User not found." });
      }

      const username = (body.username || existing[0].username || "").toString().trim();
      const email = (body.email || existing[0].email || "").toString().trim().toLowerCase();
      const fullName = (body.full_name || body.name || username).toString().trim();
      const phone = (body.phone || "").toString().trim();
      const rawRole = (body.role || existing[0].role || "Patient").toString().trim();
      const roleMap = { patient: "Patient", doctor: "Doctor", therapist: "Therapist", hospital: "Hospital", admin: "Admin", superadmin: "SuperAdmin" };
      const normalizedRole = roleMap[rawRole.toLowerCase()] || rawRole;
      const existingRoleLower = String(existing[0].role || "").toLowerCase();
      const targetRoleLower = String(normalizedRole || "").toLowerCase();
      if (
        (existingRoleLower === "admin" || existingRoleLower === "superadmin" || targetRoleLower === "admin" || targetRoleLower === "superadmin") &&
        !isSuperAdminUser(adminUser)
      ) {
        await conn.end();
        return res.status(403).json({
          success: false,
          error: "super_admin_required",
          message: "Forbidden: Only Super Admin can manage Admin roles or escalate administrative privileges."
        });
      }
      const accountStatus = body.account_status ? String(body.account_status).trim().toLowerCase() : null;
      const isVerified = body.is_verified !== undefined ? (body.is_verified ? 1 : 0) : null;

      const [dups] = await conn.execute(
        "SELECT user_id FROM users WHERE (LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)) AND user_id != ? LIMIT 1",
        [username, email, userId]
      );
      if (dups && dups.length > 0) {
        await conn.end();
        return res.status(409).json({ success: false, message: "Username or email is already used by another account." });
      }

      await conn.execute(
        "UPDATE users SET username = ?, email = ?, role = ?, phone = ?, doctor_name = ?, account_status = COALESCE(?, account_status), is_verified = COALESCE(?, is_verified) WHERE user_id = ?",
        [username, email, normalizedRole, phone || null, fullName, accountStatus, isVerified, userId]
      );
      await recordAuditLog(conn, adminUser, "user_updated", "user", userId, { username, role: normalizedRole, accountStatus, isVerified }, req);

      try {
        await conn.execute("UPDATE patients SET name = ?, email = ?, contact = ? WHERE user_id = ?", [fullName, email, phone || "", userId]);
        await conn.execute("UPDATE doctors SET name = ?, email = ?, contact = ? WHERE user_id = ?", [fullName, email, phone || "", userId]);
        await conn.execute("UPDATE therapists SET name = ?, email = ?, contact = ? WHERE user_id = ?", [fullName, email, phone || "", userId]);
      } catch (_) { }

      await conn.end();
      return res.status(200).json({
        success: true,
        message: "User updated successfully.",
        user: { user_id: userId, username, full_name: fullName, email, role: normalizedRole }
      });
    }

    // -----------------------------------------------------------------------
    // DELETE: Delete User (Protects Primary Admin)
    // -----------------------------------------------------------------------
    if (req.method === "DELETE") {
      const body = parseJsonBody(req);
      const userId = parseInt((req.query && req.query.user_id) || body.user_id, 10);
      if (!userId) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Valid user_id is required." });
      }

      const [targetRows] = await conn.execute(
        "SELECT user_id, username, role FROM users WHERE user_id = ? LIMIT 1",
        [userId]
      );
      if (!targetRows || targetRows.length === 0) {
        await conn.end();
        return res.status(404).json({ success: false, message: "User not found." });
      }

      if (userId === 1 || (targetRows[0].username || "").toLowerCase() === "admin") {
        await conn.end();
        return res.status(400).json({
          success: false,
          message: "Primary administrator account cannot be deleted."
        });
      }

      try {
        await conn.execute("DELETE FROM patients WHERE user_id = ?", [userId]);
        await conn.execute("DELETE FROM doctors WHERE user_id = ?", [userId]);
        await conn.execute("DELETE FROM therapists WHERE user_id = ?", [userId]);
      } catch (_) { }

      await conn.execute("DELETE FROM users WHERE user_id = ?", [userId]);
      await conn.end();

      return res.status(200).json({
        success: true,
        message: `User #${userId} deleted successfully.`
      });
    }

    // -----------------------------------------------------------------------
    // GET: List Paginated / Filtered Users
    // -----------------------------------------------------------------------
    const query = req.query || {};
    const search = (query.search || "").toString().trim();
    const roleFilter = (query.role || "all").toString().trim().toLowerCase();
    const statusFilter = (query.status || "all").toString().trim().toLowerCase();
    const page = Math.max(1, parseInt(query.page || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit || "10", 10) || 10));
    const offset = (page - 1) * limit;

    const statusExpr = `
      CASE
        WHEN LOWER(COALESCE(u.role, '')) IN ('admin', 'superadmin', 'administrator') THEN 'Active'
        WHEN LOWER(COALESCE(u.role, '')) IN ('doctor', 'practitioner') THEN IF(COALESCE(d.otp_verified, 0) = 1, 'Active', 'Pending Verification')
        WHEN LOWER(COALESCE(u.role, '')) IN ('therapist', 'physiotherapist') THEN IF(t.user_id IS NOT NULL AND COALESCE(t.otp_verified, 0) = 0, 'Pending Verification', 'Active')
        ELSE IF(p.user_id IS NOT NULL AND COALESCE(p.otp_verified, 1) = 0, 'Pending Verification', 'Active')
      END
    `;

    // Build WHERE clauses safely with parameterized queries
    const conditions = [];
    const params = [];

    if (roleFilter && roleFilter !== "all") {
      if (roleFilter === "admin") {
        conditions.push("LOWER(COALESCE(u.role, '')) IN ('admin', 'superadmin', 'administrator')");
      } else if (roleFilter === "doctor") {
        conditions.push("LOWER(COALESCE(u.role, '')) IN ('doctor', 'practitioner')");
      } else if (roleFilter === "therapist") {
        conditions.push("LOWER(COALESCE(u.role, '')) IN ('therapist', 'physiotherapist')");
      } else if (roleFilter === "patient") {
        conditions.push("LOWER(COALESCE(u.role, '')) = 'patient'");
      } else {
        conditions.push("LOWER(COALESCE(u.role, '')) = ?");
        params.push(roleFilter);
      }
    }

    if (statusFilter && statusFilter !== "all") {
      if (statusFilter === "active") {
        conditions.push(`(${statusExpr}) = 'Active'`);
      } else if (statusFilter === "pending" || statusFilter === "pending verification") {
        conditions.push(`(${statusExpr}) = 'Pending Verification'`);
      }
    }

    if (search) {
      const likeTerm = `%${search.toLowerCase()}%`;
      conditions.push("(CAST(u.user_id AS CHAR) LIKE ? OR LOWER(COALESCE(u.username, '')) LIKE ? OR LOWER(COALESCE(u.email, '')) LIKE ?)");
      params.push(likeTerm, likeTerm, likeTerm);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    // 1. Role summary counts across entire users table (5 cards)
    let roleSummary = { all: 0, patient: 0, doctor: 0, therapist: 0, admin: 0 };
    try {
      const [sumRows] = await conn.query(
        `SELECT
           COUNT(*) AS total_all,
           SUM(CASE WHEN LOWER(COALESCE(role, '')) = 'patient' THEN 1 ELSE 0 END) AS total_patient,
           SUM(CASE WHEN LOWER(COALESCE(role, '')) IN ('doctor', 'practitioner') THEN 1 ELSE 0 END) AS total_doctor,
           SUM(CASE WHEN LOWER(COALESCE(role, '')) IN ('therapist', 'physiotherapist') THEN 1 ELSE 0 END) AS total_therapist,
           SUM(CASE WHEN LOWER(COALESCE(role, '')) IN ('admin', 'superadmin', 'administrator') THEN 1 ELSE 0 END) AS total_admin
         FROM users`
      );
      if (sumRows && sumRows[0]) {
        roleSummary = {
          all: Number(sumRows[0].total_all || 0),
          patient: Number(sumRows[0].total_patient || 0),
          doctor: Number(sumRows[0].total_doctor || 0),
          therapist: Number(sumRows[0].total_therapist || 0),
          admin: Number(sumRows[0].total_admin || 0)
        };
      }
    } catch (sumErr) {
      console.warn("[admin-users] summary query notice:", sumErr.message);
    }

    // 2. Filtered total count for pagination
    const [countRows] = await conn.query(
      `SELECT COUNT(*) AS total
       FROM users u
       LEFT JOIN patients p ON p.user_id = u.user_id
       LEFT JOIN doctors d ON d.user_id = u.user_id
       LEFT JOIN therapists t ON t.user_id = u.user_id
       ${whereClause}`,
      params
    );
    const total = countRows && countRows[0] ? Number(countRows[0].total || 0) : 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const safeLimit = Number.isFinite(limit) ? Math.floor(limit) : 10;
    const safeOffset = Number.isFinite(offset) ? Math.floor(offset) : 0;

    // 3. Fetch paginated users (NEVER select u.password)
    const [rows] = await conn.query(
      `SELECT
         u.user_id,
         u.username,
         COALESCE(NULLIF(p.name, ''), NULLIF(d.name, ''), NULLIF(t.name, ''), NULLIF(u.doctor_name, ''), u.username) AS full_name,
         u.email,
         u.role,
         (${statusExpr}) AS computed_status,
         u.phone,
         u.hospital_name,
         u.doctor_specialization,
         u.city,
         u.state,
         u.created_at
       FROM users u
       LEFT JOIN patients p ON p.user_id = u.user_id
       LEFT JOIN doctors d ON d.user_id = u.user_id
       LEFT JOIN therapists t ON t.user_id = u.user_id
       ${whereClause}
       ORDER BY u.user_id DESC
       LIMIT ${safeLimit} OFFSET ${safeOffset}`,
      params
    );

    await conn.end();

    // Whitelist and normalize output (guarantee zero password exposure)
    const users = (rows || []).map((row) => {
      const rawRole = (row.role || "Patient").toString().trim();
      const lowerRole = rawRole.toLowerCase();
      let displayRole = "Patient";
      if (["admin", "superadmin", "administrator"].includes(lowerRole)) {
        displayRole = "Admin";
      } else if (["doctor", "practitioner"].includes(lowerRole)) {
        displayRole = "Doctor";
      } else if (["therapist", "physiotherapist"].includes(lowerRole)) {
        displayRole = "Therapist";
      } else if (lowerRole === "patient") {
        displayRole = "Patient";
      } else if (rawRole) {
        displayRole = rawRole.charAt(0).toUpperCase() + rawRole.slice(1);
      }

      return {
        user_id: Number(row.user_id),
        username: row.username || "",
        full_name: row.full_name || row.username || "User",
        email: row.email || "",
        role: displayRole,
        account_status: row.computed_status || "Active",
        phone: row.phone || "",
        hospital_name: row.hospital_name || "",
        specialization: row.doctor_specialization || "",
        city: row.city || "",
        state: row.state || "",
        created_at: row.created_at || null
      };
    });

    return res.status(200).json({
      success: true,
      database: "cerebral_palsy_db",
      users,
      summary: roleSummary,
      pagination: {
        total,
        page,
        limit,
        total_pages: totalPages
      }
    });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) { }
    console.error("[admin-users] Query error:", err);
    return res.status(500).json({
      success: false,
      error: "query_failed",
      message: "Failed to process registered users request."
    });
  }
}

// ---------------------------------------------------------------------------
// Admin Doctors Management Handler (/api/doctors)
// Returns real doctors from cerebral_palsy_db.doctors (no dummy data)
// ---------------------------------------------------------------------------
async function handleAdminDoctors(req, res) {
  if (!["GET", "DELETE"].includes(req.method)) {
    return res.status(405).json({
      success: false,
      error: "method_not_allowed",
      message: "Method not allowed. Use GET or DELETE."
    });
  }

  const conn = await getDbConnection();
  if (!conn) {
    return res.status(503).json({
      success: false,
      error: "database_unavailable",
      message: "Unable to connect to cerebral_palsy_db. Please try again shortly."
    });
  }

  try {
    if (req.method === "DELETE") {
      const doctorId = parseInt((req.query && req.query.doctor_id) || (req.url || "").split("?")[0].split("/").pop(), 10);
      if (!doctorId) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Valid doctor_id is required." });
      }
      let body = req.body || {};
      if (typeof body === "string") {
        try { body = JSON.parse(body); } catch (_) { body = {}; }
      }
      const removeReason = (body.reason || (req.query && req.query.reason) || "").toString().trim();
      const sendEmailFlag = body.send_email !== false && (req.query && req.query.send_email !== "false");

      const [existing] = await conn.execute(
        "SELECT doctor_id, user_id, name, email FROM doctors WHERE doctor_id = ? LIMIT 1",
        [doctorId]
      );
      if (!existing || existing.length === 0) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Doctor not found." });
      }
      const docRow = existing[0];

      try { await conn.execute("DELETE FROM doctor_documents WHERE doctor_id = ?", [doctorId]); } catch (_) { }
      await conn.execute("DELETE FROM doctors WHERE doctor_id = ?", [doctorId]);
      if (docRow.user_id) {
        try {
          await conn.execute(
            "DELETE FROM users WHERE user_id = ? AND LOWER(COALESCE(role, '')) IN ('doctor', 'practitioner')",
            [docRow.user_id]
          );
        } catch (_) { }
      }
      await conn.end();

      let emailResult = { sent: false, error: null };
      if (sendEmailFlag && docRow.email && removeReason) {
        emailResult = await sendDoctorVerificationEmail(docRow.email, docRow.name, "account_removed", {
          remarks: removeReason
        });
      }

      return res.status(200).json({
        success: true,
        email_sent: emailResult.sent,
        message: emailResult.sent
          ? "Doctor account removed and notification email sent."
          : "Doctor account removed successfully."
      });
    }

    // GET: Fetch all doctors from TiDB
    const [rows] = await conn.query(
      `SELECT
         doctor_id,
         name,
         specialization,
         contact,
         email,
         user_id,
         gender,
         registration_number,
         experience_years,
         otp_verified,
         verification_status,
         created_at
       FROM doctors
       ORDER BY doctor_id DESC`
    );
    await conn.end();

    const doctors = (rows || []).map((d) => ({
      doctor_id: Number(d.doctor_id),
      name: d.name || "",
      specialization: d.specialization || "",
      contact: d.contact || "",
      email: d.email || "",
      user_id: d.user_id ? Number(d.user_id) : null,
      gender: d.gender || "",
      registration_number: d.registration_number || "",
      experience_years: d.experience_years != null ? Number(d.experience_years) : null,
      otp_verified: Number(d.otp_verified) === 1 ? 1 : 0,
      verification_status: d.verification_status || (Number(d.otp_verified) === 1 ? "Verified" : "Pending Verification"),
      created_at: d.created_at || null
    }));

    const total = doctors.length;
    const verified = doctors.filter((d) => d.otp_verified === 1).length;
    const pending = total - verified;
    const specializations = new Set(doctors.map((d) => (d.specialization || "").trim()).filter(Boolean)).size;

    return res.status(200).json({
      success: true,
      database: "cerebral_palsy_db",
      doctors,
      summary: {
        total,
        verified,
        pending,
        specializations
      }
    });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) { }
    console.error("[admin-doctors] Query error:", err);
    return res.status(500).json({
      success: false,
      error: "query_failed",
      message: "Failed to fetch doctors from database."
    });
  }
}


// ---------------------------------------------------------------------------
// Admin Appointments & Payments Audit Handler (/api/admin/appointments-audit)
// ---------------------------------------------------------------------------
async function handleAdminAppointmentsAudit(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, message: "Method not allowed. Use GET." });
  }
  const conn = await getDbConnection();
  if (!conn) {
    return res.status(503).json({ success: false, message: "Database unavailable." });
  }
  try {
    const [appointments] = await conn.query(`
      SELECT a.appointment_id, a.patient_id, a.doctor_id, a.appointment_date, a.appointment_time,
             a.status, a.payment_status, a.consultation_fee, a.razorpay_order_id, a.razorpay_payment_id,
             a.refund_id, a.refund_status, a.created_at,
             COALESCE(p.name, 'Patient') AS patient_name,
             COALESCE(d.name, 'Doctor') AS doctor_name
      FROM appointments a
      LEFT JOIN patients p ON p.patient_id = a.patient_id
      LEFT JOIN doctors d ON d.doctor_id = a.doctor_id
      ORDER BY a.appointment_id DESC LIMIT 100
    `);

    const [payments] = await conn.query(`
      SELECT py.*, COALESCE(p.name, u.username, 'Patient') AS patient_name, COALESCE(d.name, 'Doctor') AS doctor_name
      FROM payments py
      LEFT JOIN patients p ON p.patient_id = py.patient_id
      LEFT JOIN users u ON u.user_id = py.user_id
      LEFT JOIN doctors d ON d.doctor_id = py.doctor_id
      ORDER BY py.payment_id DESC LIMIT 100
    `);

    const [doctorFees] = await conn.query(`
      SELECT doctor_id, name, specialization, consultation_fee
      FROM doctors
      ORDER BY doctor_id DESC
    `);

    let refunds = [];
    try {
      const [rf] = await conn.query("SELECT * FROM subscription_refunds ORDER BY refund_id DESC LIMIT 50");
      refunds = rf || [];
    } catch (_) { }

    await conn.end();

    const payList = payments || [];
    return res.status(200).json({
      success: true,
      appointments: appointments || [],
      successful_payments: payList.filter((x) => ["captured", "paid", "success"].includes((x.status || "").toLowerCase())),
      pending_payments: payList.filter((x) => (x.status || "").toLowerCase() === "pending"),
      failed_payments: payList.filter((x) => (x.status || "").toLowerCase() === "failed"),
      doctor_consultation_fees: doctorFees || [],
      refund_records: refunds
    });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) { }
    return res.status(500).json({ success: false, message: err.message });
  }
}

// ---------------------------------------------------------------------------
// Patients Directory & Real KPI Handler (/api/patients)
// ---------------------------------------------------------------------------
async function handlePatientsDirectory(req, res) {
  const authUser = requireAuth(req, res, ["admin", "doctor", "therapist", "patient"], {
    unauthorized: "Authentication required to access patient directory records.",
    forbidden: "Forbidden: Your account role cannot access the patient directory."
  });
  if (!authUser) return;

  const conn = await getDbConnection();
  if (!conn) {
    return res.status(503).json({ success: false, message: "Database unavailable." });
  }

  const query = req.query || {};
  let body = req.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }

  const pathMatch = (req.url || "").match(/\/api\/patients\/(\d+)/i);
  const targetId = query.id ? parseInt(query.id, 10) : (pathMatch ? parseInt(pathMatch[1], 10) : null);

  try {
    if (req.method === "GET") {
      if (targetId) {
        const [[patientRow]] = await conn.query(
          `SELECT patient_id, name, age, gender, contact, email, otp_verified, address,
                  disability_details, registration_date, user_id, created_at, profile_photo
           FROM patients
           WHERE patient_id = ? LIMIT 1`,
          [targetId]
        );
        if (!patientRow) {
          await conn.end();
          return res.status(404).json({ success: false, message: "Patient record not found." });
        }
        if (authUser.role === "patient" && Number(patientRow.user_id) !== authUser.user_id) {
          await conn.end();
          return res.status(403).json({
            success: false,
            error: "forbidden_ownership",
            message: "Forbidden: You can only view your own patient record."
          });
        }
        await conn.end();
        return res.status(200).json({
          success: true,
          patient: patientRow,
          patients: [patientRow]
        });
      }

      if (authUser.role === "patient") {
        const [ownPatients] = await conn.query(
          `SELECT patient_id, name, age, gender, contact, email, otp_verified, address,
                  disability_details, registration_date, user_id, created_at, profile_photo
           FROM patients
           WHERE user_id = ?
           ORDER BY patient_id DESC`,
          [authUser.user_id]
        );
        const ownIds = (ownPatients || []).map((p) => Number(p.patient_id));
        const inPlaceholders = ownIds.length > 0 ? ownIds.map(() => "?").join(",") : "-1";
        let ownTodayAppts = 0;
        let ownActiveTherapies = 0;
        let ownReports = 0;
        if (ownIds.length > 0) {
          const [[{ cnt: aCnt }]] = await conn.query(
            `SELECT COUNT(*) AS cnt FROM appointments WHERE patient_id IN (${inPlaceholders}) AND DATE(appointment_date) = CURDATE() AND LOWER(COALESCE(status,'')) NOT IN ('cancelled','rejected','refunded')`,
            ownIds
          );
          const [[{ cnt: tCnt }]] = await conn.query(
            `SELECT COUNT(*) AS cnt FROM therapy_sessions WHERE patient_id IN (${inPlaceholders}) AND LOWER(COALESCE(status,'active')) NOT IN ('cancelled','completed')`,
            ownIds
          );
          const [[{ cnt: rCnt }]] = await conn.query(
            `SELECT COUNT(*) AS cnt FROM progress_reports WHERE patient_id IN (${inPlaceholders})`,
            ownIds
          );
          ownTodayAppts = Number(aCnt || 0);
          ownActiveTherapies = Number(tCnt || 0);
          ownReports = Number(rCnt || 0);
        }
        await conn.end();
        return res.status(200).json({
          success: true,
          patients: ownPatients || [],
          stats: {
            total_patients: (ownPatients || []).length,
            today_appointments: ownTodayAppts,
            active_therapies: ownActiveTherapies,
            progress_reports: ownReports
          }
        });
      }

      const [patients] = await conn.query(`
        SELECT patient_id, name, age, gender, contact, email, otp_verified, address,
               disability_details, registration_date, user_id, created_at, profile_photo
        FROM patients
        ORDER BY patient_id DESC
      `);

      const [[{ cnt: totalPatients }]] = await conn.query("SELECT COUNT(*) AS cnt FROM patients");
      const [[{ cnt: todayAppointments }]] = await conn.query(
        "SELECT COUNT(*) AS cnt FROM appointments WHERE DATE(appointment_date) = CURDATE() AND LOWER(COALESCE(status,'')) NOT IN ('cancelled','rejected','refunded')"
      );
      const [[{ cnt: activeTherapies }]] = await conn.query(
        "SELECT COUNT(*) AS cnt FROM therapy_sessions WHERE LOWER(COALESCE(status,'active')) NOT IN ('cancelled','completed')"
      );
      const [[{ cnt: progressReports }]] = await conn.query("SELECT COUNT(*) AS cnt FROM progress_reports");

      await conn.end();
      return res.status(200).json({
        success: true,
        patients: patients || [],
        stats: {
          total_patients: Number(totalPatients || 0),
          today_appointments: Number(todayAppointments || 0),
          active_therapies: Number(activeTherapies || 0),
          progress_reports: Number(progressReports || 0)
        }
      });
    }

    if (req.method === "POST") {
      if (!CLINICAL_ROLES.has(authUser.role)) {
        await conn.end();
        return res.status(403).json({
          success: false,
          error: "forbidden",
          message: "Forbidden: Only authorized clinical staff or Administrators can create patient records."
        });
      }

      const requestedUid = body.user_id ? parseInt(body.user_id, 10) : null;
      if (authUser.role !== "admin" && requestedUid && requestedUid !== authUser.user_id) {
        await conn.end();
        return res.status(403).json({
          success: false,
          error: "forbidden_user_id",
          message: "Forbidden: Cannot assign a patient record to another user ID."
        });
      }
      const userId = authUser.role === "admin" ? requestedUid : null;

      const name = (body.name || "").toString().trim();
      const age = body.age ? parseInt(body.age, 10) : null;
      const gender = (body.gender || "").toString().trim() || null;
      const contact = (body.contact || "").toString().trim();
      const address = (body.address || "").toString().trim() || null;
      const disability = (body.disability_details || "").toString().trim() || null;
      const regDate = body.registration_date || new Date().toISOString().split("T")[0];
      const email = (body.email || "").toString().trim() || null;
      const otpVerified = body.otp_verified ? 1 : 0;

      if (!name || !contact) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Patient name and contact number are required." });
      }

      const [ins] = await conn.query(
        `INSERT INTO patients (name, age, gender, contact, email, otp_verified, address, disability_details, registration_date, user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [name, age, gender, contact, email, otpVerified, address, disability, regDate, userId]
      );
      const [[created]] = await conn.query("SELECT * FROM patients WHERE patient_id = ?", [ins.insertId]);
      await createAdminNotification(conn, {
        event_type: "new_patient",
        title: "New Patient Registration",
        message: `${name}${email ? " (" + email + ")" : ""} was added to the Patients directory.`,
        entity_type: "patient",
        entity_id: ins.insertId,
        action_url: "./patients.html",
        metadata: { patient_id: ins.insertId, name, contact, email }
      });
      await conn.end();
      return res.status(201).json({ success: true, patient: created, patient_id: ins.insertId, message: "Patient registered successfully." });
    }

    if (req.method === "PUT" && targetId) {
      const [[existing]] = await conn.query("SELECT patient_id, user_id FROM patients WHERE patient_id = ? LIMIT 1", [targetId]);
      if (!existing) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Patient record not found." });
      }
      if (authUser.role === "patient" && Number(existing.user_id) !== authUser.user_id) {
        await conn.end();
        return res.status(403).json({
          success: false,
          error: "forbidden_ownership",
          message: "Forbidden: You can only update your own patient record."
        });
      }

      const name = (body.name || "").toString().trim();
      const age = body.age ? parseInt(body.age, 10) : null;
      const gender = (body.gender || "").toString().trim() || null;
      const contact = (body.contact || "").toString().trim();
      const address = (body.address || "").toString().trim() || null;
      const disability = (body.disability_details || "").toString().trim() || null;
      const email = (body.email || "").toString().trim() || null;

      await conn.query(
        `UPDATE patients
         SET name = COALESCE(NULLIF(?, ''), name),
             age = COALESCE(?, age),
             gender = COALESCE(?, gender),
             contact = COALESCE(NULLIF(?, ''), contact),
             email = COALESCE(?, email),
             address = COALESCE(?, address),
             disability_details = COALESCE(?, disability_details)
         WHERE patient_id = ?`,
        [name, age, gender, contact, email, address, disability, targetId]
      );
      const [[updated]] = await conn.query("SELECT * FROM patients WHERE patient_id = ?", [targetId]);
      await conn.end();
      return res.status(200).json({ success: true, patient: updated, message: "Patient updated successfully." });
    }

    if (req.method === "DELETE" && targetId) {
      if (authUser.role !== "admin") {
        await conn.end();
        return res.status(403).json({
          success: false,
          error: "forbidden",
          message: "Forbidden: Only authorized Administrators can permanently delete patient records."
        });
      }

      const [[existing]] = await conn.query("SELECT patient_id FROM patients WHERE patient_id = ? LIMIT 1", [targetId]);
      if (!existing) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Patient record not found." });
      }

      await conn.beginTransaction();
      try {
        await conn.query("DELETE FROM appointments WHERE patient_id = ?", [targetId]);
        await conn.query("DELETE FROM therapy_sessions WHERE patient_id = ?", [targetId]);
        await conn.query("DELETE FROM progress_reports WHERE patient_id = ?", [targetId]);
        await conn.query("DELETE FROM patients WHERE patient_id = ?", [targetId]);
        await conn.commit();
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      }
      await conn.end();
      return res.status(200).json({ success: true, message: "Patient deleted successfully." });
    }

    await conn.end();
    return res.status(405).json({ success: false, message: "Method not allowed." });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) { }
    return res.status(500).json({ success: false, message: err.message });
  }
}

// ---------------------------------------------------------------------------
// Doctor Document Verification System Handlers
// ---------------------------------------------------------------------------
const REQUIRED_DOC_TYPES = ["degree_cert", "medical_reg_cert", "id_proof"];
const ALL_DOC_TYPES = ["degree_cert", "medical_reg_cert", "id_proof", "clinic_cert"];

function parseMtSessionFromReq(req) {
  try {
    const cookieHeader = (req && req.headers && req.headers.cookie) || "";
    const match = cookieHeader.match(/(?:^|;\s*)mt_session=([^;]+)/);
    if (!match || !match[1]) return null;
    const token = decodeURIComponent(match[1].trim());
    if (!token.includes(".")) return null;
    const [encoded, sig] = token.split(".");
    const secret = process.env.SESSION_SECRET || process.env.RAZORPAY_KEY_SECRET || "";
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

async function ensureDoctorDocsSchema(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS doctor_documents (
      doc_id INT AUTO_INCREMENT PRIMARY KEY,
      doctor_id INT NOT NULL,
      user_id INT NULL,
      doc_type VARCHAR(64) NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      mime_type VARCHAR(100) NOT NULL,
      file_size INT NOT NULL,
      file_data MEDIUMTEXT NOT NULL,
      status VARCHAR(40) NOT NULL DEFAULT 'Pending Verification',
      rejection_remarks TEXT NULL,
      uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      verified_at TIMESTAMP NULL,
      verified_by VARCHAR(100) NULL,
      UNIQUE KEY uniq_doc_per_doctor (doctor_id, doc_type)
    )
  `);
  try {
    await conn.query("ALTER TABLE doctors ADD COLUMN IF NOT EXISTS verification_status VARCHAR(40) DEFAULT 'Pending Verification'");
  } catch (_) { }
}

async function recomputeDoctorVerificationStatus(conn, doctorId) {
  const [rows] = await conn.query(
    "SELECT doc_type, status FROM doctor_documents WHERE doctor_id = ?",
    [doctorId]
  );
  const statusByType = new Map((rows || []).map((r) => [r.doc_type, r.status]));
  const allThreeVerified = REQUIRED_DOC_TYPES.every((t) => statusByType.get(t) === "Verified");
  const anyRejected = REQUIRED_DOC_TYPES.some((t) => {
    const s = statusByType.get(t);
    return s === "Rejected" || s === "Resubmission Required";
  });

  const overallStatus = allThreeVerified
    ? "Verified"
    : anyRejected
      ? "Resubmission Required"
      : "Pending Verification";

  await conn.query(
    "UPDATE doctors SET verification_status = ?, otp_verified = ? WHERE doctor_id = ?",
    [overallStatus, allThreeVerified ? 1 : 0, doctorId]
  );
  return overallStatus;
}

async function handleAdminDoctorDocs(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, message: "Method not allowed. Use GET." });
  }
  const conn = await getDbConnection();
  if (!conn) return res.status(503).json({ success: false, message: "Database unavailable." });
  try {
    await ensureDoctorDocsSchema(conn);
    const [doctors] = await conn.query(`
      SELECT doctor_id, name, specialization, email, contact, otp_verified, verification_status, created_at
      FROM doctors
      ORDER BY doctor_id DESC
    `);
    const [docs] = await conn.query(`
      SELECT doc_id, doctor_id, user_id, doc_type, file_name, mime_type, file_size,
             status, rejection_remarks, uploaded_at, verified_at, verified_by
      FROM doctor_documents
      ORDER BY uploaded_at DESC
    `);
    await conn.end();

    const docsByDoctor = {};
    (docs || []).forEach((d) => {
      if (!docsByDoctor[d.doctor_id]) docsByDoctor[d.doctor_id] = [];
      docsByDoctor[d.doctor_id].push(d);
    });

    const items = (doctors || []).map((doc) => ({
      ...doc,
      verification_status: doc.verification_status || (doc.otp_verified ? "Verified" : "Pending Verification"),
      documents: docsByDoctor[doc.doctor_id] || []
    }));

    return res.status(200).json({ success: true, doctors: items });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) { }
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function handleViewDoctorDoc(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, message: "Method not allowed. Use GET." });
  }
  const roleHeader = (req.headers["x-admin-role"] || req.headers["x-user-role"] || req.query.role || "").toLowerCase();
  const token = req.headers["x-admin-token"] || req.query.token || "";
  const cookieHeader = req.headers["cookie"] || "";
  const isAdmin = ["admin", "superadmin", "administrator"].includes(roleHeader) ||
    Boolean(token && token.length >= 8) ||
    cookieHeader.includes("admin_logged_in=true");
  const sessionUser = parseMtSessionFromReq(req);

  if (roleHeader === "patient" || (sessionUser && String(sessionUser.role || "").toLowerCase() === "patient")) {
    return res.status(403).json({ success: false, error: "forbidden", message: "Patients cannot access private doctor documents." });
  }
  if (!isAdmin && !sessionUser) {
    return res.status(401).json({ success: false, error: "unauthorized", message: "Authentication required to preview documents." });
  }

  const docId = parseInt((req.query && req.query.doc_id) || "0", 10);
  if (!docId) return res.status(400).json({ success: false, message: "doc_id is required." });

  const conn = await getDbConnection();
  if (!conn) return res.status(503).json({ success: false, message: "Database unavailable." });
  try {
    await ensureDoctorDocsSchema(conn);
    const [rows] = await conn.query(
      `SELECT dd.*, d.user_id AS doc_owner_user_id
       FROM doctor_documents dd
       LEFT JOIN doctors d ON d.doctor_id = dd.doctor_id
       WHERE dd.doc_id = ? LIMIT 1`,
      [docId]
    );
    await conn.end();
    if (!rows || rows.length === 0) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }
    const doc = rows[0];
    if (!isAdmin) {
      const callerUid = Number(sessionUser.user_id);
      if (callerUid !== Number(doc.user_id) && callerUid !== Number(doc.doc_owner_user_id)) {
        return res.status(403).json({ success: false, error: "forbidden", message: "Access denied to another doctor's document." });
      }
    }

    const buf = Buffer.from(doc.file_data, "base64");
    res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename="${(doc.file_name || "document").replace(/"/g, "")}"`);
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).send(buf);
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) { }
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function handleVerifyDoctorLocation(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Method not allowed." });
  }
  const conn = await getDbConnection();
  if (!conn) return res.status(503).json({ success: false, message: "Database unavailable." });
  try {
    const body = parseBody(req);
    const doctorId = parseInt(body.doctor_id || "0", 10);
    const decision = String(body.decision || "verify").toLowerCase();
    const note = (body.note || "").toString().trim().slice(0, 255);
    if (!doctorId || !["verify", "reject"].includes(decision)) {
      await conn.end();
      return res.status(400).json({ success: false, message: "doctor_id and valid decision (verify/reject) required." });
    }
    try { await conn.query("ALTER TABLE doctors ADD COLUMN IF NOT EXISTS location_verified TINYINT(1) DEFAULT 0"); } catch (_) {}
    try { await conn.query("ALTER TABLE doctors ADD COLUMN IF NOT EXISTS location_verified_at TIMESTAMP NULL"); } catch (_) {}
    try { await conn.query("ALTER TABLE doctors ADD COLUMN IF NOT EXISTS location_note VARCHAR(255) NULL"); } catch (_) {}
    const isVerified = decision === "verify" ? 1 : 0;
    await conn.execute(
      "UPDATE doctors SET location_verified = ?, location_verified_at = NOW(), location_note = ? WHERE doctor_id = ?",
      [isVerified, note || (isVerified ? "Location verified by Admin" : "Location rejected by Admin"), doctorId]
    );
    await conn.end();
    return res.status(200).json({
      success: true,
      doctor_id: doctorId,
      location_verified: isVerified,
      message: isVerified ? "Doctor clinic location verified." : "Doctor clinic location rejected."
    });
  } catch (err) {
    try { await conn.end(); } catch (_) {}
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function handleVerifyDoctorAccount(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Method not allowed." });
  }
  const conn = await getDbConnection();
  if (!conn) return res.status(503).json({ success: false, message: "Database unavailable." });
  try {
    const body = parseBody(req);
    const doctorId = parseInt(body.doctor_id || "0", 10);
    const decision = String(body.decision || "verify").toLowerCase();
    if (!doctorId || !["verify", "reject"].includes(decision)) {
      await conn.end();
      return res.status(400).json({ success: false, message: "doctor_id and valid decision (verify/reject) required." });
    }
    try { await conn.query("ALTER TABLE doctors ADD COLUMN IF NOT EXISTS verification_status VARCHAR(40) DEFAULT 'Pending Verification'"); } catch (_) {}
    const statusVal = decision === "verify" ? "Verified" : "Rejected";
    const otpVal = decision === "verify" ? 1 : 0;
    await conn.execute(
      "UPDATE doctors SET verification_status = ?, otp_verified = ? WHERE doctor_id = ?",
      [statusVal, otpVal, doctorId]
    );
    await conn.end();
    return res.status(200).json({
      success: true,
      doctor_id: doctorId,
      verification_status: statusVal,
      message: decision === "verify" ? "Doctor verified and granted application access." : "Doctor verification rejected."
    });
  } catch (err) {
    try { await conn.end(); } catch (_) {}
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function handleVerifyDoctorDoc(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Method not allowed. Use POST." });
  }
  let body = req.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  const docId = parseInt(body.doc_id || "0", 10);
  const actionType = (body.action_type || body.decision || "").toString().toLowerCase();
  const remarks = (body.remarks || body.rejection_remarks || "").toString().trim();
  const adminUser = (body.admin_username || req.headers["x-admin-user"] || "admin").toString();

  if (!docId || !["approve", "verify", "reject", "resubmit"].includes(actionType)) {
    return res.status(400).json({ success: false, message: "doc_id and valid decision (approve, reject, resubmit) are required." });
  }
  if ((actionType === "reject" || actionType === "resubmit") && !remarks) {
    return res.status(400).json({ success: false, message: "Rejection remarks are required when rejecting or requesting resubmission." });
  }

  const newStatus = (actionType === "approve" || actionType === "verify")
    ? "Verified"
    : actionType === "resubmit"
      ? "Resubmission Required"
      : "Rejected";

  const conn = await getDbConnection();
  if (!conn) return res.status(503).json({ success: false, message: "Database unavailable." });
  try {
    await ensureDoctorDocsSchema(conn);
    const [rows] = await conn.query(
      `SELECT dd.doctor_id, dd.doc_type, d.name AS doctor_name, d.email AS doctor_email
       FROM doctor_documents dd
       LEFT JOIN doctors d ON d.doctor_id = dd.doctor_id
       WHERE dd.doc_id = ? LIMIT 1`,
      [docId]
    );
    if (!rows || rows.length === 0) {
      await conn.end();
      return res.status(404).json({ success: false, message: "Document not found." });
    }
    const doctorId = rows[0].doctor_id;
    const docType = rows[0].doc_type;
    const doctorName = rows[0].doctor_name;
    const doctorEmail = rows[0].doctor_email;

    await conn.query(
      `UPDATE doctor_documents
       SET status = ?, rejection_remarks = ?, verified_at = NOW(), verified_by = ?
       WHERE doc_id = ?`,
      [newStatus, newStatus === "Verified" ? null : remarks, adminUser, docId]
    );

    const doctorOverallStatus = await recomputeDoctorVerificationStatus(conn, doctorId);
    await conn.end();

    let emailResult = { sent: false, error: null };
    if (doctorEmail) {
      if (newStatus === "Rejected" || newStatus === "Resubmission Required") {
        emailResult = await sendDoctorVerificationEmail(doctorEmail, doctorName, "rejected", {
          docType,
          remarks
        });
      } else if (doctorOverallStatus === "Verified") {
        emailResult = await sendDoctorVerificationEmail(doctorEmail, doctorName, "verified", {
          docType
        });
      }
    }

    return res.status(200).json({
      success: true,
      doc_id: docId,
      doctor_id: doctorId,
      document_status: newStatus,
      doctor_verification_status: doctorOverallStatus,
      email_sent: emailResult.sent,
      email_error: emailResult.error,
      message: `Document marked as ${newStatus}. Doctor overall status: ${doctorOverallStatus}.${emailResult.sent ? " Notification email sent to doctor." : ""}`
    });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) { }
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function resolveDoctorIdentityForDocs(conn, req, body) {
  const sessionUser = parseMtSessionFromReq(req);
  const roleHint = (req.headers["x-user-role"] || req.query?.role || body?.role || "").toLowerCase();
  if (roleHint === "patient" || (sessionUser && String(sessionUser.role || "").toLowerCase() === "patient")) {
    return { errorStatus: 403, errorMsg: "Forbidden: Patients cannot access doctor verification documents." };
  }
  const userId = sessionUser ? Number(sessionUser.user_id) : parseInt(req.headers["x-user-id"] || req.query?.user_id || body?.user_id || "0", 10);
  const doctorIdParam = parseInt(req.query?.doctor_id || body?.doctor_id || "0", 10);

  if (!userId && !doctorIdParam) {
    return { errorStatus: 401, errorMsg: "Doctor authentication required." };
  }

  let rows = [];
  if (userId) {
    const [r] = await conn.query("SELECT doctor_id, name, verification_status, otp_verified FROM doctors WHERE user_id = ? LIMIT 1", [userId]);
    rows = r || [];
  }
  if (!rows.length && doctorIdParam) {
    const [r] = await conn.query("SELECT doctor_id, name, verification_status, otp_verified FROM doctors WHERE doctor_id = ? LIMIT 1", [doctorIdParam]);
    rows = r || [];
  }
  if (!rows.length) {
    return { errorStatus: 404, errorMsg: "Doctor profile not found." };
  }
  return { doctor: rows[0], userId };
}

async function handleMyDoctorDocs(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, message: "Method not allowed. Use GET." });
  }
  const conn = await getDbConnection();
  if (!conn) return res.status(503).json({ success: false, message: "Database unavailable." });
  try {
    await ensureDoctorDocsSchema(conn);
    const resolved = await resolveDoctorIdentityForDocs(conn, req, {});
    if (resolved.errorStatus) {
      await conn.end();
      return res.status(resolved.errorStatus).json({ success: false, message: resolved.errorMsg });
    }
    const doc = resolved.doctor;
    const [docs] = await conn.query(
      `SELECT doc_id, doctor_id, doc_type, file_name, mime_type, file_size,
              status, rejection_remarks, uploaded_at, verified_at
       FROM doctor_documents
       WHERE doctor_id = ?`,
      [doc.doctor_id]
    );
    await conn.end();

    return res.status(200).json({
      success: true,
      doctor_id: doc.doctor_id,
      doctor_name: doc.name,
      doctor_verification_status: doc.verification_status || (doc.otp_verified ? "Verified" : "Pending Verification"),
      documents: docs || []
    });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) { }
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function handleResubmitDoctorDoc(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Method not allowed. Use POST." });
  }
  let body = req.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  const docType = (body.doc_type || "").toString().trim();
  const fileName = (body.file_name || "").toString().trim();
  const mimeType = (body.mime_type || "application/pdf").toString().trim().toLowerCase();
  const fileBase64 = (body.file_base64 || "").toString().trim();

  if (!ALL_DOC_TYPES.includes(docType) || !fileName || !fileBase64) {
    return res.status(400).json({ success: false, message: "doc_type, file_name, and file_base64 are required." });
  }
  if (!["application/pdf", "image/jpeg", "image/jpg", "image/png", "image/webp"].includes(mimeType)) {
    return res.status(400).json({ success: false, message: "Only PDF, JPG, PNG, and WEBP documents are allowed." });
  }
  const fileBuf = Buffer.from(fileBase64, "base64");
  if (!fileBuf.length || fileBuf.length > 5 * 1024 * 1024) {
    return res.status(400).json({ success: false, message: "File size must be between 1 byte and 5 MB." });
  }

  const conn = await getDbConnection();
  if (!conn) return res.status(503).json({ success: false, message: "Database unavailable." });
  try {
    await ensureDoctorDocsSchema(conn);
    const resolved = await resolveDoctorIdentityForDocs(conn, req, body);
    if (resolved.errorStatus) {
      await conn.end();
      return res.status(resolved.errorStatus).json({ success: false, message: resolved.errorMsg });
    }
    const doc = resolved.doctor;

    await conn.query(
      `INSERT INTO doctor_documents
         (doctor_id, user_id, doc_type, file_name, mime_type, file_size, file_data, status, rejection_remarks, uploaded_at, verified_at, verified_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Verification', NULL, NOW(), NULL, NULL)
       ON DUPLICATE KEY UPDATE
         file_name = VALUES(file_name),
         mime_type = VALUES(mime_type),
         file_size = VALUES(file_size),
         file_data = VALUES(file_data),
         status = 'Pending Verification',
         rejection_remarks = NULL,
         uploaded_at = NOW(),
         verified_at = NULL,
         verified_by = NULL`,
      [doc.doctor_id, resolved.userId || null, docType, fileName.slice(0, 255), mimeType, fileBuf.length, fileBase64]
    );
    const overallStatus = await recomputeDoctorVerificationStatus(conn, doc.doctor_id);
    await conn.end();

    return res.status(200).json({
      success: true,
      doctor_id: doc.doctor_id,
      doc_type: docType,
      document_status: "Pending Verification",
      doctor_verification_status: overallStatus,
      message: "Replacement document uploaded and queued for Admin verification."
    });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) { }
    return res.status(500).json({ success: false, message: err.message });
  }
}
