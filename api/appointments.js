// Serverless function for Vercel: /api/appointments & /api/doctors/public
// Handles:
// 1. Public Doctor Profiles (strictly excludes personal mobile number)
// 2. Server-calculated Razorpay Order Creation (prevents client fee tampering & double booking)
// 3. Server-side HMAC-SHA256 Payment Verification & Duplicate Callback Protection
// 4. Razorpay Webhook Verification (payment.captured, payment.failed, refund.processed)
// 5. Protected Doctor Contact Reveal (verifies Patient identity, ownership & Paid status)
// 6. Doctor Accept / Reject (Refund) / Complete Workflow

const crypto = require("crypto");
const https = require("https");
const { handleReviewsRoutes } = require("../lib/reviews-api");
const { createAdminNotification } = require("../lib/admin-notifications");
const { verifyMtSession, requireAuth, resolveOwnedProfileIds, applyCorsHeaders } = require("../lib/auth-middleware");
let mysql = null;
try { mysql = require("mysql2/promise"); } catch (e) { mysql = null; }

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "rzp_test_MultiTherapy2026";
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "mock_secret_MultiTherapyKey2026";
const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "mock_webhook_secret_2026";
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const EMAIL_FROM = process.env.EMAIL_FROM || "Multi Therapy <onboarding@resend.dev>";
const DEFAULT_CONSULTATION_FEE = 1500.0;

function verifyMtSessionCookie(req) {
  return verifyMtSession(req);
}

async function authorizeOrClose(req, res, conn, allowedRoles = null, messages = {}) {
  const authUser = requireAuth(req, res, allowedRoles, messages);
  if (!authUser && conn) {
    try { await conn.end(); } catch (_) {}
  }
  return authUser;
}

async function verifyPatientOwnershipForAppt(res, conn, appt, authUser) {
  if (authUser.role === "admin") return true;
  const owned = await resolveOwnedProfileIds(conn, authUser);
  const owns =
    Number(appt.user_id) === authUser.user_id ||
    owned.patientIds.includes(Number(appt.patient_id));
  if (!owns) {
    await conn.end();
    res.status(403).json({
      success: false,
      error: "forbidden_ownership",
      message: "Forbidden: You do not own this appointment."
    });
    return false;
  }
  return true;
}

async function verifyDoctorOwnershipForAppt(res, conn, appt, authUser, requestedDoctorId) {
  if (authUser.role === "admin") return true;
  const owned = await resolveOwnedProfileIds(conn, authUser);
  if (
    requestedDoctorId &&
    !owned.doctorIds.includes(Number(requestedDoctorId)) &&
    Number(requestedDoctorId) !== authUser.user_id
  ) {
    await conn.end();
    res.status(403).json({
      success: false,
      error: "forbidden_ownership",
      message: "Forbidden: Requested doctor_id does not match your authenticated account."
    });
    return false;
  }
  if (!appt.doctor_id || !owned.doctorIds.includes(Number(appt.doctor_id))) {
    await conn.end();
    res.status(403).json({
      success: false,
      error: "forbidden_ownership",
      message: "Forbidden: You are not the assigned doctor for this appointment."
    });
    return false;
  }
  return true;
}

async function getDbConnection() {
  if (!mysql) return null;
  try {
    return await mysql.createConnection({
      host: process.env.DB_HOST || "gateway01.ap-northeast-1.prod.aws.tidbcloud.com",
      user: process.env.DB_USER || "4EUekCnG6wabVPE.root",
      password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME || "cerebral_palsy_db",
      port: parseInt(process.env.DB_PORT || "4000", 10),
      ssl: { rejectUnauthorized: false },
      connectTimeout: 8000
    });
  } catch (err) {
    console.warn("[appointments-api] TiDB connection failed:", err.message);
    return null;
  }
}

let schemaEnsured = false;
async function ensureSchemaColumns(conn) {
  if (schemaEnsured || !conn) return;
  const alterStmts = [
    "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS qualification VARCHAR(255) NULL",
    "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS bio TEXT NULL",
    "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS available_days VARCHAR(255) NULL",
    "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS available_timings VARCHAR(255) NULL",
    "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS consultation_fee DECIMAL(10,2) DEFAULT 1500.00",
    "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS rating DECIMAL(3,2) DEFAULT NULL",
    "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS reviews_count INT DEFAULT 0",
    "ALTER TABLE doctors ADD COLUMN IF NOT EXISTS location_verified TINYINT(1) DEFAULT 0",
    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS payment_status VARCHAR(60) DEFAULT 'Pending Payment'",
    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS consultation_fee DECIMAL(10,2) DEFAULT 1500.00",
    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS razorpay_order_id VARCHAR(120) NULL",
    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS razorpay_payment_id VARCHAR(120) NULL",
    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS refund_id VARCHAR(120) NULL",
    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS refund_status VARCHAR(60) NULL",
    "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS rejection_reason VARCHAR(500) NULL",
    "ALTER TABLE payments ADD COLUMN IF NOT EXISTS appointment_id INT NULL",
    "ALTER TABLE payments ADD COLUMN IF NOT EXISTS patient_id INT NULL",
    "ALTER TABLE payments ADD COLUMN IF NOT EXISTS doctor_id INT NULL"
  ];
  for (const sql of alterStmts) {
    try { await conn.query(sql); } catch (_) {}
  }
  schemaEnsured = true;
}

function isRealRazorpayConfigured() {
  return (
    RAZORPAY_KEY_ID &&
    !RAZORPAY_KEY_ID.includes("MultiTherapy2026") &&
    !RAZORPAY_KEY_ID.includes("your_key_id") &&
    RAZORPAY_KEY_SECRET &&
    !RAZORPAY_KEY_SECRET.includes("mock_secret") &&
    !RAZORPAY_KEY_SECRET.includes("your_razorpay_secret")
  );
}

function callRazorpayAPI(endpoint, method, payload) {
  return new Promise((resolve, reject) => {
    if (!isRealRazorpayConfigured()) {
      return resolve({ simulated: true });
    }
    const auth = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64");
    const dataString = payload ? JSON.stringify(payload) : "";
    const req = https.request(
      `https://api.razorpay.com/v1${endpoint}`,
      {
        method: method || "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(dataString)
        },
        timeout: 8000
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          try {
            const parsed = JSON.parse(body);
            if (res.statusCode >= 200 && res.statusCode < 300) resolve(parsed);
            else reject(new Error(parsed.error?.description || `Razorpay error HTTP ${res.statusCode}`));
          } catch (e) {
            reject(new Error(`Invalid response from Razorpay: ${body}`));
          }
        });
      }
    );
    req.on("error", (err) => reject(err));
    req.on("timeout", () => { req.destroy(); reject(new Error("Razorpay API request timed out")); });
    if (dataString) req.write(dataString);
    req.end();
  });
}

