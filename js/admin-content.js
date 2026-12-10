(function () {
  "use strict";
  let loadedSettings = [];
  let loadedAnnouncements = [];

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

  function renderAnnouncementsList() {
    const container = document.getElementById("announcementsListContainer");
    if (!container) return;
    if (!loadedAnnouncements.length) {
      container.innerHTML = `<div class="small text-muted">No announcements created yet.</div>`;
      return;
    }
    container.innerHTML = loadedAnnouncements.map((a) => {
      const isPub = a.status === "published";
      const badgeCls = isPub ? "bg-success-subtle text-success border-success-subtle" : "bg-secondary-subtle text-secondary border-secondary-subtle";
      return `
        <div class="border rounded p-2 mb-2 bg-light-subtle">
          <div class="d-flex justify-content-between align-items-start gap-2">
            <div>
              <div class="fw-semibold small" style="color:#0B2B50;">${MTAdmin.esc(a.title)}</div>
              <div class="text-muted" style="font-size:12px;">${MTAdmin.esc(a.message)}</div>
              <div class="mt-1" style="font-size:11px;color:#64748b;">
                <span>Date: ${MTAdmin.esc(a.date || "—")}</span> ·
                <span>Role: ${MTAdmin.esc(a.target_role || "all")}</span>
                ${a.link ? ` · <span>Link: <code>${MTAdmin.esc(a.link)}</code></span>` : ""}
              </div>
            </div>
            <span class="badge border ${badgeCls}">${isPub ? "PUBLISHED" : "UNPUBLISHED"}</span>
          </div>
          <div class="d-flex gap-2 mt-2">
            <button type="button" class="btn btn-sm btn-outline-primary btn-ann-edit" data-id="${MTAdmin.esc(a.id)}">Edit</button>
            <button type="button" class="btn btn-sm ${isPub ? "btn-outline-warning" : "btn-outline-success"} btn-ann-toggle" data-id="${MTAdmin.esc(a.id)}" data-action="${isPub ? "unpublish" : "publish"}">
              ${isPub ? "Unpublish" : "Publish"}
            </button>
            <button type="button" class="btn btn-sm btn-outline-danger btn-ann-delete" data-id="${MTAdmin.esc(a.id)}">Delete</button>
          </div>
        </div>
      `;
    }).join("");

    container.querySelectorAll(".btn-ann-edit").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = loadedAnnouncements.find((x) => String(x.id) === String(btn.getAttribute("data-id")));
        if (!item) return;
        document.getElementById("broadcastEditingId").value = item.id;
        document.getElementById("broadcastTitle").value = item.title || "";
        document.getElementById("broadcastRole").value = item.target_role || "all";
        document.getElementById("broadcastMsg").value = item.message || "";
        document.getElementById("broadcastLink").value = item.link || "";
        document.getElementById("btnSendBroadcast").textContent = "Update & Publish Announcement";
        document.getElementById("btnCancelBroadcastEdit").classList.remove("d-none");
        document.getElementById("broadcastTitle").focus();
      });
    });

    container.querySelectorAll(".btn-ann-toggle").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-id");
        const action = btn.getAttribute("data-action");
        btn.disabled = true;
        try {
          const res = await MTAdmin.api("/api/admin/broadcast", {
            method: "PATCH",
            body: JSON.stringify({ announcement_id: Number(id), action })
          });
          MTAdmin.toast(res.message || "Announcement updated.", "success");
          await loadContent();
        } catch (err) {
          MTAdmin.toast((err && err.message) || "Failed to update announcement.", "danger");
        } finally {
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll(".btn-ann-delete").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!window.confirm("Delete this announcement? If it is currently live, it will also be removed from the public banner.")) return;
        const id = btn.getAttribute("data-id");
        btn.disabled = true;
        try {
          const res = await MTAdmin.api("/api/admin/broadcast", {
            method: "DELETE",
            body: JSON.stringify({ announcement_id: Number(id) })
          });
          MTAdmin.toast(res.message || "Announcement deleted.", "success");
          await loadContent();
        } catch (err) {
          MTAdmin.toast((err && err.message) || "Failed to delete announcement.", "danger");
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadContent() {
    const box = document.getElementById("cmsSettingsContainer");
    try {
      const [cmsData, bData] = await Promise.all([
        MTAdmin.api("/api/admin/content"),
        MTAdmin.api("/api/admin/broadcast")
      ]);
      loadedSettings = Array.isArray(cmsData.settings) ? cmsData.settings : [];
      loadedAnnouncements = Array.isArray(bData.announcements) ? bData.announcements : [];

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
          ? "Resend API key detected. Email delivery results are reported per publish."
          : "RESEND_API_KEY is not configured. Announcements publish to the live website and in-app notifications only.";
      }
      renderAnnouncementsList();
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
    const map = {};
    entries.forEach((s) => { map[s.setting_key] = s.setting_value; });

    const draftTitle = (document.getElementById("broadcastTitle")?.value || "").trim();
    const draftMsg = (document.getElementById("broadcastMsg")?.value || "").trim();
    const draftLink = (document.getElementById("broadcastLink")?.value || "").trim();
    const draftDate = new Date().toISOString().slice(0, 10);
    const announcementText = (draftTitle || draftMsg)
      ? `${draftTitle ? draftTitle + ": " : ""}${draftMsg}`
      : (map.site_announcement || "").trim();

    if (!entries.length && !announcementText) {
      return `<div class="alert alert-warning mb-0 small">No editable content fields are currently loaded to preview.</div>`;
    }

    const safeImg = (u) => {
      const s = String(u || "").trim();
      return /^(https?:\/\/|\.?\/)/i.test(s) ? s : "";
    };
    const bannerImg = safeImg(map.homepage_banner_image);

    return `
      ${announcementText ? `
        <div class="py-2 px-3 rounded mb-3 text-white d-flex flex-wrap justify-content-between align-items-center gap-2" style="background:#0B2B50;border-bottom:2px solid #1266D5;">
          <div class="small">
            <strong>Announcement (${MTAdmin.esc(draftDate)}):</strong> ${MTAdmin.esc(announcementText)}
            ${draftLink ? `<span class="ms-2 text-info text-decoration-underline">${MTAdmin.esc(draftLink)}</span>` : ""}
          </div>
          <span class="badge bg-primary">Preview Banner</span>
        </div>` : ""}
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

    if (!window.confirm("Publish all edited website content to the live Multi Therapy website?")) return;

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

  function resetBroadcastForm() {
    document.getElementById("broadcastEditingId").value = "";
    document.getElementById("broadcastTitle").value = "";
    document.getElementById("broadcastMsg").value = "";
    document.getElementById("broadcastLink").value = "";
    document.getElementById("btnSendBroadcast").textContent = "Publish Announcement & Notify";
    document.getElementById("btnCancelBroadcastEdit").classList.add("d-none");
  }

  async function sendBroadcast() {
    const btn = document.getElementById("btnSendBroadcast");
    const statusEl = document.getElementById("announcementDeliveryStatus");
    const origText = btn ? btn.textContent : "Publish Announcement & Notify";
    const editingId = document.getElementById("broadcastEditingId").value;
    const title = (document.getElementById("broadcastTitle")?.value || "").trim();
    const message = (document.getElementById("broadcastMsg")?.value || "").trim();
    const link = (document.getElementById("broadcastLink")?.value || "").trim();
    const targetRole = document.getElementById("broadcastRole").value;
    const saveAsBanner = document.getElementById("broadcastBannerCheck").checked;

    if (!title || !message) {
      MTAdmin.toast("Please enter both an announcement title and message.", "danger");
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = "Publishing & Notifying...";
    }
    if (statusEl) {
      statusEl.classList.add("d-none");
      statusEl.innerHTML = "";
    }

    try {
      const res = await MTAdmin.api("/api/admin/broadcast", {
        method: "POST",
        body: JSON.stringify({
          announcement_id: editingId ? Number(editingId) : undefined,
          title,
          target_role: targetRole,
          message,
          link,
          status: "published",
          save_as_announcement: saveAsBanner
        })
      });

      const ed = res.email_delivery || {};
      const emailSummary = ed.status === "delivered"
        ? `Delivered to ${ed.sent}/${ed.total} recipients via Resend.`
        : ed.status === "partial"
          ? `Partial delivery: ${ed.sent} sent, ${ed.failed} failed (${(ed.errors || []).join("; ")}).`
          : ed.status === "failed"
            ? `Email failed (${ed.failed} failed): ${(ed.errors || [ed.error || "Resend rejected request"]).join("; ")}`
            : (ed.error || `Email skipped (${ed.status || "not_configured"}).`);

      if (statusEl) {
        const emailBadge = ed.status === "delivered" ? "text-success" : ed.status === "partial" ? "text-warning" : "text-danger";
        statusEl.className = "small mt-2 p-2 rounded border bg-light";
        statusEl.innerHTML = `
          <div><strong>Publish Status:</strong> <span class="text-success">PUBLISHED (${MTAdmin.esc(res.announcement?.date || "")})</span></div>
          <div><strong>Email Delivery:</strong> <span class="${emailBadge}">${MTAdmin.esc(emailSummary)}</span></div>
        `;
      }

      MTAdmin.toast(res.message || "Announcement published.", "success");
      resetBroadcastForm();
      await loadContent();
    } catch (err) {
      const errMsg = (err && err.message) || "Failed to publish announcement.";
      if (statusEl) {
        statusEl.className = "alert alert-danger small mt-2 mb-0";
        statusEl.textContent = errMsg;
      }
      MTAdmin.toast(errMsg, "danger");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = editingId ? "Update & Publish Announcement" : "Publish Announcement & Notify";
      }
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const previewBtn = document.getElementById("btnPreviewContent");
    const saveBtn = document.getElementById("btnSaveAllContent");
    const broadcastBtn = document.getElementById("btnSendBroadcast");
    const cancelBtn = document.getElementById("btnCancelBroadcastEdit");
    if (previewBtn) previewBtn.addEventListener("click", openPreviewModal);
    if (saveBtn) saveBtn.addEventListener("click", publishAllContent);
    if (broadcastBtn) broadcastBtn.addEventListener("click", sendBroadcast);
    if (cancelBtn) cancelBtn.addEventListener("click", resetBroadcastForm);
    loadContent();
  });
})();
