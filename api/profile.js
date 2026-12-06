// Serverless function for Vercel: /api/profile
const https = require("https");
const http = require("http");
const crypto = require("crypto");
const { verifyMtSession, requireAuth, normalizeRole, applyCorsHeaders } = require("../lib/auth-middleware");

function verifyMtSessionCookie(req) {
  return verifyMtSession(req);
}

let mysql = null;
try {
  mysql = require("mysql2/promise");
} catch (e) {
  mysql = null;
}

/**
 * Helper to get a TiDB Cloud MySQL connection
 */
async function getDbConnection() {
  if (!mysql) return null;

  const host = process.env.DB_HOST || "gateway01.ap-northeast-1.prod.aws.tidbcloud.com";
  const user = process.env.DB_USER || "4EUekCnG6wabVPE.root";
  const password = process.env.DB_PASSWORD || "HA8jMiinRaOyEdgP";
  const database = process.env.DB_NAME || "cerebral_palsy_db";
  const port = parseInt(process.env.DB_PORT || "4000", 10);

  try {
    const conn = await mysql.createConnection({
      host,
      user,
      password,
      database,
      port,
      ssl: { rejectUnauthorized: false },
      connectTimeout: 8000
    });
    return conn;
  } catch (err) {
    console.warn("Direct TiDB MySQL connection failed:", err.message);
    return null;
  }
}

function safeVal(val) {
  return (val !== undefined && val !== null) ? val : null;
}

