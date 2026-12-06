// Non-destructive idempotent database migration for Multi Therapy Complete Admin Management System
// Preserves all existing users, doctors, therapists, patients, appointments, payments, and progress reports.
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");

const PAGE_CATEGORIES = [
  { key: "A. Public Pages", files: ["index.html", "about.html", "services.html", "contact.html", "doctors.html", "therapists.html", "directory.html", "exercises.html", "logo-showcase.html"] },
  { key: "B. Authentication Pages", files: ["login.html", "patient-login.html", "doctor-login.html", "admin-login.html", "signup.html", "Patient-SignUP.html", "doctor-signup.html", "forgot.html", "patient-forgot.html", "doctor-forgot.html", "verify-email.html", "verify-signup-otp.html"] },
  { key: "C. Patient Portal", files: ["patient-home.html", "patient-appointments.html", "patient-profile.html", "caregivers.html", "progress-reports.html", "profile.html"] },
  { key: "D. Doctor Portal", files: ["doctor-home.html", "doctor-appointments.html", "doctor-profile.html"] },
  { key: "E. Therapist Portal", files: ["therapist-dashboard.html", "therapy-sessions.html"] },
  { key: "F. Hospital/Clinic Portal", files: ["hospital-pricing.html", "hospital-subscriptions.html"] },
  { key: "G. Admin Portal", files: ["admin-dashboard.html", "admin-users.html", "patients.html", "appointments.html", "admin-notifications.html", "admin-payments.html", "admin-payment-management.html", "admin-refund-management.html", "admin-invoice-management.html", "admin-coupons.html", "admin-coupon-management.html", "admin-subscriptions.html", "admin-subscription-dashboard.html", "admin-subscription-list.html", "admin-plans.html", "admin-plan-management.html", "admin-revenue-analytics.html", "admin-pages.html", "admin-content.html", "admin-verification.html", "admin-reports.html", "admin-audit-logs.html", "admin-settings.html", "admin-profile.html"] },
  { key: "H. Subscription Pages", files: ["subscription-pricing.html", "subscription-checkout.html", "subscription-history.html", "subscription-invoice.html", "subscription-success.html", "subscription-failed.html", "my-subscription.html", "patient-pricing.html", "patient-subscriptions.html", "doctor-pricing.html", "doctor-subscriptions.html", "appointment-checkout.html"] },
  { key: "I. Legal and Policy Pages", files: ["privacy.html", "terms.html", "accessibility.html"] }
];

function classifyPage(filename) {
  for (const cat of PAGE_CATEGORIES) {
    if (cat.files.includes(filename)) return cat.key;
  }
  if (filename.startsWith("admin-")) return "G. Admin Portal";
  if (filename.includes("subscription") || filename.includes("pricing") || filename.includes("checkout")) return "H. Subscription Pages";
  if (filename.includes("login") || filename.includes("signup") || filename.includes("SignUP") || filename.includes("forgot") || filename.includes("verify")) return "B. Authentication Pages";
  if (filename.includes("doctor-")) return "D. Doctor Portal";
  if (filename.includes("therap")) return "E. Therapist Portal";
  if (filename.includes("patient-")) return "C. Patient Portal";
  if (filename.includes("hospital-")) return "F. Hospital/Clinic Portal";
  return "A. Public Pages";
}

