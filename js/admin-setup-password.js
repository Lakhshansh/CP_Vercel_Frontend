(function () {
  "use strict";

  const params = new URLSearchParams(window.location.search);
  const setupToken = (params.get("token") || "").trim();

  function showMsg(msg, type = "info") {
    const el = document.getElementById("setupAlert");
    if (!el) return;
    el.className = `alert alert-${type} small`;
    el.textContent = msg;
    el.classList.remove("d-none");
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const loadingEl = document.getElementById("setupLoading");
    const formEl = document.getElementById("adminSetupForm");

    document.querySelectorAll(".btn-toggle-setup-pwd").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inp = document.getElementById(btn.getAttribute("data-target"));
        if (!inp) return;
        const show = inp.type === "password";
        inp.type = show ? "text" : "password";
        btn.textContent = show ? "Hide" : "Show";
      });
    });

    if (!setupToken) {
      loadingEl.classList.add("d-none");
      showMsg("Missing setup invitation token. Please open the one-time setup link provided by your Super Admin.", "danger");
      return;
    }

    try {
      const res = await fetch(`/api/admin/setup-password?token=${encodeURIComponent(setupToken)}`);
      const data = await res.json().catch(() => ({}));
      loadingEl.classList.add("d-none");
      if (!res.ok || !data.valid) {
        showMsg(data.message || "Invalid, already used, or expired setup link.", "danger");
        return;
      }
      document.getElementById("setupAccountInfo").textContent = `${data.full_name || data.username} (${data.username})`;
      document.getElementById("setupRoleInfo").textContent = data.role || "Administrator";
      formEl.classList.remove("d-none");
    } catch (err) {
      loadingEl.classList.add("d-none");
      showMsg("Unable to validate setup link right now. Please try again.", "danger");
    }

    formEl.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("setupEmail").value.trim();
      const password = document.getElementById("setupPassword").value;
      const confirmPassword = document.getElementById("setupConfirmPassword").value;

      if (password !== confirmPassword) {
        showMsg("Passwords do not match.", "danger");
        return;
      }
      if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
        showMsg("Password must be at least 8 characters and include uppercase, lowercase, and a number.", "danger");
        return;
      }

      const btn = document.getElementById("btnSubmitSetup");
      btn.disabled = true;
      btn.textContent = "Activating...";
      try {
        const res = await fetch("/api/admin/setup-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: setupToken,
            email,
            password,
            confirm_password: confirmPassword
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.message || "Failed to set password.");
        }
        showMsg((data.message || "Password created!") + " Redirecting to Admin Login...", "success");
        setTimeout(() => { window.location.replace("./admin-login.html"); }, 1500);
      } catch (err) {
        showMsg(err.message, "danger");
        btn.disabled = false;
        btn.textContent = "Activate Account & Save Password";
      }
    });
  });
})();
