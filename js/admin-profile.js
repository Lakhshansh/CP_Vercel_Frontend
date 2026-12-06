(function () {
  "use strict";

  const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
  const ALLOWED_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
  let pendingPhotoDataUrl = null;
  let allActivity = [];
  let currentActivityFilter = "all";

  function fmtDate(val) {
    if (!val) return "Not recorded yet";
    const d = new Date(val);
    if (isNaN(d.getTime())) return String(val);
    return d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function syncLocalHeaderUser(patch) {
    try {
      const raw = localStorage.getItem("currentUser");
      const cur = raw ? JSON.parse(raw) : {};
      const updated = { ...cur, ...patch };
      localStorage.setItem("currentUser", JSON.stringify(updated));
      if (typeof window.renderNavbarUser === "function") {
        window.renderNavbarUser(updated);
      }
      window.dispatchEvent(new CustomEvent("userLoggedIn", { detail: updated }));
    } catch (_) {}
  }

  function applyProfilePhotoUI(photoUrl, fullName) {
    const hdrImg = document.getElementById("hdrAvatarImg");
    const hdrInit = document.getElementById("hdrAvatarInitial");
    const preview = document.getElementById("photoPreviewImg");
    const removeBtn = document.getElementById("btnRemoveAdminPhoto");

    if (photoUrl) {
      hdrImg.src = photoUrl;
      hdrImg.classList.remove("d-none");
      hdrInit.classList.add("d-none");
      preview.src = photoUrl;
      removeBtn.classList.remove("d-none");
    } else {
      hdrImg.classList.add("d-none");
      hdrInit.textContent = (String(fullName || "A").charAt(0) || "A").toUpperCase();
      hdrInit.classList.remove("d-none");
      preview.src = "./images/multi_therapy_logo_100x100.png";
      removeBtn.classList.add("d-none");
    }
  }

  function renderProfile(p) {
    document.getElementById("hdrFullName").textContent = p.full_name || "Multi Therapy Administrator";
    document.getElementById("hdrRoleBadge").textContent = p.role || "Administrator";
    const statusText = String(p.account_status || "active").toLowerCase() === "active" ? "Active" : p.account_status;
    document.getElementById("hdrStatusBadge").textContent = statusText;
    document.getElementById("hdrDesignation").textContent = p.designation || "Platform Administrator";
    document.getElementById("hdrAdminId").textContent = p.admin_id || `ADM-${p.user_id}`;
    document.getElementById("hdrEmail").textContent = p.email || "-";

    document.getElementById("profFullName").value = p.full_name || "";
    document.getElementById("profEmail").value = p.email || "";
    document.getElementById("profPhone").value = p.phone || "";
    document.getElementById("profDesignation").value = p.designation || "";
    document.getElementById("profBio").value = p.bio || "";

    document.getElementById("accAdminId").textContent = p.admin_id || `ADM-${p.user_id}`;
    document.getElementById("accUsername").textContent = p.username || "-";
    document.getElementById("accRole").textContent = p.role || "Administrator";
    document.getElementById("accStatus").innerHTML = `<span class="badge bg-success-subtle text-success">${MTAdmin.esc(statusText)}</span>`;
    document.getElementById("accEmail").textContent = p.email || "-";
    document.getElementById("accCreated").textContent = fmtDate(p.created_at);
    document.getElementById("accLastLogin").textContent = fmtDate(p.last_login_at);

    applyProfilePhotoUI(p.profile_photo, p.full_name);
    syncLocalHeaderUser({
      user_id: p.user_id,
      username: p.username,
      name: p.full_name,
      email: p.email,
      phone: p.phone,
      profile_photo: p.profile_photo || null
    });
  }

  function renderActivity() {
    const listEl = document.getElementById("adminActivityList");
    let rows = allActivity || [];
    if (currentActivityFilter === "login") {
      rows = rows.filter((r) => String(r.action || "").includes("login"));
    } else if (currentActivityFilter === "profile") {
      rows = rows.filter((r) => String(r.action || "").includes("profile") || String(r.action || "").includes("password"));
    } else if (currentActivityFilter === "actions") {
      rows = rows.filter((r) => !String(r.action || "").includes("login"));
    }

    if (!rows.length) {
      listEl.innerHTML = '<div class="text-center py-4 text-muted small">No activity entries in this category yet.</div>';
      return;
    }

    const labelMap = {
      admin_login: { icon: "🔐", title: "Admin Sign-In" },
      admin_profile_updated: { icon: "👤", title: "Profile Updated" },
      admin_password_changed: { icon: "🛡️", title: "Password Changed" },
      cms_page_draft_saved: { icon: "📝", title: "Page Draft Saved" },
      cms_page_published: { icon: "🚀", title: "Page Published" },
      cms_content_updated: { icon: "🎨", title: "Website Content Updated" },
      user_updated: { icon: "👥", title: "User Account Updated" },
      therapist_updated: { icon: "🧑‍⚕️", title: "Therapist Updated" }
    };

    listEl.innerHTML = rows.map((r) => {
      const meta = labelMap[r.action] || { icon: "⚡", title: r.action };
      return `
        <div class="d-flex align-items-start gap-2 py-2 border-bottom small">
          <span style="font-size:16px;">${meta.icon}</span>
          <div class="flex-grow-1">
            <div class="fw-semibold" style="color:#0B2B50;">${MTAdmin.esc(meta.title)}</div>
            <div class="text-muted" style="font-size:12px;">${MTAdmin.esc(fmtDate(r.created_at))}${r.ip_address ? ` &middot; IP ${MTAdmin.esc(r.ip_address)}` : ""}</div>
          </div>
        </div>
      `;
    }).join("");
  }

  async function loadProfile() {
    const res = await MTAdmin.api("/api/admin/profile");
    renderProfile(res.profile || {});
    allActivity = res.activity || [];
    renderActivity();
  }

  function validatePasswordRules() {
    const n = document.getElementById("pwdNew").value;
    const c = document.getElementById("pwdConfirm").value;
    const okLen = n.length >= 8;
    const okMix = /[A-Z]/.test(n) && /[a-z]/.test(n) && /\d/.test(n);
    const okMatch = n.length > 0 && n === c;
    document.getElementById("ruleLen").className = okLen ? "ap-rule-ok" : "ap-rule-pending";
    document.getElementById("ruleMix").className = okMix ? "ap-rule-ok" : "ap-rule-pending";
    document.getElementById("ruleMatch").className = okMatch ? "ap-rule-ok" : "ap-rule-pending";
    return okLen && okMix && okMatch;
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("btnEditProfileFocus").addEventListener("click", () => {
      const el = document.getElementById("profFullName");
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus();
    });

    // Profile Photo File Selection & Preview
    document.getElementById("adminPhotoInput").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      const msgEl = document.getElementById("photoStatusMsg");
      const uploadBtn = document.getElementById("btnUploadAdminPhoto");
      pendingPhotoDataUrl = null;
      uploadBtn.disabled = true;
      if (!file) return;

      if (!ALLOWED_MIMES.has(file.type.toLowerCase())) {
        msgEl.textContent = "Invalid file type. Please choose a JPG, PNG, or WEBP image.";
        msgEl.className = "small text-danger mt-1";
        e.target.value = "";
        return;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        msgEl.textContent = "File exceeds 5 MB maximum limit.";
        msgEl.className = "small text-danger mt-1";
        e.target.value = "";
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        pendingPhotoDataUrl = reader.result;
        document.getElementById("photoPreviewImg").src = pendingPhotoDataUrl;
        uploadBtn.disabled = false;
        msgEl.textContent = `Ready to save (${(file.size / 1024).toFixed(1)} KB). Click "Save Photo".`;
        msgEl.className = "small text-primary mt-1";
      };
      reader.readAsDataURL(file);
    });

    // Save Photo via existing secure /api/upload-photo
    document.getElementById("btnUploadAdminPhoto").addEventListener("click", async () => {
      if (!pendingPhotoDataUrl) return;
      const btn = document.getElementById("btnUploadAdminPhoto");
      btn.disabled = true;
      btn.textContent = "Uploading...";
      try {
        const res = await MTAdmin.api("/api/upload-photo", {
          method: "POST",
          body: JSON.stringify({ profile_photo: pendingPhotoDataUrl })
        });
        pendingPhotoDataUrl = null;
        document.getElementById("adminPhotoInput").value = "";
        document.getElementById("photoStatusMsg").textContent = res.message || "Profile photo saved.";
        document.getElementById("photoStatusMsg").className = "small text-success mt-1";
        MTAdmin.toast("Admin profile photo updated.", "success");
        await loadProfile();
      } catch (err) {
        MTAdmin.toast(err.message, "danger");
      } finally {
        btn.textContent = "Save Photo";
        btn.disabled = !pendingPhotoDataUrl;
      }
    });

    // Remove Photo via existing /api/upload-photo?action=remove
    document.getElementById("btnRemoveAdminPhoto").addEventListener("click", async () => {
      if (!confirm("Remove your Admin profile photo?")) return;
      try {
        await MTAdmin.api("/api/upload-photo?action=remove", { method: "DELETE" });
        MTAdmin.toast("Profile photo removed.", "info");
        await loadProfile();
      } catch (err) {
        MTAdmin.toast(err.message, "danger");
      }
    });

    // Save Personal Information
    document.getElementById("adminProfileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = document.getElementById("btnSaveAdminProfile");
      btn.disabled = true;
      try {
        await MTAdmin.api("/api/admin/profile", {
          method: "PUT",
          body: JSON.stringify({
            full_name: document.getElementById("profFullName").value.trim(),
            email: document.getElementById("profEmail").value.trim(),
            phone: document.getElementById("profPhone").value.trim(),
            designation: document.getElementById("profDesignation").value.trim(),
            bio: document.getElementById("profBio").value.trim()
          })
        });
        MTAdmin.toast("Profile details saved.", "success");
        await loadProfile();
      } catch (err) {
        MTAdmin.toast(err.message, "danger");
      } finally {
        btn.disabled = false;
      }
    });

    // Password Toggle & Validation
    document.querySelectorAll(".btn-toggle-pwd").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = document.getElementById(btn.getAttribute("data-target"));
        if (!input) return;
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.textContent = show ? "Hide" : "Show";
      });
    });
    ["pwdNew", "pwdConfirm"].forEach((id) => {
      document.getElementById(id).addEventListener("input", validatePasswordRules);
    });

    document.getElementById("adminPasswordForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!validatePasswordRules()) {
        MTAdmin.toast("Please meet all password requirements before saving.", "danger");
        return;
      }
      const btn = document.getElementById("btnUpdateAdminPwd");
      btn.disabled = true;
      try {
        await MTAdmin.api("/api/admin/profile", {
          method: "POST",
          body: JSON.stringify({
            action: "change-password",
            current_password: document.getElementById("pwdCurrent").value,
            new_password: document.getElementById("pwdNew").value,
            confirm_password: document.getElementById("pwdConfirm").value
          })
        });
        document.getElementById("adminPasswordForm").reset();
        validatePasswordRules();
        MTAdmin.toast("Password updated securely.", "success");
        await loadProfile();
      } catch (err) {
        MTAdmin.toast(err.message, "danger");
      } finally {
        btn.disabled = false;
      }
    });

    // Activity Filter Tabs
    document.querySelectorAll(".ap-act-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentActivityFilter = btn.getAttribute("data-filter");
        document.querySelectorAll(".ap-act-tab").forEach((b) => {
          b.className = b === btn ? "btn btn-sm btn-primary ap-act-tab" : "btn btn-sm btn-outline-secondary ap-act-tab";
        });
        renderActivity();
      });
    });

    loadProfile().catch((err) => MTAdmin.toast(err.message, "danger"));
  });
})();
