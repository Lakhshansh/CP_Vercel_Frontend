// Serverless function for Vercel: /api/remove-profile-photo and /api/cloudinary/delete
const https = require("https");
const crypto = require("crypto");
const { requireAuth, applyCorsHeaders } = require("../lib/auth-middleware");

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
    console.warn("Direct TiDB MySQL connection failed in remove-profile-photo:", err.message);
    return null;
  }
}

async function deleteFromCloudinary(publicId) {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || "multitherapy";
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!apiKey || !apiSecret || !cloudName || !publicId || apiKey === "your_api_key_here") {
    return false;
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const paramsToSign = `public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash("sha1").update(paramsToSign).digest("hex");

  const postData = JSON.stringify({
    public_id: publicId,
    timestamp: timestamp,
    api_key: apiKey,
    signature: signature
  });

  return new Promise((resolve) => {
    const req = https.request(
      `https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(postData)
        },
        timeout: 10000
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => { data += chunk; });
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data);
            resolve(parsed.result === "ok" || parsed.result === "not found");
          } catch (e) {
            resolve(false);
          }
        });
      }
    );

    req.on("error", () => resolve(false));
    req.write(postData);
    req.end();
  });
}

module.exports = async function handler(req, res) {
  applyCorsHeaders(req, res, "GET,OPTIONS,PATCH,DELETE,POST,PUT");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST" && req.method !== "DELETE") {
    return res.status(405).json({ success: false, message: "Method not allowed." });
  }

  // Strictly require authenticated session cookie (prevents unauthenticated arbitrary deletion)
  const authUser = requireAuth(req, res, null, {
    unauthorized: "Authentication required. Please log in to remove your profile photo."
  });
  if (!authUser) return;

  try {
    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch (e) {}
    }
    body = body || {};
    const query = req.query || {};

    const requestedUid = body.user_id || query.user_id ? parseInt(body.user_id || query.user_id, 10) : null;
    const isAdmin = String(authUser.role || "").toLowerCase() === "admin" || String(authUser.role || "").toLowerCase() === "superadmin";
    const targetUid = isAdmin && requestedUid ? requestedUid : Number(authUser.user_id);

    if (requestedUid && requestedUid !== Number(authUser.user_id) && !isAdmin) {
      return res.status(403).json({
        success: false,
        error: "forbidden",
        message: "Forbidden: You can only remove your own profile photo."
      });
    }

    // Remove profile photo from MySQL database & delete owned Cloudinary asset
    const db = await getDbConnection();
    if (db) {
      try {
        let dbPublicId = null;
        try {
          const [uRows] = await db.execute("SELECT cloudinary_public_id FROM users WHERE user_id = ? LIMIT 1", [targetUid]);
          if (uRows && uRows.length > 0 && uRows[0].cloudinary_public_id) {
            dbPublicId = uRows[0].cloudinary_public_id;
          }
        } catch (_) {}

        if (dbPublicId) {
          try { await deleteFromCloudinary(dbPublicId); } catch (e) {}
        }

        await db.execute(
          "UPDATE users SET profile_photo = NULL, cloudinary_public_id = NULL WHERE user_id = ?",
          [targetUid]
        );
        await db.execute(
          "UPDATE doctors SET profile_photo = NULL, cloudinary_public_id = NULL WHERE user_id = ?",
          [targetUid]
        );
        await db.execute(
          "UPDATE patients SET profile_photo = NULL, cloudinary_public_id = NULL WHERE user_id = ?",
          [targetUid]
        );
        await db.end();
      } catch (dbErr) {
        console.warn("MySQL photo removal error:", dbErr.message);
        if (db) { try { await db.end(); } catch (e) {} }
      }
    }

    return res.status(200).json({
      success: true,
      message: "Profile photo removed successfully.",
      profile_photo: null,
      cloudinary_public_id: null
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message || "Failed to remove photo."
    });
  }
};
