// Serverless function for Vercel: /api/signup
// Handles Patient registration with TiDB Cloud MySQL backend.
// Validates input, checks for duplicate accounts, generates OTP,
// and returns requires_otp: true to trigger email verification flow.

const crypto = require("crypto");
const { applyCorsHeaders } = require("../lib/auth-middleware");
const { createAdminNotification } = require("../lib/admin-notifications");
let mysql = null;
try { mysql = require("mysql2/promise"); } catch (e) { mysql = null; }

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function setCors(req, res) {
  applyCorsHeaders(req, res, "GET,OPTIONS,PATCH,DELETE,POST,PUT");
}

async function getDb() {
  if (!mysql) return null;
  try {
    return await mysql.createConnection({
      host:     process.env.DB_HOST     || "gateway01.ap-northeast-1.prod.aws.tidbcloud.com",
      user:     process.env.DB_USER     || "4EUekCnG6wabVPE.root",
      password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME     || "cerebral_palsy_db",
      port:     parseInt(process.env.DB_PORT || "4000", 10),
      ssl:      { rejectUnauthorized: false },
      connectTimeout: 10000
    });
  } catch (e) {
    console.warn("[signup] DB connect failed:", e.message);
    return null;
  }
}

/**
 * Werkzeug-compatible scrypt hash using Node's built-in crypto.
 * Format: scrypt:32768:8:1$<salt>$<hex>
 */
