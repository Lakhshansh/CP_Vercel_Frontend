// ============================================================================
// Multi Therapy - Admin Reports & Safe CSV/Excel Export API
// Queries real TiDB Cloud MySQL tables with date filters & formula-safe CSV.
// ============================================================================

function neutralizeCsvCell(val) {
  const s = val == null ? "" : String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(rows) {
  if (!rows || !rows.length) return "No records found\n";
  const headers = Object.keys(rows[0]);
  const lines = [headers.map(neutralizeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => neutralizeCsvCell(row[h])).join(","));
  }
  return lines.join("\n");
}

function buildDateFilter(col, from, to, params) {
  let sql = "";
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    sql += ` AND DATE(${col}) >= ?`;
    params.push(from);
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    sql += ` AND DATE(${col}) <= ?`;
    params.push(to);
  }
  return sql;
}

async function handleAdminReportsRoutes(req, res, conn) {
  if (req.method !== "GET") {
    await conn.end();
    return res.status(405).json({ success: false, message: "Method not allowed." });
  }

  const query = req.query || {};
  const reportType = String(query.type || "registrations").trim().toLowerCase();
  const format = String(query.format || "json").trim().toLowerCase();
  const from = String(query.from || "").trim();
  const to = String(query.to || "").trim();
  const params = [];

  try {
    let rows = [];
    if (reportType === "registrations" || reportType === "users") {
      const df = buildDateFilter("created_at", from, to, params);
      const [r] = await conn.query(
        `SELECT user_id, username, role, email, phone, COALESCE(account_status,'active') AS account_status, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS created_at
         FROM users WHERE 1=1 ${df} ORDER BY user_id DESC LIMIT 500`,
        params
      );
      rows = r || [];
    } else if (reportType === "patients") {
      const df = buildDateFilter("created_at", from, to, params);
      const [r] = await conn.query(
        `SELECT patient_id, name, age, gender, contact, email, otp_verified, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS created_at
         FROM patients WHERE 1=1 ${df} ORDER BY patient_id DESC LIMIT 500`,
        params
      );
      rows = r || [];
    } else if (reportType === "doctors") {
      const df = buildDateFilter("created_at", from, to, params);
      const [r] = await conn.query(
        `SELECT doctor_id, name, specialization, contact, email, COALESCE(verification_status,'pending') AS verification_status, otp_verified, consultation_fee, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS created_at
         FROM doctors WHERE 1=1 ${df} ORDER BY doctor_id DESC LIMIT 500`,
        params
      );
      rows = r || [];
    } else if (reportType === "therapists") {
      const df = buildDateFilter("created_at", from, to, params);
      const [r] = await conn.query(
        `SELECT therapist_id, name, specialization, contact, email, COALESCE(verification_status,'pending') AS verification_status, otp_verified, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS created_at
         FROM therapists WHERE 1=1 ${df} ORDER BY therapist_id DESC LIMIT 500`,
        params
      );
      rows = r || [];
    } else if (reportType === "appointments") {
      const df = buildDateFilter("a.appointment_date", from, to, params);
      const [r] = await conn.query(
        `SELECT a.appointment_id, p.name AS patient_name, d.name AS doctor_name, DATE_FORMAT(a.appointment_date,'%Y-%m-%d') AS appointment_date, a.appointment_time, a.status, a.payment_status, a.consultation_fee
         FROM appointments a LEFT JOIN patients p ON p.patient_id = a.patient_id LEFT JOIN doctors d ON d.doctor_id = a.doctor_id
         WHERE 1=1 ${df} ORDER BY a.appointment_id DESC LIMIT 500`,
        params
      );
      rows = r || [];
    } else if (reportType === "subscriptions") {
      const df = buildDateFilter("s.created_at", from, to, params);
      const [r] = await conn.query(
        `SELECT s.subscription_id, s.subscription_code, s.user_id, s.user_type, s.billing_cycle, s.status, DATE_FORMAT(s.start_date,'%Y-%m-%d') AS start_date, DATE_FORMAT(s.end_date,'%Y-%m-%d') AS end_date
         FROM subscriptions s WHERE 1=1 ${df} ORDER BY s.subscription_id DESC LIMIT 500`,
        params
      );
      rows = r || [];
    } else if (reportType === "payments") {
      const df = buildDateFilter("created_at", from, to, params);
      const [r] = await conn.query(
        `SELECT payment_id, payment_code, user_id, amount, currency, status, razorpay_order_id, razorpay_payment_id, DATE_FORMAT(created_at,'%Y-%m-%d %H:%i') AS created_at
         FROM payments WHERE 1=1 ${df} ORDER BY payment_id DESC LIMIT 500`,
        params
      );
      rows = r || [];
    } else if (reportType === "verifications") {
      const df = buildDateFilter("uploaded_at", from, to, params);
      const [r] = await conn.query(
        `SELECT doc_id, doctor_id, user_id, doc_type, file_name, status, rejection_remarks, verified_by, DATE_FORMAT(uploaded_at,'%Y-%m-%d %H:%i') AS uploaded_at
         FROM doctor_documents WHERE 1=1 ${df} ORDER BY doc_id DESC LIMIT 500`,
        params
      );
      rows = r || [];
    } else {
      await conn.end();
      return res.status(400).json({ success: false, message: "Unsupported report type." });
    }

    await conn.end();

    if (format === "csv" || format === "excel") {
      const csv = "\uFEFF" + toCsv(rows);
      res.setHeader("Content-Type", format === "excel" ? "application/vnd.ms-excel; charset=utf-8" : "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="multitherapy_${reportType}_report.csv"`);
      return res.status(200).send(csv);
    }

    return res.status(200).json({ success: true, type: reportType, total: rows.length, rows });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) {}
    return res.status(500).json({ success: false, message: err.message });
  }
}

module.exports = { handleAdminReportsRoutes };