function formatTitle(filename) {
  return filename.replace(/\.html$/i, "").replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

async function runMigration(conn) {
  const alterStmts = [
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status VARCHAR(32) DEFAULT 'active'",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified TINYINT(1) DEFAULT 1",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at DATETIME NULL",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS designation VARCHAR(120) NULL",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT NULL",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INT NOT NULL DEFAULT 1",
    "ALTER TABLE therapists ADD COLUMN IF NOT EXISTS verification_status VARCHAR(40) DEFAULT 'pending'",
    "ALTER TABLE therapists ADD COLUMN IF NOT EXISTS qualification VARCHAR(255) NULL",
    "ALTER TABLE therapists ADD COLUMN IF NOT EXISTS account_status VARCHAR(32) DEFAULT 'active'"
  ];
  for (const sql of alterStmts) {
    try { await conn.query(sql); } catch (_) {}
  }

  await conn.query(`
    CREATE TABLE IF NOT EXISTS cms_pages (
      page_id INT AUTO_INCREMENT PRIMARY KEY,
      slug VARCHAR(120) NOT NULL UNIQUE,
      title VARCHAR(180) NOT NULL,
      category VARCHAR(80) NOT NULL DEFAULT 'A. Public Pages',
      route_url VARCHAR(200) NOT NULL,
      seo_title VARCHAR(255) NULL,
      seo_description VARCHAR(500) NULL,
      visibility ENUM('public','auth','hidden') NOT NULL DEFAULT 'public',
      status ENUM('draft','published') NOT NULL DEFAULT 'published',
      draft_content JSON NULL,
      published_content JSON NULL,
      updated_by VARCHAR(100) NULL,
      published_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_cms_category (category),
      INDEX idx_cms_status (status)
    )
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS cms_page_revisions (
      revision_id BIGINT AUTO_INCREMENT PRIMARY KEY,
      page_id INT NOT NULL,
      version_num INT NOT NULL DEFAULT 1,
      content_json JSON NULL,
      seo_title VARCHAR(255) NULL,
      seo_description VARCHAR(500) NULL,
      status ENUM('draft','published') NOT NULL DEFAULT 'draft',
      created_by VARCHAR(100) NULL,
      note VARCHAR(255) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_rev_page (page_id, version_num),
      CONSTRAINT fk_cms_rev_page FOREIGN KEY (page_id) REFERENCES cms_pages(page_id) ON DELETE CASCADE
    )
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS cms_site_settings (
      setting_key VARCHAR(100) PRIMARY KEY,
      setting_group VARCHAR(64) NOT NULL DEFAULT 'general',
      setting_value TEXT NULL,
      is_published TINYINT(1) NOT NULL DEFAULT 1,
      updated_by VARCHAR(100) NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_setting_group (setting_group)
    )
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      log_id BIGINT AUTO_INCREMENT PRIMARY KEY,
      admin_user_id INT NULL,
      admin_username VARCHAR(100) NOT NULL,
      admin_role VARCHAR(32) NOT NULL DEFAULT 'admin',
      action VARCHAR(100) NOT NULL,
      entity_type VARCHAR(64) NULL,
      entity_id VARCHAR(64) NULL,
      details JSON NULL,
      ip_address VARCHAR(64) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_audit_created (created_at),
      INDEX idx_audit_entity (entity_type, entity_id),
      INDEX idx_audit_admin (admin_username)
    )
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS admin_setup_tokens (
      token_id BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      token_hash VARCHAR(128) NOT NULL UNIQUE,
      expires_at BIGINT NOT NULL,
      used_at DATETIME NULL,
      created_by VARCHAR(100) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_setup_user (user_id),
      CONSTRAINT fk_setup_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    )
  `);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS notification_templates (
      template_id INT AUTO_INCREMENT PRIMARY KEY,
      template_key VARCHAR(80) NOT NULL UNIQUE,
      title VARCHAR(180) NOT NULL,
      body TEXT NOT NULL,
      target_role VARCHAR(40) NOT NULL DEFAULT 'all',
      channel VARCHAR(32) NOT NULL DEFAULT 'in_app',
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      updated_by VARCHAR(100) NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  // Seed existing HTML pages + structured virtual legal pages
  const rootDir = path.resolve(__dirname, "..");
  const diskFiles = fs.readdirSync(rootDir).filter((f) => f.endsWith(".html"));
  const allPages = Array.from(new Set([...diskFiles, "privacy.html", "terms.html", "accessibility.html"]));

  for (const fname of allPages) {
    const slug = fname.replace(/\.html$/i, "");
    const title = formatTitle(fname);
    const category = classifyPage(fname);
    const routeUrl = fname === "index.html" ? "/" : `/${slug}`;
    const visibility = category.startsWith("G.") || category.startsWith("C.") || category.startsWith("D.") || category.startsWith("E.") ? "auth" : "public";
    const defaultContent = JSON.stringify({
      heading: title,
      subheading: "Multi Therapy — Every Individual Deserves Better Care.",
      cta_text: "Get Started",
      cta_url: "/appointments",
      banner_image: "./images/cp-hero-bg.jpg",
      body_html: ""
    });
    await conn.query(
      `INSERT IGNORE INTO cms_pages (slug, title, category, route_url, seo_title, seo_description, visibility, status, draft_content, published_content, updated_by, published_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, 'system_migration', NOW())`,
      [slug, title, category, routeUrl, `${title} | Multi Therapy`, `Multi Therapy clinical care portal — ${title}.`, visibility, defaultContent, defaultContent]
    );
  }

  const defaultSettings = [
    ["homepage_banner_title", "homepage", "Every Individual Deserves Better Care."],
    ["homepage_banner_subtitle", "homepage", "Specialized cerebral palsy therapy, verified pediatric doctors, and coordinated rehabilitation plans."],
    ["homepage_banner_image", "homepage", "./images/cp-hero-bg.jpg"],
    ["about_us_text", "about", "Multi Therapy connects patients, caregivers, certified therapists, and verified doctors on one clinical platform."],
    ["contact_phone", "contact", "+91 9468650893"],
    ["contact_email", "contact", "info@multitherapy.org"],
    ["footer_text", "footer", "© 2026 Multi Therapy. Every Individual Deserves Better Care."],
    ["social_whatsapp", "social", "https://wa.me/919468650893"],
    ["social_instagram", "social", ""],
    ["site_announcement", "announcement", ""],
    ["faq_content", "legal", "Q: How do I book a consultation? A: Sign in as a Patient, choose a verified doctor, and complete checkout."],
    ["terms_content", "legal", "Multi Therapy clinical platform terms and conditions apply to all consultations and subscriptions."],
    ["privacy_content", "legal", "Patient medical data and contact details are protected under strict role-based access control."],
    ["accessibility_content", "legal", "Multi Therapy targets WCAG 2.2 AA compliance across all public and clinical portals."]
  ];
  for (const [k, g, v] of defaultSettings) {
    await conn.query(
      `INSERT IGNORE INTO cms_site_settings (setting_key, setting_group, setting_value, is_published, updated_by) VALUES (?, ?, ?, 1, 'system_migration')`,
      [k, g, v]
    );
  }

  const defaultTemplates = [
    ["maintenance_notice", "Scheduled Maintenance", "Multi Therapy services will undergo brief maintenance. Existing appointments remain confirmed.", "all"],
    ["doctor_doc_approved", "Credentials Verified", "Your medical registration and identity documents have been verified by Multi Therapy Admin.", "doctor"],
    ["subscription_renewal", "Subscription Renewal Reminder", "Your Multi Therapy membership plan is nearing expiration. Renew to keep uninterrupted access.", "doctor"]
  ];
  for (const [k, t, b, r] of defaultTemplates) {
    await conn.query(
      `INSERT IGNORE INTO notification_templates (template_key, title, body, target_role, updated_by) VALUES (?, ?, ?, ?, 'system_migration')`,
      [k, t, b, r]
    );
  }
}

if (require.main === module) {
  (async () => {
    const conn = await mysql.createConnection({
      host: process.env.DB_HOST || "gateway01.ap-northeast-1.prod.aws.tidbcloud.com",
      user: process.env.DB_USER || "4EUekCnG6wabVPE.root",
      password: process.env.DB_PASSWORD || "HA8jMiinRaOyEdgP",
      database: process.env.DB_NAME || "cerebral_palsy_db",
      port: parseInt(process.env.DB_PORT || "4000", 10),
      ssl: { rejectUnauthorized: false },
      connectTimeout: 10000
    });
    await runMigration(conn);
    const [[{ pCnt }]] = await conn.query("SELECT COUNT(*) AS pCnt FROM cms_pages");
    const [[{ sCnt }]] = await conn.query("SELECT COUNT(*) AS sCnt FROM cms_site_settings");
    const [[{ tCnt }]] = await conn.query("SELECT COUNT(*) AS tCnt FROM notification_templates");
    console.log("MIGRATION_OK:", JSON.stringify({ cms_pages: pCnt, cms_site_settings: sCnt, notification_templates: tCnt }));
    await conn.end();
  })().catch((e) => {
    console.error("MIGRATION_ERR:", e.message);
    process.exit(1);
  });
}

module.exports = { runMigration };