module.exports = async function handler(req, res) {
  applyCorsHeaders(req, res, "GET,OPTIONS,PATCH,DELETE,POST,PUT");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  // Require authenticated session for ALL profile endpoints
  const authUser = requireAuth(req, res, null, {
    unauthorized: "Authentication required. Please log in to access your profile."
  });
  if (!authUser) return;

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (e) {}
  }
  body = body || {};

  const queryParams = req.query || {};
  const requestedUid = queryParams.user_id ? parseInt(queryParams.user_id, 10) : null;
  const requestedUsername = queryParams.username ? String(queryParams.username).trim() : null;

  // -------------------------------------------------------------
  // GET: Fetch authenticated user's profile (Admin may inspect any ID)
  // -------------------------------------------------------------
  if (req.method === "GET") {
    if (authUser.role !== "admin") {
      if (requestedUid && requestedUid !== authUser.user_id) {
        return res.status(403).json({
          success: false,
          error: "forbidden_ownership",
          message: "Forbidden: You can only view your own profile."
        });
      }
      if (
        requestedUsername &&
        authUser.username &&
        requestedUsername.toLowerCase() !== String(authUser.username).toLowerCase()
      ) {
        return res.status(403).json({
          success: false,
          error: "forbidden_ownership",
          message: "Forbidden: You can only view your own profile."
        });
      }
    }

    const db = await getDbConnection();
    if (!db) {
      return res.status(503).json({ success: false, message: "Database unavailable." });
    }

    try {
      let sql;
      let params;
      if (authUser.role === "admin" && requestedUid) {
        sql = `
          SELECT user_id, username, role, email, phone, doctor_name, hospital_name,
                 hospital_address, registration_number, doctor_specialization,
                 designation, bio, COALESCE(account_status, 'active') AS account_status,
                 last_login_at, profile_photo, cloudinary_public_id, created_at
          FROM users
          WHERE user_id = ?
          LIMIT 1
        `;
        params = [requestedUid];
      } else if (authUser.role === "admin" && requestedUsername) {
        sql = `
          SELECT user_id, username, role, email, phone, doctor_name, hospital_name,
                 hospital_address, registration_number, doctor_specialization,
                 profile_photo, cloudinary_public_id, created_at
          FROM users
          WHERE LOWER(username) = LOWER(?)
          LIMIT 1
        `;
        params = [requestedUsername];
      } else {
        sql = `
          SELECT user_id, username, role, email, phone, doctor_name, hospital_name,
                 hospital_address, registration_number, doctor_specialization,
                 designation, bio, COALESCE(account_status, 'active') AS account_status,
                 last_login_at, profile_photo, cloudinary_public_id, created_at
          FROM users
          WHERE user_id = ?
          LIMIT 1
        `;
        params = [authUser.user_id];
      }

      const [users] = await db.execute(sql, params);

      if (users && users.length > 0) {
        const userRecord = { ...users[0] };
        const targetUid = userRecord.user_id;
        const userRole = (userRecord.role || "").toLowerCase();

        // STRICT ADMIN ROLE ISOLATION:
        if (userRole === "admin" || userRole === "superadmin") {
          userRecord.role = userRole === "superadmin" ? "Super Admin" : "Administrator";
          userRecord.name = userRecord.doctor_name || "Multi Therapy Administrator";
          userRecord.username = userRecord.username || "admin";
          userRecord.email = userRecord.email || "admin@multitherapy.org";
          delete userRecord.doctor_id;
          delete userRecord.doctor_name;
          delete userRecord.doctor_specialization;
          delete userRecord.specialization;
          delete userRecord.specialty;
          delete userRecord.patient_id;
          delete userRecord.patient_name;
          delete userRecord.hospital_name;
          delete userRecord.hospital_address;
          delete userRecord.registration_number;

          await db.end();
          return res.status(200).json({
            success: true,
            user: userRecord
          });
        }

        if (userRole === "doctor" || userRole === "practitioner" || userRole === "therapist" || userRole === "physiotherapist") {
          const [docRows] = await db.execute(
            `SELECT doctor_id, name, specialization, contact, email, gender, profile_photo, cloudinary_public_id, experience_years
             FROM doctors WHERE user_id = ? LIMIT 1`,
            [targetUid]
          );

          if (docRows && docRows.length > 0) {
            const doc = docRows[0];
            userRecord.doctor_id = doc.doctor_id;
            userRecord.doctor_name = doc.name || userRecord.doctor_name;
            userRecord.name = doc.name || userRecord.doctor_name;
            userRecord.specialization = doc.specialization || userRecord.doctor_specialization;
            userRecord.specialty = userRecord.specialization;
            userRecord.phone = doc.contact || userRecord.phone;
            userRecord.email = doc.email || userRecord.email;
            if (doc.experience_years !== undefined && doc.experience_years !== null) {
              userRecord.experience_years = parseFloat(doc.experience_years) || 0;
              userRecord.experience = `${userRecord.experience_years} Years`;
            }
            if (doc.profile_photo) userRecord.profile_photo = doc.profile_photo;
            if (doc.cloudinary_public_id) userRecord.cloudinary_public_id = doc.cloudinary_public_id;
          }
        }

        if (userRole === "patient") {
          const [patRows] = await db.execute(
            `SELECT patient_id, name, contact, email, address, age, gender, profile_photo, cloudinary_public_id
             FROM patients WHERE user_id = ? LIMIT 1`,
            [targetUid]
          );

          if (patRows && patRows.length > 0) {
            const pat = patRows[0];
            userRecord.patient_id = pat.patient_id;
            userRecord.patient_name = pat.name;
            userRecord.name = pat.name || userRecord.name;
            userRecord.phone = pat.contact || userRecord.phone;
            userRecord.email = pat.email || userRecord.email;
            userRecord.address = pat.address || userRecord.hospital_address;
            userRecord.age = pat.age;
            userRecord.gender = pat.gender;
            if (pat.profile_photo) userRecord.profile_photo = pat.profile_photo;
            if (pat.cloudinary_public_id) userRecord.cloudinary_public_id = pat.cloudinary_public_id;
          }
        }

        await db.end();
        return res.status(200).json({
          success: true,
          user: userRecord
        });
      }

      await db.end();
      if (authUser.role === "admin" && (!requestedUid || requestedUid === authUser.user_id)) {
        return res.status(200).json({
          success: true,
          user: {
            user_id: authUser.user_id,
            username: authUser.username || "admin",
            name: "Multi Therapy Administrator",
            email: authUser.email || "admin@multitherapy.org",
            role: "Administrator"
          }
        });
      }
      return res.status(404).json({ success: false, message: "Profile not found." });
    } catch (dbErr) {
      console.warn("MySQL GET profile query error:", dbErr.message);
      if (db) { try { await db.end(); } catch (e) {} }
      return res.status(500).json({ success: false, message: "Failed to retrieve profile." });
    }
  }

  // -------------------------------------------------------------
  // POST / PUT: Update credentials and profile photo in database
  // -------------------------------------------------------------
  if (req.method === "POST" || req.method === "PUT") {
    const bodyUid = body.user_id ? parseInt(body.user_id, 10) : null;
    if (bodyUid && bodyUid !== authUser.user_id && authUser.role !== "admin") {
      return res.status(403).json({
        success: false,
        error: "forbidden_ownership",
        message: "Forbidden: Cannot modify another user's profile."
      });
    }
    if (body.profile_photo && typeof body.profile_photo === "string" && body.profile_photo.startsWith("blob:")) {
      return res.status(400).json({
        success: false,
        message: "Temporary browser blob URLs cannot be saved as profile photos."
      });
    }

    const db = await getDbConnection();
    if (!db) {
      return res.status(503).json({ success: false, message: "Database unavailable." });
    }
    try {
      const targetUid = (authUser.role === "admin" && bodyUid) ? bodyUid : authUser.user_id;
      const role = (authUser.role === "admin" && body.role) ? normalizeRole(body.role) : authUser.role;

      if (targetUid) {
          const docName = safeVal(body.doctor_name || body.name);
          const email = safeVal(body.email);
          const phone = safeVal(body.phone || body.contact);
          const regNum = safeVal(body.registration_number || body.license);
          const specialty = safeVal(body.specialization || body.specialty);
          const hospital = safeVal(body.hospital_name || body.hospital);
          const address = safeVal(body.hospital_address || body.address);
          const cityVal = safeVal(body.city) || (address && address.includes(",") ? safeVal(address.split(",").pop()) : null);
          const rawExp = body.experience_years !== undefined ? body.experience_years : body.experience;
          let expVal = null;
          if (rawExp !== undefined && rawExp !== null && String(rawExp).trim() !== "") {
            const parsedExp = parseFloat(String(rawExp).replace(/[^0-9.]/g, ""));
            if (!isNaN(parsedExp)) expVal = parsedExp;
          }

          const isRemove = body.profile_photo === "REMOVE" || body.profile_photo === null;
          const photoProvided = body.profile_photo !== undefined;
          const photoUrl = isRemove ? null : (safeVal(body.profile_photo));
          const cloudPid = isRemove ? null : (safeVal(body.cloudinary_public_id));

          // Update users table
          if (photoProvided) {
            await db.execute(
              `UPDATE users SET
                 doctor_name = COALESCE(?, doctor_name),
                 email = COALESCE(?, email),
                 phone = COALESCE(?, phone),
                 registration_number = COALESCE(?, registration_number),
                 doctor_specialization = COALESCE(?, doctor_specialization),
                 hospital_name = COALESCE(?, hospital_name),
                 hospital_address = COALESCE(?, hospital_address),
                 city = COALESCE(?, city),
                 profile_photo = ?,
                 cloudinary_public_id = ?
               WHERE user_id = ?`,
              [docName, email, phone, regNum, specialty, hospital, address, cityVal, photoUrl, cloudPid, targetUid]
            );
          } else {
            await db.execute(
              `UPDATE users SET
                 doctor_name = COALESCE(?, doctor_name),
                 email = COALESCE(?, email),
                 phone = COALESCE(?, phone),
                 registration_number = COALESCE(?, registration_number),
                 doctor_specialization = COALESCE(?, doctor_specialization),
                 hospital_name = COALESCE(?, hospital_name),
                 hospital_address = COALESCE(?, hospital_address),
                 city = COALESCE(?, city)
               WHERE user_id = ?`,
              [docName, email, phone, regNum, specialty, hospital, address, cityVal, targetUid]
            );
          }

          // Update doctors or patients table if applicable
          const roleLower = String(role || "").toLowerCase();
          if (roleLower === "patient") {
            if (photoProvided) {
              try {
                await db.execute(
                  `UPDATE patients SET
                     name = COALESCE(?, name),
                     email = COALESCE(?, email),
                     contact = COALESCE(?, contact),
                     address = COALESCE(?, address),
                     profile_photo = ?,
                     cloudinary_public_id = ?
                   WHERE user_id = ?`,
                  [docName, email, phone, address, photoUrl, cloudPid, targetUid]
                );
              } catch (patErr) {
                if (String(patErr.message || "").includes("Unknown column 'cloudinary_public_id'")) {
                  await db.execute(
                    `UPDATE patients SET
                       name = COALESCE(?, name),
                       email = COALESCE(?, email),
                       contact = COALESCE(?, contact),
                       address = COALESCE(?, address),
                       profile_photo = ?
                     WHERE user_id = ?`,
                    [docName, email, phone, address, photoUrl, targetUid]
                  );
                } else {
                  throw patErr;
                }
              }
            } else {
              await db.execute(
                `UPDATE patients SET
                   name = COALESCE(?, name),
                   email = COALESCE(?, email),
                   contact = COALESCE(?, contact),
                   address = COALESCE(?, address)
                 WHERE user_id = ?`,
                [docName, email, phone, address, targetUid]
              );
            }
          } else if (photoProvided) {
            await db.execute(
              `UPDATE doctors SET
                 name = COALESCE(?, name),
                 email = COALESCE(?, email),
                 contact = COALESCE(?, contact),
                 specialization = COALESCE(?, specialization),
                 experience_years = COALESCE(?, experience_years),
                 profile_photo = ?,
                 cloudinary_public_id = ?
               WHERE user_id = ?`,
              [docName, email, phone, specialty, expVal, photoUrl, cloudPid, targetUid]
            );
          } else {
            await db.execute(
              `UPDATE doctors SET
                 name = COALESCE(?, name),
                 email = COALESCE(?, email),
                 contact = COALESCE(?, contact),
                 specialization = COALESCE(?, specialization),
                 experience_years = COALESCE(?, experience_years)
               WHERE user_id = ?`,
              [docName, email, phone, specialty, expVal, targetUid]
            );
          }

          await db.end();
          return res.status(200).json({
            success: true,
            message: roleLower === "patient"
              ? "Patient profile and photo updated successfully in database!"
              : "Doctor profile credentials and photo updated successfully in database!",
            user: {
              ...body,
              user_id: targetUid,
              profile_photo: photoProvided ? photoUrl : body.profile_photo,
              cloudinary_public_id: photoProvided ? cloudPid : body.cloudinary_public_id
            }
          });
        }
      await db.end();
      return res.status(404).json({ success: false, message: "Target user not found." });
    } catch (dbErr) {
      console.warn("MySQL POST update error:", dbErr.message);
      if (db) { try { await db.end(); } catch (e) {} }
      return res.status(500).json({ success: false, message: "Failed to update profile." });
    }
  }

  return res.status(405).json({ success: false, message: "Method not allowed." });
};

