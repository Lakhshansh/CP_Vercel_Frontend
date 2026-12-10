(function () {
  "use strict";
  let loadedSettings = [];

  function setStatusAlert(msg, type = "info") {
    const el = document.getElementById("contentStatusAlert");
    if (!el) return;
    if (!msg) {
      el.className = "alert d-none mb-3";
      el.textContent = "";
      return;
    }
    el.className = `alert alert-${type} mb-3`;
    el.textContent = msg;
  }

  function formatLabel(key) {
    return String(key || "")
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  async function loadContent() {
    const box = document.getElementById("cmsSettingsContainer");
    try {
      const [cmsData, bData] = await Promise.all([
        MTAdmin.api("/api/admin/content"),
        MTAdmin.api("/api/admin/broadcast")
      ]);
      loadedSettings = Array.isArray(cmsData.settings) ? cmsData.settings : [];

      if (!loadedSettings.length) {
        box.innerHTML = `<div class="alert alert-warning mb-0">No editable website settings found in the database.</div>`;
      } else {
        box.innerHTML = loadedSettings.map((s) => `
          <div class="mb-3">
            <label for="cms_${MTAdmin.esc(s.setting_key)}" class="form-label small fw-semibold d-flex justify-content-between">
              <span>${MTAdmin.esc(formatLabel(s.setting_key))} <code class="text-muted ms-1">${MTAdmin.esc(s.setting_key)}</code></span>
              <span class="badge bg-light text-secondary border">${MTAdmin.esc(s.setting_group)}</span>
            </label>
            <textarea id="cms_${MTAdmin.esc(s.setting_key)}" data-cms-key="${MTAdmin.esc(s.setting_key)}" data-cms-group="${MTAdmin.esc(s.setting_group)}" class="form-control" rows="${String(s.setting_value || "").length > 90 ? 3 : 2}">${MTAdmin.esc(s.setting_value || "")}</textarea>
          </div>
        `).join("");
      }

      const emailNotice = document.getElementById("emailCfgNotice");
      if (emailNotice) {
        emailNotice.textContent = bData.email_configured
          ? "Resend email delivery is configured."
          : "External email/SMS delivery is disabled (not configured). Notifications deliver in-app only.";
      }
      renderPreviewBox();
    } catch (err) {
      const msg = (err && err.message) || "Failed to load website content.";
      const isAuthErr = /auth|unauthorized|401|403|log in/i.test(msg);
      if (box) {
        box.innerHTML = `
          <div class="alert alert-danger mb-0">
            <div class="fw-bold mb-1">Unable to load website content</div>
            <div class="small mb-2">${MTAdmin.esc(msg)}</div>
            ${isAuthErr ? `<a href="./admin-login.html?redirect=admin-content.html" class="btn btn-sm btn-danger">Sign in as Admin</a>` : `<button type="button" id="btnRetryCmsLoad" class="btn btn-sm btn-outline-danger">Retry</button>`}
          </div>
        `;
        const retryBtn = document.getElementById("btnRetryCmsLoad");
        if (retryBtn) retryBtn.addEventListener("click", () => loadContent());
      }
      setStatusAlert(msg, "danger");
      MTAdmin.toast(msg, "danger");
    }
  }

  function collectSettings() {
    return Array.from(document.querySelectorAll("[data-cms-key]")).map((el) => ({
      setting_key: el.getAttribute("data-cms-key"),
      setting_group: el.getAttribute("data-cms-group"),
      setting_value: el.value,
      is_published: 1
    }));
  }

  function buildPreviewHtml() {
    const entries = collectSettings();
    if (!entries.length) {
      return `<div class="alert alert-warning mb-0 small">No editable content fields are currently loaded to preview.</div>`;
    }
    const map = {};
    entries.forEach((s) => { map[s.setting_key] = s.setting_value; });

    const safeImg = (u) => {
      const s = String(u || "").trim();
      return /^(https?:\/\/|\.?\/)/i.test(s) ? s : "";
    };
    const bannerImg = safeImg(map.homepage_banner_image);

    return `
      ${map.site_announcement ? `<div class="alert alert-info py-2 small mb-3"><strong>Live Announcement Banner:</strong> ${MTAdmin.esc(map.site_announcement)}</div>` : ""}
      <div class="p-3 rounded text-white mb-3" style="background:linear-gradient(135deg,#0B2B50,#1266D5);">
        <div class="small text-uppercase opacity-75 mb-1">Homepage Hero Banner</div>
        <h5 class="fw-bold mb-1">${MTAdmin.esc(map.homepage_banner_title || "(No title)")}</h5>
        <p class="small mb-0 opacity-75">${MTAdmin.esc(map.homepage_banner_subtitle || "")}</p>
        ${bannerImg ? `<div class="mt-2 small opacity-75">Banner Image: <code>${MTAdmin.esc(bannerImg)}</code></div>` : ""}
      </div>
      <div class="row g-3 small mb-3">
        <div class="col-md-6">
          <div class="p-3 rounded border bg-light h-100">
            <div class="fw-bold text-primary mb-1">About Us</div>
            <div>${MTAdmin.esc(map.about_us_text || "—")}</div>
          </div>
        </div>
        <div class="col-md-6">
          <div class="p-3 rounded border bg-light h-100">
            <div class="fw-bold text-primary mb-1">Contact &amp; Social</div>
            <div><strong>Phone:</strong> ${MTAdmin.esc(map.contact_phone || "—")}</div>
            <div><strong>Email:</strong> ${MTAdmin.esc(map.contact_email || "—")}</div>
            <div><strong>WhatsApp:</strong> ${MTAdmin.esc(map.social_whatsapp || "—")}</div>
            <div><strong>Instagram:</strong> ${MTAdmin.esc(map.social_instagram || "—")}</div>
          </div>
        </div>
      </div>
      <div class="p-3 rounded border bg-light small mb-3">
        <div class="fw-bold text-primary mb-1">FAQ &amp; Legal Pages</div>
        <div class="mb-1"><strong>FAQ:</strong> ${MTAdmin.esc(map.faq_content || "—")}</div>
        <div class="mb-1"><strong>Terms:</strong> ${MTAdmin.esc(map.terms_content || "—")}</div>
        <div class="mb-1"><strong>Privacy:</strong> ${MTAdmin.esc(map.privacy_content || "—")}</div>
        <div><strong>Accessibility:</strong> ${MTAdmin.esc(map.accessibility_content || "—")}</div>
      </div>
      <div class="small text-muted border-top pt-2"><strong>Footer:</strong> ${MTAdmin.esc(map.footer_text || "—")}</div>
    `;
  }

  function renderPreviewBox() {
    const box = document.getElementById("contentPreviewBox");
    if (box) box.innerHTML = buildPreviewHtml();
  }

  function openPreviewModal() {
    const html = buildPreviewHtml();
    const box = document.getElementById("contentPreviewBox");
    if (box) box.innerHTML = html;

    const modalBody = document.getElementById("cmsPreviewModalBody");
    const modalEl = document.getElementById("cmsPreviewModal");
    if (modalBody && modalEl && window.bootstrap && window.bootstrap.Modal) {
      modalBody.innerHTML = html;
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    } else if (box && typeof box.scrollIntoView === "function") {
      box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    MTAdmin.toast("Preview updated (changes are not saved or published yet).", "info");
  }

  async function publishAllContent() {
    const settings = collectSettings();
    if (!settings.length) {
      const msg = "No content fields are loaded. Please refresh or sign in again before publishing.";
      setStatusAlert(msg, "warning");
      MTAdmin.toast(msg, "danger");
      return;
    }

    const confirmed = window.confirm("Publish all edited website content to the live Multi Therapy website?");
    if (!confirmed) return;

    const btn = document.getElementById("btnSaveAllContent");
    const origText = btn ? btn.textContent : "Publish All Content";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Publishing...";
    }
    setStatusAlert("", "info");

    try {
      const res = await MTAdmin.api("/api/admin/content", {
        method: "PUT",
        body: JSON.stringify({ settings })
      });
      renderPreviewBox();
      await loadContent();
      const okMsg = res.message || "All website content published successfully and is now live.";
      setStatusAlert(okMsg, "success");
      MTAdmin.toast(okMsg, "success");
    } catch (err) {
      const errMsg = (err && err.message) || "Failed to publish website content.";
      setStatusAlert(errMsg, "danger");
      MTAdmin.toast(errMsg, "danger");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origText;
      }
    }
  }

  async function sendBroadcast() {
    const btn = document.getElementById("btnSendBroadcast");
    const origText = btn ? btn.textContent : "Publish Announcement & Notify";
    const title = (document.getElementById("broadcastTitle")?.value || "").trim();
    const message = (document.getElementById("broadcastMsg")?.value || "").trim();
    if (!title || !message) {
      MTAdmin.toast("Please enter both an announcement title and message.", "danger");
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Publishing...";
    }
    try {
      const res = await MTAdmin.api("/api/admin/broadcast", {
        method: "POST",
        body: JSON.stringify({
          title,
          target_role: document.getElementById("broadcastRole").value,
          message,
          save_as_announcement: document.getElementById("broadcastBannerCheck").checked
        })
      });
      MTAdmin.toast(res.message || "Announcement sent.", "success");
      await loadContent();
    } catch (err) {
      MTAdmin.toast((err && err.message) || "Failed to send announcement.", "danger");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origText;
      }
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const previewBtn = document.getElementById("btnPreviewContent");
    const saveBtn = document.getElementById("btnSaveAllContent");
    const broadcastBtn = document.getElementById("btnSendBroadcast");
    if (previewBtn) previewBtn.addEventListener("click", openPreviewModal);
    if (saveBtn) saveBtn.addEventListener("click", publishAllContent);
    if (broadcastBtn) broadcastBtn.addEventListener("click", sendBroadcast);
    loadContent();
  });
})();
