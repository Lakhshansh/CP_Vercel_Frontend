// ============================================================================
// Multi Therapy - Super Admin Subscription, Payments, Coupons & Analytics API
// Queries real TiDB Cloud MySQL tables (cerebral_palsy_db) — zero dummy data.
// Dispatched via api/admin-stats.js to stay within Vercel Hobby 12-fn limit.
// ============================================================================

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

module.exports = { handleSuperAdminRoutes };