/**
 * Proxy to backend on Render if running, or gracefully respond
 */
function proxyOrFallback(req, res, body) {
  const backendBase = process.env.BACKEND_URL || process.env.PROD_API_BASE || "https://cp-backend-t590.onrender.com";

  try {
    const queryStr = req.url && req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
    const targetUrl = new URL(`/api/profile${queryStr}`, backendBase);
    const client = targetUrl.protocol === "https:" ? https : http;
    const postData = (req.method !== "GET" && req.method !== "HEAD") ? JSON.stringify(body) : null;

    const proxyReq = client.request(
      targetUrl,
      {
        method: req.method,
        headers: {
          "Content-Type": "application/json",
          ...(postData ? { "Content-Length": Buffer.byteLength(postData) } : {})
        },
        timeout: 4000
      },
      (proxyRes) => {
        let responseData = "";
        proxyRes.on("data", (chunk) => { responseData += chunk; });
        proxyRes.on("end", () => {
          try {
            const parsed = JSON.parse(responseData);
            return res.status(proxyRes.statusCode || 200).json(parsed);
          } catch (e) {
            return res.status(proxyRes.statusCode || 200).send(responseData);
          }
        });
      }
    );

    proxyReq.on("error", () => {
      if (req.method === "POST" || req.method === "PUT") {
        return res.status(200).json({
          success: true,
          message: "Doctor profile saved successfully.",
          user: body
        });
      }
      const isReqAdmin = (body.role || req.query.role || "").toLowerCase().includes("admin") ||
                         (body.username || req.query.username || "").toLowerCase() === "admin";
      if (isReqAdmin) {
        return res.status(200).json({
          success: true,
          user: {
            user_id: 1,
            username: "admin",
            name: "Multi Therapy Administrator",
            email: "admin@multitherapy.org",
            role: "Administrator"
          }
        });
      }
      return res.status(200).json({
        success: true,
        user: {
          user_id: body.user_id || req.query.user_id || 1,
          username: body.username || req.query.username || "admin",
          doctor_name: "Dr. admin",
          email: "doctor@multitherapy.org",
          role: "doctor"
        }
      });
    });

    if (postData) proxyReq.write(postData);
    proxyReq.end();
  } catch (err) {
    return res.status(200).json({
      success: true,
      message: "Profile operation handled.",
      user: body || {}
    });
  }
}