function hashPassword(password) {
  const salt   = crypto.randomBytes(16).toString("hex");
  const N = 32768, r = 8, p = 1, keylen = 64;
  const derived = crypto.scryptSync(password, salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt:${N}:${r}:${p}$${salt}$${derived.toString("hex")}`;
}

function generateOtp() {
  return (Math.floor(100000 + Math.random() * 900000)).toString();
}

// Parse FormData (multipart/form-data with binary files), URL-encoded, or JSON body
function parseMultipartBuffer(rawBuf, contentType) {
  const match = /boundary=([^;\s]+)/i.exec(contentType || "");
  if (!match) return { fields: {}, files: {} };
  const boundary = match[1].replace(/^"|"$/g, "");
  const rawLatin1 = rawBuf.toString("latin1");
  const parts = rawLatin1.split("--" + boundary);
  const fields = {};
  const files = {};
  for (const part of parts) {
    if (!part || part === "--\r\n" || part === "--") continue;
    const sepIdx = part.indexOf("\r\n\r\n");
    if (sepIdx === -1) continue;
    const headers = part.slice(0, sepIdx);
    const nameMatch = /name="([^"]+)"/i.exec(headers);
    if (!nameMatch) continue;
    const fieldName = nameMatch[1];
    let bodySlice = part.slice(sepIdx + 4);
    if (bodySlice.endsWith("\r\n")) bodySlice = bodySlice.slice(0, -2);

    const fileMatch = /filename="([^"]*)"/i.exec(headers);
    if (fileMatch) {
      const fileName = fileMatch[1];
      if (!fileName) continue;
      const ctMatch = /Content-Type:\s*([^\r\n;]+)/i.exec(headers);
      const mimeType = ctMatch ? ctMatch[1].trim().toLowerCase() : "application/octet-stream";
      const fileBuf = Buffer.from(bodySlice, "latin1");
      if (fileBuf.length > 0 && fileBuf.length <= 5 * 1024 * 1024) {
        files[fieldName] = {
          file_name: fileName.slice(0, 255),
          mime_type: mimeType,
          file_size: fileBuf.length,
          file_data: fileBuf.toString("base64")
        };
      }
    } else {
      fields[fieldName] = Buffer.from(bodySlice, "latin1").toString("utf8");
    }
  }
  return { fields, files };
}

async function parseBody(req) {
  const contentType = (req.headers && req.headers["content-type"]) || "";
  let body = req.body;
  let rawBuf = null;

  if (Buffer.isBuffer(body)) {
    rawBuf = body;
    body = body.toString("utf8");
  }

  if (body === undefined && typeof req.on === "function") {
    rawBuf = await new Promise((resolve) => {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", () => resolve(Buffer.alloc(0)));
    });
    body = rawBuf.toString("utf8");
  }

  if (contentType.includes("multipart/form-data")) {
    const bufToParse = rawBuf || Buffer.from(typeof body === "string" ? body : "", "latin1");
    const parsed = parseMultipartBuffer(bufToParse, contentType);
    return { ...parsed.fields, _files: parsed.files };
  }

  if (typeof body === "string") {
    const trimmed = body.trim();
    if (!trimmed) return { _files: {} };
    try { return { ...JSON.parse(trimmed), _files: {} }; } catch (_) {}
    const params = new URLSearchParams(trimmed);
    const obj = {};
    for (const [k, v] of params.entries()) obj[k] = v;
    return Object.keys(obj).length ? { ...obj, _files: {} } : { _files: {} };
  }
  if (body && typeof body === "object") return { ...body, _files: body._files || {} };
  return { _files: {} };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------
module.exports = async function handler(req, res) {
  setCors(req, res);

  if (req.method === "OPTIONS") return res.status(200).end();

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed. Use POST." });
  }

  try {
    const body = await parseBody(req);

    // ---- Extract fields (support both FormData key names and JSON) ----
    const fullName  = ((body.full_name  || body.patient_name || body.name       || "")).toString().trim();
    const email     = ((body.email      || "")).toString().trim().toLowerCase();
    const phone     = ((body.phone      || body.mobile       || "")).toString().trim();
    const dob       = ((body.dob        || body.date_of_birth || "")).toString().trim();
    const gender    = ((body.gender     || "")).toString().trim();
    const address   = ((body.address    || "")).toString().trim();
    const password  = ((body.password   || "")).toString();
    const confirm   = ((body.confirm_password || "")).toString();
    const role      = ((body.role       || "patient")).toString().toLowerCase();
    const username  = ((body.username   || email.split("@")[0] || fullName.toLowerCase().replace(/[^a-z0-9]/g, "_"))).toString().trim();

    if (role !== "patient" && role !== "doctor") {
      return res.status(403).json({
        success: false,
        error: "Unsupported account role for registration."
      });
    }

    const isDoctorSignup = role === "doctor";
    const specialization = (body.specialization || body.doctor_specialization || "").toString().trim();
    const hospitalName   = (body.hospital_name || body.clinic_name || "").toString().trim();
    const regNo          = (body.medical_reg_no || body.registration_number || "").toString().trim();
    const expYears       = parseFloat(body.experience_years || body.experience || "0") || 0;

    // ---- Server-side validation ----
    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ success: false, error: "Full Name is required (at least 2 characters)." });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: "A valid email address is required." });
    }
    if (!phone || !/^[0-9]{10}$/.test(phone)) {
      return res.status(400).json({ success: false, error: "A valid 10-digit mobile number is required." });
    }
    if (!isDoctorSignup && !gender) {
      return res.status(400).json({ success: false, error: "Gender is required." });
    }
    if (isDoctorSignup && !specialization) {
      return res.status(400).json({ success: false, error: "Medical Specialization is required." });
    }
    if (!address || address.length < 3) {
      return res.status(400).json({ success: false, error: "Address is required (at least 3 characters)." });
    }
    if (!password || password.length < 6) {
      return res.status(400).json({ success: false, error: "Password must be at least 6 characters." });
    }
    if (confirm && password !== confirm) {
      return res.status(400).json({ success: false, error: "Passwords do not match." });
    }

    const otp = generateOtp();
    const otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 min

    // ---- Try database registration ----
    const db = await getDb();

    if (db) {
      try {
        // Check for duplicate email, phone, or username
        const [existing] = await db.execute(
          "SELECT user_id, email, phone, username FROM users WHERE LOWER(email)=LOWER(?) OR phone=? OR LOWER(username)=LOWER(?) LIMIT 1",
          [email, phone, username]
        );

        if (existing && existing.length > 0) {
          const dup = existing[0];
          let dupField = "account";
          if (dup.email && dup.email.toLowerCase() === email)   dupField = "Email address";
          else if (dup.phone === phone)                          dupField = "Mobile number";
          else if (dup.username && dup.username.toLowerCase() === username.toLowerCase()) dupField = "Username";
          await db.end();
          return res.status(409).json({
            success: false,
            error: `${dupField} is already registered. Please use a different ${dupField.toLowerCase()} or log in.`
          });
        }

        // Ensure auxiliary tables exist before opening transaction (DDL causes implicit commit in MySQL/TiDB)
        if (isDoctorSignup) {
          await db.execute(`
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
        }
        try {
          await db.execute(`
            CREATE TABLE IF NOT EXISTS signup_otps (
              email VARCHAR(255) PRIMARY KEY,
              user_id INT NULL,
              otp_code VARCHAR(16) NOT NULL,
              expires_at DATETIME NOT NULL,
              verified TINYINT(1) DEFAULT 0,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
          `);
        } catch (otpTblErr) {
          console.warn("[signup] signup_otps ensure warning:", otpTblErr.message);
        }

        await db.beginTransaction();

        // Insert into users table
        const passwordHash = hashPassword(password);
        const [insertResult] = await db.execute(
          `INSERT INTO users (username, email, phone, password, role, hospital_name, doctor_name, doctor_specialization)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            username,
            email,
            phone,
            passwordHash,
            isDoctorSignup ? "Doctor" : "Patient",
            hospitalName || "Multi Therapy Rehabilitation",
            fullName,
            isDoctorSignup ? (specialization || "General Rehabilitation") : "Patient Care"
          ]
        );
        const newUserId = insertResult.insertId;

        let newDoctorId = null;
        if (isDoctorSignup) {
          const [docIns] = await db.execute(
            `INSERT INTO doctors (name, specialization, contact, email, user_id, otp_verified, gender, registration_number, experience_years)
             VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
            [fullName, specialization, phone, email, newUserId, gender || "Other", regNo || null, expYears]
          );
          newDoctorId = docIns.insertId;

          const uploadedFiles = body._files || {};
          for (const docType of ["degree_cert", "medical_reg_cert", "id_proof", "clinic_cert"]) {
            const f = uploadedFiles[docType];
            if (f && f.file_data) {
              await db.execute(
                `REPLACE INTO doctor_documents (doctor_id, user_id, doc_type, file_name, mime_type, file_size, file_data, status, rejection_remarks, verified_at, verified_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Verification', NULL, NULL, NULL)`,
                [newDoctorId, newUserId, docType, f.file_name, f.mime_type, f.file_size, f.file_data]
              );
            }
          }

          await db.commit();

          try {
            await createAdminNotification(db, {
              event_type: "new_doctor",
              title: "New Doctor Registration",
              message: `${fullName} (${specialization}) registered and is awaiting verification.`,
              entity_type: "doctor",
              entity_id: newDoctorId,
              action_url: "./doctors.html",
              severity: "warning",
              metadata: { doctor_id: newDoctorId, user_id: newUserId, name: fullName, email, specialization }
            });
          } catch (notifErr) {
            console.warn("[signup] admin notification warning:", notifErr.message);
          }
        } else {
          // Calculate age from DOB (approximate)
          let age = null;
          if (dob) {
            const birthYear = new Date(dob).getFullYear();
            if (!isNaN(birthYear)) age = new Date().getFullYear() - birthYear;
          }

          // Insert into patients table (using exact TiDB patients schema columns)
          let newPatientId = null;
          try {
            const [patIns] = await db.execute(
              `INSERT INTO patients (name, age, gender, contact, address, email, user_id, registration_date, otp_verified)
               VALUES (?, ?, ?, ?, ?, ?, ?, CURDATE(), 0)`,
              [fullName, age, gender || "Other", phone, address || "", email, newUserId]
            );
            newPatientId = patIns && patIns.insertId ? patIns.insertId : null;
          } catch (patErr) {
            console.warn("[signup] patients table insert warning:", patErr.message);
          }

          await db.commit();

          try {
            await createAdminNotification(db, {
              event_type: "new_patient",
              title: "New Patient Registration",
              message: `${fullName} (${email}) registered as a new patient.`,
              entity_type: "patient",
              entity_id: newPatientId || newUserId,
              action_url: "./patients.html",
              severity: "info",
              metadata: { patient_id: newPatientId, user_id: newUserId, name: fullName, email }
            });
          } catch (notifErr) {
            console.warn("[signup] admin notification warning:", notifErr.message);
          }
        }

        // Store OTP in dedicated signup_otps table for reliable server-side verification
        try {
          await db.execute(
            `REPLACE INTO signup_otps (email, user_id, otp_code, expires_at, verified)
             VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE), 0)`,
            [email, newUserId, otp]
          );
        } catch (otpTblErr) {
          console.warn("[signup] signup_otps store warning:", otpTblErr.message);
        }

        // Also store on users table if otp_code column exists
        try {
          await db.execute(
            "UPDATE users SET otp_code=?, otp_expiry=? WHERE user_id=?",
            [otp, otpExpiry, newUserId]
          );
        } catch (_) {}

        await db.end();

        return res.status(200).json({
          success: true,
          requires_otp: true,
          message: isDoctorSignup
            ? "Doctor account created. Please verify your email to complete registration."
            : "Patient account created. Please verify your email to complete registration.",
          email: email,
          name: fullName,
          otp: otp,
          delivered: false // OTP delivery handled via /api/send-otp from frontend
        });

      } catch (dbErr) {
        if (db) {
          try { await db.rollback(); } catch (_) {}
          try { await db.end(); } catch (_) {}
        }
        console.error("[signup] DB error:", dbErr.message);
        return res.status(500).json({
          success: false,
          error: "Registration failed due to a database error. Please try again shortly. (" + dbErr.message + ")"
        });
      }
    }

    // ---- No DB available: Return OTP flow so user can still verify (dev/offline) ----
    return res.status(200).json({
      success: true,
      requires_otp: true,
      message: "Account registration queued. Please verify your email to complete registration.",
      email: email,
      name: fullName,
      otp: otp,
      delivered: false,
      offline: true
    });

  } catch (err) {
    console.error("[signup] Unexpected error:", err);
    return res.status(500).json({
      success: false,
      error: "An unexpected error occurred during registration. Please try again."
    });
  }
};
