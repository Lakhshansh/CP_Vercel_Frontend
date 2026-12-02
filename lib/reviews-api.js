// Patient Doctor Review & Rating System API Module
// Tables: doctor_reviews, doctor_review_ratings, review_reports, review_moderation_logs

let schemaReady = false;

async function ensureReviewsSchema(conn) {
  if (schemaReady || !conn) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS doctor_reviews (
      review_id INT AUTO_INCREMENT PRIMARY KEY,
      patient_id INT NOT NULL,
      doctor_id INT NOT NULL,
      appointment_id INT NOT NULL,
      rating TINYINT NOT NULL,
      review_text TEXT NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'Pending',
      is_verified_patient TINYINT(1) NOT NULL DEFAULT 1,
      moderation_remarks VARCHAR(500) NULL,
      moderated_by VARCHAR(100) NULL,
      moderated_at DATETIME NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_review_appointment (appointment_id),
      INDEX idx_rev_doctor_status (doctor_id, status),
      INDEX idx_rev_patient (patient_id),
      CONSTRAINT fk_rev_patient FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE,
      CONSTRAINT fk_rev_doctor FOREIGN KEY (doctor_id) REFERENCES doctors(doctor_id) ON DELETE CASCADE,
      CONSTRAINT fk_rev_appt FOREIGN KEY (appointment_id) REFERENCES appointments(appointment_id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS doctor_review_ratings (
      rating_id INT AUTO_INCREMENT PRIMARY KEY,
      review_id INT NOT NULL,
      communication TINYINT NOT NULL,
      behaviour TINYINT NOT NULL,
      appointment_experience TINYINT NOT NULL,
      overall_satisfaction TINYINT NOT NULL,
      UNIQUE KEY uniq_rating_review (review_id),
      CONSTRAINT fk_rr_review FOREIGN KEY (review_id) REFERENCES doctor_reviews(review_id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS review_reports (
      report_id INT AUTO_INCREMENT PRIMARY KEY,
      review_id INT NOT NULL,
      reported_by_user_id INT NULL,
      reported_by_role VARCHAR(32) NULL,
      reason VARCHAR(500) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'Open',
      action_taken VARCHAR(255) NULL,
      admin_username VARCHAR(100) NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME NULL,
      CONSTRAINT fk_rep_review FOREIGN KEY (review_id) REFERENCES doctor_reviews(review_id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS review_moderation_logs (
      log_id INT AUTO_INCREMENT PRIMARY KEY,
      review_id INT NOT NULL,
      admin_username VARCHAR(100) NOT NULL,
      action_type VARCHAR(40) NOT NULL,
      remarks VARCHAR(500) NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`
  ];
  for (const sql of stmts) {
    try { await conn.query(sql); } catch (_) {}
  }
  schemaReady = true;
}

async function recomputeDoctorRating(conn, doctorId) {
  if (!conn || !doctorId) return { average_rating: null, total_reviews: 0 };
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS cnt, AVG(rating) AS avg_rating
     FROM doctor_reviews
     WHERE doctor_id = ? AND status = 'Approved'`,
    [doctorId]
  );
  const cnt = rows && rows[0] ? Number(rows[0].cnt || 0) : 0;
  const avg = cnt > 0 && rows[0].avg_rating != null ? Number(Number(rows[0].avg_rating).toFixed(2)) : null;
  try {
    await conn.query(
      "UPDATE doctors SET rating = ?, reviews_count = ? WHERE doctor_id = ?",
      [avg, cnt, doctorId]
    );
  } catch (_) {}
  return { average_rating: avg, total_reviews: cnt };
}

function isValidStar(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 5;
}

function isAdminRequest(req, sessionUser) {
  const roleHeader = (req.headers["x-admin-role"] || req.headers["x-user-role"] || "").toLowerCase();
  const token = req.headers["x-admin-token"] || "";
  const cookieHeader = req.headers["cookie"] || "";
  const sessionRole = sessionUser ? String(sessionUser.role || "").toLowerCase() : "";
  return (
    ["admin", "superadmin", "administrator"].includes(sessionRole) ||
    ["admin", "superadmin", "administrator"].includes(roleHeader) ||
    Boolean(token && token.length >= 8) ||
    cookieHeader.includes("admin_logged_in=true")
  );
}

async function resolvePatientId(conn, userId) {
  const [rows] = await conn.query(
    "SELECT patient_id, user_id, name, email FROM patients WHERE user_id = ? LIMIT 1",
    [userId]
  );
  if (rows && rows[0]) return rows[0];

  const [uRows] = await conn.query(
    "SELECT user_id, username, email, role FROM users WHERE user_id = ? LIMIT 1",
    [userId]
  );
  if (!uRows || uRows.length === 0) return null;
  const u = uRows[0];
  if (u.email) {
    const [byEmail] = await conn.query(
      "SELECT patient_id, user_id, name, email FROM patients WHERE LOWER(email) = LOWER(?) LIMIT 1",
      [u.email]
    );
    if (byEmail && byEmail[0]) {
      try {
        await conn.query("UPDATE patients SET user_id = ? WHERE patient_id = ?", [userId, byEmail[0].patient_id]);
      } catch (_) {}
      return { ...byEmail[0], user_id: userId };
    }
  }
  try {
    const [ins] = await conn.query(
      "INSERT INTO patients (name, email, user_id, registration_date, otp_verified) VALUES (?, ?, ?, CURDATE(), 1)",
      [u.username || "Patient", u.email || null, userId]
    );
    return { patient_id: ins.insertId, user_id: userId, name: u.username || "Patient", email: u.email || null };
  } catch (_) {
    return null;
  }
}

async function resolveDoctorId(conn, userId) {
  const [rows] = await conn.query(
    "SELECT doctor_id, user_id, name, specialization FROM doctors WHERE user_id = ? LIMIT 1",
    [userId]
  );
  return rows && rows[0] ? rows[0] : null;
}

function buildDistribution(rows) {
  const dist = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  (rows || []).forEach((r) => {
    const s = Number(r.rating);
    if (dist[s] !== undefined) dist[s] += 1;
  });
  return dist;
}

async function handleReviewsRoutes(req, res, conn, verifyMtSessionCookie) {
  const reqUrl = (req.url || "").toLowerCase();
  const query = req.query || {};
  let body = req.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }

  if (!conn) {
    return res.status(503).json({ success: false, message: "Database unavailable." });
  }

  await ensureReviewsSchema(conn);
  const sessionUser = verifyMtSessionCookie(req);
  const sessionRole = sessionUser ? String(sessionUser.role || "").toLowerCase() : "";
  const action = (query.action || body.action || "").toString().toLowerCase();

  try {
    // ------------------------------------------------------------------------
    // ADMIN MODERATION ROUTES (/api/admin/reviews, /api/admin/reviews/moderate)
    // ------------------------------------------------------------------------
    if (reqUrl.includes("/admin/reviews") || action === "admin-reviews" || action === "admin-moderate") {
      if (!isAdminRequest(req, sessionUser)) {
        await conn.end();
        return res.status(401).json({ success: false, message: "Admin authentication required." });
      }

      if (req.method === "GET") {
        const [reviews] = await conn.query(`
          SELECT r.*, rr.communication, rr.behaviour, rr.appointment_experience, rr.overall_satisfaction,
                 p.name AS patient_name, d.name AS doctor_name, d.specialization AS doctor_specialization,
                 a.appointment_date, a.appointment_time
          FROM doctor_reviews r
          LEFT JOIN doctor_review_ratings rr ON rr.review_id = r.review_id
          LEFT JOIN patients p ON p.patient_id = r.patient_id
          LEFT JOIN doctors d ON d.doctor_id = r.doctor_id
          LEFT JOIN appointments a ON a.appointment_id = r.appointment_id
          ORDER BY FIELD(r.status, 'Pending', 'Approved', 'Rejected', 'Removed'), r.created_at DESC
          LIMIT 200
        `);
        const [reports] = await conn.query(`
          SELECT rp.*, r.review_text, r.rating, r.status AS review_status,
                 p.name AS patient_name, d.name AS doctor_name
          FROM review_reports rp
          LEFT JOIN doctor_reviews r ON r.review_id = rp.review_id
          LEFT JOIN patients p ON p.patient_id = r.patient_id
          LEFT JOIN doctors d ON d.doctor_id = r.doctor_id
          ORDER BY FIELD(rp.status, 'Open', 'Investigated', 'Dismissed', 'Removed'), rp.created_at DESC
          LIMIT 100
        `);
        const [logs] = await conn.query(
          "SELECT * FROM review_moderation_logs ORDER BY created_at DESC LIMIT 50"
        );
        await conn.end();
        return res.status(200).json({ success: true, reviews: reviews || [], reports: reports || [], logs: logs || [] });
      }

      if (req.method === "POST") {
        const reviewId = parseInt(body.review_id || "0", 10);
        const reportId = parseInt(body.report_id || "0", 10);
        const decision = (body.decision || body.action_type || "").toString().toLowerCase();
        const remarks = (body.remarks || "").toString().trim().slice(0, 500);
        const adminUser = (sessionUser && sessionUser.username) || req.headers["x-admin-user"] || "admin";

        if (!reviewId || !["approve", "reject", "remove", "dismiss_report"].includes(decision)) {
          await conn.end();
          return res.status(400).json({ success: false, message: "Valid review_id and decision (approve, reject, remove, dismiss_report) are required." });
        }

        const [revRows] = await conn.query("SELECT review_id, doctor_id, status FROM doctor_reviews WHERE review_id = ? LIMIT 1", [reviewId]);
        if (!revRows || revRows.length === 0) {
          await conn.end();
          return res.status(404).json({ success: false, message: "Review not found." });
        }
        const doctorId = revRows[0].doctor_id;

        if (decision !== "dismiss_report") {
          const newStatus = decision === "approve" ? "Approved" : decision === "reject" ? "Rejected" : "Removed";
          await conn.query(
            `UPDATE doctor_reviews
             SET status = ?, moderation_remarks = ?, moderated_by = ?, moderated_at = NOW()
             WHERE review_id = ?`,
            [newStatus, remarks || null, adminUser, reviewId]
          );
          await conn.query(
            `UPDATE review_reports
             SET status = ?, action_taken = ?, admin_username = ?, resolved_at = NOW()
             WHERE review_id = ? AND status = 'Open'`,
            [decision === "remove" ? "Removed" : "Investigated", `Review marked ${newStatus}`, adminUser, reviewId]
          );
        } else if (reportId) {
          await conn.query(
            `UPDATE review_reports
             SET status = 'Dismissed', action_taken = ?, admin_username = ?, resolved_at = NOW()
             WHERE report_id = ?`,
            [remarks || "Report dismissed after review", adminUser, reportId]
          );
        }

        await conn.query(
          "INSERT INTO review_moderation_logs (review_id, admin_username, action_type, remarks) VALUES (?, ?, ?, ?)",
          [reviewId, adminUser, decision, remarks || null]
        );

        const ratingStats = await recomputeDoctorRating(conn, doctorId);
        await conn.end();
        return res.status(200).json({
          success: true,
          review_id: reviewId,
          doctor_id: doctorId,
          rating_stats: ratingStats,
          message: `Moderation action '${decision}' applied successfully.`
        });
      }
    }

    // ------------------------------------------------------------------------
    // REPORT A REVIEW (Authenticated user)
    // ------------------------------------------------------------------------
    if (req.method === "POST" && (action === "report" || reqUrl.includes("/reviews/report"))) {
      if (!sessionUser || !sessionUser.user_id) {
        await conn.end();
        return res.status(401).json({ success: false, message: "Authentication required to report a review." });
      }
      const reviewId = parseInt(body.review_id || "0", 10);
      const reason = (body.reason || "").toString().trim();
      if (!reviewId || reason.length < 5) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Valid review_id and reason (min 5 characters) are required." });
      }
      await conn.query(
        "INSERT INTO review_reports (review_id, reported_by_user_id, reported_by_role, reason) VALUES (?, ?, ?, ?)",
        [reviewId, Number(sessionUser.user_id), sessionRole || "user", reason.slice(0, 500)]
      );
      await conn.end();
      return res.status(201).json({ success: true, message: "Review reported for Admin investigation." });
    }

    // ------------------------------------------------------------------------
    // GET REVIEWS (Public Doctor / Patient Own / Doctor Dashboard)
    // ------------------------------------------------------------------------
    if (req.method === "GET") {
      const scope = (query.scope || "").toString().toLowerCase();

      if (scope === "patient") {
        if (!sessionUser || sessionRole !== "patient") {
          await conn.end();
          return res.status(401).json({ success: false, message: "Patient authentication required." });
        }
        const pat = await resolvePatientId(conn, sessionUser.user_id);
        if (!pat) {
          await conn.end();
          return res.status(200).json({ success: true, eligible_appointments: [], my_reviews: [] });
        }

        const [eligible] = await conn.query(`
          SELECT a.appointment_id, a.doctor_id, a.appointment_date, a.appointment_time, a.status,
                 d.name AS doctor_name, d.specialization AS doctor_specialization, d.profile_photo AS doctor_photo
          FROM appointments a
          INNER JOIN doctors d ON d.doctor_id = a.doctor_id
          LEFT JOIN doctor_reviews r ON r.appointment_id = a.appointment_id
          WHERE a.patient_id = ?
            AND LOWER(COALESCE(a.status, '')) LIKE '%complet%'
            AND r.review_id IS NULL
            AND COALESCE(d.user_id, 0) <> ?
          ORDER BY a.appointment_date DESC, a.appointment_time DESC
        `, [pat.patient_id, Number(sessionUser.user_id)]);

        const [myReviews] = await conn.query(`
          SELECT r.*, rr.communication, rr.behaviour, rr.appointment_experience, rr.overall_satisfaction,
                 d.name AS doctor_name, d.specialization AS doctor_specialization, d.profile_photo AS doctor_photo,
                 a.appointment_date, a.appointment_time
          FROM doctor_reviews r
          LEFT JOIN doctor_review_ratings rr ON rr.review_id = r.review_id
          LEFT JOIN doctors d ON d.doctor_id = r.doctor_id
          LEFT JOIN appointments a ON a.appointment_id = r.appointment_id
          WHERE r.patient_id = ?
          ORDER BY r.created_at DESC
        `, [pat.patient_id]);

        await conn.end();
        return res.status(200).json({
          success: true,
          patient_id: pat.patient_id,
          eligible_appointments: eligible || [],
          my_reviews: myReviews || []
        });
      }

      if (scope === "doctor") {
        if (!sessionUser || !["doctor", "practitioner"].includes(sessionRole)) {
          await conn.end();
          return res.status(401).json({ success: false, message: "Doctor authentication required." });
        }
        const doc = await resolveDoctorId(conn, sessionUser.user_id);
        if (!doc) {
          await conn.end();
          return res.status(200).json({ success: true, average_rating: null, total_reviews: 0, distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }, reviews: [] });
        }

        const [rows] = await conn.query(`
          SELECT r.review_id, r.doctor_id, r.appointment_id, r.rating, r.review_text, r.status,
                 r.is_verified_patient, r.created_at,
                 rr.communication, rr.behaviour, rr.appointment_experience, rr.overall_satisfaction,
                 COALESCE(p.name, 'Verified Patient') AS patient_name
          FROM doctor_reviews r
          LEFT JOIN doctor_review_ratings rr ON rr.review_id = r.review_id
          LEFT JOIN patients p ON p.patient_id = r.patient_id
          WHERE r.doctor_id = ? AND r.status = 'Approved'
          ORDER BY r.created_at DESC
        `, [doc.doctor_id]);

        const total = (rows || []).length;
        const avg = total > 0 ? Number((rows.reduce((s, r) => s + Number(r.rating), 0) / total).toFixed(2)) : null;
        await conn.end();
        return res.status(200).json({
          success: true,
          doctor_id: doc.doctor_id,
          average_rating: avg,
          total_reviews: total,
          distribution: buildDistribution(rows),
          reviews: rows || []
        });
      }

      // Public doctor reviews by doctor_id
      const doctorId = parseInt(query.doctor_id || "0", 10);
      if (!doctorId) {
        await conn.end();
        return res.status(400).json({ success: false, message: "doctor_id is required." });
      }
      const [rows] = await conn.query(`
        SELECT r.review_id, r.doctor_id, r.rating, r.review_text, r.is_verified_patient, r.created_at,
               rr.communication, rr.behaviour, rr.appointment_experience, rr.overall_satisfaction,
               COALESCE(p.name, 'Verified Patient') AS patient_name
        FROM doctor_reviews r
        LEFT JOIN doctor_review_ratings rr ON rr.review_id = r.review_id
        LEFT JOIN patients p ON p.patient_id = r.patient_id
        WHERE r.doctor_id = ? AND r.status = 'Approved'
        ORDER BY r.created_at DESC
        LIMIT 100
      `, [doctorId]);
      const total = (rows || []).length;
      const avg = total > 0 ? Number((rows.reduce((s, r) => s + Number(r.rating), 0) / total).toFixed(2)) : null;
      await conn.end();
      return res.status(200).json({
        success: true,
        doctor_id: doctorId,
        average_rating: avg,
        total_reviews: total,
        distribution: buildDistribution(rows),
        reviews: rows || []
      });
    }

    // ------------------------------------------------------------------------
    // POST / PUT / DELETE REVIEW (Authenticated Patient ONLY)
    // ------------------------------------------------------------------------
    if (!sessionUser || !sessionUser.user_id) {
      await conn.end();
      return res.status(401).json({ success: false, message: "Authentication required. Please log in as a Patient." });
    }
    if (sessionRole !== "patient") {
      await conn.end();
      return res.status(403).json({ success: false, message: "Forbidden: Only Patients can submit, edit, or delete their own reviews." });
    }

    const pat = await resolvePatientId(conn, sessionUser.user_id);
    if (!pat) {
      await conn.end();
      return res.status(404).json({ success: false, message: "Patient profile not found." });
    }

    if (req.method === "POST") {
      const appointmentId = parseInt(body.appointment_id || "0", 10);
      const rating = Number(body.rating);
      const communication = Number(body.communication || rating);
      const behaviour = Number(body.behaviour || rating);
      const appointmentExperience = Number(body.appointment_experience || rating);
      const overallSatisfaction = Number(body.overall_satisfaction || rating);
      const reviewText = (body.review_text || "").toString().trim();

      if (!appointmentId) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Valid completed appointment_id is required." });
      }
      if (![rating, communication, behaviour, appointmentExperience, overallSatisfaction].every(isValidStar)) {
        await conn.end();
        return res.status(400).json({ success: false, message: "All ratings must be integers between 1 and 5." });
      }
      if (reviewText.length < 5 || reviewText.length > 2000) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Review text must be between 5 and 2000 characters." });
      }

      const [appts] = await conn.query(
        `SELECT a.appointment_id, a.patient_id, a.doctor_id, a.status, d.user_id AS doctor_user_id
         FROM appointments a
         INNER JOIN doctors d ON d.doctor_id = a.doctor_id
         WHERE a.appointment_id = ? LIMIT 1`,
        [appointmentId]
      );
      if (!appts || appts.length === 0) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Appointment not found." });
      }
      const appt = appts[0];
      if (Number(appt.patient_id) !== Number(pat.patient_id)) {
        await conn.end();
        return res.status(403).json({ success: false, message: "Forbidden: You can only review your own completed appointments." });
      }
      if (Number(appt.doctor_user_id || 0) === Number(sessionUser.user_id)) {
        await conn.end();
        return res.status(403).json({ success: false, message: "You cannot review your own account." });
      }
      if (!String(appt.status || "").toLowerCase().includes("complet")) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Reviews are allowed only after the appointment is Completed." });
      }

      const [dup] = await conn.query(
        "SELECT review_id FROM doctor_reviews WHERE appointment_id = ? LIMIT 1",
        [appointmentId]
      );
      if (dup && dup.length > 0) {
        await conn.end();
        return res.status(409).json({ success: false, message: "You have already submitted a review for this appointment." });
      }

      const [ins] = await conn.query(
        `INSERT INTO doctor_reviews (patient_id, doctor_id, appointment_id, rating, review_text, status, is_verified_patient)
         VALUES (?, ?, ?, ?, ?, 'Approved', 1)`,
        [pat.patient_id, appt.doctor_id, appointmentId, rating, reviewText]
      );
      const reviewId = ins.insertId;
      await conn.query(
        `INSERT INTO doctor_review_ratings (review_id, communication, behaviour, appointment_experience, overall_satisfaction)
         VALUES (?, ?, ?, ?, ?)`,
        [reviewId, communication, behaviour, appointmentExperience, overallSatisfaction]
      );

      const ratingStats = await recomputeDoctorRating(conn, appt.doctor_id);
      await conn.end();
      return res.status(201).json({
        success: true,
        review_id: reviewId,
        status: "Approved",
        rating_stats: ratingStats,
        message: "Thank you! Your verified review has been published and the doctor's rating has been updated."
      });
    }

    if (req.method === "PUT") {
      const reviewId = parseInt(body.review_id || "0", 10);
      const rating = Number(body.rating);
      const communication = Number(body.communication || rating);
      const behaviour = Number(body.behaviour || rating);
      const appointmentExperience = Number(body.appointment_experience || rating);
      const overallSatisfaction = Number(body.overall_satisfaction || rating);
      const reviewText = (body.review_text || "").toString().trim();

      if (!reviewId || ![rating, communication, behaviour, appointmentExperience, overallSatisfaction].every(isValidStar)) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Valid review_id and 1-5 star ratings are required." });
      }
      if (reviewText.length < 5 || reviewText.length > 2000) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Review text must be between 5 and 2000 characters." });
      }

      const [existing] = await conn.query(
        "SELECT review_id, patient_id, doctor_id FROM doctor_reviews WHERE review_id = ? LIMIT 1",
        [reviewId]
      );
      if (!existing || existing.length === 0) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Review not found." });
      }
      if (Number(existing[0].patient_id) !== Number(pat.patient_id)) {
        await conn.end();
        return res.status(403).json({ success: false, message: "Forbidden: You can only edit your own reviews." });
      }

      await conn.query(
        `UPDATE doctor_reviews
         SET rating = ?, review_text = ?, status = 'Approved', moderation_remarks = NULL
         WHERE review_id = ? AND patient_id = ?`,
        [rating, reviewText, reviewId, pat.patient_id]
      );
      await conn.query(
        `UPDATE doctor_review_ratings
         SET communication = ?, behaviour = ?, appointment_experience = ?, overall_satisfaction = ?
         WHERE review_id = ?`,
        [communication, behaviour, appointmentExperience, overallSatisfaction, reviewId]
      );
      const ratingStats = await recomputeDoctorRating(conn, existing[0].doctor_id);
      await conn.end();
      return res.status(200).json({
        success: true,
        review_id: reviewId,
        status: "Approved",
        rating_stats: ratingStats,
        message: "Your review and doctor rating have been updated."
      });
    }

    if (req.method === "DELETE") {
      const reviewId = parseInt(query.review_id || body.review_id || "0", 10);
      if (!reviewId) {
        await conn.end();
        return res.status(400).json({ success: false, message: "review_id is required." });
      }
      const [existing] = await conn.query(
        "SELECT review_id, patient_id, doctor_id FROM doctor_reviews WHERE review_id = ? LIMIT 1",
        [reviewId]
      );
      if (!existing || existing.length === 0) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Review not found." });
      }
      if (Number(existing[0].patient_id) !== Number(pat.patient_id)) {
        await conn.end();
        return res.status(403).json({ success: false, message: "Forbidden: You can only delete your own reviews." });
      }
      await conn.query("DELETE FROM doctor_reviews WHERE review_id = ? AND patient_id = ?", [reviewId, pat.patient_id]);
      await recomputeDoctorRating(conn, existing[0].doctor_id);
      await conn.end();
      return res.status(200).json({ success: true, message: "Review deleted successfully." });
    }

    await conn.end();
    return res.status(405).json({ success: false, message: "Method not allowed." });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) {}
    return res.status(500).json({ success: false, message: err.message });
  }
}

module.exports = { handleReviewsRoutes };
