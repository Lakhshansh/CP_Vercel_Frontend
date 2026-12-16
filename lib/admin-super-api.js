// ============================================================================
// Multi Therapy - Super Admin Subscription, Payments, Coupons & Analytics API
// Queries real TiDB Cloud MySQL tables (cerebral_palsy_db) — zero dummy data.
// Dispatched via api/admin-stats.js to stay within Vercel Hobby 12-fn limit.
// ============================================================================

const crypto = require("crypto");
const https = require("https");
const { createAdminNotification } = require("./admin-notifications");

function parseBody(req) {
  let b = req.body;
  if (typeof b === "string") {
    try { b = JSON.parse(b); } catch (_) { b = {}; }
  }
  return b && typeof b === "object" ? b : {};
}

function verifyMtSessionFromReq(req) {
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

let paymentGatewaySchemaReady = false;
async function ensurePaymentGatewaySchema(conn) {
  if (paymentGatewaySchemaReady || !conn) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS payment_transactions (
      transaction_id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      user_role VARCHAR(32) NOT NULL,
      plan_id INT NOT NULL,
      subscription_id INT NULL,
      razorpay_order_id VARCHAR(120) NOT NULL,
      razorpay_payment_id VARCHAR(120) NULL,
      amount DECIMAL(10,2) NOT NULL,
      currency VARCHAR(10) DEFAULT 'INR',
      payment_status VARCHAR(32) NOT NULL DEFAULT 'created',
      subscription_start_date DATE NULL,
      subscription_expiry_date DATE NULL,
      payment_date DATETIME NULL,
      failure_reason VARCHAR(500) NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_pt_order (razorpay_order_id),
      UNIQUE KEY uniq_pt_payment (razorpay_payment_id)
    )`,
    `CREATE TABLE IF NOT EXISTS payment_webhook_events (
      webhook_id INT AUTO_INCREMENT PRIMARY KEY,
      event_id VARCHAR(150) NOT NULL,
      event_type VARCHAR(80) NOT NULL,
      razorpay_order_id VARCHAR(120) NULL,
      razorpay_payment_id VARCHAR(120) NULL,
      payload TEXT NULL,
      processed TINYINT(1) DEFAULT 1,
      received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uniq_webhook_event (event_id)
    )`
  ];
  for (const sql of stmts) {
    try { await conn.query(sql); } catch (_) {}
  }
  paymentGatewaySchemaReady = true;
}

function sendSubscriptionConfirmationEmail(toEmail, userName, planName, amountInr, paymentId, startDate, endDate, invoiceNo) {
  return new Promise((resolve) => {
    const resendApiKey = process.env.RESEND_API_KEY || "";
    const sender = process.env.EMAIL_FROM || process.env.RESEND_FROM_EMAIL || "Multi Therapy <onboarding@resend.dev>";
    if (!toEmail || !resendApiKey) return resolve(false);

    const postData = JSON.stringify({
      from: sender,
      to: [toEmail],
      subject: `Multi Therapy: Subscription Activated (${planName}) – Invoice ${invoiceNo}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
          <div style="background: linear-gradient(135deg, #06172F 0%, #0875F9 100%); color: #ffffff; padding: 20px 24px;">
            <h2 style="margin: 0; font-size: 20px;">✓ Subscription Payment Confirmed</h2>
            <p style="margin: 4px 0 0; font-size: 13px; color: #cbd5e1;">Multi Therapy Clinical Network</p>
          </div>
          <div style="padding: 24px; color: #1e293b; line-height: 1.6;">
            <p>Dear <strong>${userName || "Valued Member"}</strong>,</p>
            <p>Your subscription payment has been verified via Razorpay and your plan is now <strong>Active</strong>.</p>
            <div style="background: #f0f9ff; border: 1px solid #bae6fd; padding: 14px 16px; border-radius: 8px; margin: 16px 0;">
              <strong>Invoice No:</strong> ${invoiceNo}<br>
              <strong>Plan:</strong> ${planName}<br>
              <strong>Amount Paid:</strong> ₹${Number(amountInr || 0).toLocaleString("en-IN")}<br>
              <strong>Razorpay Payment ID:</strong> ${paymentId}<br>
              <strong>Start Date:</strong> ${startDate}<br>
              <strong>Expiry Date:</strong> ${endDate}
            </div>
            <p><a href="https://www.eidbc.com/my-subscription.html" style="display: inline-block; background: #0875F9; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-weight: bold;">View My Subscription</a></p>
            <p style="font-size: 12px; color: #64748b; margin-top: 20px;">Regards,<br>Multi Therapy Billing Team</p>
          </div>
        </div>`
    });
    const req = https.request(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(postData)
        },
        timeout: 8000
      },
      (resp) => {
        resp.on("data", () => {});
        resp.on("end", () => resolve(resp.statusCode >= 200 && resp.statusCode < 300));
      }
    );
    req.on("error", () => resolve(false));
    req.on("timeout", () => { req.destroy(); resolve(false); });
    req.write(postData);
    req.end();
  });
}

async function handleSuperAdminRoutes(req, res, getDbConnection) {
  const query = req.query || {};
  const rawSub = (query.subpath || req.url || "").toString().toLowerCase();
  const subpath = rawSub.split("?")[0];
  const method = req.method;

  const conn = await getDbConnection();
  if (!conn) {
    return res.status(503).json({
      success: false,
      error: "database_unavailable",
      message: "Unable to connect to cerebral_palsy_db."
    });
  }

  try {
    // -----------------------------------------------------------------------
    // 1. DASHBOARD KPIs & SUBSCRIPTION STATS
    // -----------------------------------------------------------------------
    if (subpath.includes("dashboard/kpis") || subpath.includes("subscriptions/stats")) {
      const [[subAgg]] = await conn.query(`
        SELECT
          COUNT(*) AS total_subscriptions,
          SUM(CASE WHEN LOWER(COALESCE(status,'')) = 'active' THEN 1 ELSE 0 END) AS active_subscriptions,
          SUM(CASE WHEN LOWER(COALESCE(status,'')) = 'expired' THEN 1 ELSE 0 END) AS expired_subscriptions,
          SUM(CASE WHEN LOWER(COALESCE(status,'')) = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_subscriptions,
          SUM(CASE WHEN LOWER(COALESCE(user_type,'')) = 'hospital' THEN 1 ELSE 0 END) AS hospital_subscribers,
          SUM(CASE WHEN LOWER(COALESCE(user_type,'')) = 'doctor' THEN 1 ELSE 0 END) AS doctor_subscribers,
          SUM(CASE WHEN LOWER(COALESCE(user_type,'')) = 'patient' THEN 1 ELSE 0 END) AS patient_subscribers
        FROM subscriptions
      `);

      const [[revAgg]] = await conn.query(`
        SELECT
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(status,'')) IN ('captured','paid','success','completed') THEN amount ELSE 0 END), 0) AS total_revenue,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(status,'')) IN ('captured','paid','success','completed') AND LOWER(COALESCE(billing_cycle,'')) = 'monthly' THEN amount ELSE 0 END), 0) AS monthly_revenue,
          COALESCE(SUM(CASE WHEN LOWER(COALESCE(status,'')) IN ('captured','paid','success','completed') AND LOWER(COALESCE(billing_cycle,'')) = 'yearly' THEN amount ELSE 0 END), 0) AS yearly_revenue
        FROM payments
      `);

      let recentLogs = [];
      try {
        const [logs] = await conn.query("SELECT * FROM subscription_audit_logs ORDER BY created_at DESC LIMIT 10");
        recentLogs = logs || [];
      } catch (_) {}

      await conn.end();
      const kpis = {
        total_subscriptions: Number(subAgg?.total_subscriptions || 0),
        active_subscriptions: Number(subAgg?.active_subscriptions || 0),
        expired_subscriptions: Number(subAgg?.expired_subscriptions || 0),
        cancelled_subscriptions: Number(subAgg?.cancelled_subscriptions || 0),
        hospital_subscribers: Number(subAgg?.hospital_subscribers || 0),
        doctor_subscribers: Number(subAgg?.doctor_subscribers || 0),
        patient_subscribers: Number(subAgg?.patient_subscribers || 0),
        total_revenue: Number(revAgg?.total_revenue || 0),
        monthly_revenue: Number(revAgg?.monthly_revenue || 0),
        yearly_revenue: Number(revAgg?.yearly_revenue || 0)
      };

      return res.status(200).json({
        success: true,
        kpis,
        stats: kpis,
        recent_logs: recentLogs
      });
    }

    // -----------------------------------------------------------------------
    // 2. REVENUE ANALYTICS (Chart.js Real Data)
    // -----------------------------------------------------------------------
    if (subpath.includes("analytics/revenue")) {
      const [monthlyRev] = await conn.query(`
        SELECT
          DATE_FORMAT(created_at, '%b %Y') AS month_label,
          DATE_FORMAT(created_at, '%Y-%m') AS ym,
          COALESCE(SUM(amount), 0) AS revenue
        FROM payments
        WHERE LOWER(COALESCE(status,'')) IN ('captured','paid','success','completed')
        GROUP BY ym, month_label
        ORDER BY ym ASC
        LIMIT 12
      `);

      const [byUserType] = await conn.query(`
        SELECT
          COALESCE(NULLIF(s.user_type, ''), 'other') AS user_type,
          COALESCE(SUM(p.amount), 0) AS total_revenue
        FROM payments p
        LEFT JOIN subscriptions s ON s.subscription_id = p.subscription_id
        WHERE LOWER(COALESCE(p.status,'')) IN ('captured','paid','success','completed')
        GROUP BY user_type
        ORDER BY total_revenue DESC
      `);

      const [statusBreakdown] = await conn.query(`
        SELECT
          COALESCE(NULLIF(status, ''), 'unknown') AS status,
          COUNT(*) AS count
        FROM payments
        GROUP BY status
      `);

      const [growthRows] = await conn.query(`
        SELECT
          DATE_FORMAT(created_at, '%b %Y') AS month_label,
          DATE_FORMAT(created_at, '%Y-%m') AS ym,
          COUNT(*) AS new_subscriptions
        FROM subscriptions
        GROUP BY ym, month_label
        ORDER BY ym ASC
        LIMIT 12
      `);

      await conn.end();
      return res.status(200).json({
        success: true,
        monthly_revenue_chart: (monthlyRev || []).map((r) => ({ month_label: r.month_label, revenue: Number(r.revenue || 0) })),
        revenue_by_user_type: (byUserType || []).map((r) => ({ user_type: r.user_type, total_revenue: Number(r.total_revenue || 0) })),
        payment_status_breakdown: (statusBreakdown || []).map((r) => ({ status: r.status, count: Number(r.count || 0) })),
        subscription_growth: (growthRows || []).map((r) => ({ month_label: r.month_label, new_subscriptions: Number(r.new_subscriptions || 0) }))
      });
    }

    // -----------------------------------------------------------------------
    // 3. COUPONS CRUD (subscription_coupons)
    // -----------------------------------------------------------------------
    if (subpath.includes("coupons")) {
      if (method === "GET") {
        const search = (query.search || "").toString().trim().toLowerCase();
        const statusFilter = (query.status || "all").toString().trim().toLowerCase();
        const typeFilter = (query.discount_type || "all").toString().trim().toLowerCase();
        const [rows] = await conn.query("SELECT * FROM subscription_coupons ORDER BY coupon_id DESC");
        await conn.end();

        let coupons = (rows || []).map((c) => ({
          ...c,
          discount_value: Number(c.discount_value || 0),
          is_active: Number(c.is_active) === 1 ? 1 : 0
        }));

        if (search) {
          coupons = coupons.filter((c) =>
            (c.code || "").toLowerCase().includes(search) ||
            (c.user_type || "").toLowerCase().includes(search)
          );
        }
        if (statusFilter === "active") coupons = coupons.filter((c) => c.is_active === 1);
        if (statusFilter === "inactive") coupons = coupons.filter((c) => c.is_active === 0);
        if (typeFilter !== "all") coupons = coupons.filter((c) => (c.discount_type || "").toLowerCase() === typeFilter);

        return res.status(200).json({ success: true, coupons });
      }

      const normalizeCouponInput = (body, existing = null) => {
        const rawCode = body.code !== undefined ? body.code : existing && existing.code;
        const code = String(rawCode || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 50);
        if (!code || code.length < 2) {
          return { error: "Coupon code is required (at least 2 alphanumeric characters)." };
        }

        const rawType = String(body.discount_type !== undefined ? body.discount_type : (existing && existing.discount_type) || "percentage").trim().toLowerCase();
        let discountType = "";
        if (rawType === "percent" || rawType === "percentage") discountType = "percentage";
        else if (rawType === "flat" || rawType === "fixed" || rawType === "fixed_amount") discountType = "flat";
        else return { error: "Invalid discount type. Choose Percentage or Fixed Amount." };

        const discountValue = Number(body.discount_value !== undefined ? body.discount_value : existing && existing.discount_value);
        if (!Number.isFinite(discountValue) || discountValue <= 0) {
          return { error: "Discount value must be a positive number greater than 0." };
        }
        if (discountType === "percentage" && discountValue > 100) {
          return { error: "Percentage discount cannot exceed 100%." };
        }

        const rawAud = String(body.user_type !== undefined ? body.user_type : (existing && existing.user_type) || "all").trim().toLowerCase();
        let userType = "all";
        if (rawAud === "doctor" || rawAud === "doctors") userType = "doctor";
        else if (rawAud === "patient" || rawAud === "patients") userType = "patient";
        else if (rawAud === "hospital" || rawAud === "hospitals") userType = "hospital";
        else if (rawAud === "all") userType = "all";
        else return { error: "Invalid audience. Choose Doctors, Patients, Hospitals, or All." };

        const usageLimit = body.usage_limit != null
          ? Math.max(1, parseInt(body.usage_limit, 10) || 100)
          : (existing && existing.usage_limit) || 100;

        let validUntil = existing ? existing.valid_until : null;
        if (body.valid_until !== undefined) {
          const rawDate = String(body.valid_until || "").trim();
          if (!rawDate) {
            validUntil = null;
          } else {
            const parsedDate = new Date(rawDate);
            if (Number.isNaN(parsedDate.getTime())) {
              return { error: "Invalid expiry date format. Use YYYY-MM-DD." };
            }
            validUntil = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
              ? `${rawDate} 23:59:59`
              : parsedDate.toISOString().slice(0, 19).replace("T", " ");
          }
        }

        const isActive = body.is_active !== undefined
          ? (body.is_active === 0 || body.is_active === false || body.is_active === "0" ? 0 : 1)
          : (existing ? (existing.is_active ? 1 : 0) : 1);

        return { code, discountType, discountValue, userType, usageLimit, validUntil, isActive };
      };

      if (method === "POST") {
        const body = parseBody(req);
        const parsed = normalizeCouponInput(body);
        if (parsed.error) {
          await conn.end();
          return res.status(400).json({ success: false, message: parsed.error });
        }

        const [dup] = await conn.execute(
          "SELECT coupon_id FROM subscription_coupons WHERE UPPER(code) = ? LIMIT 1",
          [parsed.code]
        );
        if (dup && dup.length > 0) {
          await conn.end();
          return res.status(409).json({ success: false, message: `Coupon code '${parsed.code}' already exists.` });
        }

        const [ins] = await conn.execute(
          `INSERT INTO subscription_coupons (code, discount_type, discount_value, user_type, usage_limit, valid_until, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [parsed.code, parsed.discountType, parsed.discountValue, parsed.userType, parsed.usageLimit, parsed.validUntil, parsed.isActive]
        );
        await conn.end();
        return res.status(201).json({
          success: true,
          message: `Coupon ${parsed.code} created successfully.`,
          coupon_id: ins.insertId,
          coupon: {
            coupon_id: ins.insertId,
            code: parsed.code,
            discount_type: parsed.discountType,
            discount_value: parsed.discountValue,
            user_type: parsed.userType,
            valid_until: parsed.validUntil,
            is_active: parsed.isActive
          }
        });
      }

      if (method === "PUT" || method === "PATCH") {
        const body = parseBody(req);
        const couponId = parseInt(body.coupon_id || query.coupon_id || subpath.split("/").pop(), 10);
        if (!couponId) {
          await conn.end();
          return res.status(400).json({ success: false, message: "coupon_id is required." });
        }
        const [ex] = await conn.execute("SELECT * FROM subscription_coupons WHERE coupon_id = ? LIMIT 1", [couponId]);
        if (!ex || ex.length === 0) {
          await conn.end();
          return res.status(404).json({ success: false, message: "Coupon not found." });
        }
        const cur = ex[0];
        const parsed = normalizeCouponInput(body, cur);
        if (parsed.error) {
          await conn.end();
          return res.status(400).json({ success: false, message: parsed.error });
        }

        const [dup] = await conn.execute(
          "SELECT coupon_id FROM subscription_coupons WHERE UPPER(code) = ? AND coupon_id != ? LIMIT 1",
          [parsed.code, couponId]
        );
        if (dup && dup.length > 0) {
          await conn.end();
          return res.status(409).json({ success: false, message: `Coupon code '${parsed.code}' already exists.` });
        }

        await conn.execute(
          `UPDATE subscription_coupons
           SET code = ?, discount_type = ?, discount_value = ?, user_type = ?, usage_limit = ?, valid_until = ?, is_active = ?
           WHERE coupon_id = ?`,
          [parsed.code, parsed.discountType, parsed.discountValue, parsed.userType, parsed.usageLimit, parsed.validUntil, parsed.isActive, couponId]
        );
        await conn.end();
        return res.status(200).json({ success: true, message: "Coupon updated successfully." });
      }

      if (method === "DELETE") {
        const body = parseBody(req);
        const couponId = parseInt(query.coupon_id || body.coupon_id || subpath.split("/").pop(), 10);
        if (!couponId) {
          await conn.end();
          return res.status(400).json({ success: false, message: "coupon_id is required." });
        }
        await conn.execute("DELETE FROM subscription_coupons WHERE coupon_id = ?", [couponId]);
        await conn.end();
        return res.status(200).json({ success: true, message: "Coupon deleted successfully." });
      }
    }

    // -----------------------------------------------------------------------
    // 4. PLANS CRUD (subscription_plans)
    // -----------------------------------------------------------------------
    if (subpath.includes("plans")) {
      if (method === "GET") {
        const [rows] = await conn.query("SELECT * FROM subscription_plans ORDER BY sort_order ASC, plan_id ASC");
        await conn.end();
        return res.status(200).json({ success: true, plans: rows || [] });
      }
      if (method === "POST") {
        const body = parseBody(req);
        const [ins] = await conn.execute(
          `INSERT INTO subscription_plans (plan_code, user_type, name, badge, description, monthly_price, yearly_price, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            body.plan_code || `PLAN_${Date.now()}`,
            (body.user_type || "patient").toLowerCase(),
            body.name || "New Plan",
            body.badge || null,
            body.description || "",
            Number(body.monthly_price || 0),
            Number(body.yearly_price || 0),
            body.is_active === 0 ? 0 : 1
          ]
        );
        await conn.end();
        return res.status(201).json({ success: true, message: "Plan created.", plan_id: ins.insertId });
      }
      if (method === "PUT") {
        const body = parseBody(req);
        const planId = parseInt(body.plan_id || query.plan_id || subpath.split("/").pop(), 10);
        await conn.execute(
          `UPDATE subscription_plans SET name = COALESCE(?, name), monthly_price = COALESCE(?, monthly_price), yearly_price = COALESCE(?, yearly_price), is_active = COALESCE(?, is_active) WHERE plan_id = ?`,
          [body.name || null, body.monthly_price != null ? Number(body.monthly_price) : null, body.yearly_price != null ? Number(body.yearly_price) : null, body.is_active != null ? (body.is_active ? 1 : 0) : null, planId]
        );
        await conn.end();
        return res.status(200).json({ success: true, message: "Plan updated." });
      }
      if (method === "DELETE") {
        const planId = parseInt(query.plan_id || subpath.split("/").pop(), 10);
        await conn.execute("DELETE FROM subscription_plans WHERE plan_id = ?", [planId]);
        await conn.end();
        return res.status(200).json({ success: true, message: "Plan deleted." });
      }
    }

    // -----------------------------------------------------------------------
    // 5. PAYMENTS LEDGER & ADMIN CONFIRMATION (payments)
    // -----------------------------------------------------------------------
    if (subpath.includes("payments/confirm") && method === "POST") {
      const adminUser = verifyMtSessionFromReq(req);
      if (!adminUser || !["admin", "superadmin"].includes(String(adminUser.role || "").toLowerCase())) {
        await conn.end();
        return res.status(403).json({ success: false, message: "Forbidden: Administrator session required." });
      }
      const body = parseBody(req);
      const paymentId = parseInt(body.payment_id || "0", 10);
      const note = (body.note || "Verified and confirmed by Administrator").toString().trim().slice(0, 255);
      if (!paymentId) {
        await conn.end();
        return res.status(400).json({ success: false, message: "payment_id is required." });
      }
      try { await conn.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS admin_confirmed TINYINT(1) DEFAULT 0"); } catch (_) {}
      try { await conn.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS admin_confirmed_by VARCHAR(120) NULL"); } catch (_) {}
      try { await conn.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS admin_confirmed_at TIMESTAMP NULL"); } catch (_) {}
      try { await conn.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS admin_confirmation_note VARCHAR(255) NULL"); } catch (_) {}

      const [pRows] = await conn.query("SELECT * FROM payments WHERE payment_id = ? LIMIT 1", [paymentId]);
      if (!pRows || pRows.length === 0) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Payment record not found." });
      }
      await conn.execute(
        "UPDATE payments SET admin_confirmed = 1, admin_confirmed_by = ?, admin_confirmed_at = NOW(), admin_confirmation_note = ? WHERE payment_id = ?",
        [adminUser.username || adminUser.name || "Admin", note, paymentId]
      );
      await conn.end();
      return res.status(200).json({
        success: true,
        payment_id: paymentId,
        admin_confirmed: 1,
        admin_confirmed_by: adminUser.username || adminUser.name || "Admin",
        message: "Payment confirmation recorded by Administrator."
      });
    }

    // -----------------------------------------------------------------------
    // 5b. SYNC PAYMENT WITH RAZORPAY ORDERS API (No Webhook Required)
    // -----------------------------------------------------------------------
    if (subpath.includes("payments/sync") && method === "POST") {
      const adminUser = verifyMtSessionFromReq(req);
      if (!adminUser || !["admin", "superadmin"].includes(String(adminUser.role || "").toLowerCase())) {
        await conn.end();
        return res.status(403).json({ success: false, message: "Forbidden: Administrator session required." });
      }
      const body = parseBody(req);
      const paymentId = parseInt(body.payment_id || "0", 10);
      if (!paymentId) {
        await conn.end();
        return res.status(400).json({ success: false, message: "payment_id is required." });
      }
      const [pRows] = await conn.query("SELECT * FROM payments WHERE payment_id = ? LIMIT 1", [paymentId]);
      if (!pRows || pRows.length === 0) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Payment record not found." });
      }
      const payRow = pRows[0];
      if (!payRow.razorpay_order_id || String(payRow.razorpay_order_id).startsWith("order_sub_")) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Only live/test Razorpay orders can be synced with Razorpay." });
      }
      const syncResult = await syncRazorpayOrderForPaymentRow(conn, payRow, payRow.user_id);
      await conn.end();
      return res.status(200).json(syncResult);
    }

    if (subpath.includes("payments")) {
      try { await conn.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS admin_confirmed TINYINT(1) DEFAULT 0"); } catch (_) {}
      try { await conn.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS admin_confirmed_by VARCHAR(120) NULL"); } catch (_) {}
      try { await conn.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS admin_confirmed_at TIMESTAMP NULL"); } catch (_) {}
      try { await conn.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS admin_confirmation_note VARCHAR(255) NULL"); } catch (_) {}
      const [rows] = await conn.query(`
        SELECT p.*, u.username, u.email, pl.name AS plan_name,
               COALESCE(s.user_type, pt.user_role, 'doctor') AS resolved_role,
               pt.failure_reason, pt.billing_cycle AS pt_cycle
        FROM payments p
        LEFT JOIN users u ON u.user_id = p.user_id
        LEFT JOIN subscription_plans pl ON pl.plan_id = p.plan_id
        LEFT JOIN subscriptions s ON s.subscription_id = p.subscription_id
        LEFT JOIN payment_transactions pt ON pt.razorpay_order_id = p.razorpay_order_id
        ORDER BY p.payment_id DESC
        LIMIT 100
      `);
      await conn.end();
      const normalized = (rows || []).map((r) => ({
        ...r,
        user_name: r.username || r.user_name || `User #${r.user_id}`,
        user_email: r.email || r.user_email || "",
        order_id: r.razorpay_order_id || r.order_id || "",
        role: String(r.resolved_role || r.user_type || "doctor").toLowerCase(),
        billing_cycle: r.pt_cycle || r.billing_cycle || "monthly",
        status: String(r.status || "created").toLowerCase(),
        display_id: r.razorpay_payment_id || r.payment_code || `PAY-${r.payment_id}`
      }));
      return res.status(200).json({ success: true, payments: normalized });
    }

    // -----------------------------------------------------------------------
    // 6. REFUNDS (subscription_refunds)
    // -----------------------------------------------------------------------
    if (subpath.includes("refunds")) {
      const [rows] = await conn.query(`
        SELECT r.*, u.username, u.email
        FROM subscription_refunds r
        LEFT JOIN users u ON u.user_id = r.user_id
        ORDER BY r.refund_id DESC
        LIMIT 100
      `);
      await conn.end();
      return res.status(200).json({ success: true, refunds: rows || [] });
    }

    // -----------------------------------------------------------------------
    // 7. INVOICES (subscription_invoices)
    // -----------------------------------------------------------------------
    if (subpath.includes("invoices")) {
      const [rows] = await conn.query("SELECT * FROM subscription_invoices ORDER BY invoice_id DESC LIMIT 100");
      await conn.end();
      return res.status(200).json({ success: true, invoices: rows || [] });
    }

    // -----------------------------------------------------------------------
    // 8. SUBSCRIPTIONS LIST (subscriptions)
    // -----------------------------------------------------------------------
    if (subpath.includes("subscriptions")) {
      const userType = (query.user_type || "").toString().trim().toLowerCase();
      const status = (query.status || "").toString().trim().toLowerCase();
      const conds = [];
      const params = [];
      if (userType && userType !== "all") {
        conds.push("LOWER(COALESCE(s.user_type, '')) = ?");
        params.push(userType);
      }
      if (status && status !== "all") {
        conds.push("LOWER(COALESCE(s.status, '')) = ?");
        params.push(status);
      }
      const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
      const [rows] = await conn.query(
        `SELECT s.*, u.username, u.email, pl.name AS plan_name, pl.monthly_price, pl.yearly_price
         FROM subscriptions s
         LEFT JOIN users u ON u.user_id = s.user_id
         LEFT JOIN subscription_plans pl ON pl.plan_id = s.plan_id
         ${where}
         ORDER BY s.subscription_id DESC
         LIMIT 100`,
        params
      );
      await conn.end();
      return res.status(200).json({ success: true, subscriptions: rows || [] });
    }

    await conn.end();
    return res.status(404).json({ success: false, message: `Unknown super-admin route: ${subpath}` });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) {}
    console.error("[super-admin-api] Error:", err);
    return res.status(500).json({
      success: false,
      error: "server_error",
      message: err.message || "Internal server error."
    });
  }
}