async function sendDoctorBookingNotification(doctorEmail, doctorName, patientName, apptDate, apptTime, fee, apptId) {
  if (!doctorEmail || !RESEND_API_KEY) return;
  const postData = JSON.stringify({
    from: EMAIL_FROM,
    to: [doctorEmail],
    subject: `New Paid Appointment Request #APT-${apptId} - ${patientName}`,
    html: `<div style="font-family:Arial,sans-serif;padding:20px;">
      <h2>New Paid Appointment Request #APT-${apptId}</h2>
      <p>Dear <strong>${doctorName || "Doctor"}</strong>,</p>
      <p>Patient <strong>${patientName}</strong> has completed payment (₹${fee}) for <strong>${apptDate}</strong> at <strong>${apptTime}</strong>.</p>
      <p><a href="https://www.eidbc.com/doctor-appointments.html">Open Doctor Appointments</a></p>
    </div>`
  });
  try {
    const req = https.request("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(postData) },
      timeout: 6000
    });
    req.write(postData);
    req.end();
  } catch (_) {}
}

function isPaidStatusValidForContact(appt) {
  if (!appt) return false;
  const payStatus = (appt.payment_status || "").toLowerCase();
  const status = (appt.status || "").toLowerCase();
  if (payStatus !== "paid" && payStatus !== "captured") return false;
  const blockedStatuses = ["pending payment", "payment pending", "failed", "cancelled", "rejected", "refund pending", "refunded", "refund completed"];
  if (blockedStatuses.some((b) => status.includes(b))) return false;
  return true;
}

