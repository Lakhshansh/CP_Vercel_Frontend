(function () {
  "use strict";
  let loadedSettings = [];

  async function loadContent() {
    const [cmsData, bData] = await Promise.all([
      MTAdmin.api("/api/admin/content"),
      MTAdmin.api("/api/admin/broadcast")
    ]);
    loadedSettings = cmsData.settings || [];
    const box = document.getElementById("cmsSettingsContainer");
    box.innerHTML = loadedSettings.map((s) => `
      <div class="mb-3">
        <label for="cms_${MTAdmin.esc(s.setting_key)}" class="form-label small fw-semibold d-flex justify-content-between">
          <span>${MTAdmin.esc(s.setting_key)}</span>
          <span class="badge bg-light text-secondary border">${MTAdmin.esc(s.setting_group)}</span>
        </label>
        <textarea id="cms_${MTAdmin.esc(s.setting_key)}" data-cms-key="${MTAdmin.esc(s.setting_key)}" data-cms-group="${MTAdmin.esc(s.setting_group)}" class="form-control" rows="${String(s.setting_value || "").length > 90 ? 3 : 2}">${MTAdmin.esc(s.setting_value || "")}</textarea>
      </div>
    `).join("");

    document.getElementById("emailCfgNotice").textContent = bData.email_configured
      ? "Resend email delivery is configured."
      : "External email/SMS delivery is disabled (not configured). Notifications deliver in-app only.";
  }

  function collectSettings() {
    return Array.from(document.querySelectorAll("[data-cms-key]")).map((el) => ({
      setting_key: el.getAttribute("data-cms-key"),
      setting_group: el.getAttribute("data-cms-group"),
      setting_value: el.value,
      is_published: 1
    }));
  }

  function renderPreview() {
    const map = {};
    collectSettings().forEach((s) => { map[s.setting_key] = s.setting_value; });
    document.getElementById("contentPreviewBox").innerHTML = `
      ${map.site_announcement ? `<div class="alert alert-info py-2 small"><strong>Announcement:</strong> ${MTAdmin.esc(map.site_announcement)}</div>` : ""}
      <div class="p-3 rounded text-white mb-3" style="background:linear-gradient(135deg,#0B2B50,#1266D5);">
        <h5 class="fw-bold mb-1">${MTAdmin.esc(map.homepage_banner_title || "")}</h5>
        <p class="small mb-0 opacity-75">${MTAdmin.esc(map.homepage_banner_subtitle || "")}</p>
      </div>
      <div class="small mb-2"><strong>About:</strong> ${MTAdmin.esc(map.about_us_text || "")}</div>
      <div class="small mb-2"><strong>Contact:</strong> ${MTAdmin.esc(map.contact_phone || "")} | ${MTAdmin.esc(map.contact_email || "")}</div>
      <div class="small text-muted border-top pt-2">${MTAdmin.esc(map.footer_text || "")}</div>
    `;
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("btnPreviewContent").addEventListener("click", renderPreview);
    document.getElementById("btnSaveAllContent").addEventListener("click", async () => {
      await MTAdmin.api("/api/admin/content", { method: "PUT", body: JSON.stringify({ settings: collectSettings() }) });
      MTAdmin.toast("Website content published.", "success");
    });
    document.getElementById("btnSendBroadcast").addEventListener("click", async () => {
      const res = await MTAdmin.api("/api/admin/broadcast", {
        method: "POST",
        body: JSON.stringify({
          title: document.getElementById("broadcastTitle").value,
          target_role: document.getElementById("broadcastRole").value,
          message: document.getElementById("broadcastMsg").value,
          save_as_announcement: document.getElementById("broadcastBannerCheck").checked
        })
      });
      MTAdmin.toast(res.message || "Announcement sent.", "success");
      await loadContent();
    });
    loadContent().catch((e) => MTAdmin.toast(e.message, "danger"));
  });
})();