async function fetchRazorpayOrderPayments(orderId) {
  const keyId = process.env.RAZORPAY_KEY_ID || "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET || "";
  if (!keyId || keyId.includes("MultiTherapy2026") || !keySecret || keySecret.includes("mock_secret")) {
    return { configured: false, items: [] };
  }
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const data = await new Promise((resolve, reject) => {
    const r = https.request(
      {
        hostname: "api.razorpay.com",
        path: `/v1/orders/${encodeURIComponent(orderId)}/payments`,
        method: "GET",
        headers: { Authorization: `Basic ${auth}` }
      },
      (resp) => {
        const chunks = [];
        resp.on("data", (c) => chunks.push(c));
        resp.on("end", () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (resp.statusCode >= 400) return reject(new Error(parsed.error?.description || "Razorpay sync failed"));
            resolve(parsed);
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    r.on("error", reject);
    r.end();
  });
  return { configured: true, items: Array.isArray(data.items) ? data.items : [] };
}

async function activateCapturedSubscription(conn, payRow, rzpPaymentId, targetUserId) {
  const [[plan]] = await conn.query("SELECT * FROM subscription_plans WHERE plan_id = ? LIMIT 1", [payRow.plan_id]);
  const userId = targetUserId || payRow.user_id;
  const durationDays = Number((plan && plan.duration_days) || 30);
  const subCode = `SUB-${String((plan && plan.user_type) || "DOC").toUpperCase().slice(0, 3)}-${userId}-${Date.now().toString().slice(-4)}`;
  const cycle = durationDays >= 360 ? "yearly" : "monthly";

  await conn.beginTransaction();
  try {
    await conn.query(
      "UPDATE subscriptions SET status = 'expired' WHERE user_id = ? AND LOWER(user_type) = ? AND status = 'active'",
      [userId, String((plan && plan.user_type) || "doctor").toLowerCase()]
    );
    const [subIns] = await conn.query(
      `INSERT INTO subscriptions (subscription_code, user_id, user_type, plan_id, billing_cycle, status, start_date, end_date, auto_renew)
       VALUES (?, ?, ?, ?, ?, 'active', CURDATE(), DATE_ADD(CURDATE(), INTERVAL ? DAY), 0)`,
      [subCode, userId, (plan && plan.user_type) || "doctor", payRow.plan_id, cycle, durationDays]
    );
    await conn.query(
      "UPDATE payments SET status = 'captured', razorpay_payment_id = ?, subscription_id = ? WHERE payment_id = ?",
      [rzpPaymentId, subIns.insertId, payRow.payment_id]
    );
    await conn.query(
      `UPDATE payment_transactions
       SET payment_status = 'captured', razorpay_payment_id = ?, subscription_id = ?,
           subscription_start_date = CURDATE(), subscription_expiry_date = DATE_ADD(CURDATE(), INTERVAL ? DAY), payment_date = NOW()
       WHERE razorpay_order_id = ?`,
      [rzpPaymentId, subIns.insertId, durationDays, payRow.razorpay_order_id]
    );
    await conn.commit();

    const [[uRow]] = await conn.query("SELECT username, email FROM users WHERE user_id = ? LIMIT 1", [userId]);
    const [[subDates]] = await conn.query("SELECT start_date, end_date FROM subscriptions WHERE subscription_id = ? LIMIT 1", [subIns.insertId]);
    const invoiceNo = `INV-SUB-${subIns.insertId}`;
    const startStr = subDates && subDates.start_date ? String(subDates.start_date).slice(0, 10) : new Date().toISOString().slice(0, 10);
    const endStr = subDates && subDates.end_date ? String(subDates.end_date).slice(0, 10) : "";

    if (uRow && uRow.email) {
      sendSubscriptionConfirmationEmail(uRow.email, uRow.username, plan ? plan.name : "Paid Plan", payRow.amount, rzpPaymentId, startStr, endStr, invoiceNo);
    }

    const planNameStr = plan ? plan.name : "Paid Plan";
    const planTypeStr = String((plan && plan.user_type) || "doctor").toLowerCase();
    const payerLabel = (uRow && (uRow.username || uRow.email)) || `User #${userId}`;
    await createAdminNotification(conn, {
      event_type: "new_payment",
      title: `New Subscription Payment (₹${Number(payRow.amount || 0).toLocaleString("en-IN")})`,
      message: `${payerLabel} paid ₹${Number(payRow.amount || 0).toLocaleString("en-IN")} for ${planNameStr} (${rzpPaymentId}).`,
      entity_type: "payment",
      entity_id: rzpPaymentId || payRow.payment_id,
      action_url: "./admin-payments.html",
      severity: "success",
      dedupe_key: `sub_pay_${rzpPaymentId || payRow.razorpay_order_id}`,
      metadata: { subscription_id: subIns.insertId, user_id: userId, amount: payRow.amount, plan_name: planNameStr }
    });
    if (planTypeStr === "hospital") {
      await createAdminNotification(conn, {
        event_type: "new_hospital",
        title: "New Hospital Registration",
        message: `${payerLabel} onboarded under ${planNameStr} (${subCode}).`,
        entity_type: "hospital",
        entity_id: subIns.insertId,
        action_url: "./admin-subscriptions.html",
        severity: "success",
        dedupe_key: `hosp_sub_${subIns.insertId}`
      });
    }

    return {
      subscription_id: subIns.insertId,
      subscription_code: subCode,
      invoice_number: invoiceNo,
      plan_name: plan ? plan.name : "Paid Plan",
      user_type: plan ? plan.user_type : "doctor",
      duration_days: durationDays,
      start_date: startStr,
      end_date: endStr
    };
  } catch (txErr) {
    await conn.rollback();
    throw txErr;
  }
}

async function syncRazorpayOrderForPaymentRow(conn, payRow, targetUserId) {
  if (!payRow || !payRow.razorpay_order_id || String(payRow.razorpay_order_id).startsWith("order_sub_")) {
    return { success: true, synced: false, status: payRow ? payRow.status : "unknown", message: "Not a live/test Razorpay order." };
  }
  const rzpResp = await fetchRazorpayOrderPayments(payRow.razorpay_order_id);
  if (!rzpResp.configured) {
    return { success: false, synced: false, message: "Razorpay credentials not configured on server." };
  }
  const capturedPay = rzpResp.items.find((it) => String(it.status || "").toLowerCase() === "captured");
  if (capturedPay) {
    if (String(payRow.status || "").toLowerCase() === "captured") {
      return { success: true, synced: false, status: "captured", message: "Already captured and active." };
    }
    const activated = await activateCapturedSubscription(conn, payRow, capturedPay.id, targetUserId || payRow.user_id);
    return {
      success: true,
      synced: true,
      status: "captured",
      transaction_id: capturedPay.id,
      ...activated,
      message: "Payment confirmed via Razorpay Orders API and subscription activated."
    };
  }
  const failedPay = rzpResp.items.find((it) => String(it.status || "").toLowerCase() === "failed");
  if (failedPay && String(payRow.status || "").toLowerCase() === "created") {
    await conn.query("UPDATE payments SET status = 'failed' WHERE payment_id = ?", [payRow.payment_id]);
    await conn.query(
      "UPDATE payment_transactions SET payment_status = 'failed', failure_reason = ? WHERE razorpay_order_id = ?",
      [failedPay.error_description || "Payment failed on Razorpay", payRow.razorpay_order_id]
    );
    return { success: true, synced: true, status: "failed", message: "Payment marked as failed from Razorpay." };
  }
  return { success: true, synced: false, status: payRow.status || "created", message: "No captured payment found yet on Razorpay." };
}

async function createRazorpayOrderForSub(amountInr, receipt) {
  const keyId = process.env.RAZORPAY_KEY_ID || "rzp_test_MultiTherapy2026";
  const keySecret = process.env.RAZORPAY_KEY_SECRET || "mock_secret_MultiTherapyKey2026";
  const isReal = keyId && !keyId.includes("MultiTherapy2026") && keySecret && !keySecret.includes("mock_secret");
  if (!isReal) {
    return {
      order_id: `order_sub_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`,
      key_id: keyId,
      is_live: false
    };
  }
  const payload = JSON.stringify({
    amount: Math.round(amountInr * 100),
    currency: "INR",
    receipt: String(receipt).slice(0, 40)
  });
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const rzpData = await new Promise((resolve, reject) => {
    const r = https.request(
      {
        hostname: "api.razorpay.com",
        path: "/v1/orders",
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload)
        }
      },
      (resp) => {
        const chunks = [];
        resp.on("data", (c) => chunks.push(c));
        resp.on("end", () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (resp.statusCode >= 400) return reject(new Error(parsed.error?.description || "Razorpay order failed"));
            resolve(parsed);
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    r.on("error", reject);
    r.write(payload);
    r.end();
  });
  return { order_id: rzpData.id, key_id: keyId, is_live: true };
}

async function handlePublicSubscriptionRoutes(req, res, getDbConnection) {
  const query = req.query || {};
  const rawSub = (query.subpath || req.url || "").toString().toLowerCase();
  const subpath = rawSub.split("?")[0];
  const method = req.method;
  const body = parseBody(req);

  const conn = await getDbConnection();
  if (!conn) {
    return res.status(503).json({ success: false, message: "Database unavailable." });
  }

  await ensurePaymentGatewaySchema(conn);
  const sessionUser = verifyMtSessionFromReq(req);

  try {
    // 0. POST /api/subscriptions/webhook (Razorpay Webhook Verification + Idempotency)
    if (subpath.includes("webhook") && method === "POST") {
      const sigHeader = (req.headers["x-razorpay-signature"] || "").toString().trim();
      const rawBody = typeof req.body === "string" ? req.body : JSON.stringify(body || {});
      const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET || "mock_secret_MultiTherapyKey2026";
      const expectedWebhookSig = crypto.createHmac("sha256", webhookSecret).update(rawBody).digest("hex");

      const sigMatches = sigHeader && sigHeader.length === expectedWebhookSig.length &&
        crypto.timingSafeEqual(Buffer.from(sigHeader), Buffer.from(expectedWebhookSig));

      if (!sigMatches) {
        await conn.end();
        return res.status(400).json({ success: false, error: "invalid_webhook_signature", message: "Invalid Razorpay webhook signature." });
      }

      const eventType = (body.event || "").toString().trim();
      const payEntity = body.payload && body.payload.payment && body.payload.payment.entity ? body.payload.payment.entity : {};
      const orderId = (payEntity.order_id || "").toString().trim();
      const paymentId = (payEntity.id || "").toString().trim();
      const eventId = (req.headers["x-razorpay-event-id"] || `${eventType}_${paymentId || orderId || Date.now()}`).toString().slice(0, 150);

      // Duplicate webhook protection
      const [dupEvent] = await conn.query("SELECT webhook_id FROM payment_webhook_events WHERE event_id = ? LIMIT 1", [eventId]);
      if (dupEvent && dupEvent.length > 0) {
        await conn.end();
        return res.status(200).json({ success: true, duplicate: true, event_id: eventId, message: "Webhook event already processed." });
      }

      await conn.query(
        "INSERT INTO payment_webhook_events (event_id, event_type, razorpay_order_id, razorpay_payment_id, payload) VALUES (?, ?, ?, ?, ?)",
        [eventId, eventType, orderId || null, paymentId || null, rawBody.slice(0, 8000)]
      );

      if (eventType === "payment.captured" && orderId) {
        const [payRows] = await conn.query("SELECT * FROM payments WHERE razorpay_order_id = ? LIMIT 1", [orderId]);
        if (payRows && payRows.length > 0 && String(payRows[0].status).toLowerCase() !== "captured") {
          const payRow = payRows[0];
          const [[plan]] = await conn.query("SELECT * FROM subscription_plans WHERE plan_id = ? LIMIT 1", [payRow.plan_id]);
          const durationDays = Number((plan && plan.duration_days) || 30);
          const userType = (plan && plan.user_type) || "doctor";
          const subCode = `SUB-${String(userType).toUpperCase().slice(0, 3)}-${payRow.user_id}-${Date.now().toString().slice(-4)}`;
          const cycle = durationDays >= 360 ? "yearly" : "monthly";

          await conn.beginTransaction();
          try {
            await conn.query(
              "UPDATE subscriptions SET status = 'expired' WHERE user_id = ? AND LOWER(user_type) = ? AND status = 'active'",
              [payRow.user_id, String(userType).toLowerCase()]
            );
            const [subIns] = await conn.query(
              `INSERT INTO subscriptions (subscription_code, user_id, user_type, plan_id, billing_cycle, status, start_date, end_date, auto_renew)
               VALUES (?, ?, ?, ?, ?, 'active', CURDATE(), DATE_ADD(CURDATE(), INTERVAL ? DAY), 0)`,
              [subCode, payRow.user_id, userType, payRow.plan_id, cycle, durationDays]
            );
            await conn.query(
              "UPDATE payments SET status = 'captured', razorpay_payment_id = ?, subscription_id = ? WHERE payment_id = ?",
              [paymentId, subIns.insertId, payRow.payment_id]
            );
            await conn.query(
              `UPDATE payment_transactions
               SET payment_status = 'captured', razorpay_payment_id = ?, subscription_id = ?,
                   subscription_start_date = CURDATE(), subscription_expiry_date = DATE_ADD(CURDATE(), INTERVAL ? DAY), payment_date = NOW()
               WHERE razorpay_order_id = ?`,
              [paymentId, subIns.insertId, durationDays, orderId]
            );
            await conn.commit();
            await createAdminNotification(conn, {
              event_type: "new_payment",
              title: `New Subscription Payment (₹${Number(payRow.amount || 0).toLocaleString("en-IN")})`,
              message: `Razorpay webhook captured payment ${paymentId || orderId} for ${(plan && plan.name) || "Subscription Plan"}.`,
              entity_type: "payment",
              entity_id: paymentId || orderId,
              action_url: "./admin-payments.html",
              severity: "success",
              dedupe_key: `sub_pay_${paymentId || orderId}`
            });
            if (String(userType).toLowerCase() === "hospital") {
              await createAdminNotification(conn, {
                event_type: "new_hospital",
                title: "New Hospital Registration",
                message: `Hospital account #${payRow.user_id} activated ${(plan && plan.name) || "Hospital Plan"} (${subCode}).`,
                entity_type: "hospital",
                entity_id: subIns.insertId,
                action_url: "./admin-subscriptions.html",
                severity: "success",
                dedupe_key: `hosp_sub_${subIns.insertId}`
              });
            }
          } catch (txErr) {
            await conn.rollback();
            throw txErr;
          }
        }
      } else if (eventType === "payment.failed" && orderId) {
        const failReason = (payEntity.error_description || "Payment failed via Razorpay webhook").toString().slice(0, 500);
        await conn.query("UPDATE payments SET status = 'failed' WHERE razorpay_order_id = ? AND status = 'created'", [orderId]);
        await conn.query(
          "UPDATE payment_transactions SET payment_status = 'failed', failure_reason = ? WHERE razorpay_order_id = ? AND payment_status = 'created'",
          [failReason, orderId]
        );
      }

      await conn.end();
      return res.status(200).json({ success: true, event_id: eventId, event_type: eventType, message: "Webhook processed." });
    }

    // 0b. POST /api/subscriptions/payment-failed (Record failed/cancelled client attempt)
    if (subpath.includes("payment-failed") && method === "POST") {
      const orderId = (body.razorpay_order_id || body.order_id || "").toString().trim();
      const statusVal = (body.status || "failed").toString().toLowerCase() === "cancelled" ? "cancelled" : "failed";
      const reason = (body.reason || "Payment was cancelled or failed.").toString().slice(0, 500);
      if (orderId) {
        await conn.query("UPDATE payments SET status = ? WHERE razorpay_order_id = ? AND status = 'created'", [statusVal, orderId]);
        await conn.query(
          "UPDATE payment_transactions SET payment_status = ?, failure_reason = ? WHERE razorpay_order_id = ? AND payment_status = 'created'",
          [statusVal, reason, orderId]
        );
      }
      await conn.end();
      return res.status(200).json({ success: true, status: statusVal, message: `Payment marked as ${statusVal}. Subscription not activated.` });
    }
    // 1. GET /api/subscriptions/plans
    if (subpath.includes("plans") && method === "GET") {
      const userType = (query.user_type || "").toString().toLowerCase().trim();
      let sql = "SELECT * FROM subscription_plans WHERE is_active = 1";
      const params = [];
      if (userType && userType !== "all") {
        sql += " AND LOWER(user_type) = ?";
        params.push(userType);
      }
      sql += " ORDER BY user_type, sort_order ASC, plan_id ASC";
      const [rows] = await conn.query(sql, params);
      await conn.end();
      return res.status(200).json({ success: true, plans: rows || [] });
    }

    // 2. GET /api/subscriptions/my-subscription
    if (subpath.includes("my-subscription") && method === "GET") {
      const userId = parseInt(query.user_id || req.headers["x-user-id"] || "0", 10);
      const userType = (query.user_type || "doctor").toString().toLowerCase().trim();
      if (!userId) {
        await conn.end();
        return res.status(200).json({ success: true, subscription: null });
      }

      // Auto-sync any recent pending real Razorpay order (no webhook required)
      try {
        const [pendRows] = await conn.query(
          `SELECT * FROM payments
           WHERE user_id = ? AND status = 'created'
             AND razorpay_order_id IS NOT NULL AND razorpay_order_id NOT LIKE 'order_sub_%'
             AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
           ORDER BY payment_id DESC LIMIT 1`,
          [userId]
        );
        if (pendRows && pendRows.length > 0) {
          await syncRazorpayOrderForPaymentRow(conn, pendRows[0], userId);
        }
      } catch (_) {}

      const [rows] = await conn.query(
        `SELECT s.*, pl.plan_code, pl.name AS plan_name, pl.monthly_price, pl.yearly_price,
                COALESCE(pl.duration_days, 30) AS duration_days, pl.features, pl.limits
         FROM subscriptions s
         LEFT JOIN subscription_plans pl ON pl.plan_id = s.plan_id
         WHERE s.user_id = ? AND (? = '' OR LOWER(s.user_type) = ?)
         ORDER BY s.subscription_id DESC LIMIT 1`,
        [userId, userType === "all" ? "" : userType, userType === "all" ? "" : userType]
      );

      let sub = rows && rows[0] ? rows[0] : null;

      // Auto-provision 7-Day Free Trial for new Doctor/Hospital accounts without a subscription
      if (!sub && (userType === "doctor" || userType === "hospital")) {
        const trialCode = userType === "hospital" ? "hosp_trial" : "doc_free";
        const [trialPlans] = await conn.query("SELECT * FROM subscription_plans WHERE plan_code = ? LIMIT 1", [trialCode]);
        const [[uRow]] = await conn.query("SELECT created_at FROM users WHERE user_id = ? LIMIT 1", [userId]);
        if (trialPlans && trialPlans.length > 0) {
          const tp = trialPlans[0];
          const trialDays = Number(tp.duration_days || (userType === "hospital" ? 7 : 30));
          const startDate = uRow && uRow.created_at ? new Date(uRow.created_at) : new Date();
          const endDate = new Date(startDate.getTime() + trialDays * 24 * 60 * 60 * 1000);
          const isExp = Date.now() > endDate.getTime();
          const subCode = `TRIAL-${userType.toUpperCase().slice(0, 3)}-${userId}-${Date.now().toString().slice(-4)}`;
          const [ins] = await conn.query(
            `INSERT INTO subscriptions (subscription_code, user_id, user_type, plan_id, billing_cycle, status, start_date, end_date, auto_renew)
             VALUES (?, ?, ?, ?, 'free', ?, ?, ?, 0)`,
            [subCode, userId, userType, tp.plan_id, isExp ? "expired" : "active", startDate.toISOString().slice(0, 10), endDate.toISOString().slice(0, 10)]
          );
          sub = {
            subscription_id: ins.insertId,
            subscription_code: subCode,
            user_id: userId,
            user_type: userType,
            plan_id: tp.plan_id,
            plan_code: tp.plan_code,
            plan_name: tp.name,
            monthly_price: tp.monthly_price,
            yearly_price: tp.yearly_price,
            duration_days: trialDays,
            billing_cycle: "free",
            status: isExp ? "expired" : "active",
            start_date: startDate.toISOString().slice(0, 10),
            end_date: endDate.toISOString().slice(0, 10),
            auto_renew: 0
          };
          if (userType === "hospital") {
            await createAdminNotification(conn, {
              event_type: "new_hospital",
              title: "New Hospital Registration",
              message: `Hospital account #${userId} registered for ${tp.name} (${subCode}).`,
              entity_type: "hospital",
              entity_id: ins.insertId,
              action_url: "./admin-subscriptions.html",
              severity: "success",
              dedupe_key: `hosp_trial_${ins.insertId}`
            });
          }
        }
      }

      if (sub && sub.end_date) {
        const endMs = new Date(sub.end_date).getTime();
        const remDays = Math.ceil((endMs - Date.now()) / (24 * 60 * 60 * 1000));
        sub.remaining_days = Math.max(0, remDays);
        sub.is_expired = remDays <= 0 || String(sub.status || "").toLowerCase() === "expired";
        if (sub.is_expired && String(sub.status || "").toLowerCase() === "active") {
          sub.status = "expired";
          await conn.query("UPDATE subscriptions SET status = 'expired' WHERE subscription_id = ?", [sub.subscription_id]);
          const expDateStr = new Date(sub.end_date).toISOString().slice(0, 10);
          await createAdminNotification(conn, {
            event_type: "subscription_expired",
            title: "Subscription Expired",
            message: `${String(sub.user_type || "Member")} subscription ${sub.subscription_code || "#" + sub.subscription_id} expired on ${expDateStr}.`,
            entity_type: "subscription",
            entity_id: sub.subscription_id,
            action_url: "./admin-subscriptions.html",
            severity: "danger",
            dedupe_key: `sub_exp_${sub.subscription_id}_${expDateStr}`
          });
        }
      }

      await conn.end();
      return res.status(200).json({ success: true, subscription: sub });
    }

    // 3. POST /api/subscriptions/apply-coupon
    if (subpath.includes("apply-coupon") && method === "POST") {
      const code = (body.coupon_code || body.code || "").toString().trim().toUpperCase();
      const amount = Number(body.amount || 0);
      if (!code) {
        await conn.end();
        return res.status(400).json({ success: false, message: "Coupon code is required." });
      }
      const [cRows] = await conn.query(
        "SELECT * FROM subscription_coupons WHERE UPPER(code) = ? AND is_active = 1 LIMIT 1",
        [code]
      );
      await conn.end();
      if (!cRows || cRows.length === 0) {
        return res.status(404).json({ success: false, message: "Invalid or expired coupon code." });
      }
      const cpn = cRows[0];
      let discount = 0;
      if (String(cpn.discount_type).toLowerCase() === "percentage") {
        discount = Math.round((amount * Number(cpn.discount_value || 0)) / 100);
      } else {
        discount = Math.min(amount, Number(cpn.discount_value || 0));
      }
      return res.status(200).json({
        success: true,
        coupon_code: cpn.code,
        discount_amount: discount,
        final_amount: Math.max(0, amount - discount),
        message: `Coupon ${cpn.code} applied (₹${discount} off).`
      });
    }

    // 4. POST /api/subscriptions/checkout
    if (subpath.includes("checkout") && method === "POST") {
      // Role isolation check when authenticated session cookie exists
      const reqUserId = sessionUser ? Number(sessionUser.user_id) : parseInt(body.user_id || "0", 10);
      const planCode = (body.plan_code || "").toString().trim();
      const planIdParam = body.plan_id ? parseInt(body.plan_id, 10) : 0;
      const billingCycle = (body.billing_cycle || "monthly").toString().trim().toLowerCase();
      const couponCode = (body.coupon_code || "").toString().trim().toUpperCase();
      if (!reqUserId || (!planCode && !planIdParam)) {
        await conn.end();
        return res.status(400).json({ success: false, message: "user_id and plan_code/plan_id are required." });
      }

      const [pRows] = planIdParam
        ? await conn.query("SELECT * FROM subscription_plans WHERE plan_id = ? LIMIT 1", [planIdParam])
        : await conn.query("SELECT * FROM subscription_plans WHERE plan_code = ? LIMIT 1", [planCode]);

      if (!pRows || pRows.length === 0) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Subscription plan not found." });
      }
      const plan = pRows[0];
      const planUserType = String(plan.user_type || "").toLowerCase();

      if (sessionUser && sessionUser.role) {
        const sRole = String(sessionUser.role).toLowerCase();
        const isDocRole = sRole === "doctor" || sRole === "practitioner";
        const isHospRole = sRole === "hospital" || sRole === "clinic";
        const isPatRole = sRole === "patient";
        if (
          (isDocRole && planUserType !== "doctor") ||
          (isHospRole && planUserType !== "hospital") ||
          (isPatRole && planUserType !== "patient")
        ) {
          await conn.end();
          return res.status(403).json({
            success: false,
            error: "role_mismatch",
            message: `Forbidden: ${sessionUser.role} accounts cannot purchase ${planUserType} plans.`
          });
        }
      }

      const userId = reqUserId;
      const basePrice = (plan.user_type === "patient" && billingCycle === "yearly")
        ? Number(plan.yearly_price || 0)
        : Number(plan.monthly_price || 0);
      const durationDays = Number(plan.duration_days || (billingCycle === "yearly" ? 365 : 30));

      let discountAmount = 0;
      if (couponCode && basePrice > 0) {
        const [cRows] = await conn.query("SELECT * FROM subscription_coupons WHERE UPPER(code) = ? AND is_active = 1 LIMIT 1", [couponCode]);
        if (cRows && cRows.length > 0) {
          const cpn = cRows[0];
          discountAmount = String(cpn.discount_type).toLowerCase() === "percentage"
            ? Math.round((basePrice * Number(cpn.discount_value || 0)) / 100)
            : Math.min(basePrice, Number(cpn.discount_value || 0));
        }
      }
      const finalAmount = Math.max(0, basePrice - discountAmount);

      // Free Trial / ₹0 Plan Activation (only if user hasn't already used a trial/paid sub for that type)
      if (finalAmount <= 0) {
        const [existingSubs] = await conn.query(
          "SELECT subscription_id, status FROM subscriptions WHERE user_id = ? AND LOWER(user_type) = ? LIMIT 1",
          [userId, String(plan.user_type).toLowerCase()]
        );
        if (existingSubs && existingSubs.length > 0 && (plan.user_type === "doctor" || plan.user_type === "hospital")) {
          await conn.end();
          return res.status(400).json({
            success: false,
            message: "Free Trial is only available once per account. Please select a paid plan (1 Month – ₹100, 6 Months – ₹300, or 12 Months – ₹999)."
          });
        }
        const subCode = `SUB-${String(plan.user_type).toUpperCase().slice(0, 3)}-${userId}-${Date.now().toString().slice(-4)}`;
        const [ins] = await conn.query(
          `INSERT INTO subscriptions (subscription_code, user_id, user_type, plan_id, billing_cycle, status, start_date, end_date, auto_renew)
           VALUES (?, ?, ?, ?, 'free', 'active', CURDATE(), DATE_ADD(CURDATE(), INTERVAL ? DAY), 0)`,
          [subCode, userId, plan.user_type, plan.plan_id, durationDays]
        );
        if (String(plan.user_type || "").toLowerCase() === "hospital") {
          await createAdminNotification(conn, {
            event_type: "new_hospital",
            title: "New Hospital Registration",
            message: `Hospital account #${userId} activated ${plan.name} (${subCode}).`,
            entity_type: "hospital",
            entity_id: ins.insertId,
            action_url: "./admin-subscriptions.html",
            severity: "success",
            dedupe_key: `hosp_sub_${ins.insertId}`
          });
        }
        await conn.end();
        return res.status(200).json({
          success: true,
          is_free: true,
          subscription_id: ins.insertId,
          plan_name: plan.name,
          duration_days: durationDays,
          message: `${plan.name} activated for ${durationDays} days.`
        });
      }

      // Paid plan: create Razorpay order & pending payment row (NEVER activate before verify-payment!)
      const rzpOrder = await createRazorpayOrderForSub(finalAmount, `sub_${userId}_${plan.plan_id}`);
      const payCode = `PAY-SUB-${userId}-${Date.now().toString().slice(-5)}-${Math.floor(10 + Math.random() * 90)}`;
      await conn.query(
        `INSERT INTO payments (payment_code, user_id, plan_id, amount, currency, status, razorpay_order_id)
         VALUES (?, ?, ?, ?, 'INR', 'created', ?)`,
        [payCode, userId, plan.plan_id, finalAmount, rzpOrder.order_id]
      );
      await conn.query(
        `INSERT INTO payment_transactions (user_id, user_role, plan_id, razorpay_order_id, amount, currency, payment_status)
         VALUES (?, ?, ?, ?, ?, 'INR', 'created')
         ON DUPLICATE KEY UPDATE amount = VALUES(amount)`,
        [userId, planUserType, plan.plan_id, rzpOrder.order_id, finalAmount]
      );
      await conn.end();

      return res.status(200).json({
        success: true,
        is_free: false,
        order_id: rzpOrder.order_id,
        razorpay_order_id: rzpOrder.order_id,
        payment_code: payCode,
        key_id: rzpOrder.key_id,
        amount: finalAmount,
        amount_paise: Math.round(finalAmount * 100),
        currency: "INR",
        plan_id: plan.plan_id,
        plan_code: plan.plan_code,
        plan_name: plan.name,
        user_type: plan.user_type,
        duration_days: durationDays
      });
    }

    // 5. POST /api/subscriptions/verify-payment
    if (subpath.includes("verify-payment") && method === "POST") {
      const userId = parseInt(body.user_id || "0", 10);
      const orderId = (body.razorpay_order_id || "").toString().trim();
      const paymentId = (body.razorpay_payment_id || "").toString().trim();
      const signature = (body.razorpay_signature || "").toString().trim();

      if (!orderId || !paymentId || !signature) {
        await conn.end();
        return res.status(400).json({ success: false, error: "missing_params", message: "razorpay_order_id, razorpay_payment_id, and razorpay_signature are required." });
      }

      const keySecret = process.env.RAZORPAY_KEY_SECRET || "mock_secret_MultiTherapyKey2026";
      const expectedSig = crypto.createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
      const validSig = signature.length === expectedSig.length &&
        crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig));

      if (!validSig) {
        await conn.query("UPDATE payments SET status = 'failed' WHERE razorpay_order_id = ? AND status = 'created'", [orderId]);
        await conn.query(
          "UPDATE payment_transactions SET payment_status = 'failed', failure_reason = 'Invalid Razorpay signature' WHERE razorpay_order_id = ? AND payment_status = 'created'",
          [orderId]
        );
        await conn.end();
        return res.status(400).json({ success: false, error: "invalid_signature", message: "Payment signature verification failed. Subscription was NOT activated." });
      }

      const [payRows] = await conn.query("SELECT * FROM payments WHERE razorpay_order_id = ? LIMIT 1", [orderId]);
      if (!payRows || payRows.length === 0) {
        await conn.end();
        return res.status(404).json({ success: false, message: "Payment order not found." });
      }
      const payRow = payRows[0];
      if (String(payRow.status).toLowerCase() === "captured") {
        await conn.end();
        return res.status(200).json({ success: true, already_verified: true, message: "Subscription payment already verified." });
      }

      const targetUserId = sessionUser ? Number(sessionUser.user_id) : (userId || payRow.user_id);
      const activated = await activateCapturedSubscription(conn, payRow, paymentId, targetUserId);
      await conn.end();

      return res.status(200).json({
        success: true,
        ...activated,
        status: "active",
        payment_status: "captured",
        transaction_id: paymentId,
        message: `Payment verified! ${activated.plan_name} is now active for ${activated.duration_days} days.`
      });
    }

    // 5b. POST /api/subscriptions/sync-payment (No-webhook server-side Razorpay order sync)
    if (subpath.includes("sync-payment") && method === "POST") {
      const orderId = (body.razorpay_order_id || body.order_id || "").toString().trim();
      const reqUid = sessionUser ? Number(sessionUser.user_id) : parseInt(body.user_id || "0", 10);
      let payRow = null;
      if (orderId) {
        const [rows] = await conn.query("SELECT * FROM payments WHERE razorpay_order_id = ? LIMIT 1", [orderId]);
        payRow = rows && rows[0] ? rows[0] : null;
      } else if (reqUid) {
        const [rows] = await conn.query(
          "SELECT * FROM payments WHERE user_id = ? AND status = 'created' AND razorpay_order_id NOT LIKE 'order_sub_%' ORDER BY payment_id DESC LIMIT 1",
          [reqUid]
        );
        payRow = rows && rows[0] ? rows[0] : null;
      }
      if (!payRow) {
        await conn.end();
        return res.status(404).json({ success: false, message: "No pending Razorpay order found to sync." });
      }
      const result = await syncRazorpayOrderForPaymentRow(conn, payRow, reqUid || payRow.user_id);
      await conn.end();
      return res.status(200).json(result);
    }

    // 6. POST /api/subscriptions/cancel
    if (subpath.includes("cancel") && method === "POST") {
      const subId = parseInt(body.subscription_id || "0", 10);
      const userId = parseInt(body.user_id || "0", 10);
      if (!subId) {
        await conn.end();
        return res.status(400).json({ success: false, message: "subscription_id is required." });
      }
      await conn.query(
        "UPDATE subscriptions SET status = 'cancelled', auto_renew = 0, cancelled_at = NOW() WHERE subscription_id = ? AND (? = 0 OR user_id = ?)",
        [subId, userId, userId]
      );
      await conn.end();
      return res.status(200).json({ success: true, message: "Subscription cancelled. Auto-renewal is off." });
    }

    // 7. GET /api/subscriptions/payment-history
    if (subpath.includes("payment-history") && method === "GET") {
      const userId = parseInt(query.user_id || "0", 10);
      if (!userId) {
        await conn.end();
        return res.status(200).json({ success: true, payments: [] });
      }
      const [rows] = await conn.query(
        `SELECT py.*, pl.name AS plan_name, pl.user_type
         FROM payments py
         LEFT JOIN subscription_plans pl ON pl.plan_id = py.plan_id
         WHERE py.user_id = ?
         ORDER BY py.payment_id DESC LIMIT 50`,
        [userId]
      );
      await conn.end();
      return res.status(200).json({ success: true, payments: rows || [] });
    }

    await conn.end();
    return res.status(404).json({ success: false, message: `Unknown subscription route: ${subpath}` });
  } catch (err) {
    if (conn) try { await conn.end(); } catch (_) {}
    return res.status(500).json({ success: false, message: err.message });
  }
}

module.exports = { handleSuperAdminRoutes, handlePublicSubscriptionRoutes };