module.exports = async function handler(req, res) {
  applyCorsHeaders(req, res, "GET,OPTIONS,POST,PUT,DELETE", "X-User-Id, X-Patient-Id, X-User-Role, X-Razorpay-Signature");

  if (req.method === "OPTIONS") return res.status(200).end();

  let body = req.body || {};
  const rawBodyString = typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }

  const query = req.query || {};
  const action = (query.action || body.action || "").toString().toLowerCase();
  const reqUrl = (req.url || "").toLowerCase();
  const conn = await getDbConnection();
  if (conn) await ensureSchemaColumns(conn);

  if (
    reqUrl.includes("/reviews") ||
    action === "reviews" ||
    action === "report" ||
    action === "admin-reviews" ||
    action === "admin-moderate"
  ) {
    return handleReviewsRoutes(req, res, conn, verifyMtSessionCookie);
  }

  // --------------------------------------------------------------------------
  // 0a. PUBLIC THERAPIST PROFILES (Database-backed, Verified Only + Optional AI)
  // --------------------------------------------------------------------------
  if (action === "public-therapists" || reqUrl.includes("/therapists")) {
    if (req.method !== "GET") {
      const authUser = await authorizeOrClose(req, res, conn, ["admin", "doctor", "therapist"], {
        unauthorized: "Authentication required to modify therapist directory records.",
        forbidden: "Forbidden: Only authorized clinical staff or Administrators can modify therapists."
      });
      if (!authUser) return;

      if (req.method === "POST") {
        if (!conn) {
          return res.status(503).json({ success: false, message: "Database unavailable." });
        }
        try {
          const requestedUid = body.user_id ? parseInt(body.user_id, 10) : null;
          if (authUser.role !== "admin" && requestedUid && requestedUid !== authUser.user_id) {
            await conn.end();
            return res.status(403).json({
              success: false,
              error: "forbidden_user_id",
              message: "Forbidden: Cannot create a therapist profile for another user ID."
            });
          }
          const ownerUid = authUser.role === "admin" ? requestedUid : authUser.user_id;

          const tName = (body.name || "").toString().trim();
          const tSpec = (body.specialization || "Physiotherapy").toString().trim();
          const tContact = (body.contact || body.phone || "").toString().trim();
          const tEmail = (body.email || "").toString().trim().toLowerCase() || null;
          const otpVerified = body.otp_verified ? 1 : 0;

          if (!tName || !tContact) {
            await conn.end();
            return res.status(400).json({ success: false, message: "Therapist name and contact are required." });
          }

          const [tIns] = await conn.query(
            `INSERT INTO therapists (name, specialization, contact, email, otp_verified, user_id)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [tName, tSpec, tContact, tEmail, otpVerified, ownerUid]
          );
          const [[createdT]] = await conn.query("SELECT * FROM therapists WHERE therapist_id = ? LIMIT 1", [tIns.insertId]);

          await createAdminNotification(conn, {
            event_type: "new_therapist",
            title: "New Therapist Registration",
            message: `${tName} (${tSpec}) registered in the Rehabilitation Therapists directory.`,
            entity_type: "therapist",
            entity_id: tIns.insertId,
            action_url: "./therapists.html",
            metadata: { therapist_id: tIns.insertId, name: tName, specialization: tSpec, email: tEmail }
          });

          await conn.end();
          return res.status(201).json({ success: true, therapist: createdT || { therapist_id: tIns.insertId, name: tName, specialization: tSpec } });
        } catch (err) {
          if (conn) try { await conn.end(); } catch (_) {}
          return res.status(500).json({ success: false, message: err.message });
        }
      }

      if (req.method === "DELETE") {
        if (authUser.role !== "admin") {
          if (conn) try { await conn.end(); } catch (_) {}
          return res.status(403).json({
            success: false,
            error: "forbidden",
            message: "Forbidden: Only authorized Administrators can delete therapist records."
          });
        }
        const pathMatch = (req.url || "").match(/\/api\/therapists\/(\d+)/i);
        const therapistId = query.id ? parseInt(query.id, 10) : (pathMatch ? parseInt(pathMatch[1], 10) : null);
        if (!therapistId || !conn) {
          if (conn) try { await conn.end(); } catch (_) {}
          return res.status(400).json({ success: false, message: "Valid therapist ID is required." });
        }
        try {
          const [[existing]] = await conn.query("SELECT therapist_id FROM therapists WHERE therapist_id = ? LIMIT 1", [therapistId]);
          if (!existing) {
            await conn.end();
            return res.status(404).json({ success: false, message: "Therapist not found." });
          }
          await conn.query("DELETE FROM therapists WHERE therapist_id = ?", [therapistId]);
          await conn.end();
          return res.status(200).json({ success: true, message: "Therapist deleted successfully." });
        } catch (err) {
          if (conn) try { await conn.end(); } catch (_) {}
          return res.status(500).json({ success: false, message: err.message });
        }
      }

      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(405).json({ success: false, message: "Method not allowed. Use GET, POST, or DELETE." });
    }
    if (!conn) {
      return res.status(503).json({ success: false, message: "Database unavailable." });
    }
    try {
      const therapyFilter = (query.therapy_type || query.specialization || "").toString().trim().toLowerCase();
      const locFilter = (query.location || "").toString().trim().toLowerCase();
      const cityFilter = (query.city || "").toString().trim().toLowerCase();
      const stateFilter = (query.state || "").toString().trim().toLowerCase();
      const scheduleFilter = (query.schedule || query.availability || "").toString().trim().toLowerCase();
      const aiRequested = query.ai === "1" || query.ai === "true";

      const [rows] = await conn.query(`
        SELECT t.*, u.city AS user_city, u.hospital_address, u.hospital_name
        FROM therapists t
        LEFT JOIN users u ON u.user_id = t.user_id
        WHERE COALESCE(t.otp_verified, 0) = 1
        ORDER BY t.therapist_id DESC
      `);
      await conn.end();

      let therapists = (rows || []).map((t) => {
        const city = (t.city || t.user_city || "").toString().trim();
        const state = (t.state || "").toString().trim();
        const rawLoc = (t.location || "").toString().trim();
        const address = (t.clinic_address || t.hospital_address || "").toString().trim();
        const locationDisplay = rawLoc || [city, state].filter(Boolean).join(", ") || address || "";
        return {
          therapist_id: Number(t.therapist_id),
          name: t.name || "Therapist",
          specialization: t.specialization || "",
          qualification: (t.qualification || "").toString().trim(),
          experience_years: t.experience_years != null ? Number(t.experience_years) : null,
          city,
          state,
          location: locationDisplay,
          clinic_address: address,
          hospital_name: (t.hospital_name || "").toString().trim(),
          availability: (t.availability || t.available_timings || "").toString().trim(),
          rating: t.rating != null ? Number(t.rating) : null,
          session_fee: t.session_fee != null ? Number(t.session_fee) : null,
          profile_photo: t.profile_photo || "",
          is_verified: true
        };
      });

      if (therapyFilter && !aiRequested) {
        therapists = therapists.filter((t) => t.specialization.toLowerCase().includes(therapyFilter));
      }

      if (cityFilter || stateFilter || locFilter) {
        const locMatched = therapists.filter((t) => {
          const hay = [t.city, t.state, t.location, t.clinic_address, t.hospital_name]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (cityFilter) return hay.includes(cityFilter);
          if (stateFilter) return hay.includes(stateFilter);
          return hay.includes(locFilter);
        });
        therapists = locMatched;
      }

      if (scheduleFilter) {
        therapists = therapists.filter((t) => {
          const avail = (t.availability || "").toLowerCase();
          return !avail || avail.includes(scheduleFilter);
        });
      }

      if (aiRequested) {
        therapists = therapists.map((t) => {
          const specLower = (t.specialization || "").toLowerCase();
          let score = 1;
          const reasons = [];
          if (therapyFilter && specLower.includes(therapyFilter)) {
            score += 4;
            reasons.push(`specializes in ${t.specialization}`);
          } else if (t.specialization) {
            reasons.push(`verified ${t.specialization} specialist`);
          }
          if (t.qualification) {
            score += 1;
            reasons.push(`qualified (${t.qualification})`);
          }
          if (cityFilter && (t.city.toLowerCase().includes(cityFilter) || t.location.toLowerCase().includes(cityFilter))) {
            score += 3;
            reasons.push(`available in ${t.city || t.location}`);
          } else if (stateFilter && t.state.toLowerCase().includes(stateFilter)) {
            score += 2;
            reasons.push(`located in ${t.state}`);
          }
          if (t.availability) {
            score += 1;
            reasons.push(`schedule: ${t.availability}`);
          }
          reasons.push("Admin-verified clinical account");
          return {
            ...t,
            ai_score: score,
            ai_recommended: true,
            ai_reason: `Recommended because this therapist ${reasons.join(", ")}.`
          };
        }).sort((a, b) => b.ai_score - a.ai_score);

        // If a therapy filter was selected and exact matches exist, prioritize exact matches first
        if (therapyFilter) {
          const exact = therapists.filter((t) => (t.specialization || "").toLowerCase().includes(therapyFilter));
          if (exact.length > 0) therapists = exact;
        }
      }

      return res.status(200).json({ success: true, ai_enabled: aiRequested, therapists });
    } catch (err) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // --------------------------------------------------------------------------
  // 0. PUBLIC DOCTOR PROFILES (NEVER exposes personal mobile number / email)
  // --------------------------------------------------------------------------
  if (action === "public-doctors" || reqUrl.includes("/doctors/public")) {
    if (req.method !== "GET") {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(405).json({ success: false, message: "Method not allowed. Use GET." });
    }
    if (!conn) {
      return res.status(503).json({ success: false, message: "Database unavailable." });
    }
    try {
      const search = (query.search || "").toString().trim().toLowerCase();
      const specFilter = (query.specialization || "").toString().trim().toLowerCase();
      const cityFilter = (query.city || "").toString().trim().toLowerCase();

      // Strictly exclude d.contact and d.email from public query.
      // Return ONLY Admin-verified and active doctor accounts.
      const [rows] = await conn.query(`
        SELECT
          d.doctor_id,
          d.name,
          d.profile_photo,
          d.qualification,
          d.specialization,
          d.experience_years,
          u.hospital_name,
          u.hospital_address AS clinic_address,
          u.city,
          d.bio,
          d.available_days,
          d.available_timings,
          d.consultation_fee,
          d.rating,
          d.reviews_count,
          d.verification_status,
          COALESCE(d.location_verified, 0) AS location_verified,
          d.otp_verified
        FROM doctors d
        LEFT JOIN users u ON u.user_id = d.user_id
        WHERE LOWER(COALESCE(d.verification_status, '')) = 'verified'
          AND COALESCE(d.otp_verified, 0) = 1
        ORDER BY COALESCE(d.rating, 0) DESC, COALESCE(d.reviews_count, 0) DESC, d.doctor_id DESC
      `);
      await conn.end();

      let doctors = (rows || []).map((d) => ({
        doctor_id: Number(d.doctor_id),
        name: d.name ? (d.name.startsWith("Dr.") ? d.name : `Dr. ${d.name}`) : "Doctor",
        profile_photo: d.profile_photo || "",
        qualification: d.qualification || "",
        specialization: d.specialization || "",
        experience_years: d.experience_years != null ? Number(d.experience_years) : null,
        hospital_name: d.hospital_name || "",
        clinic_address: d.clinic_address || "",
        city: d.city || "",
        bio: d.bio || "",
        available_days: d.available_days || "",
        available_timings: d.available_timings || "",
        consultation_fee: (d.consultation_fee !== null && d.consultation_fee !== undefined && d.consultation_fee !== "" && !isNaN(Number(d.consultation_fee)))
          ? Number(d.consultation_fee)
          : null,
        rating: d.rating != null ? Number(d.rating) : null,
        reviews_count: d.reviews_count != null ? Number(d.reviews_count) : 0,
        verification_status: "Verified",
        location_verified: Number(d.location_verified) === 1,
        is_verified: true
      }));

      if (search) {
        doctors = doctors.filter((d) =>
          d.name.toLowerCase().includes(search) ||
          d.specialization.toLowerCase().includes(search) ||
          d.city.toLowerCase().includes(search) ||
          d.clinic_address.toLowerCase().includes(search) ||
          d.hospital_name.toLowerCase().includes(search)
        );
      }
      if (specFilter && specFilter !== "all") {
        doctors = doctors.filter((d) => d.specialization.toLowerCase().includes(specFilter));
      }
      if (cityFilter && cityFilter !== "all") {
        doctors = doctors.filter((d) =>
          d.city.toLowerCase().includes(cityFilter) ||
          d.clinic_address.toLowerCase().includes(cityFilter)
        );
      }
      const minRating = parseFloat(req.query?.min_rating || "0") || 0;
      if (minRating > 0) {
        doctors = doctors.filter((d) => Number(d.rating || 0) >= minRating);
      }

      return res.status(200).json({ success: true, doctors });
    } catch (err) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // --------------------------------------------------------------------------
  // 1. PROTECTED DOCTOR CONTACT REVEAL (Authenticated Owning Patient + Paid)
  // --------------------------------------------------------------------------
  if (action === "doctor-contact" || reqUrl.includes("/doctor-contact")) {
    if (req.method !== "GET") {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(405).json({ success: false, message: "Method not allowed. Use GET." });
    }
    const authUser = await authorizeOrClose(req, res, conn, ["patient", "admin"], {
      unauthorized: "Authentication required to access doctor contact details.",
      forbidden: "Forbidden: Only the owning patient or an Administrator can request doctor contact details."
    });
    if (!authUser) return;

    const appointmentId = parseInt(query.appointment_id || query.id, 10);
    if (!appointmentId) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(400).json({ success: false, message: "appointment_id is required." });
    }
    if (!conn) {
      return res.status(503).json({ success: false, message: "Database unavailable." });
    }

    try {
      const [[appt]] = await conn.query(
        `SELECT a.*, d.name AS doc_name, d.contact AS doc_contact
         FROM appointments a
         LEFT JOIN doctors d ON d.doctor_id = a.doctor_id
         WHERE a.appointment_id = ? LIMIT 1`,
        [appointmentId]
      );
      if (!appt) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Appointment not found." });
      }

      if (!(await verifyPatientOwnershipForAppt(res, conn, appt, authUser))) return;

      // Verify payment status from appointments AND payments table
      let hasCapturedPayment = false;
      try {
        const [payRows] = await conn.query(
          "SELECT status FROM payments WHERE appointment_id = ? AND LOWER(status) = 'captured' LIMIT 1",
          [appointmentId]
        );
        if (payRows && payRows.length > 0) hasCapturedPayment = true;
      } catch (_) {}

      const paymentOk = isPaidStatusValidForContact(appt) && (hasCapturedPayment || appt.payment_status === "Paid");
      if (!paymentOk) {
        await conn.end();
        return res.status(403).json({
          success: false,
          error: "payment_required",
          message: "Doctor contact details will be available after successful payment."
        });
      }

      await conn.end();
      return res.status(200).json({
        success: true,
        appointment_id: appointmentId,
        doctor_name: appt.doc_name || "Doctor",
        doctor_phone: appt.doc_contact || ""
      });
    } catch (err) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // --------------------------------------------------------------------------
  // 2. CREATE PAYMENT ORDER (Server-side Fee Calculation + Anti-Duplicate)
  // --------------------------------------------------------------------------
  if (action === "create-order" && req.method === "POST") {
    const authUser = await authorizeOrClose(req, res, conn, ["patient", "doctor", "therapist", "admin"], {
      unauthorized: "Authentication required to book an appointment."
    });
    if (!authUser) return;

    const requestedUserId = body.user_id ? parseInt(body.user_id, 10) : null;
    if (authUser.role !== "admin" && requestedUserId && requestedUserId !== authUser.user_id) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(403).json({
        success: false,
        error: "forbidden_user_id",
        message: "Forbidden: Cannot create an appointment under another user ID."
      });
    }

    const patient_id = parseInt(body.patient_id, 10);
    const doctor_id = body.doctor_id ? parseInt(body.doctor_id, 10) : null;
    const appointment_date = body.appointment_date;
    const appointment_time = body.appointment_time;
    const appointment_type = body.appointment_type || "Consultation";
    const reason = body.reason || "";
    const patient_name = body.patient_name || "Patient";
    const user_id = authUser.role === "admin" && requestedUserId ? requestedUserId : authUser.user_id;

    if (!doctor_id || !appointment_date || !appointment_time || (authUser.role !== "patient" && !patient_id)) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(400).json({
        success: false,
        message: "Missing required booking fields (patient, doctor, date, or time slot)."
      });
    }
    if (!conn) {
      return res.status(503).json({ success: false, message: "Database unavailable." });
    }

    try {
      // Server-side doctor & consultation_fee lookup (NEVER trust client fee)
      const [[docRow]] = await conn.query(
        "SELECT doctor_id, name, email, specialization, consultation_fee FROM doctors WHERE doctor_id = ? LIMIT 1",
        [doctor_id]
      );
      if (!docRow) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Selected doctor not found." });
      }
      const serverFee = Number(docRow.consultation_fee) > 0 ? Number(docRow.consultation_fee) : DEFAULT_CONSULTATION_FEE;
      const docName = docRow.name.startsWith("Dr.") ? docRow.name : `Dr. ${docRow.name}`;

      // Resolve & verify valid patient_id strictly anchored to authenticated session for patients
      let validPatientId = null;
      if (authUser.role === "patient") {
        if (patient_id) {
          const [[targetPat]] = await conn.query("SELECT patient_id, user_id FROM patients WHERE patient_id = ? LIMIT 1", [patient_id]);
          if (targetPat && targetPat.user_id && Number(targetPat.user_id) !== authUser.user_id) {
            await conn.end();
            return res.status(403).json({
              success: false,
              error: "forbidden_ownership",
              message: "Forbidden: Cannot book an appointment for another patient's record."
            });
          }
          if (targetPat) validPatientId = targetPat.patient_id;
        }
        if (!validPatientId) {
          const [[ownPat]] = await conn.query("SELECT patient_id, contact FROM patients WHERE user_id = ? LIMIT 1", [authUser.user_id]);
          if (ownPat) validPatientId = ownPat.patient_id;
          else {
            const incomingPhone = (body.patient_phone || body.phone || body.mobile || "").toString().trim();
            const [newP] = await conn.query("INSERT INTO patients (name, contact, user_id) VALUES (?, ?, ?)", [patient_name, incomingPhone || null, authUser.user_id]);
            validPatientId = newP.insertId;
          }
        }
        // Persist valid incoming patient phone if patient record has none yet (never overwrite valid phone with empty)
        const incomingPhone = (body.patient_phone || body.phone || body.mobile || "").toString().trim();
        if (validPatientId && incomingPhone && incomingPhone.replace(/\D/g, "").length >= 10) {
          try {
            await conn.query(
              "UPDATE patients SET contact = ? WHERE patient_id = ? AND (contact IS NULL OR TRIM(contact) = '')",
              [incomingPhone, validPatientId]
            );
          } catch (_) {}
        }
      } else {
        const [[patRow]] = await conn.query("SELECT patient_id FROM patients WHERE patient_id = ? OR user_id = ? LIMIT 1", [patient_id || 0, user_id || 0]);
        if (patRow) validPatientId = patRow.patient_id;
        else {
          const [newP] = await conn.query("INSERT INTO patients (name, user_id) VALUES (?, ?)", [patient_name, user_id || null]);
          validPatientId = newP.insertId;
        }
      }

      // Check existing appointment for same slot
      const [existingSlot] = await conn.query(
        `SELECT appointment_id, patient_id, status, payment_status, razorpay_order_id
         FROM appointments
         WHERE doctor_id = ? AND appointment_date = ? AND appointment_time = ?
           AND status NOT IN ('Cancelled', 'Rejected', 'Rejected – Refund Pending', 'Refunded', 'Refund Completed')`,
        [doctor_id, appointment_date, appointment_time]
      );

      let appointment_id = null;
      let existingOrderId = null;
      if (existingSlot && existingSlot.length > 0) {
        const cur = existingSlot[0];
        if (Number(cur.patient_id) === Number(validPatientId) && (cur.payment_status !== "Paid")) {
          // Reuse existing unpaid appointment (Retry Payment without duplicate row)
          appointment_id = cur.appointment_id;
          existingOrderId = cur.razorpay_order_id || null;
        } else {
          await conn.end();
          return res.status(409).json({
            success: false,
            message: `Time slot ${appointment_time} on ${appointment_date} is already reserved. Please choose another slot.`
          });
        }
      }

      let validUserId = null;
      if (user_id) {
        const [[uRow]] = await conn.query("SELECT user_id FROM users WHERE user_id = ?", [user_id]);
        if (uRow) validUserId = uRow.user_id;
      }

      if (!appointment_id) {
        const apptNotes = `${appointment_type} | Fee: ₹${serverFee} | Specialist: ${docName} | Patient: ${patient_name}${reason ? " | " + reason : ""}`;
        const [ins] = await conn.query(
          `INSERT INTO appointments (
            patient_id, doctor_id, appointment_date, appointment_time,
            reason, status, payment_status, consultation_fee, notes, user_id
          ) VALUES (?, ?, ?, ?, ?, 'Pending Payment', 'Pending Payment', ?, ?, ?)`,
          [validPatientId, doctor_id, appointment_date, appointment_time, reason, serverFee, apptNotes, validUserId]
        );
        appointment_id = ins.insertId;

        await createAdminNotification(conn, {
          event_type: "new_appointment",
          title: "New Appointment Booked",
          message: `${patient_name} scheduled a ${appointment_type} with ${docName} on ${appointment_date} at ${appointment_time}.`,
          entity_type: "appointment",
          entity_id: appointment_id,
          action_url: "./appointments.html",
          dedupe_key: `appt_new_${appointment_id}`,
          metadata: { appointment_id, patient_name, doctor_name: docName, appointment_date, appointment_time, fee: serverFee }
        });
      }

      const amountInPaise = Math.round(serverFee * 100);
      const realRzp = isRealRazorpayConfigured();
      const canReuseExistingOrder = existingOrderId && (!realRzp || !String(existingOrderId).startsWith("order_appt_"));
      let order_id = canReuseExistingOrder ? existingOrderId : `order_appt_${Date.now()}_${appointment_id}`;
      let is_test_mode = !realRzp;

      if (realRzp && !canReuseExistingOrder) {
        try {
          const rzpOrder = await callRazorpayAPI("/orders", "POST", {
            amount: amountInPaise,
            currency: "INR",
            receipt: `apt_${appointment_id}`,
            notes: { appointment_id: String(appointment_id), doctor_id: String(doctor_id), patient_id: String(validPatientId) }
          });
          if (!rzpOrder || !rzpOrder.id) {
            throw new Error("Razorpay returned an empty order ID.");
          }
          order_id = rzpOrder.id;
          is_test_mode = false;
        } catch (rzpErr) {
          console.warn("[appointments-api] Razorpay order creation error:", rzpErr.message);
          await conn.end();
          return res.status(502).json({
            success: false,
            error: "razorpay_order_failed",
            message: `Could not create Razorpay payment order: ${rzpErr.message}`
          });
        }
      }

      await conn.query(
        "UPDATE appointments SET razorpay_order_id = ?, consultation_fee = ?, payment_status = 'Pending Payment' WHERE appointment_id = ?",
        [order_id, serverFee, appointment_id]
      );

      // Record pending payment transaction only if not already recorded for this order_id
      if (!canReuseExistingOrder) {
        const payCode = `PAY-ORD-${Date.now()}-${appointment_id}`;
        try {
          await conn.query(
            `INSERT INTO payments (payment_code, user_id, patient_id, doctor_id, appointment_id, amount, currency, payment_method, razorpay_order_id, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'INR', 'razorpay', ?, 'pending', NOW())`,
            [payCode, validUserId || validPatientId, validPatientId, doctor_id, appointment_id, serverFee, order_id]
          );
        } catch (_) {}
      }

      await conn.end();
      return res.status(200).json({
        success: true,
        appointment_id,
        order_id,
        key_id: RAZORPAY_KEY_ID,
        key: RAZORPAY_KEY_ID,
        amount: amountInPaise,
        currency: "INR",
        doctor_name: docName,
        doctor_specialization: docRow.specialization || "Specialist",
        patient_name,
        appointment_date,
        appointment_time,
        appointment_type,
        consultation_fee: serverFee,
        is_test_mode,
        is_test: is_test_mode
      });
    } catch (err) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // --------------------------------------------------------------------------
  // 3. VERIFY PAYMENT (Strict HMAC Signature + Duplicate Callback Guard)
  // --------------------------------------------------------------------------
  if (action === "verify-payment" && req.method === "POST") {
    const authUser = await authorizeOrClose(req, res, conn, ["patient", "doctor", "therapist", "admin"], {
      unauthorized: "Authentication required to verify payment."
    });
    if (!authUser) return;

    const appointment_id = parseInt(body.appointment_id, 10);
    const razorpay_order_id = (body.razorpay_order_id || "").toString().trim();
    const razorpay_payment_id = (body.razorpay_payment_id || "").toString().trim();
    const razorpay_signature = (body.razorpay_signature || "").toString().trim();

    if (!appointment_id || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(400).json({
        success: false,
        message: "Missing payment verification parameters (appointment_id, order_id, payment_id, or signature)."
      });
    }

    // Strict HMAC-SHA256 verification using RAZORPAY_KEY_SECRET
    const expectedSignature = crypto
      .createHmac("sha256", RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (expectedSignature !== razorpay_signature) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(400).json({
        success: false,
        error: "invalid_signature",
        message: "Payment verification failed: Invalid cryptographic signature."
      });
    }

    if (!conn) {
      return res.status(503).json({ success: false, message: "Database unavailable." });
    }

    try {
      const [[appt]] = await conn.query("SELECT * FROM appointments WHERE appointment_id = ? LIMIT 1", [appointment_id]);
      if (!appt) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Appointment record not found." });
      }
      if (!(await verifyPatientOwnershipForAppt(res, conn, appt, authUser))) return;

      if (appt.razorpay_order_id && appt.razorpay_order_id !== razorpay_order_id) {
        await conn.end();
        return res.status(400).json({
          success: false,
          message: "Order ID mismatch for this appointment."
        });
      }

      // Duplicate payment callback guard
      const [existingPaid] = await conn.query(
        "SELECT payment_id FROM payments WHERE razorpay_payment_id = ? AND LOWER(status) = 'captured' LIMIT 1",
        [razorpay_payment_id]
      );
      if (appt.payment_status === "Paid" || (existingPaid && existingPaid.length > 0)) {
        await conn.end();
        return res.status(200).json({
          success: true,
          already_verified: true,
          status: appt.status,
          payment_status: "Paid",
          message: "Payment already verified and recorded."
        });
      }

      const newStatus = "Paid – Pending Doctor Approval";
      const serverFee = Number(appt.consultation_fee) > 0 ? Number(appt.consultation_fee) : DEFAULT_CONSULTATION_FEE;

      await conn.query(
        `UPDATE appointments
         SET status = ?, payment_status = 'Paid', razorpay_order_id = ?, razorpay_payment_id = ?,
             notes = CONCAT(COALESCE(notes, ''), ' | Payment ID: ', ?)
         WHERE appointment_id = ?`,
        [newStatus, razorpay_order_id, razorpay_payment_id, razorpay_payment_id, appointment_id]
      );

      // Update existing pending payment row or insert captured payment row
      const [updPay] = await conn.query(
        `UPDATE payments
         SET razorpay_payment_id = ?, razorpay_signature = ?, status = 'captured', amount = ?, updated_at = NOW()
         WHERE appointment_id = ? AND razorpay_order_id = ?`,
        [razorpay_payment_id, razorpay_signature, serverFee, appointment_id, razorpay_order_id]
      );
      if (!updPay || updPay.affectedRows === 0) {
        await conn.query(
          `INSERT INTO payments (payment_code, user_id, patient_id, doctor_id, appointment_id, amount, currency, payment_method, razorpay_order_id, razorpay_payment_id, razorpay_signature, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'INR', 'razorpay', ?, ?, ?, 'captured', NOW())`,
          [`PAY-${Date.now()}-${appointment_id}`, appt.user_id || appt.patient_id, appt.patient_id, appt.doctor_id, appointment_id, serverFee, razorpay_order_id, razorpay_payment_id, razorpay_signature]
        );
      }

      const [[docRow]] = await conn.query("SELECT name, email FROM doctors WHERE doctor_id = ? LIMIT 1", [appt.doctor_id || 0]);
      const [[patRow]] = await conn.query("SELECT name FROM patients WHERE patient_id = ? LIMIT 1", [appt.patient_id || 0]);
      if (docRow && docRow.email) {
        sendDoctorBookingNotification(docRow.email, docRow.name, patRow?.name || "Patient", appt.appointment_date, appt.appointment_time, serverFee, appointment_id);
      }

      await createAdminNotification(conn, {
        event_type: "new_payment",
        title: `New Appointment Payment (₹${serverFee})`,
        message: `${patRow?.name || "Patient"} paid ₹${serverFee} for appointment #${appointment_id} with ${docRow?.name || "Specialist"}.`,
        entity_type: "payment",
        entity_id: razorpay_payment_id,
        action_url: "./admin-payments.html",
        severity: "success",
        dedupe_key: `pay_rzp_${razorpay_payment_id}`,
        metadata: { appointment_id, razorpay_payment_id, razorpay_order_id, amount: serverFee }
      });

      await conn.end();
      return res.status(200).json({
        success: true,
        status: newStatus,
        payment_status: "Paid",
        appointment_id,
        razorpay_payment_id,
        message: "Payment verified on server. Doctor contact is now unlocked for this appointment."
      });
    } catch (err) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // --------------------------------------------------------------------------
  // 4. PAYMENT FAILURE RECORDING (Allows Retry Payment, Keeps Contact Hidden)
  // --------------------------------------------------------------------------
  if (action === "fail-payment" && req.method === "POST") {
    const authUser = await authorizeOrClose(req, res, conn, ["patient", "doctor", "therapist", "admin"], {
      unauthorized: "Authentication required to update appointment payment status."
    });
    if (!authUser) return;

    const appointment_id = parseInt(body.appointment_id, 10);
    const razorpay_order_id = (body.razorpay_order_id || "").toString();
    const reason = (body.reason || "Payment cancelled or failed at gateway").toString().slice(0, 250);
    if (!appointment_id || !conn) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(400).json({ success: false, message: "appointment_id required." });
    }
    try {
      const [[appt]] = await conn.query("SELECT * FROM appointments WHERE appointment_id = ? LIMIT 1", [appointment_id]);
      if (!appt) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Appointment record not found." });
      }
      if (!(await verifyPatientOwnershipForAppt(res, conn, appt, authUser))) return;

      await conn.query(
        "UPDATE appointments SET payment_status = 'Failed', status = 'Pending Payment' WHERE appointment_id = ? AND payment_status != 'Paid'",
        [appointment_id]
      );
      await conn.query(
        "UPDATE payments SET status = 'failed', failure_reason = ?, updated_at = NOW() WHERE appointment_id = ? AND razorpay_order_id = ? AND status = 'pending'",
        [reason, appointment_id, razorpay_order_id]
      );
      await conn.end();
      return res.status(200).json({
        success: true,
        payment_status: "Failed",
        status: "Pending Payment",
        message: "Payment marked failed. You can retry payment anytime."
      });
    } catch (err) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // --------------------------------------------------------------------------
  // 5. RAZORPAY WEBHOOK VERIFICATION
  // --------------------------------------------------------------------------
  if (action === "webhook" && req.method === "POST") {
    const webhookSig = req.headers["x-razorpay-signature"] || "";
    const expectedWebhookSig = crypto.createHmac("sha256", RAZORPAY_WEBHOOK_SECRET).update(rawBodyString).digest("hex");
    if (!webhookSig || webhookSig !== expectedWebhookSig) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(400).json({ success: false, message: "Invalid Razorpay webhook signature." });
    }
    const event = body.event || "";
    const payEntity = body.payload?.payment?.entity || {};
    if (conn && payEntity.order_id) {
      try {
        if (event === "payment.captured") {
          await conn.query(
            "UPDATE appointments SET payment_status = 'Paid', status = IF(status IN ('Pending Payment','Payment Pending'), 'Paid – Pending Doctor Approval', status), razorpay_payment_id = ? WHERE razorpay_order_id = ?",
            [payEntity.id || "", payEntity.order_id]
          );
          await conn.query(
            "UPDATE payments SET status = 'captured', razorpay_payment_id = ?, updated_at = NOW() WHERE razorpay_order_id = ?",
            [payEntity.id || "", payEntity.order_id]
          );
          await createAdminNotification(conn, {
            event_type: "new_payment",
            title: "New Payment Captured",
            message: `Razorpay payment ${payEntity.id || payEntity.order_id} captured for order ${payEntity.order_id}.`,
            entity_type: "payment",
            entity_id: payEntity.id || payEntity.order_id,
            action_url: "./admin-payments.html",
            severity: "success",
            dedupe_key: `pay_rzp_${payEntity.id || payEntity.order_id}`
          });
        } else if (event === "payment.failed") {
          await conn.query(
            "UPDATE appointments SET payment_status = 'Failed' WHERE razorpay_order_id = ? AND payment_status != 'Paid'",
            [payEntity.order_id]
          );
          await conn.query(
            "UPDATE payments SET status = 'failed', failure_reason = ?, updated_at = NOW() WHERE razorpay_order_id = ?",
            [payEntity.error_description || "Gateway payment failed", payEntity.order_id]
          );
        }
      } catch (_) {}
      await conn.end();
    } else if (conn) {
      await conn.end();
    }
    return res.status(200).json({ success: true, received: event });
  }

  // --------------------------------------------------------------------------
  // 6. DOCTOR ACCEPTS / REJECTS / COMPLETES APPOINTMENT
  // --------------------------------------------------------------------------
  if (action === "accept" && req.method === "POST") {
    const authUser = await authorizeOrClose(req, res, conn, ["doctor", "therapist", "admin"], {
      unauthorized: "Authentication required to accept an appointment.",
      forbidden: "Forbidden: Only authorized Doctors or Administrators can accept appointments."
    });
    if (!authUser) return;

    const appointment_id = parseInt(body.appointment_id, 10);
    const requestedDoctorId = body.doctor_id ? parseInt(body.doctor_id, 10) : null;
    if (!appointment_id || !conn) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(400).json({ success: false, message: "Missing appointment_id." });
    }
    try {
      const [[appt]] = await conn.query("SELECT * FROM appointments WHERE appointment_id = ?", [appointment_id]);
      if (!appt) { await conn.end(); return res.status(404).json({ success: false, message: "Appointment not found." }); }
      if (!(await verifyDoctorOwnershipForAppt(res, conn, appt, authUser, requestedDoctorId))) return;

      await conn.query("UPDATE appointments SET status = 'Confirmed' WHERE appointment_id = ?", [appointment_id]);
      await conn.end();
      return res.status(200).json({ success: true, status: "Confirmed", appointment_id, message: "Appointment accepted and confirmed." });
    } catch (err) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  if (action === "complete" && req.method === "POST") {
    const authUser = await authorizeOrClose(req, res, conn, ["doctor", "therapist", "admin"], {
      unauthorized: "Authentication required to complete an appointment.",
      forbidden: "Forbidden: Only authorized Doctors or Administrators can complete appointments."
    });
    if (!authUser) return;

    const appointment_id = parseInt(body.appointment_id, 10);
    const requestedDoctorId = body.doctor_id ? parseInt(body.doctor_id, 10) : null;
    if (!appointment_id || !conn) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(400).json({ success: false, message: "Missing appointment_id." });
    }
    try {
      const [[appt]] = await conn.query("SELECT * FROM appointments WHERE appointment_id = ?", [appointment_id]);
      if (!appt) { await conn.end(); return res.status(404).json({ success: false, message: "Appointment not found." }); }
      if (!(await verifyDoctorOwnershipForAppt(res, conn, appt, authUser, requestedDoctorId))) return;

      await conn.query("UPDATE appointments SET status = 'Completed' WHERE appointment_id = ?", [appointment_id]);
      await conn.end();
      return res.status(200).json({ success: true, status: "Completed", appointment_id, message: "Appointment marked as Completed." });
    } catch (err) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  if (action === "reject" && req.method === "POST") {
    const authUser = await authorizeOrClose(req, res, conn, ["doctor", "therapist", "admin"], {
      unauthorized: "Authentication required to reject an appointment.",
      forbidden: "Forbidden: Only authorized Doctors or Administrators can reject appointments."
    });
    if (!authUser) return;

    const appointment_id = parseInt(body.appointment_id, 10);
    const requestedDoctorId = body.doctor_id ? parseInt(body.doctor_id, 10) : null;
    const reason = body.reason || body.rejection_reason || "Doctor unavailable for selected slot";
    if (!appointment_id || !conn) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(400).json({ success: false, message: "Missing appointment_id." });
    }
    try {
      const [[appt]] = await conn.query("SELECT * FROM appointments WHERE appointment_id = ?", [appointment_id]);
      if (!appt) { await conn.end(); return res.status(404).json({ success: false, message: "Appointment not found." }); }
      if (!(await verifyDoctorOwnershipForAppt(res, conn, appt, authUser, requestedDoctorId))) return;
      let newStatus = "Rejected";
      let refundStatus = "Not Applicable";
      let refundId = null;
      if (appt.payment_status === "Paid" && appt.razorpay_payment_id) {
        newStatus = "Rejected – Refund Pending";
        refundStatus = "Refund Pending";
        if (isRealRazorpayConfigured()) {
          try {
            const rzpRefund = await callRazorpayAPI(`/payments/${appt.razorpay_payment_id}/refund`, "POST", {
              amount: Math.round(Number(appt.consultation_fee || DEFAULT_CONSULTATION_FEE) * 100),
              notes: { appointment_id: String(appointment_id), reason }
            });
            if (rzpRefund && rzpRefund.id) {
              refundId = rzpRefund.id;
              refundStatus = "Refunded";
              newStatus = "Refunded";
            }
          } catch (_) {}
        } else {
          refundId = `rfnd_test_${Date.now()}`;
        }
      }
      await conn.query(
        "UPDATE appointments SET status = ?, refund_id = ?, refund_status = ?, rejection_reason = ? WHERE appointment_id = ?",
        [newStatus, refundId, refundStatus, reason, appointment_id]
      );
      await conn.end();
      return res.status(200).json({ success: true, status: newStatus, refund_status: refundStatus, refund_id: refundId, appointment_id, message: `Appointment rejected. Status: ${newStatus}.` });
    } catch (err) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // --------------------------------------------------------------------------
  // 7. GET APPOINTMENTS (Strict Role & Phone Privacy Enforcement)
  // --------------------------------------------------------------------------
  if (req.method === "GET") {
    const authUser = await authorizeOrClose(req, res, conn, ["patient", "doctor", "therapist", "admin"], {
      unauthorized: "Authentication required to access appointments.",
      forbidden: "Forbidden: Your account role cannot access appointments."
    });
    if (!authUser) return;

    const appointmentId = (query.id || query.appointment_id) ? parseInt(query.id || query.appointment_id, 10) : null;
    const statusFilter = query.status || "";

    if (!conn) {
      return res.status(200).json({ success: true, appointments: [], statistics: { total: 0, confirmed: 0, pending: 0, completed: 0, cancelled: 0 } });
    }

    try {
      const owned = await resolveOwnedProfileIds(conn, authUser);

      let sql = `
        SELECT
          a.appointment_id, a.patient_id, a.doctor_id, DATE_FORMAT(a.appointment_date, '%Y-%m-%d') AS appointment_date, a.appointment_time,
          a.reason, a.status, a.payment_status, a.consultation_fee, a.razorpay_order_id,
          a.razorpay_payment_id, a.refund_id, a.refund_status, a.rejection_reason,
          a.notes, a.created_at, a.user_id,
          COALESCE(p.name, 'Patient') AS patient_name,
          COALESCE(d.name, 'Doctor') AS doctor_name,
          COALESCE(d.specialization, 'Rehabilitation Care') AS doctor_specialization,
          COALESCE(NULLIF(p.contact, ''), NULLIF(u_pat.phone, ''), '') AS raw_patient_phone,
          COALESCE(NULLIF(p.email, ''), NULLIF(u_pat.email, ''), '') AS raw_patient_email,
          d.contact AS raw_doctor_phone,
          p.profile_photo AS patient_photo,
          d.profile_photo AS doctor_photo,
          d.user_id AS doctor_user_id
        FROM appointments a
        LEFT JOIN patients p ON a.patient_id = p.patient_id
        LEFT JOIN users u_pat ON COALESCE(a.user_id, p.user_id) = u_pat.user_id
        LEFT JOIN doctors d ON a.doctor_id = d.doctor_id
        WHERE 1=1
      `;
      const params = [];

      if (appointmentId) {
        sql += " AND a.appointment_id = ?";
        params.push(appointmentId);
      } else if (authUser.role === "patient") {
        const patPlaceholders = owned.patientIds.length > 0 ? owned.patientIds.map(() => "?").join(",") : "?";
        const patIdsParam = owned.patientIds.length > 0 ? owned.patientIds : [-1];
        sql += ` AND (a.user_id = ? OR a.patient_id IN (${patPlaceholders}) OR p.user_id = ?)`;
        params.push(authUser.user_id, ...patIdsParam, authUser.user_id);
      } else if (authUser.role === "doctor" || authUser.role === "therapist") {
        const docPlaceholders = owned.doctorIds.length > 0 ? owned.doctorIds.map(() => "?").join(",") : "?";
        const docIdsParam = owned.doctorIds.length > 0 ? owned.doctorIds : [-1];
        sql += ` AND (d.user_id = ? OR a.doctor_id IN (${docPlaceholders}))`;
        params.push(authUser.user_id, ...docIdsParam);
      }

      if (statusFilter && statusFilter !== "all") {
        sql += " AND a.status LIKE ?";
        params.push(`%${statusFilter}%`);
      }

      sql += " ORDER BY a.appointment_date DESC, a.appointment_time DESC LIMIT 100";
      const [rows] = await conn.query(sql, params);
      await conn.end();

      if (appointmentId && rows && rows.length > 0 && authUser.role !== "admin") {
        const target = rows[0];
        const ownsAsPatient =
          authUser.role === "patient" &&
          (Number(target.user_id) === authUser.user_id || owned.patientIds.includes(Number(target.patient_id)));
        const ownsAsDoctor =
          (authUser.role === "doctor" || authUser.role === "therapist") &&
          (Number(target.doctor_user_id) === authUser.user_id || owned.doctorIds.includes(Number(target.doctor_id)));
        if (!ownsAsPatient && !ownsAsDoctor) {
          return res.status(403).json({
            success: false,
            error: "forbidden_ownership",
            message: "Forbidden: You do not have permission to view this appointment."
          });
        }
      }

      const sanitized = (rows || []).map((r) => {
        const contactAllowed = isPaidStatusValidForContact(r);
        let patientPhone = null;
        if (
          authUser.role === "doctor" ||
          authUser.role === "therapist" ||
          authUser.role === "admin" ||
          authUser.role === "patient"
        ) {
          patientPhone = r.raw_patient_phone || null;
        }
        // Only reveal doctor phone when payment is verified Paid and not cancelled/rejected/refunded
        let doctorPhone = null;
        if (contactAllowed) {
          doctorPhone = r.raw_doctor_phone || null;
        }
        return {
          appointment_id: r.appointment_id,
          patient_id: r.patient_id,
          doctor_id: r.doctor_id,
          patient_name: r.patient_name,
          doctor_name: r.doctor_name,
          doctor_specialization: r.doctor_specialization,
          appointment_date: r.appointment_date,
          appointment_time: r.appointment_time,
          reason: r.reason || "",
          status: r.status || "Pending Payment",
          payment_status: r.payment_status || "Pending Payment",
          consultation_fee: Number(r.consultation_fee || DEFAULT_CONSULTATION_FEE),
          razorpay_order_id: r.razorpay_order_id || null,
          razorpay_payment_id: r.razorpay_payment_id || null,
          refund_id: r.refund_id || null,
          refund_status: r.refund_status || null,
          rejection_reason: r.rejection_reason || null,
          patient_phone: patientPhone,
          patient_email: (authUser.role === "doctor" || authUser.role === "therapist" || authUser.role === "admin" || authUser.role === "patient") ? (r.raw_patient_email || null) : null,
          doctor_phone: doctorPhone,
          patient_photo: r.patient_photo || null,
          doctor_photo: r.doctor_photo || null,
          created_at: r.created_at
        };
      });

      const stats = { total: sanitized.length, confirmed: 0, pending: 0, completed: 0, cancelled: 0 };
      for (const a of sanitized) {
        const s = (a.status || "").toLowerCase();
        if (s.includes("cancel") || s.includes("reject") || s.includes("refund")) {
          stats.cancelled += 1;
        } else if (s.includes("complet")) {
          stats.completed += 1;
        } else if (s.includes("confirm") || s.includes("approv") || s.includes("schedul")) {
          stats.confirmed += 1;
        } else {
          stats.pending += 1;
        }
      }

      return res.status(200).json({
        success: true,
        appointment: sanitized[0] || null,
        appointments: sanitized,
        statistics: stats
      });
    } catch (err) {
      if (conn) try { await conn.end(); } catch (_) {}
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  const authUser = await authorizeOrClose(req, res, conn);
  if (!authUser) return;
  if (conn) try { await conn.end(); } catch (_) {}
  return res.status(405).json({ success: false, message: "Method not allowed." });
};
