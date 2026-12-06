(function () {
  "use strict";

  let resetToken = "";
  let verifiedToken = "";
  let lastIdentifier = "";

  function showMsg(msg, type = "info") {
    const el = document.getElementById("adminForgotAlert");
    if (!el) return;
    el.className = `alert alert-${type} small`;
    el.textContent = msg;
    el.classList.remove("d-none");
  }

  async function postJson(url, payload) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      throw new Error(data.error || data.message || `Request failed (${res.status})`);
    }
    return data;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const s1 = document.getElementById("adminForgotStep1");
    const s2 = document.getElementById("adminForgotStep2");
    const s3 = document.getElementById("adminForgotStep3");

    document.querySelectorAll(".btn-toggle-reset-pwd").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inp = document.getElementById(btn.getAttribute("data-target"));
        if (!inp) return;
        const show = inp.type === "password";
        inp.type = show ? "text" : "password";
        btn.textContent = show ? "Hide" : "Show";
      });
    });

    s1.addEventListener("submit", async (e) => {
      e.preventDefault();
      const identifier = document.getElementById("adminResetIdentifier").value.trim();
      const btn = document.getElementById("btnAdminSendOtp");
      if (!identifier) return;
      btn.disabled = true;
      btn.textContent = "Sending Code...";
      try {
        lastIdentifier = identifier;
        const data = await postJson("/api/forgot-password", { identifier, portal: "admin" });
        resetToken = data.reset_token || "";
        showMsg(data.message || "Recovery code sent to your registered admin email.", "success");
        s1.classList.add("d-none");
        s2.classList.remove("d-none");
      } catch (err) {
        showMsg(err.message, "danger");
      } finally {
        btn.disabled = false;
        btn.textContent = "Send 6-Digit Recovery Code";
      }
    });

    document.getElementById("btnAdminResendOtp").addEventListener("click", async () => {
      if (!lastIdentifier) return;
      try {
        const data = await postJson("/api/forgot-password", { identifier: lastIdentifier, portal: "admin" });
        resetToken = data.reset_token || resetToken;
        showMsg(data.message || "A new recovery code has been sent.", "info");
      } catch (err) {
        showMsg(err.message, "warning");
      }
    });

    s2.addEventListener("submit", async (e) => {
      e.preventDefault();
      const otpCode = document.getElementById("adminResetOtp").value.trim();
      const btn = document.getElementById("btnAdminVerifyOtp");
      if (!otpCode) return;
      btn.disabled = true;
      btn.textContent = "Verifying...";
      try {
        const data = await postJson("/api/verify-reset-otp", { reset_token: resetToken, otp_code: otpCode });
        verifiedToken = data.verified_token || "";
        showMsg(data.message || "Code verified! Enter your new password.", "success");
        s2.classList.add("d-none");
        s3.classList.remove("d-none");
      } catch (err) {
        showMsg(err.message, "danger");
      } finally {
        btn.disabled = false;
        btn.textContent = "Verify Recovery Code";
      }
    });

    s3.addEventListener("submit", async (e) => {
      e.preventDefault();
      const password = document.getElementById("adminNewPassword").value;
      const confirmPassword = document.getElementById("adminConfirmPassword").value;
      if (password !== confirmPassword) {
        showMsg("Passwords do not match.", "danger");
        return;
      }
      if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
        showMsg("Password must be at least 8 characters and include uppercase, lowercase, and a number.", "danger");
        return;
      }
      const btn = document.getElementById("btnAdminSavePassword");
      btn.disabled = true;
      btn.textContent = "Updating Password...";
      try {
        const data = await postJson("/api/reset-password", {
          verified_token: verifiedToken,
          portal: "admin",
          password,
          confirm_password: confirmPassword
        });
        showMsg((data.message || "Password updated!") + " Redirecting to Admin Login...", "success");
        setTimeout(() => { window.location.replace("./admin-login.html"); }, 1500);
      } catch (err) {
        showMsg(err.message, "danger");
        btn.disabled = false;
        btn.textContent = "Update Admin Password";
      }
    });
  });
})();
