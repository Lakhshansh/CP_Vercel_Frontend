// ============================================================================
// Multi Therapy - Super Admin Subscription, Payments, Coupons & Analytics API
// Queries real TiDB Cloud MySQL tables (cerebral_palsy_db) — zero dummy data.
// Dispatched via api/admin-stats.js to stay within Vercel Hobby 12-fn limit.
// ============================================================================

const crypto = require("crypto");
const https = require("https");

function parseBody(req) {
  let b = req.body;
  if (typeof b === "string") {
    try { b = JSON.parse(b); } catch (_) { b = {}; }
  }
  return b && typeof b === "object" ? b : {};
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

      if (method === "POST") {
        const body = parseBody(req);
        const code = (body.code || "").toString().trim().toUpperCase();
        const discountType = (body.discount_type || "percent").toString().toLowerCase();
        const discountValue = Number(body.discount_value || 0);
        const userType = (body.user_type || "all").toString().toLowerCase();
        const usageLimit = body.usage_limit ? parseInt(body.usage_limit, 10) : 100;
        const validUntil = body.valid_until || null;
        const isActive = body.is_active === 0 || body.is_active === false ? 0 : 1;

        if (!code) {
          await conn.end();
          return res.status(400).json({ success: false, message: "Coupon code is required." });
        }

        const [ins] = await conn.execute(
          `INSERT INTO subscription_coupons (code, discount_type, discount_value, user_type, usage_limit, valid_until, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [code, discountType, discountValue, userType, usageLimit, validUntil, isActive]
        );
        await conn.end();
        return res.status(201).json({ success: true, message: `Coupon ${code} created.`, coupon_id: ins.insertId });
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
        await conn.execute(
          `UPDATE subscription_coupons
           SET code = ?, discount_type = ?, discount_value = ?, user_type = ?, usage_limit = ?, valid_until = ?, is_active = ?
           WHERE coupon_id = ?`,
          [
            (body.code || cur.code).toString().trim().toUpperCase(),
            body.discount_type || cur.discount_type,
            body.discount_value != null ? Number(body.discount_value) : cur.discount_value,
            body.user_type || cur.user_type,
            body.usage_limit != null ? parseInt(body.usage_limit, 10) : cur.usage_limit,
            body.valid_until !== undefined ? (body.valid_until || null) : cur.valid_until,
            body.is_active !== undefined ? (body.is_active ? 1 : 0) : cur.is_active,
            couponId
          ]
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
    // 5. PAYMENTS LEDGER (payments)
    // -----------------------------------------------------------------------
    if (subpath.includes("payments")) {
      const [rows] = await conn.query(`
        SELECT p.*, u.username, u.email, pl.name AS plan_name, s.user_type
        FROM payments p
        LEFT JOIN users u ON u.user_id = p.user_id
        LEFT JOIN subscription_plans pl ON pl.plan_id = p.plan_id
        LEFT JOIN subscriptions s ON s.subscription_id = p.subscription_id
        ORDER BY p.payment_id DESC
        LIMIT 100
      `);
      await conn.end();
      return res.status(200).json({ success: true, payments: rows || [] });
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

  try {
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
          const startDate = uRow && uRow.created_at ? new Date(uRow.created_at) : new Date();
          const endDate = new Date(startDate.getTime() + 7 * 24 * 60 * 60 * 1000);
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
            duration_days: 7,
            billing_cycle: "free",
            status: isExp ? "expired" : "active",
            start_date: startDate.toISOString().slice(0, 10),
            end_date: endDate.toISOString().slice(0, 10),
            auto_renew: 0
          };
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
      const userId = parseInt(body.user_id || "0", 10);
      const planCode = (body.plan_code || "").toString().trim();
      const planIdParam = body.plan_id ? parseInt(body.plan_id, 10) : null;
      const billingCycle = (body.billing_cycle || "monthly").toString().toLowerCase();
      const couponCode = (body.coupon_code || "").toString().trim().toUpperCase();

      if (!userId || (!planCode && !planIdParam)) {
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
      await conn.end();

      return res.status(200).json({
        success: true,
        is_free: false,
        order_id: rzpOrder.order_id,
        razorpay_order_id: rzpOrder.order_id,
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

      const [[plan]] = await conn.query("SELECT * FROM subscription_plans WHERE plan_id = ? LIMIT 1", [payRow.plan_id]);
      const targetUserId = userId || payRow.user_id;
      const durationDays = Number((plan && plan.duration_days) || 30);
      const subCode = `SUB-${String((plan && plan.user_type) || "DOC").toUpperCase().slice(0, 3)}-${targetUserId}-${Date.now().toString().slice(-4)}`;
      const cycle = durationDays >= 360 ? "yearly" : "monthly";

      await conn.beginTransaction();
      try {
        // Expire any previous active subscription for this user_type before activating new one
        await conn.query(
          "UPDATE subscriptions SET status = 'expired' WHERE user_id = ? AND LOWER(user_type) = ? AND status = 'active'",
          [targetUserId, String((plan && plan.user_type) || "doctor").toLowerCase()]
        );

        const [subIns] = await conn.query(
          `INSERT INTO subscriptions (subscription_code, user_id, user_type, plan_id, billing_cycle, status, start_date, end_date, auto_renew)
           VALUES (?, ?, ?, ?, ?, 'active', CURDATE(), DATE_ADD(CURDATE(), INTERVAL ? DAY), 0)`,
          [subCode, targetUserId, (plan && plan.user_type) || "doctor", payRow.plan_id, cycle, durationDays]
        );

        await conn.query(
          "UPDATE payments SET status = 'captured', razorpay_payment_id = ?, subscription_id = ? WHERE payment_id = ?",
          [paymentId, subIns.insertId, payRow.payment_id]
        );

        await conn.commit();
        await conn.end();
        return res.status(200).json({
          success: true,
          subscription_id: subIns.insertId,
          subscription_code: subCode,
          plan_name: plan ? plan.name : "Paid Plan",
          user_type: plan ? plan.user_type : "doctor",
          duration_days: durationDays,
          status: "active",
          payment_status: "captured",
          transaction_id: paymentId,
          message: `Payment verified! ${plan ? plan.name : "Subscription"} is now active for ${durationDays} days.`
        });
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      }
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
