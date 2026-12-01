// Serverless function for Vercel: /api/upload-photo and /api/upload-profile-photo
const https = require("https");
const crypto = require("crypto");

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
    console.warn("Direct TiDB MySQL connection failed in upload-photo:", err.message);
    return null;
  }
}

/**
 * Upload image buffer or data URL to Cloudinary CDN using signed REST API
 */
async function uploadToCloudinary(fileData, options = {}) {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || "multitherapy";
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!apiKey || !apiSecret || !cloudName || apiKey === "your_api_key_here" || apiSecret === "your_api_secret_here") {
    return {
      success: false,
      error: "Cloudinary CDN credentials not configured in environment. Using direct high-res storage."
    };
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = options.folder || "multi_therapy/profiles";

  // Generate SHA-1 signature: folder=...&timestamp=...<api_secret>
  const paramsToSign = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash("sha1").update(paramsToSign).digest("hex");

  const postData = JSON.stringify({
    file: fileData,
    folder: folder,
    timestamp: timestamp,
    api_key: apiKey,
    signature: signature
  });

  return new Promise((resolve) => {
    const req = https.request(
      `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(postData)
        },
        timeout: 20000
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => { data += chunk; });
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data);
            if (parsed.secure_url) {
              let optimizedUrl = parsed.secure_url;
              if (optimizedUrl.includes("/upload/") && !optimizedUrl.includes("/upload/f_auto,q_auto/")) {
                optimizedUrl = optimizedUrl.replace("/upload/", "/upload/f_auto,q_auto/");
              }
              resolve({
                success: true,
                url: optimizedUrl,
                public_id: parsed.public_id,
                is_cloudinary: true
              });
            } else {
              const errMsg = (parsed.error && parsed.error.message) ? parsed.error.message : "Cloudinary rejected the image upload.";
              resolve({ success: false, error: errMsg });
            }
          } catch (e) {
            resolve({ success: false, error: "Failed to parse Cloudinary response." });
          }
        });
      }
    );

    req.on("error", (err) => {
      resolve({ success: false, error: err.message || "Cloudinary network connection failed." });
    });

    req.write(postData);
    req.end();
  });
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

function verifyMtSessionCookie(req) {
  try {
    const cookieHeader = (req && req.headers && req.headers.cookie) || "";
    const match = cookieHeader.match(/(?:^|;\s*)mt_session=([^;]+)/);
    if (!match || !match[1]) return null;
    const token = decodeURIComponent(match[1].trim());
    if (!token.includes(".")) return null;
    const [encoded, sig] = token.split(".");
    const secret = process.env.SESSION_SECRET || process.env.RAZORPAY_KEY_SECRET || "mt_session_hmac_key_2026";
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

async function safeUpdatePhotoRow(db, table, photoUrl, cloudPid, userId) {
  try {
    return await db.execute(
      `UPDATE ${table} SET profile_photo = ?, cloudinary_public_id = ? WHERE user_id = ?`,
      [photoUrl, cloudPid, userId]
    );
  } catch (err) {
    if (String(err.message || "").includes("Unknown column 'cloudinary_public_id'")) {
      return await db.execute(
        `UPDATE ${table} SET profile_photo = ? WHERE user_id = ?`,
        [photoUrl, userId]
      );
    }
    throw err;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS,PATCH,DELETE,POST,PUT");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization"
  );

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST" && req.method !== "PUT" && req.method !== "DELETE") {
    return res.status(405).json({ success: false, message: "Method not allowed." });
  }

  // 1. Require authenticated session cookie (never trust client-supplied user_id)
  const sessionUser = verifyMtSessionCookie(req);
  if (!sessionUser || !sessionUser.user_id) {
    return res.status(401).json({
      success: false,
      error: "unauthorized",
      message: "Authentication required. Please log in to update your profile photo."
    });
  }

  const targetUid = Number(sessionUser.user_id);
  const sessionRole = String(sessionUser.role || "").toLowerCase();
  const isDoctorRole = ["doctor", "practitioner", "therapist", "physiotherapist"].includes(sessionRole);
  const isPatientRole = sessionRole === "patient";
  const isAdminRole = ["admin", "superadmin"].includes(sessionRole);

  if (!isDoctorRole && !isPatientRole && !isAdminRole) {
    return res.status(403).json({
      success: false,
      error: "forbidden",
      message: "Insufficient permissions to update profile photo."
    });
  }

  try {
    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch (e) {}
    }
    body = body || {};
    const query = req.query || {};

    const action = body.action || query.action;
    if (req.method === "DELETE" || action === "remove") {
      const db = await getDbConnection();
      if (!db) {
        return res.status(503).json({ success: false, message: "Database unavailable." });
      }
      try {
        await safeUpdatePhotoRow(db, "users", null, null, targetUid);
        if (isDoctorRole) await safeUpdatePhotoRow(db, "doctors", null, null, targetUid);
        if (isPatientRole) await safeUpdatePhotoRow(db, "patients", null, null, targetUid);
        await db.end();
        return res.status(200).json({
          success: true,
          message: "Profile photo removed successfully.",
          profile_photo: null
        });
      } catch (dbErr) {
        if (db) try { await db.end(); } catch (_) {}
        return res.status(500).json({ success: false, message: "Database update failed: " + dbErr.message });
      }
    }

    const photoData = body.profile_photo || body.photo || body.image || body.file;
    if (!photoData || typeof photoData !== "string") {
      return res.status(400).json({
        success: false,
        message: "No photo data provided."
      });
    }

    if (photoData.startsWith("blob:")) {
      return res.status(400).json({
        success: false,
        message: "Temporary browser blob URLs cannot be saved. Please select an image file."
      });
    }

    // 2. Server-side image format & size validation (JPG, JPEG, PNG, WEBP, <= 5 MB)
    const mimeMatch = photoData.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i);
    if (!mimeMatch) {
      return res.status(400).json({
        success: false,
        message: "Invalid image format. Only JPG, JPEG, PNG, and WEBP images are allowed."
      });
    }

    const decodedSize = Buffer.byteLength(mimeMatch[2], "base64");
    if (decodedSize > MAX_IMAGE_BYTES) {
      return res.status(413).json({
        success: false,
        message: "File size exceeds the 5 MB limit."
      });
    }

    // 3. Upload to Cloudinary CDN
    const roleFolder = isDoctorRole ? "doctor" : isPatientRole ? "patient" : "admin";
    const folder = `multi_therapy/${roleFolder}`;
    const hasCloudinaryCreds = Boolean(
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET &&
      process.env.CLOUDINARY_API_KEY !== "your_api_key_here" &&
      process.env.CLOUDINARY_API_SECRET !== "your_api_secret_here"
    );

    const cdnResult = await uploadToCloudinary(photoData, { folder });
    if (hasCloudinaryCreds && !cdnResult.success) {
      return res.status(502).json({
        success: false,
        message: "Upload failed: " + (cdnResult.error || "Cloudinary image upload failed.")
      });
    }

    const finalPhotoUrl = cdnResult.success ? cdnResult.url : photoData;
    const finalCloudinaryPid = cdnResult.success ? (cdnResult.public_id || null) : null;
    const isCdn = Boolean(cdnResult.success);

    // 4. Persist in TiDB MySQL against authenticated session user_id ONLY
    const db = await getDbConnection();
    if (!db) {
      return res.status(503).json({
        success: false,
        message: "Database update failed: Database connection unavailable."
      });
    }

    try {
      const [uExists] = await db.execute("SELECT user_id FROM users WHERE user_id = ? LIMIT 1", [targetUid]);
      if (!uExists || uExists.length === 0) {
        await db.end();
        return res.status(404).json({
          success: false,
          message: "Database update failed: Authenticated user record not found."
        });
      }

      await safeUpdatePhotoRow(db, "users", finalPhotoUrl, finalCloudinaryPid, targetUid);

      if (isDoctorRole) {
        await safeUpdatePhotoRow(db, "doctors", finalPhotoUrl, finalCloudinaryPid, targetUid);
      } else if (isPatientRole) {
        await safeUpdatePhotoRow(db, "patients", finalPhotoUrl, finalCloudinaryPid, targetUid);
      }

      await db.end();
    } catch (dbErr) {
      if (db) { try { await db.end(); } catch (e) {} }
      return res.status(500).json({
        success: false,
        message: "Database update failed: " + dbErr.message
      });
    }

    const roleLabel = isDoctorRole ? "Doctor" : isPatientRole ? "Patient" : "Profile";
    return res.status(200).json({
      success: true,
      message: isCdn
        ? `${roleLabel} profile photo uploaded and saved successfully!`
        : `${roleLabel} profile photo saved successfully in database!`,
      profile_photo: finalPhotoUrl,
      photo_url: finalPhotoUrl,
      cloudinary_public_id: finalCloudinaryPid,
      is_cdn: isCdn,
      user_id: targetUid
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message || "Failed to process photo upload."
    });
  }
};
