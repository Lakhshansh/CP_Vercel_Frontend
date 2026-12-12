// Shared Multi Therapy Admin Management Shell Utilities
(function () {
  "use strict";

  function guard(pageName) {
    try {
      const raw = localStorage.getItem("currentUser");
      const user = raw ? JSON.parse(raw) : null;
      const role = ((user && user.role) || "").toLowerCase();
      const adminRole = (localStorage.getItem("adminRole") || "").toLowerCase();
      const isSess = sessionStorage.getItem("admin_logged_in") === "true";

      if (role === "patient") { window.location.replace("./patient-home.html"); return false; }
      if (role === "doctor" || role === "practitioner") { window.location.replace("./doctor-home.html"); return false; }
      if (role === "therapist" || role === "physiotherapist") { window.location.replace("./therapist-dashboard.html"); return false; }
      const isAdmin = ["admin", "superadmin", "administrator"].includes(role) || ["admin", "superadmin", "administrator"].includes(adminRole) || isSess;
      if (!isAdmin) {
        window.location.replace(`./admin-login.html?redirect=${encodeURIComponent(pageName || "admin-dashboard.html")}`);
        return false;
      }
      return true;
    } catch (_) {
      window.location.replace("./admin-login.html");
      return false;
    }
  }

  function esc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      credentials: "include",
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      throw new Error(data.message || data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function toast(msg, type = "info") {
    let box = document.getElementById("mtAdminToast");
    if (!box) {
      box = document.createElement("div");
      box.id = "mtAdminToast";
      box.style.cssText = "position:fixed;bottom:20px;right:20px;z-index:9999;padding:12px 18px;border-radius:10px;font-weight:600;font-size:13.5px;box-shadow:0 8px 24px rgba(11,43,80,.22);max-width:420px;";
      document.body.appendChild(box);
    }
    const palette = {
      success: ["#ecfdf5", "#065f46", "#10b981"],
      danger: ["#fef2f2", "#991b1b", "#ef4444"],
      info: ["#eff6ff", "#0b2b50", "#1266d5"]
    }[type] || ["#eff6ff", "#0b2b50", "#1266d5"];
    box.style.background = palette[0];
    box.style.color = palette[1];
    box.style.border = `1px solid ${palette[2]}`;
    box.textContent = msg;
    box.style.display = "block";
    clearTimeout(box._t);
    box._t = setTimeout(() => { box.style.display = "none"; }, 4000);
  }

  window.MTAdmin = { guard, esc, api, toast };
})();
