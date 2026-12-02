/**
 * Multi Therapy - Doctors Management & Clinical Specialists Controller
 * Handles database doctor rosters, real-time metrics, live search & filtering,
 * Resend.com email OTP onboarding, and credential verifications.
 */

(function () {
  let allDoctors = [];
  let pendingDoctorToken = null;
  let pendingDoctorData = null;
  let otpModal = null;

  function getAdminHeaders() {
    const adminToken = localStorage.getItem("adminToken") || "mt_admin_session_active";
    return {
      "Authorization": `Bearer ${adminToken}`,
      "X-Admin-Role": "admin",
      "X-Admin-Token": adminToken
    };
  }

  document.addEventListener("DOMContentLoaded", async () => {
    // 1. Authenticate user (supports Admin session + currentUser)
    const rawUser = localStorage.getItem("currentUser");
    const adminRole = (localStorage.getItem("adminRole") || "").toLowerCase();
    const isAdminSession = sessionStorage.getItem("admin_logged_in") === "true";
    let user = null;
    if (rawUser) {
      try { user = JSON.parse(rawUser); } catch (e) { user = null; }
    }
    if (!user && (isAdminSession || adminRole === "admin" || adminRole === "superadmin")) {
      user = { user_id: 1, username: "admin", name: "Multi Therapy Administrator", role: "admin" };
    }

    if (!user) {
      window.location.href = "./admin-login.html";
      return;
    }

    if (typeof window.renderMultiTherapySidebar === "function") {
      window.renderMultiTherapySidebar();
    }

    // 2. Populate Navbar Profile
    if (typeof renderNavbarUser === "function") {
      renderNavbarUser(user);
    } else {
      const nameEl = document.getElementById("navUsername");
      const roleEl = document.getElementById("navRole");
      if (nameEl) nameEl.textContent = user.name || user.username || "User";
      if (roleEl) roleEl.textContent = user.role || "Admin";
    }

    // 3. Logout handler
    const logoutBtn = document.getElementById("logoutBtn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", async () => {
        try { await apiRequest("/api/logout", { method: "POST" }); } catch (e) {}
        localStorage.removeItem("currentUser");
        window.location.href = "./index.html";
      });
    }

    // 4. Notifications Bell Toggle
    const notifBtn = document.getElementById("docNotifBtn");
    const notifDropdown = document.getElementById("docNotifDropdown");
    if (notifBtn && notifDropdown) {
      notifBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        notifDropdown.classList.toggle("show");
      });

      document.addEventListener("click", (e) => {
        if (!notifDropdown.contains(e.target) && e.target !== notifBtn) {
          notifDropdown.classList.remove("show");
        }
      });
    }

    // 5. Mobile Navigation / Sidebar Toggle
    const navToggle = document.getElementById("docNavToggle");
    const mobileMenu = document.getElementById("docMobileNavMenu");
    if (navToggle && mobileMenu) {
      navToggle.addEventListener("click", () => {
        mobileMenu.classList.toggle("d-none");
      });
    }

    // 6. Modal instances
    const modalEl = document.getElementById("doctorOtpModal");
    if (modalEl && typeof bootstrap !== "undefined") {
      otpModal = new bootstrap.Modal(modalEl);
    }

    // 7. Initialize Form Submission
    initAddDoctorForm(user);

    // 8. Initialize OTP Verification Handlers
    initOtpHandlers();

    // 9. Initialize Resend Settings Modal
    initResendSettingsModal();

    // 10. Initialize Search & Filter Controls
    initFilterControls();

    // 11. Load Doctors from Backend API
    await loadDoctors();
  });

  /**
   * Fetch doctors list from backend database and refresh dashboard
   */
  async function loadDoctors() {
    const tbody = document.getElementById("doctorsTableBody");
    const elTotal = document.getElementById("statTotalDoctors");
    const elVerified = document.getElementById("statVerifiedDoctors");
    const elPending = document.getElementById("statPendingDoctors");
    const elSpecs = document.getElementById("statSpecializations");
    if (elTotal) elTotal.textContent = "--";
    if (elVerified) elVerified.textContent = "--";
    if (elPending) elPending.textContent = "--";
    if (elSpecs) elSpecs.textContent = "--";

    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">
        <div class="d-inline-flex align-items-center gap-2">
          <div class="spinner-border spinner-border-sm text-primary" role="status"></div>
          <span>Loading verified doctor records from database...</span>
        </div>
      </td></tr>`;
    }

    try {
      const rawUser = localStorage.getItem("currentUser");
      const user = rawUser ? JSON.parse(rawUser) : {};
      const res = await apiRequest(`/api/doctors?user_id=${encodeURIComponent(user.user_id || 1)}&role=${encodeURIComponent(user.role || 'admin')}&_t=${Date.now()}`, {
        method: "GET",
        headers: getAdminHeaders()
      });

      allDoctors = (res && Array.isArray(res.doctors)) ? res.doctors : [];

      // Update real statistics from actual database records
      updateDoctorStatistics(allDoctors);

      // Render table with filtered doctors
      filterAndRenderDoctors();
    } catch (err) {
      console.error("Failed to load doctors:", err);
      if (elTotal) elTotal.textContent = "0";
      if (elVerified) elVerified.textContent = "0";
      if (elPending) elPending.textContent = "0";
      if (elSpecs) elSpecs.textContent = "0";
      showPageAlert(err.message || "Failed to load doctor records from database. Please try again.", "danger");
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-danger py-4">
          ⚠️ Failed to load doctor records. Please check database connectivity.
        </td></tr>`;
      }
    }
  }

  function isDoctorAccountVerified(d) {
    const v = String((d && d.verification_status) || "").trim().toLowerCase();
    if (v) return v === "verified" || v === "approved";
    return Boolean(d && d.otp_verified);
  }

  /**
   * Calculate and render real KPI statistics from database doctors
   */
  function updateDoctorStatistics(doctors) {
    const total = doctors.length;
    const verified = doctors.filter(isDoctorAccountVerified).length;
    const pending = total - verified;

    const specializations = new Set();
    doctors.forEach(d => {
      if (d.specialization && d.specialization.trim()) {
        specializations.add(d.specialization.trim());
      }
    });

    const elTotal = document.getElementById("statTotalDoctors");
    const elVerified = document.getElementById("statVerifiedDoctors");
    const elPending = document.getElementById("statPendingDoctors");
    const elSpecs = document.getElementById("statSpecializations");
    const elVerifiedPct = document.getElementById("statVerifiedPctBadge");
    const elTableCount = document.getElementById("tableCountBadge");

    if (elTotal) elTotal.textContent = total;
    if (elVerified) elVerified.textContent = verified;
    if (elPending) elPending.textContent = pending;
    if (elSpecs) elSpecs.textContent = specializations.size;

    if (elVerifiedPct) {
      const pct = total > 0 ? Math.round((verified / total) * 100) : 0;
      elVerifiedPct.textContent = `${pct}% Verified`;
    }

    if (elTableCount) {
      elTableCount.textContent = `${total} ${total === 1 ? 'Doctor' : 'Doctors'}`;
    }
  }

  /**
   * Filter and render doctors table according to search and dropdowns
   */
  function filterAndRenderDoctors() {
    const searchInput = document.getElementById("searchDoctorInput");
    const specSelect = document.getElementById("filterSpecialization");
    const statusSelect = document.getElementById("filterStatus");

    const term = searchInput ? searchInput.value.toLowerCase().trim() : "";
    const specVal = specSelect ? specSelect.value : "all";
    const statusVal = statusSelect ? statusSelect.value : "all";

    const filtered = allDoctors.filter(d => {
      // 1. Text Search across name, specialization, contact, email
      const name = (d.name || "").toLowerCase();
      const specialization = (d.specialization || "").toLowerCase();
      const contact = (d.contact || "").toLowerCase();
      const email = (d.email || "").toLowerCase();

      const matchesSearch = !term ||
        name.includes(term) ||
        specialization.includes(term) ||
        contact.includes(term) ||
        email.includes(term);

      // 2. Specialization filter
      const matchesSpec = specVal === "all" || (d.specialization === specVal);

      // 3. Status filter
      let matchesStatus = true;
      if (statusVal === "verified") {
        matchesStatus = isDoctorAccountVerified(d);
      } else if (statusVal === "pending") {
        matchesStatus = !isDoctorAccountVerified(d);
      }

      return matchesSearch && matchesSpec && matchesStatus;
    });

    renderDoctorsTable(filtered, term || specVal !== "all" || statusVal !== "all");
  }

  /**
   * Render doctors into the table or show improved empty state
   */
  function renderDoctorsTable(doctors, isFiltered) {
    const tbody = document.getElementById("doctorsTableBody");
    if (!tbody) return;

    if (doctors.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7">
            <div class="doc-empty-state">
              <div class="doc-empty-illustration">
                <svg width="150" height="130" viewBox="0 0 160 140" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                  <defs>
                    <linearGradient id="emptyGlow" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stop-color="#eff6ff" />
                      <stop offset="100%" stop-color="#e0f2fe" />
                    </linearGradient>
                  </defs>
                  <!-- Background Glow Circle -->
                  <circle cx="80" cy="70" r="58" fill="url(#emptyGlow)" />
                  <!-- Medical Clipboard / Roster Board -->
                  <rect x="42" y="30" width="76" height="92" rx="10" fill="#ffffff" stroke="#bfdbfe" stroke-width="2.5" />
                  <rect x="62" y="22" width="36" height="14" rx="4" fill="#0d6efd" />
                  <circle cx="80" cy="28" r="3" fill="#ffffff" />
                  <!-- Cross icon on board -->
                  <rect x="76" y="48" width="8" height="24" rx="2" fill="#078B69" />
                  <rect x="68" y="56" width="24" height="8" rx="2" fill="#078B69" />
                  <!-- List item placeholder lines -->
                  <rect x="54" y="82" width="52" height="5" rx="2.5" fill="#cbd5e1" />
                  <rect x="54" y="93" width="40" height="5" rx="2.5" fill="#e2e8f0" />
                  <rect x="54" y="104" width="46" height="5" rx="2.5" fill="#e2e8f0" />
                  <!-- Stethoscope loop around clipboard -->
                  <path d="M30 65 C30 115 50 126 70 126 C85 126 95 118 100 110" stroke="#0875F9" stroke-width="3" stroke-linecap="round" fill="none" />
                  <circle cx="30" cy="62" r="5" fill="#0875F9" />
                  <circle cx="103" cy="107" r="7" fill="#ffffff" stroke="#0875F9" stroke-width="2.5" />
                  <circle cx="103" cy="107" r="3" fill="#078B69" />
                </svg>
              </div>
              <h3 class="doc-empty-title">No doctor records found</h3>
              <p class="doc-empty-subtitle">
                ${isFiltered
                  ? 'No healthcare specialists match your filter or search query. Try clearing your filters.'
                  : 'No doctors have signed up yet. Doctors register directly via the Doctor Sign Up page and appear here for Admin verification.'}
              </p>
              ${isFiltered
                ? `<button type="button" class="btn btn-outline-primary btn-sm px-3 fw-bold" onclick="window.clearDoctorFilters()">
                    <span>🔄</span> Clear Search Filters
                   </button>`
                : `<a href="./doctor-signup.html" class="btn btn-outline-primary btn-sm px-3 fw-bold">
                    <span>🩺</span> Open Doctor Sign Up Page
                   </a>`
              }
            </div>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = doctors.map(d => {
      const initial = (d.name || "D").replace(/^Dr\.?\s*/i, "").charAt(0).toUpperCase();
      const photoUrl = d.profile_photo || d.photo;

      return `
        <tr>
          <td>
            <div class="d-flex align-items-center gap-3">
              ${photoUrl
                ? `<img src="${typeof CdnManager !== 'undefined' ? CdnManager.buildCdnUrl(photoUrl, { width: 72, height: 72, crop: 'fill' }) : photoUrl}" class="doc-cell-avatar" alt="${escapeHtml(d.name)}" onerror="this.outerHTML='<div class=\\'doc-cell-avatar\\'>${initial}</div>';">`
                : `<div class="doc-cell-avatar">${initial}</div>`
              }
              <div>
                <strong style="color: var(--doc-navy-dark); font-size: 14.5px;">
                  ${escapeHtml(d.name || '-')}
                  ${(String(d.verification_status || '').toLowerCase() === 'verified' || d.otp_verified)
                    ? `<span title="Verified Doctor" style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:#0875F9;color:#fff;font-size:11px;font-weight:800;margin-left:4px;vertical-align:middle;">✓</span>`
                    : ''}
                </strong>
                <div style="font-size: 12px; color: #64748b;">ID: #DOC-${escapeHtml(String(d.doctor_id || '').padStart(3, '0'))}</div>
              </div>
            </div>
          </td>
          <td>
            <span class="badge bg-light text-secondary border px-2 py-1" style="font-size: 12px;">
              ${escapeHtml(d.gender || '-')}
            </span>
          </td>
          <td>
            <span class="doc-spec-badge">
              <span>🩺</span> ${escapeHtml(d.specialization || 'General Practice')}
            </span>
            ${d.experience_years !== undefined && d.experience_years !== null ? `<div style="font-size: 11.5px; color: #64748b; margin-top: 3px;">💼 ${escapeHtml(String(d.experience_years))} Yrs Exp</div>` : ''}
          </td>
          <td>
            <a href="tel:${escapeHtml(d.contact || '')}" class="text-decoration-none" style="color: #0f172a; font-weight: 600;">
              ${escapeHtml(d.contact || '-')}
            </a>
          </td>
          <td>
            <a href="mailto:${escapeHtml(d.email || '')}" class="text-decoration-none" style="color: #0284c7; font-weight: 500;">
              ${escapeHtml(d.email || '-')}
            </a>
          </td>
          <td>
            ${d.otp_verified
              ? '<span class="verified-pill">✓ Verified</span>'
              : '<span class="not-verified-pill">⏳ Pending OTP</span>'}
          </td>
          <td class="sticky-action">
            <button type="button" class="btn-delete-outline" onclick="window.deleteDoctor(${d.doctor_id})" title="Delete Doctor Record">
              <span>🗑️</span> <span>Delete</span>
            </button>
          </td>
        </tr>
      `;
    }).join("");
  }

  /**
   * Set up Search input and filter select listeners
   */
  function initFilterControls() {
    const searchInput = document.getElementById("searchDoctorInput");
    const specSelect = document.getElementById("filterSpecialization");
    const statusSelect = document.getElementById("filterStatus");
    const resetBtn = document.getElementById("btnResetFilters");

    if (searchInput) {
      searchInput.addEventListener("input", filterAndRenderDoctors);
    }

    if (specSelect) {
      specSelect.addEventListener("change", filterAndRenderDoctors);
    }

    if (statusSelect) {
      statusSelect.addEventListener("change", filterAndRenderDoctors);
    }

    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        window.clearDoctorFilters();
      });
    }

    window.clearDoctorFilters = () => {
      if (searchInput) searchInput.value = "";
      if (specSelect) specSelect.value = "all";
      if (statusSelect) statusSelect.value = "all";
      filterAndRenderDoctors();
    };
  }

  /**
   * Add Doctor Form submission and OTP generation
   */
  function initAddDoctorForm(user) {
    const addForm = document.getElementById("addDoctorForm");
    const sendBtn = document.getElementById("btnSendDoctorOtp");

    if (!addForm || !sendBtn) return;

    addForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      const name = document.getElementById("docName").value.trim();
      const gender = document.getElementById("docGender").value;
      const specialization = document.getElementById("docSpecialization").value;
      const contact = document.getElementById("docContact").value.trim();
      const email = document.getElementById("docEmail").value.trim();

      if (!name || !gender || !specialization || !contact || !email) {
        showPageAlert("Please complete all doctor fields including gender.", "danger");
        return;
      }

      if (contact.length !== 10 || !/^\d+$/.test(contact)) {
        showPageAlert("Contact number must contain exactly 10 digits.", "danger");
        return;
      }

      pendingDoctorData = { name, gender, specialization, contact, email, user_id: user.user_id };

      sendBtn.disabled = true;
      sendBtn.innerHTML = `<span>⏳</span> Generating OTP...`;

      try {
        // Step 1: Request OTP from backend API
        const res = await apiRequest("/api/doctors/send-otp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pendingDoctorData)
        });

        pendingDoctorToken = res.doctor_token;
        const otpCode = res.demo_otp || res.otp;

        // Step 2: Send OTP via Resend.com API
        let resendResult = null;
        if (otpCode && typeof sendDoctorOtpViaResend === "function") {
          sendBtn.innerHTML = `<span>📨</span> Delivering OTP via Resend...`;
          resendResult = await sendDoctorOtpViaResend({
            email,
            name,
            otp: otpCode
          });
        }

        // Step 3: Populate and display Modal
        const targetEmailEl = document.getElementById("modalTargetEmail");
        if (targetEmailEl) targetEmailEl.textContent = email;

        const noticeEl = document.getElementById("modalNoticeAlert");
        const errorEl = document.getElementById("modalErrorAlert");
        const resendSuccessEl = document.getElementById("modalResendSuccessAlert");
        const inputEl = document.getElementById("doctorOtpInput");

        if (errorEl) errorEl.hidden = true;
        if (inputEl) inputEl.value = "";

        if (resendResult && resendResult.success) {
          if (resendSuccessEl) {
            resendSuccessEl.hidden = false;
            resendSuccessEl.innerHTML = `✅ <strong>Sent via Resend:</strong> Verification OTP delivered to <strong>${escapeHtml(email)}</strong>.`;
          }
          if (noticeEl) noticeEl.hidden = true;
        } else if (resendResult && !resendResult.success) {
          if (resendSuccessEl) resendSuccessEl.hidden = true;
          if (noticeEl) {
            noticeEl.hidden = false;
            noticeEl.innerHTML = `⚠️ <strong>Resend Notice:</strong> ${escapeHtml(resendResult.error || "Could not dispatch via Resend.")}`;
          }
        } else if (noticeEl) {
          noticeEl.hidden = true;
        }

        if (otpModal) {
          otpModal.show();
          setTimeout(() => { if (inputEl) inputEl.focus(); }, 400);
        }
      } catch (err) {
        showPageAlert(err.message || "Failed to send doctor OTP.", "danger");
      } finally {
        sendBtn.disabled = false;
        sendBtn.innerHTML = `<span>📧</span> Send OTP &amp; Add Doctor`;
      }
    });
  }

  /**
   * Initialize OTP verification and Resend OTP buttons
   */
  function initOtpHandlers() {
    const verifyBtn = document.getElementById("btnVerifyDoctorOtp");
    const resendBtn = document.getElementById("btnResendDoctorOtp");

    if (verifyBtn) {
      verifyBtn.addEventListener("click", async () => {
        const otpInput = document.getElementById("doctorOtpInput");
        const errorEl = document.getElementById("modalErrorAlert");
        const otpVal = otpInput ? otpInput.value.trim() : "";

        if (!otpVal || otpVal.length < 4) {
          if (errorEl) {
            errorEl.hidden = false;
            errorEl.textContent = "Please enter the valid 6-digit OTP code.";
          }
          return;
        }

        verifyBtn.disabled = true;
        verifyBtn.textContent = "Verifying...";

        try {
          const res = await apiRequest("/api/doctors/verify-otp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              doctor_token: pendingDoctorToken,
              otp: otpVal
            })
          });

          if (otpModal) otpModal.hide();
          showPageAlert(res.message || "Doctor verified and added successfully!", "success");

          // Reset form fields
          const nameEl = document.getElementById("docName");
          const genderEl = document.getElementById("docGender");
          const specEl = document.getElementById("docSpecialization");
          const contactEl = document.getElementById("docContact");
          const emailEl = document.getElementById("docEmail");

          if (nameEl) nameEl.value = "";
          if (genderEl) genderEl.value = "";
          if (specEl) specEl.value = "";
          if (contactEl) contactEl.value = "";
          if (emailEl) emailEl.value = "";

          pendingDoctorToken = null;
          pendingDoctorData = null;

          await loadDoctors();
        } catch (err) {
          if (errorEl) {
            errorEl.hidden = false;
            errorEl.textContent = err.message || "OTP verification failed. Please try again.";
          }
        } finally {
          verifyBtn.disabled = false;
          verifyBtn.textContent = "✓ Verify & Add Doctor";
        }
      });
    }

    if (resendBtn) {
      resendBtn.addEventListener("click", async () => {
        if (!pendingDoctorData) return;
        resendBtn.disabled = true;
        resendBtn.textContent = "Resending via Resend...";

        try {
          const res = await apiRequest("/api/doctors/send-otp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(pendingDoctorData)
          });

          pendingDoctorToken = res.doctor_token;
          const otpCode = res.demo_otp || res.otp;

          const noticeEl = document.getElementById("modalNoticeAlert");
          const errorEl = document.getElementById("modalErrorAlert");
          const resendSuccessEl = document.getElementById("modalResendSuccessAlert");
          if (errorEl) errorEl.hidden = true;

          let resendResult = null;
          if (otpCode && typeof sendDoctorOtpViaResend === "function") {
            resendResult = await sendDoctorOtpViaResend({
              email: pendingDoctorData.email,
              name: pendingDoctorData.name,
              otp: otpCode
            });
          }

          if (resendResult && resendResult.success) {
            if (resendSuccessEl) {
              resendSuccessEl.hidden = false;
              resendSuccessEl.innerHTML = `✅ <strong>Sent via Resend:</strong> New OTP delivered to <strong>${escapeHtml(pendingDoctorData.email)}</strong>.`;
            }
            if (noticeEl) noticeEl.hidden = true;
          } else if (resendResult && !resendResult.success) {
            if (resendSuccessEl) resendSuccessEl.hidden = true;
            if (noticeEl) {
              noticeEl.hidden = false;
              noticeEl.innerHTML = `⚠️ <strong>Resend Notice:</strong> ${escapeHtml(resendResult.error || "Email delivery failed.")}`;
            }
          }
        } catch (err) {
          const errorEl = document.getElementById("modalErrorAlert");
          if (errorEl) {
            errorEl.hidden = false;
            errorEl.textContent = err.message || "Could not resend OTP.";
          }
        } finally {
          resendBtn.disabled = false;
          resendBtn.textContent = "🔄 Resend OTP";
        }
      });
    }
  }

  /**
   * Resend.com Settings Modal configuration
   */
  function initResendSettingsModal() {
    const resendConfigModalEl = document.getElementById("resendConfigModal");
    if (resendConfigModalEl && typeof getResendConfig === "function") {
      const inputApiKey = document.getElementById("inputResendApiKey");
      const inputFromEmail = document.getElementById("inputResendFromEmail");
      const btnSaveResend = document.getElementById("btnSaveResendConfig");
      const btnToggleKey = document.getElementById("btnToggleResendKey");
      const resendAlert = document.getElementById("resendConfigAlert");

      resendConfigModalEl.addEventListener("show.bs.modal", () => {
        const cfg = getResendConfig();
        if (inputApiKey) inputApiKey.value = cfg.apiKey || "";
        if (inputFromEmail) inputFromEmail.value = cfg.fromEmail || "";
        if (resendAlert) resendAlert.hidden = true;
      });

      if (btnToggleKey && inputApiKey) {
        btnToggleKey.addEventListener("click", () => {
          if (inputApiKey.type === "password") {
            inputApiKey.type = "text";
            btnToggleKey.textContent = "🔒";
          } else {
            inputApiKey.type = "password";
            btnToggleKey.textContent = "👁️";
          }
        });
      }

      if (btnSaveResend) {
        btnSaveResend.addEventListener("click", () => {
          const apiKey = inputApiKey ? inputApiKey.value.trim() : "";
          const fromEmail = inputFromEmail ? inputFromEmail.value.trim() : "";
          saveResendConfig(apiKey, fromEmail);

          if (resendAlert) {
            resendAlert.hidden = false;
            resendAlert.className = "alert alert-success py-2 small mb-3";
            resendAlert.textContent = "✓ Resend settings saved successfully!";
            setTimeout(() => { resendAlert.hidden = true; }, 3000);
          }
        });
      }
    }
  }

  /**
   * Global delete doctor action with confirmation
   */
  window.deleteDoctor = async function (doctorId) {
    if (!confirm("Are you sure you want to delete this doctor from the registry?")) return;

    try {
      const res = await apiRequest(`/api/doctors/${doctorId}`, {
        method: "DELETE",
        headers: getAdminHeaders()
      });

      showPageAlert(res.message || "Doctor deleted successfully.", "info");
      await loadDoctors();
    } catch (err) {
      alert(err.message || "Failed to delete doctor.");
    }
  };

  window.removeUnverifiedDoctorAccount = async function (doctorId, doctorName, defaultReason = "") {
    let trimmed = (defaultReason || "").trim();
    if (!trimmed) {
      const reason = prompt(
        `Remove ${doctorName || "this doctor"}'s account?\n\nEnter the rejection / removal reason (this will be emailed to the doctor and their account will be permanently deleted):`,
        "Submitted documents could not be verified by Admin."
      );
      if (reason === null) return;
      trimmed = reason.trim();
    } else {
      if (!confirm(`Permanently remove ${doctorName || "this doctor"}'s account with reason:\n"${trimmed}"?`)) return;
    }
    if (!trimmed) {
      alert("A reason is required to remove the doctor's account.");
      return;
    }
    try {
      const res = await apiRequest(`/api/doctors/${doctorId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", ...getAdminHeaders() },
        body: JSON.stringify({ reason: trimmed, send_email: true })
      });
      showPageAlert(res.message || "Doctor account removed and email sent.", "warning");
      const modalEl = document.getElementById("docPreviewModal");
      if (modalEl && window.bootstrap && window.bootstrap.Modal) {
        const inst = window.bootstrap.Modal.getInstance(modalEl) || window.bootstrap.Modal.getOrCreateInstance(modalEl);
        if (inst) inst.hide();
      }
      await Promise.all([loadAdminDoctorDocuments(), loadDoctors()]);
    } catch (err) {
      const alertEl = document.getElementById("docDecisionAlert");
      if (alertEl) {
        alertEl.textContent = err.message || "Failed to remove doctor account.";
        alertEl.hidden = false;
      } else {
        alert(err.message || "Failed to remove doctor account.");
      }
    }
  };
  function showPageAlert(message, type = "success") {
    const alertEl = document.getElementById("doctorAlert");
    if (!alertEl) return;
    alertEl.hidden = false;
    alertEl.className = `alert alert-${type} mb-4 shadow-sm border`;
    alertEl.innerHTML = `
      <div class="d-flex align-items-center justify-content-between">
        <span>${escapeHtml(message)}</span>
        <button type="button" class="btn-close" aria-label="Close" onclick="this.closest('.alert').hidden=true;"></button>
      </div>
    `;
    setTimeout(() => { alertEl.hidden = true; }, 6000);
  }

  /**
   * HTML entity escaping
   */
  function escapeHtml(text) {
    if (!text) return "";
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // =========================================================================
  // DOCTOR DOCUMENT VERIFICATION PANEL (ADMIN)
  // =========================================================================
  const DOC_LABELS = {
    degree_cert: "Doctor Degree / Qualification",
    medical_reg_cert: "Medical Registration Certificate",
    id_proof: "Identity Proof (Aadhaar / PAN / Passport)",
    clinic_cert: "Hospital / Clinic Certificate"
  };
  let activePreviewDoc = null;

  function getAdminHeaders() {
    const token = localStorage.getItem("adminToken") || "";
    const role = localStorage.getItem("adminRole") || "admin";
    return {
      Accept: "application/json",
      "X-Admin-Role": role,
      "X-Admin-Token": token
    };
  }

  function docBadgeHtml(status) {
    const s = (status || "Pending Verification").toLowerCase();
    if (s === "verified") return `<span class="badge bg-success-subtle text-success border border-success-subtle">✓ Verified</span>`;
    if (s === "rejected") return `<span class="badge bg-danger-subtle text-danger border border-danger-subtle">✕ Rejected</span>`;
    if (s.includes("resub")) return `<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">↻ Resubmission Required</span>`;
    return `<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">⏳ Pending Verification</span>`;
  }

  window.loadAdminDoctorDocuments = async function () {
    const container = document.getElementById("adminDocDocsBody");
    if (!container) return;
    container.innerHTML = `<div class="text-center text-muted py-4"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Loading doctor documents...</div>`;
    try {
      const resp = await fetch("/api/admin/doctor-documents", {
        method: "GET",
        credentials: "include",
        headers: getAdminHeaders()
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const doctors = (data && Array.isArray(data.doctors)) ? data.doctors : [];
      if (doctors.length === 0) {
        container.innerHTML = `<div class="text-center text-muted py-4">No registered doctors found.</div>`;
        return;
      }

      container.innerHTML = doctors.map((doc) => {
        const docList = Array.isArray(doc.documents) ? doc.documents : [];
        const docByType = new Map(docList.map((d) => [d.doc_type, d]));
        const requiredTypes = ["degree_cert", "medical_reg_cert", "id_proof"];

        const rowsHtml = requiredTypes.map((t) => {
          const item = docByType.get(t);
          const label = DOC_LABELS[t] || t;
          if (!item) {
            return `
              <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 p-2 rounded-3 border bg-light">
                <div>
                  <div class="fw-bold small text-dark">${escapeHtml(label)}</div>
                  <div class="text-muted" style="font-size: 11.5px;">Not uploaded yet</div>
                </div>
                <span class="badge bg-secondary-subtle text-secondary border">Missing</span>
              </div>`;
          }
          const uploadedStr = item.uploaded_at ? new Date(item.uploaded_at).toLocaleString("en-IN") : "—";
          const verifiedStr = item.verified_at ? new Date(item.verified_at).toLocaleString("en-IN") : "—";
          return `
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 p-2 rounded-3 border bg-white">
              <div style="min-width: 0; flex: 1 1 240px;">
                <div class="fw-bold small text-dark">${escapeHtml(label)}</div>
                <div class="text-muted text-truncate" style="font-size: 11.5px;">
                  📄 ${escapeHtml(item.file_name)} • Uploaded: ${escapeHtml(uploadedStr)} ${item.verified_at ? `• Verified: ${escapeHtml(verifiedStr)}` : ""}
                </div>
                ${item.rejection_remarks ? `<div class="text-danger small mt-1"><strong>Remarks:</strong> ${escapeHtml(item.rejection_remarks)}</div>` : ""}
              </div>
              <div class="d-flex align-items-center gap-2 flex-wrap">
                ${docBadgeHtml(item.status)}
                <button type="button" class="btn btn-sm btn-outline-primary fw-semibold" onclick='window.openDocPreviewModal(${JSON.stringify(item).replace(/'/g, "&#39;")}, ${JSON.stringify(doc.name).replace(/'/g, "&#39;")})'>
                  👁️ Preview / Verify
                </button>
              </div>
            </div>`;
        }).join("");

        return `
          <div class="border rounded-4 p-3 mb-3 bg-white shadow-sm">
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3 pb-2 border-bottom">
              <div>
                <strong class="text-dark fs-6">
                  ${escapeHtml(doc.name)}
                  ${doc.verification_status === "Verified"
                    ? `<span title="Verified Doctor" style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:#0875F9;color:#fff;font-size:11px;font-weight:800;margin-left:4px;vertical-align:middle;">✓</span>`
                    : ""}
                </strong>
                <span class="text-muted small ms-2">${escapeHtml(doc.specialization || "")} • ${escapeHtml(doc.email || "")}</span>
              </div>
              <div class="d-flex flex-wrap align-items-center gap-2">
                ${doc.verification_status === "Verified"
                  ? `<span class="badge bg-success px-3 py-2">✓ Verified Doctor (3/3 Docs Approved)</span>`
                  : `<span class="badge bg-warning text-dark px-3 py-2">${escapeHtml(doc.verification_status || "Pending Verification")}</span>`}
                <button type="button" class="btn btn-sm btn-outline-danger fw-bold" onclick="window.removeUnverifiedDoctorAccount(${doc.doctor_id}, '${escapeHtml(doc.name).replace(/'/g, "\\'")}')">
                  🗑️ Remove Account
                </button>
              </div>
            </div>
            <div class="d-flex flex-column gap-2">${rowsHtml}</div>
          </div>`;
      }).join("");
    } catch (err) {
      container.innerHTML = `<div class="alert alert-danger mb-0">Unable to load doctor verification documents (${escapeHtml(err.message)}).</div>`;
    }
  };

  window.openDocPreviewModal = async function (item, doctorName) {
    activePreviewDoc = item;
    const titleEl = document.getElementById("docPreviewTitle");
    const fileEl = document.getElementById("docPreviewFileName");
    const upEl = document.getElementById("docPreviewUploadedAt");
    const verEl = document.getElementById("docPreviewVerifiedAt");
    const badgeEl = document.getElementById("docPreviewStatusBadge");
    const remEl = document.getElementById("docDecisionRemarks");
    const alertEl = document.getElementById("docDecisionAlert");
    const box = document.getElementById("docPreviewContainer");

    if (titleEl) titleEl.textContent = `${doctorName} — ${DOC_LABELS[item.doc_type] || item.doc_type}`;
    if (fileEl) fileEl.textContent = item.file_name || "—";
    if (upEl) upEl.textContent = item.uploaded_at ? new Date(item.uploaded_at).toLocaleString("en-IN") : "—";
    if (verEl) verEl.textContent = item.verified_at ? new Date(item.verified_at).toLocaleString("en-IN") : "Not verified yet";
    if (badgeEl) badgeEl.outerHTML = `<span id="docPreviewStatusBadge">${docBadgeHtml(item.status)}</span>`;
    if (remEl) remEl.value = item.rejection_remarks || "";
    if (alertEl) alertEl.hidden = true;
    if (box) box.innerHTML = `<div class="text-muted">Loading secure document preview...</div>`;

    const modalEl = document.getElementById("docPreviewModal");
    if (modalEl && window.bootstrap && window.bootstrap.Modal) {
      window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }

    try {
      const resp = await fetch(`/api/admin/doctor-documents/preview?doc_id=${encodeURIComponent(item.doc_id)}`, {
        method: "GET",
        credentials: "include",
        headers: getAdminHeaders()
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const mime = (item.mime_type || blob.type || "").toLowerCase();
      if (mime.includes("pdf")) {
        box.innerHTML = `<iframe src="${objUrl}" style="width:100%;height:440px;border:none;" title="PDF Preview"></iframe>`;
      } else {
        box.innerHTML = `<img src="${objUrl}" alt="Document Preview" style="max-width:100%;max-height:440px;object-fit:contain;">`;
      }
    } catch (err) {
      if (box) box.innerHTML = `<div class="text-danger p-3">Preview unavailable: ${escapeHtml(err.message)}</div>`;
    }
  };

  async function submitDocDecision(decision) {
    if (!activePreviewDoc) {
      const alertEl = document.getElementById("docDecisionAlert");
      if (alertEl) {
        alertEl.textContent = "No document selected. Close and reopen the preview modal.";
        alertEl.hidden = false;
      }
      return;
    }
    const remEl = document.getElementById("docDecisionRemarks");
    const alertEl = document.getElementById("docDecisionAlert");
    const remarks = remEl ? remEl.value.trim() : "";

    if ((decision === "reject" || decision === "resubmit") && !remarks) {
      if (alertEl) {
        alertEl.textContent = "Please enter rejection or resubmission remarks above before clicking Reject or Request Resubmission.";
        alertEl.hidden = false;
      }
      if (remEl) remEl.focus();
      return;
    }

    const actionBtns = ["btnDocApprove", "btnDocReject", "btnDocRequestResubmit", "btnDocRemoveAccount"]
      .map(id => document.getElementById(id))
      .filter(Boolean);
    actionBtns.forEach(b => { b.disabled = true; });
    if (alertEl) alertEl.hidden = true;

    try {
      const resp = await fetch("/api/admin/doctor-documents/verify", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...getAdminHeaders()
        },
        body: JSON.stringify({
          doc_id: activePreviewDoc.doc_id,
          action_type: decision,
          remarks
        })
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.success) throw new Error(data.message || `Action failed (HTTP ${resp.status})`);

      const modalEl = document.getElementById("docPreviewModal");
      if (modalEl && window.bootstrap && window.bootstrap.Modal) {
        window.bootstrap.Modal.getOrCreateInstance(modalEl).hide();
      }
      showPageAlert(data.message || "Document verification updated.", decision === "approve" ? "success" : "warning");
      await Promise.all([loadAdminDoctorDocuments(), loadDoctors()]);
    } catch (err) {
      if (alertEl) {
        alertEl.textContent = err.message || "Verification request failed.";
        alertEl.hidden = false;
      }
    } finally {
      actionBtns.forEach(b => { b.disabled = false; });
    }
  }

  function bindDocVerificationModalHandlers() {
    const btnApprove = document.getElementById("btnDocApprove");
    const btnReject = document.getElementById("btnDocReject");
    const btnResubmit = document.getElementById("btnDocRequestResubmit");
    const btnRemoveAcc = document.getElementById("btnDocRemoveAccount");
    if (btnApprove && !btnApprove.dataset.bound) {
      btnApprove.dataset.bound = "1";
      btnApprove.addEventListener("click", () => submitDocDecision("approve"));
    }
    if (btnReject && !btnReject.dataset.bound) {
      btnReject.dataset.bound = "1";
      btnReject.addEventListener("click", () => submitDocDecision("reject"));
    }
    if (btnResubmit && !btnResubmit.dataset.bound) {
      btnResubmit.dataset.bound = "1";
      btnResubmit.addEventListener("click", () => submitDocDecision("resubmit"));
    }
    if (btnRemoveAcc && !btnRemoveAcc.dataset.bound) {
      btnRemoveAcc.dataset.bound = "1";
      btnRemoveAcc.addEventListener("click", () => {
        if (!activePreviewDoc) return;
        const remEl = document.getElementById("docDecisionRemarks");
        const reason = remEl ? remEl.value.trim() : "";
        const titleText = (document.getElementById("docPreviewTitle")?.textContent || "").split("—")[0].trim();
        window.removeUnverifiedDoctorAccount(activePreviewDoc.doctor_id, titleText, reason);
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      bindDocVerificationModalHandlers();
      if (typeof window.loadAdminDoctorDocuments === "function") {
        window.loadAdminDoctorDocuments();
      }
    });
  } else {
    bindDocVerificationModalHandlers();
    if (typeof window.loadAdminDoctorDocuments === "function") {
      window.loadAdminDoctorDocuments();
    }
  }

})();
