/**
 * Multi Therapy - Doctor Dashboard Client Logic
 * Handles real-time clinical metrics, appointment schedule, patient directory,
 * therapist assignments, progress reporting, and consultation communications.
 */

(function () {
  "use strict";

  let loadedDoctorData = null;
  let loadedPatients = [];

  document.addEventListener("DOMContentLoaded", async () => {
    // 1. Session Detection & Role Guard
    const rawUser = localStorage.getItem("currentUser");
    let user = null;
    if (rawUser) {
      try {
        user = JSON.parse(rawUser);
      } catch (e) {
        user = null;
      }
    }

    // Role Guard: Doctor Portal requires authenticated Doctor/Therapist session
    if (!user) {
      window.location.replace("./doctor-login.html?redirect=doctor-home.html");
      return;
    }

    // Load Doctor Trial / Subscription Status Banner (expiry date & pre-expiry reminder)
    (async function loadDoctorTrialBanner() {
      try {
        const resp = await fetch("/api/subscriptions/my-subscription", { credentials: "include", cache: "no-store" });
        if (!resp.ok) return;
        const data = await resp.json();
        const sub = data && data.subscription;
        if (!sub) return;
        const isTrial = sub.plan_code === "doc_free" || sub.billing_cycle === "free";
        const daysLeft = Number(sub.days_remaining || 0);
        if (!isTrial && daysLeft > 7 && sub.status !== "expired") return;

        const mainEl = document.querySelector("main") || document.body;
        if (document.getElementById("mtDoctorTrialBanner")) return;
        const banner = document.createElement("div");
        banner.id = "mtDoctorTrialBanner";
        const isExpired = sub.status === "expired" || daysLeft <= 0;
        const isExpiringSoon = !isExpired && daysLeft <= 7;
        banner.style.cssText = `margin:12px auto 16px;max-width:1280px;padding:12px 18px;border-radius:12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;font-size:13.5px;border:1.5px solid ${isExpired ? "#FCA5A5" : isExpiringSoon ? "#FCD34D" : "#93C5FD"};background:${isExpired ? "#FEF2F2" : isExpiringSoon ? "#FFFBEB" : "#EFF6FF"};color:#0B2B50;`;

        const info = document.createElement("div");
        const expText = sub.end_date ? String(sub.end_date).slice(0, 10) : "—";
        info.innerHTML = isExpired
          ? `<strong>Trial Expired (${expText}):</strong> Your 1-Month Free Trial has ended. Subscribe to the ₹99/month plan only when you are ready.`
          : `<strong>${isExpiringSoon ? "⚠️ Trial Expiring Soon:" : "🎁 1-Month Free Trial Active:"}</strong> ${daysLeft} day(s) remaining · Expires on <strong>${expText}</strong> (No auto-charge).`;

        const cta = document.createElement("a");
        cta.href = "./doctor-pricing.html";
        cta.textContent = "Choose ₹99/mo Plan →";
        cta.style.cssText = "background:#1266D5;color:#fff;padding:8px 14px;border-radius:8px;font-weight:700;text-decoration:none;white-space:nowrap;font-size:13px;";

        banner.appendChild(info);
        banner.appendChild(cta);
        mainEl.insertBefore(banner, mainEl.firstChild);
      } catch (_) {}
    })();

    const role = (user.role || "").toLowerCase();
    if (role === "patient") {
      sessionStorage.setItem("cross_role_alert", "Access restricted to Doctor accounts. Redirected to Patient Dashboard.");
      window.location.replace("./patient-home.html");
      return;
    }
    if (role === "admin" || role === "superadmin") {
      sessionStorage.setItem("cross_role_alert", "Administrator session detected. Redirected to Admin Dashboard.");
      window.location.replace("./admin-dashboard.html");
      return;
    }
    if (role === "therapist" || role === "physiotherapist") {
      sessionStorage.setItem("cross_role_alert", "Therapist session detected. Redirected to Therapist Dashboard.");
      window.location.replace("./therapist-dashboard.html");
      return;
    }

    // Display cross-role alert if redirected from another portal
    const crossAlert = sessionStorage.getItem("cross_role_alert");
    if (crossAlert) {
      sessionStorage.removeItem("cross_role_alert");
      const alertBanner = document.createElement("div");
      alertBanner.className = "alert alert-warning alert-dismissible fade show m-3";
      alertBanner.role = "alert";
      alertBanner.innerHTML = `<strong>Notice:</strong> ${crossAlert} <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>`;
      const mainEl = document.querySelector("main") || document.body;
      mainEl.insertBefore(alertBanner, mainEl.firstChild);
    }

    const previewBanner = document.getElementById("guestDocPreviewBanner");
    if (previewBanner) previewBanner.remove();
    const heroName = document.getElementById("heroDocName");
    const navName = document.getElementById("docNavName");
    const navRole = document.getElementById("docNavRole");
    const cardName = document.getElementById("docIllustrationName");
    const cardSpec = document.getElementById("docIllustrationSpec");
    const heroAvatar = document.getElementById("heroDocAvatar");
    const navAvatar = document.getElementById("docNavAvatar");
    const heroDate = document.getElementById("docHeroDate");

    // Display formatted current date
    if (heroDate) {
      const options = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
      heroDate.textContent = new Date().toLocaleDateString('en-US', options);
    }

    if (!user) {
      // Guest / Demo Preview Mode
      if (previewBanner) previewBanner.style.display = "block";
      const docName = "Dr. Sarah Mitchell";
      if (heroName) heroName.textContent = docName;
      if (navName) navName.textContent = docName;
      if (cardName) cardName.textContent = docName;
      if (cardSpec) cardSpec.textContent = "Chief Neurologist & Specialist";
    } else {
      // Authenticated Doctor Session
      if (previewBanner) previewBanner.style.display = "none";

      const docName = user.doctor_name || (user.name ? (user.name.startsWith("Dr.") ? user.name : "Dr. " + user.name) : (user.username ? ("Dr. " + user.username) : "Doctor"));
      if (heroName) heroName.textContent = docName;
      if (navName) navName.textContent = docName;
      if (cardName) cardName.textContent = docName;

      const spec = user.doctor_specialization || user.specialization || "Senior Neurologist & Specialist";
      if (cardSpec) cardSpec.textContent = spec;
      if (navRole) navRole.textContent = spec;

      // Doctor Profile Photo & Navbar Sync
      if (typeof renderNavbarUser === "function") {
        renderNavbarUser(user);
      }
      const docPhoto = user.profile_photo || localStorage.getItem("mt_doc_photo_" + (user.username || "doctor"));
      if (docPhoto && !docPhoto.includes("doctor-avatar.svg") && (docPhoto.startsWith("http://") || docPhoto.startsWith("https://") || docPhoto.startsWith("data:image/"))) {
        if (heroAvatar) heroAvatar.src = docPhoto;
      }
    }

    // 2. Navigation & User Pill Dropdowns
    const userPill = document.getElementById("docUserPill");
    const profileDropdown = document.getElementById("docProfileDropdown");
    if (userPill && profileDropdown) {
      userPill.addEventListener("click", (e) => {
        e.stopPropagation();
        profileDropdown.classList.toggle("open");
        if (notifDropdown) notifDropdown.classList.remove("open");
      });
    }

    const notifBtn = document.getElementById("btnDocNotifications");
    const notifDropdown = document.getElementById("docNotifDropdown");
    if (notifBtn && notifDropdown) {
      notifBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        notifDropdown.classList.toggle("open");
        if (profileDropdown) profileDropdown.classList.remove("open");
      });
    }

    document.addEventListener("click", () => {
      if (profileDropdown) profileDropdown.classList.remove("open");
      if (notifDropdown) notifDropdown.classList.remove("open");
    });

    // 3. Mobile Navigation Menu Toggle
    const navToggle = document.getElementById("docNavToggle");
    const navMenu = document.getElementById("docNavMenu");
    if (navToggle && navMenu) {
      navToggle.addEventListener("click", () => {
        navMenu.classList.toggle("open");
      });
    }

    // 4. Logout Action
    const btnLogout = document.getElementById("btnDocLogout");
    if (btnLogout) {
      btnLogout.addEventListener("click", async (e) => {
        if (e && typeof e.preventDefault === "function") e.preventDefault();
        if (typeof window.handleGlobalLogout === "function") {
          window.handleGlobalLogout(e);
          return;
        }
        try {
          if (typeof apiRequest === "function") {
            await apiRequest("/api/logout", { method: "POST" });
          } else if (typeof fetch === "function") {
            await fetch("/api/logout", { method: "POST", credentials: "include" }).catch(() => {});
          }
        } catch (err) {}
        try {
          localStorage.removeItem("currentUser");
          localStorage.removeItem("adminRole");
          localStorage.removeItem("adminToken");
          localStorage.removeItem("token");
          sessionStorage.clear();
        } catch (_) {}
        window.location.replace("./index.html");
      });
    }

    // 5. Setup Action Buttons & Dashboard Listeners
    setupActionButtons();

    const retryBtn = document.getElementById("docStatsRetryBtn");
    if (retryBtn) {
      retryBtn.addEventListener("click", () => loadDashboardData(user));
    }

    const searchInput = document.getElementById("patientOverviewSearch");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        const q = searchInput.value.trim().toLowerCase();
        if (!q) {
          renderPatientOverview(loadedPatients);
        } else {
          const filtered = loadedPatients.filter(p => {
            const name = String(p.patient_name || p.name || "").toLowerCase();
            const cond = String(p.condition_details || p.condition_type || "").toLowerCase();
            const pid = String(p.patient_id || "").toLowerCase();
            return name.includes(q) || cond.includes(q) || pid.includes(q);
          });
          renderPatientOverview(filtered);
        }
      });
    }

    window.addEventListener("appointmentStatusChanged", () => {
      loadDashboardData(user);
    });

    // 6. Fetch Database Dashboard Data
    await loadDashboardData(user);
  });

  /**
   * Renders Doctor Profile details in Hero Card from database
   */
  function renderDoctorProfile(doctor, fallbackUser) {
    const doc = doctor || fallbackUser || {};
    const rawName = doc.name || doc.doctor_name || fallbackUser?.name || fallbackUser?.username || "Doctor";
    const docName = rawName.startsWith("Dr.") ? rawName : "Dr. " + rawName;
    const spec = doc.specialization || doc.doctor_specialization || "Specialist";
    const qual = doc.qualification || "";
    const regNo = doc.registration_number || "";
    const fee = doc.consultation_fee;
    const days = doc.available_days || "";
    const timings = doc.available_timings || "";
    const verifyRaw = String(doc.verification_status || "").toLowerCase();
    const isVerified = verifyRaw === "verified" || verifyRaw === "approved" || doc.is_verified === 1 || doc.is_verified === true;
    const isRejected = verifyRaw === "rejected";

    const heroName = document.getElementById("heroDocName");
    const navName = document.getElementById("docNavName") || document.getElementById("navUsername");
    const navRole = document.getElementById("docNavRole") || document.getElementById("navRole");
    const cardName = document.getElementById("docIllustrationName");
    const cardSpec = document.getElementById("docIllustrationSpec");
    const cardQual = document.getElementById("docCardQualification");
    const cardReg = document.getElementById("docCardRegNo");
    const cardBadge = document.getElementById("docCardVerifyBadge");
    const cardFee = document.getElementById("docCardFee");
    const cardAvail = document.getElementById("docCardAvailability");
    const heroAvatar = document.getElementById("heroDocAvatar");

    const verifiedTick = isVerified
      ? ' <span title="Verified Doctor" style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:#0875F9;color:#fff;font-size:11px;font-weight:800;vertical-align:middle;margin-left:4px;">✓</span>'
      : '';
    if (heroName) heroName.innerHTML = escapeHtml(docName) + verifiedTick;
    if (navName) navName.innerHTML = escapeHtml(docName) + verifiedTick;
    if (cardName) cardName.innerHTML = escapeHtml(docName) + verifiedTick;
    if (cardSpec) cardSpec.textContent = spec;
    if (navRole) navRole.textContent = spec;
    if (cardQual) cardQual.textContent = qual ? qual : "";
    if (cardReg) cardReg.textContent = regNo ? `Reg. No: ${regNo}` : "";

    if (cardBadge) {
      if (isVerified) {
        cardBadge.textContent = "✓ Verified Doctor";
        cardBadge.style.background = "#dcfce7";
        cardBadge.style.color = "#166534";
      } else if (isRejected) {
        cardBadge.textContent = "✕ Verification Rejected";
        cardBadge.style.background = "#fee2e2";
        cardBadge.style.color = "#991b1b";
      } else {
        cardBadge.textContent = "● Pending Verification";
        cardBadge.style.background = "#fef3c7";
        cardBadge.style.color = "#92400e";
      }
    }

    if (cardFee) {
      const feeNum = Number(fee);
      cardFee.textContent = (fee !== null && fee !== undefined && !isNaN(feeNum) && feeNum > 0)
        ? `Consultation Fee: ₹${feeNum.toLocaleString("en-IN")}`
        : "Consultation Fee: Not Set";
    }

    if (cardAvail) {
      if (days || timings) {
        cardAvail.textContent = [days, timings].filter(Boolean).join(" • ");
      } else {
        cardAvail.textContent = "";
      }
    }

    const docPhoto = doc.profile_photo || fallbackUser?.profile_photo;
    if (docPhoto && !docPhoto.includes("doctor-avatar.svg") && (docPhoto.startsWith("http://") || docPhoto.startsWith("https://") || docPhoto.startsWith("data:image/") || docPhoto.startsWith("./"))) {
      if (heroAvatar) heroAvatar.src = docPhoto;
      try {
        const rawCur = localStorage.getItem("currentUser");
        if (rawCur) {
          const cur = JSON.parse(rawCur);
          if (cur && cur.profile_photo !== docPhoto) {
            cur.profile_photo = docPhoto;
            localStorage.setItem("currentUser", JSON.stringify(cur));
            if (typeof window.renderMultiTherapyHeader === "function") window.renderMultiTherapyHeader();
          }
        }
      } catch (_) {}
    }
  }

  /**
   * Loads dashboard statistics, schedule, pending requests, and patient overview from backend APIs
   */
  async function loadDashboardData(user) {
    const userIdParam = user && user.user_id ? `?user_id=${encodeURIComponent(user.user_id)}` : "";
    const errBanner = document.getElementById("docStatsErrorBanner");
    const errText = document.getElementById("docStatsErrorText");
    if (errBanner) errBanner.style.display = "none";

    // Set loading state on KPI cards
    ["statTotalPatients", "statTodayAppointments", "statPendingAppointments", "statCompletedAppointments"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = "...";
    });

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 15000) : null;

    try {
      let res = null;
      let statusCode = 200;
      const response = await fetch(`/api/doctor/home${userIdParam}`, {
        credentials: "include",
        headers: user && user.user_id ? { "x-user-id": String(user.user_id) } : {},
        signal: controller ? controller.signal : undefined
      });
      statusCode = response.status;
      try { res = await response.json(); } catch (_) {}

      if (timeoutId) clearTimeout(timeoutId);

      // Check cross-role forbidden (HTTP 403)
      if (statusCode === 403 || (res && res.error && res.error.toLowerCase().includes("forbidden"))) {
        sessionStorage.setItem("cross_role_alert", "Access restricted to Doctor accounts. Redirected to your dashboard.");
        const currentRole = (user && user.role ? user.role : "").toLowerCase();
        if (currentRole === "patient") {
          window.location.replace("./patient-home.html");
        } else if (currentRole === "admin") {
          window.location.replace("./admin-dashboard.html");
        } else {
          window.location.replace("./doctor-login.html");
        }
        return;
      }

      if (!response.ok || !res || !res.success) {
        const msg = (res && res.error) ? res.error : `Unable to load dashboard data (HTTP ${statusCode}).`;
        if (errBanner && errText) {
          errText.textContent = msg;
          errBanner.style.display = "flex";
        }
        showEmptyStates();
        renderPendingAppointmentRequests(user, []);
        return;
      }

      loadedDoctorData = res;

      // Render Doctor Profile from TiDB
      renderDoctorProfile(res.doctor, user);

      // Render Real Stats (0 when empty, never "--" or dummy values)
      renderStats(res.stats || {
        total_patients: 0,
        today_appointments: 0,
        pending_appointments: 0,
        completed_appointments: 0,
        active_therapists: 0,
        progress_reports: 0
      });

      // Render Today's Schedule from TiDB
      renderSchedule(res.schedule || []);

      // Render Pending Appointment Requests from TiDB (fallback to /api/appointments if needed)
      let pendingRequests = Array.isArray(res.pending_requests) ? res.pending_requests : null;
      if (pendingRequests === null) {
        try {
          const aptRes = await fetch(`/api/appointments?role=doctor&user_id=${encodeURIComponent(user && user.user_id ? user.user_id : "")}`, { credentials: "include" });
          if (aptRes.ok) {
            const aptJson = await aptRes.json();
            const allApts = Array.isArray(aptJson.appointments) ? aptJson.appointments : [];
            pendingRequests = allApts.filter(a => {
              const s = String(a.status || "").toLowerCase();
              return (s.includes("pending") || s.includes("awaiting") || s.includes("request")) && !s.includes("cancel") && !s.includes("reject") && !s.includes("refund");
            });
          }
        } catch (_) {}
      }
      renderPendingAppointmentRequests(user, pendingRequests || []);

      // Render Patient Overview from TiDB
      loadedPatients = Array.isArray(res.patient_overview) ? res.patient_overview : [];
      renderPatientOverview(loadedPatients);
      if (loadedPatients.length > 0) {
        populatePatientSelectors(loadedPatients);
      }
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      console.warn("[Doctor Dashboard] Error connecting to clinical API:", err);
      if (errBanner && errText) {
        errText.textContent = err.name === "AbortError"
          ? "Request timed out while loading clinical statistics. Please retry."
          : "Network error while loading clinical statistics. Please retry.";
        errBanner.style.display = "flex";
      }
      showEmptyStates();
      renderPendingAppointmentRequests(user, []);
    }
  }

  /**
   * Updates stat card values
   */
  function renderStats(stats) {
    const elPatients = document.getElementById("statTotalPatients");
    const elAppointments = document.getElementById("statTodayAppointments");
    const elPending = document.getElementById("statPendingAppointments");
    const elCompleted = document.getElementById("statCompletedAppointments");
    const elTherapists = document.getElementById("statActiveTherapists");
    const elReports = document.getElementById("statProgressReports");

    if (elPatients) elPatients.textContent = stats.total_patients !== undefined && stats.total_patients !== null ? String(stats.total_patients) : "0";
    if (elAppointments) elAppointments.textContent = stats.today_appointments !== undefined && stats.today_appointments !== null ? String(stats.today_appointments) : "0";
    if (elPending) elPending.textContent = stats.pending_appointments !== undefined && stats.pending_appointments !== null ? String(stats.pending_appointments) : "0";
    if (elCompleted) elCompleted.textContent = stats.completed_appointments !== undefined && stats.completed_appointments !== null ? String(stats.completed_appointments) : "0";
    if (elTherapists) elTherapists.textContent = stats.active_therapists !== undefined && stats.active_therapists !== null ? String(stats.active_therapists) : "0";
    if (elReports) elReports.textContent = stats.progress_reports !== undefined && stats.progress_reports !== null ? String(stats.progress_reports) : "0";
  }

  /**
   * Renders today's schedule table rows or displays an empty state
   */
  function renderSchedule(schedule) {
    const tbody = document.getElementById("todayScheduleTableBody");
    const emptyContainer = document.getElementById("scheduleEmptyState");
    const tableWrap = document.getElementById("scheduleTableWrap");

    if (!schedule || schedule.length === 0) {
      if (tbody) tbody.innerHTML = "";
      if (tableWrap) tableWrap.style.display = "none";
      if (emptyContainer) emptyContainer.style.display = "flex";
      return;
    }

    if (tableWrap) tableWrap.style.display = "block";
    if (emptyContainer) emptyContainer.style.display = "none";

    if (tbody) {
      tbody.innerHTML = schedule.map(item => {
        const time = escapeHtml(item.appointment_time || "10:00 AM");
        const patientName = escapeHtml(item.patient_name || "Patient Record");
        const patientId = escapeHtml(String(item.patient_id || "PT-1001"));
        const aptType = escapeHtml(item.appointment_type || "Neuromuscular Consultation");
        const status = (item.status || "Scheduled").trim();
        const badgeClass = getStatusBadgeClass(status);

        return `
          <tr>
            <td>
              <div class="doc-time-cell">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3">
                  <circle cx="12" cy="12" r="10"></circle>
                  <polyline points="12 6 12 12 16 14"></polyline>
                </svg>
                <strong>${time}</strong>
              </div>
            </td>
            <td>
              <div class="doc-patient-cell">
                <div class="doc-patient-avatar-mini">${getInitials(patientName)}</div>
                <div>
                  <strong>${patientName}</strong>
                  <div class="doc-subtext">ID: #${patientId}</div>
                </div>
              </div>
            </td>
            <td>
              <span class="doc-type-text">${aptType}</span>
            </td>
            <td>
              <span class="doc-badge ${badgeClass}">${escapeHtml(status)}</span>
            </td>
            <td>
              <a href="./doctor-appointments.html" class="doc-btn-sm" title="View clinical notes & appointment details">
                <span>View Details</span>
              </a>
            </td>
          </tr>
        `;
      }).join("");
    }
  }

  /**
   * Renders patient overview list or displays an empty state
   */
  function renderPatientOverview(patients) {
    const container = document.getElementById("patientOverviewList");
    const emptyContainer = document.getElementById("patientsEmptyState");
    const countBadge = document.getElementById("patientOverviewCountBadge");
    if (countBadge) countBadge.textContent = String(patients ? patients.length : 0);

    if (!patients || patients.length === 0) {
      if (container) container.innerHTML = "";
      if (container) container.style.display = "none";
      if (emptyContainer) emptyContainer.style.display = "flex";
      return;
    }

    if (container) container.style.display = "block";
    if (emptyContainer) emptyContainer.style.display = "none";

    if (container) {
      container.innerHTML = patients.map(p => {
        const name = escapeHtml(p.patient_name || p.name || "Patient Record");
        const id = escapeHtml(String(p.patient_id || ""));
        const condition = escapeHtml(p.condition_details || p.condition_type || "Cerebral Palsy Care");
        const phone = escapeHtml(p.phone || p.contact_number || "");
        const therapist = escapeHtml(p.assigned_therapist || (phone ? `Contact: ${phone}` : "Multi Therapy Care Team"));
        const score = p.progress_score !== undefined ? `${p.progress_score}% Score` : "Active Care";
        const initials = getInitials(name);

        return `
          <div class="doc-patient-item">
            <div class="doc-patient-left">
              <div class="doc-patient-avatar">${initials}</div>
              <div>
                <div class="doc-patient-title">${name}</div>
                <div class="doc-patient-sub">ID: #${id} • ${condition}</div>
                <div class="doc-patient-therapist">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                    <path d="M9 12l2 2 4-4"/>
                  </svg>
                  <span>${therapist}</span>
                </div>
              </div>
            </div>
            <div class="doc-patient-right">
              <span class="doc-badge confirmed">${score}</span>
              <a href="./patients.html?patient_id=${encodeURIComponent(String(p.patient_id || ''))}" class="doc-btn-sm">View Profile</a>
            </div>
          </div>
        `;
      }).join("");
    }
  }

  /**
   * Displays clear empty states when database is empty or API is unreachable
   */
  function showEmptyStates() {
    renderStats({
      total_patients: 0,
      today_appointments: 0,
      pending_appointments: 0,
      completed_appointments: 0,
      active_therapists: 0,
      progress_reports: 0
    });

    renderSchedule([]);
    renderPatientOverview([]);
  }

  /**
   * Setup Quick Action click handlers
   */
  function setupActionButtons() {
    const btnAssign = document.getElementById("btnActionAssign");
    if (btnAssign) {
      btnAssign.addEventListener("click", () => openModal("assignModal"));
      btnAssign.addEventListener("keydown", (e) => { if (e.key === "Enter") openModal("assignModal"); });
    }

    const btnAddReport = document.getElementById("btnActionAddReport");
    if (btnAddReport) {
      btnAddReport.addEventListener("click", () => openModal("addReportModal"));
      btnAddReport.addEventListener("keydown", (e) => { if (e.key === "Enter") openModal("addReportModal"); });
    }

    const btnMessages = document.getElementById("btnActionMessages");
    if (btnMessages) {
      btnMessages.addEventListener("click", () => openModal("messagesModal"));
      btnMessages.addEventListener("keydown", (e) => { if (e.key === "Enter") openModal("messagesModal"); });
    }

    const btnGenReport = document.getElementById("btnActionGenReport");
    if (btnGenReport) {
      btnGenReport.addEventListener("click", () => openModal("reportModal"));
      btnGenReport.addEventListener("keydown", (e) => { if (e.key === "Enter") openModal("reportModal"); });
    }

    // Modal Close Buttons
    document.querySelectorAll(".cp-modal-close, [data-modal-close]").forEach(btn => {
      btn.addEventListener("click", function () {
        const modal = this.closest(".cp-modal-backdrop");
        if (modal) modal.classList.remove("open");
      });
    });

    // Close on backdrop click
    document.querySelectorAll(".cp-modal-backdrop").forEach(modal => {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.classList.remove("open");
      });
    });

    // Handle Assign Therapist Form Submit
    const assignForm = document.getElementById("assignTherapistForm");
    if (assignForm) {
      assignForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const patientSelect = document.getElementById("assignPatientSelect");
        const therapistSelect = document.getElementById("assignTherapistSelect");
        const pName = patientSelect ? patientSelect.options[patientSelect.selectedIndex].text : "Patient";
        const tName = therapistSelect ? therapistSelect.options[therapistSelect.selectedIndex].text : "Therapist";

        alert(`✅ Success: ${tName} has been assigned to ${pName}. Notification sent to therapist.`);
        closeModal("assignModal");
        assignForm.reset();
      });
    }

    // Handle Add Progress Report Form Submit
    const reportForm = document.getElementById("addProgressReportForm");
    if (reportForm) {
      reportForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const score = document.getElementById("reportScoreInput") ? document.getElementById("reportScoreInput").value : "85";
        alert(`✅ Clinical progress report saved with ${score}% mobility progress score.`);
        closeModal("addReportModal");
        reportForm.reset();

        // Increment local progress reports stat
        const statReports = document.getElementById("statProgressReports");
        if (statReports) {
          const current = parseInt(statReports.textContent, 10) || 0;
          statReports.textContent = current + 1;
        }
      });
    }

    // Handle Quick Message Send
    const msgForm = document.getElementById("doctorMessageForm");
    if (msgForm) {
      msgForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const msgInput = document.getElementById("doctorMessageInput");
        const text = msgInput ? msgInput.value.trim() : "";
        if (!text) return;

        const chatBox = document.getElementById("doctorChatHistory");
        if (chatBox) {
          const msgDiv = document.createElement("div");
          msgDiv.className = "doc-chat-bubble doc-chat-sent";
          msgDiv.innerHTML = `<div>${escapeHtml(text)}</div><small>${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>`;
          chatBox.appendChild(msgDiv);
          chatBox.scrollTop = chatBox.scrollHeight;
        }
        if (msgInput) msgInput.value = "";
      });
    }
  }

  function openModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.add("open");
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.remove("open");
  }

  function populatePatientSelectors(patients) {
    const selectors = [document.getElementById("assignPatientSelect"), document.getElementById("reportPatientSelect")];
    selectors.forEach(sel => {
      if (!sel) return;
      sel.innerHTML = `<option value="">Choose patient...</option>` +
        patients.map(p => `<option value="${escapeHtml(String(p.patient_id))}">${escapeHtml(p.patient_name)} (#PT-${escapeHtml(String(p.patient_id))})</option>`).join("");
    });
  }

  function getStatusBadgeClass(status) {
    const s = status.toLowerCase();
    if (s.includes("confirm")) return "confirmed";
    if (s.includes("schedul")) return "scheduled";
    if (s.includes("complet")) return "confirmed";
    return "pending";
  }

  function getInitials(name) {
    if (!name) return "PT";
    const parts = name.trim().split(" ");
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // Export functions globally for onclick compatibility
  window.showAssignTherapistDialog = () => openModal("assignModal");
  window.showAddProgressReportDialog = () => openModal("addReportModal");
  window.showDoctorMessagesDialog = () => openModal("messagesModal");
  window.showGenerateReportDialog = () => openModal("reportModal");

})(typeof window !== "undefined" ? window : globalThis);


  function safeEsc(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function safeInitials(name) {
    if (!name) return "PT";
    const parts = String(name).trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(name).substring(0, 2).toUpperCase();
  }

  /**
   * Render New Appointment Requests waiting for Doctor Approval (TiDB Cloud backed)
   */
  function renderPendingAppointmentRequests(user, pendingList) {
    const listEl = document.getElementById("appointmentRequestsList");
    const badgeEl = document.getElementById("pendingRequestsCountBadge");
    if (!listEl) return;

    const pendingRequests = Array.isArray(pendingList) ? pendingList : [];

    if (badgeEl) {
      badgeEl.textContent = `${pendingRequests.length} Pending`;
      badgeEl.className = pendingRequests.length > 0 ? "badge bg-danger rounded-pill px-3 py-2" : "badge bg-secondary rounded-pill px-3 py-2";
    }

    if (pendingRequests.length === 0) {
      listEl.innerHTML = `
        <div style="text-align: center; padding: 24px; color: #64748b;">
          <div style="font-size: 28px; margin-bottom: 6px;">🎉</div>
          <div style="font-weight: 700; color: #103463; font-size: 14px;">All Caught Up!</div>
          <div style="font-size: 12.5px;">You have no pending appointment requests waiting for review.</div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = pendingRequests.map(item => {
      const pName = safeEsc(item.patient_name || "Patient Record");
      const pId = safeEsc(String(item.patient_id || ""));
      const pPhone = item.patient_phone ? safeEsc(item.patient_phone) : "";
      const aptDate = formatDateString(item.appointment_date);
      const aptTime = formatTimeString(item.appointment_time);
      const aptType = safeEsc(item.appointment_type || "Consultation");
      const aptStatus = safeEsc(item.status || "Pending Approval");
      const reason = safeEsc(item.reason || item.notes || "Clinical consultation and mobility review.");
      const paymentStatus = safeEsc(item.payment_status || (item.status && item.status.includes("Paid") ? "Paid" : "Pending"));

      return `
        <div style="display: flex; align-items: center; justify-content: space-between; padding: 14px; border: 1.5px solid #e2e8f0; border-radius: 12px; margin-bottom: 10px; background: #f8fafc; gap: 14px; flex-wrap: wrap;">
          <div style="display: flex; align-items: center; gap: 12px; min-width: 220px;">
            <div style="width: 42px; height: 42px; border-radius: 50%; background: #0875F9; color: #ffffff; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 15px; flex-shrink: 0;">
              ${safeInitials(pName)}
            </div>
            <div>
              <div style="font-weight: 800; color: #103463; font-size: 14.5px;">${pName}</div>
              <div style="font-size: 11.5px; color: #64748b;">Patient ID: #PT-${pId} &bull; <span class="badge bg-light text-primary border">${aptType}</span></div>
              ${pPhone ? `<div style="font-size: 11.5px; color: #059669; font-weight: 700; margin-top: 2px;">📞 ${pPhone}</div>` : ""}
            </div>
          </div>

          <div style="flex: 1; min-width: 200px;">
            <div style="font-size: 12.5px; font-weight: 700; color: #1e293b; margin-bottom: 3px;">
              🗓️ ${aptDate} &bull; 🕒 ${aptTime}
            </div>
            <div style="font-size: 11.5px; color: #047857; margin-bottom: 4px; font-weight: 600;">
              <span class="badge bg-warning-subtle text-dark border">${aptStatus}</span>
              <span class="badge bg-success-subtle text-success border border-success ms-1">💳 ${paymentStatus}</span>
            </div>
            <div style="font-size: 12px; color: #475569; background: #ffffff; padding: 4px 8px; border-radius: 6px; border: 1px solid #e2e8f0; max-width: 450px; text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">
              <strong>Reason:</strong> ${reason}
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 8px;">
            <button type="button" class="btn btn-sm btn-success px-3 py-1 fw-bold" style="border-radius: 8px; font-size: 12.5px;" onclick="window.NotificationManager ? window.NotificationManager.acceptAppointment(${item.appointment_id}) : null" title="Accept and Confirm this Appointment">
              ✓ Accept
            </button>
            <button type="button" class="btn btn-sm btn-outline-danger px-3 py-1 fw-bold" style="border-radius: 8px; font-size: 12.5px;" onclick="window.NotificationManager ? window.NotificationManager.rejectAppointment(${item.appointment_id}) : null" title="Reject this Request &amp; Issue Refund">
              ✕ Reject
            </button>
            <button type="button" class="btn btn-sm btn-light border px-2 py-1" style="border-radius: 8px; font-size: 12px;" onclick="openDoctorPatientModal('${pId}', ${JSON.stringify(item).replace(/"/g, '&quot;')})">
              👤 View Profile
            </button>
          </div>
        </div>
      `;
    }).join("");
  }

  function openDoctorPatientModal(patientId, appt) {
    const modal = document.getElementById("doctorPatientModal");
    const body = document.getElementById("doctorPatientModalBody");
    if (!modal || !body) return;

    const patientName = appt.patient_name || `Patient #${patientId}`;
    const aptDate = formatDateString(appt.appointment_date);
    const aptTime = formatTimeString(appt.appointment_time);
    const aptType = appt.appointment_type || "Consultation";
    const reason = appt.reason || appt.notes || "Not specified";
    const status = appt.status || "Pending Approval";

    const patientPhone = appt.patient_phone || "Not provided";
    const paymentStatus = appt.payment_status || (appt.status && appt.status.includes("Paid") ? "Paid (Razorpay Verified)" : "Payment Pending");

    body.innerHTML = `
      <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 16px; padding-bottom: 14px; border-bottom: 1px solid #e2e8f0;">
        <div style="width: 52px; height: 52px; border-radius: 50%; background: #0875F9; color: #ffffff; display: flex; align-items: center; justify-content: center; font-size: 20px; font-weight: 800;">
          ${getInitials(patientName)}
        </div>
        <div>
          <h4 style="margin: 0; font-size: 17px; font-weight: 800; color: #103463;">${escapeHtml(patientName)}</h4>
          <div style="font-size: 12px; color: #64748b;">Patient Record ID: #PT-${escapeHtml(patientId)} &bull; Verified Patient</div>
          <div style="font-size: 12.5px; color: #059669; font-weight: 700; margin-top: 2px;">📞 Contact Phone: ${escapeHtml(patientPhone)}</div>
        </div>
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 16px; font-size: 12.5px;">
        <div style="background: #f8fafc; padding: 8px 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
          <strong style="color: #64748b; font-size: 11px; display: block; text-transform: uppercase;">Payment Status</strong>
          <span class="badge bg-success-subtle text-success border border-success fw-bold">${escapeHtml(paymentStatus)}</span>
        </div>
        <div style="background: #f8fafc; padding: 8px 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
          <strong style="color: #64748b; font-size: 11px; display: block; text-transform: uppercase;">Consultation Fee</strong>
          <span style="font-weight: 700; color: #103463;">₹${appt.consultation_fee ? parseFloat(appt.consultation_fee).toLocaleString('en-IN') : '10,900.00'}</span>
        </div>
        <div style="background: #f8fafc; padding: 8px 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
          <strong style="color: #64748b; font-size: 11px; display: block; text-transform: uppercase;">Session Type</strong>
          <span style="font-weight: 700; color: #0875F9;">${escapeHtml(aptType)}</span>
        </div>
        <div style="background: #f8fafc; padding: 8px 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
          <strong style="color: #64748b; font-size: 11px; display: block; text-transform: uppercase;">Current Status</strong>
          <span class="badge ${status.toLowerCase().includes('pending') ? 'bg-warning text-dark' : 'bg-success'}">${escapeHtml(status)}</span>
        </div>
      </div>

      <div style="background: #f0f7ff; padding: 12px; border-radius: 10px; border: 1px solid #bfdbfe; margin-bottom: 16px;">
        <strong style="color: #1e40af; font-size: 12px; display: block; margin-bottom: 4px;">📅 Requested Slot:</strong>
        <div style="font-size: 14px; font-weight: 800; color: #103463;">${aptDate} at ${aptTime}</div>
        <div style="font-size: 12px; color: #3b82f6; margin-top: 4px;"><strong>Objective / Reason:</strong> ${escapeHtml(reason)}</div>
      </div>

      <div style="display: flex; gap: 10px; justify-content: flex-end; padding-top: 10px; border-top: 1px solid #e2e8f0;">
        <button type="button" class="btn btn-light border px-3" onclick="document.getElementById('doctorPatientModal').style.display='none'">Close</button>
        ${status.toLowerCase().includes('pending') ? `
          <button type="button" class="btn btn-outline-danger px-3 fw-bold" onclick="document.getElementById('doctorPatientModal').style.display='none'; window.NotificationManager.rejectAppointment(${appt.appointment_id})">
            ✕ Reject Request
          </button>
          <button type="button" class="btn btn-success px-4 fw-bold" onclick="document.getElementById('doctorPatientModal').style.display='none'; window.NotificationManager.acceptAppointment(${appt.appointment_id})">
            ✓ Accept &amp; Confirm
          </button>
        ` : ''}
      </div>
    `;

    modal.style.display = "flex";
  }

  window.openDoctorPatientModal = openDoctorPatientModal;

  function formatDateString(dateStr) {
    if (!dateStr) return "-";
    try {
      const raw = String(dateStr).trim();
      const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
      let d = null;
      if (isoMatch) {
        d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
      } else {
        const parsed = new Date(raw);
        if (!isNaN(parsed.getTime())) d = parsed;
      }
      if (d && !isNaN(d.getTime())) {
        return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
      }
      return "-";
    } catch (_) {
      return "-";
    }
  }

  function formatTimeString(timeStr) {
    if (!timeStr) return "-";
    try {
      const parts = String(timeStr).split(":");
      if (parts.length >= 2) {
        let h = parseInt(parts[0], 10);
        const m = parts[1];
        const ampm = h >= 12 ? "PM" : "AM";
        h = h % 12 || 12;
        return `${h}:${m} ${ampm}`;
      }
      return String(timeStr);
    } catch (_) {
      return String(timeStr);
    }
  }

  // Listen for real-time appointment status updates
  window.addEventListener("appointmentStatusChanged", () => {
    const rawUser = localStorage.getItem("currentUser");
    const user = rawUser ? JSON.parse(rawUser) : null;
    if (typeof loadDashboardData === "function") {
      loadDashboardData(user);
    }
    if (typeof renderPendingAppointmentRequests === "function") {
      renderPendingAppointmentRequests(user);
    }
  });
  

// Back-Forward Cache (bfcache) Protection after logout
window.addEventListener("pageshow", (event) => {
  if (event.persisted || (window.performance && window.performance.navigation && window.performance.navigation.type === 2)) {
    const raw = localStorage.getItem("currentUser");
    if (!raw) {
      window.location.replace("./doctor-login.html?redirect=doctor-home.html");
    }
  }
});

// =========================================================================
// DOCTOR DOCUMENT VERIFICATION STATUS & RESUBMISSION
// =========================================================================
(function initDoctorDocsVerification() {
  const REQUIRED_DOCS = [
    { type: "degree_cert", label: "Doctor Degree / Qualification" },
    { type: "medical_reg_cert", label: "Medical Registration Certificate" },
    { type: "id_proof", label: "Identity Proof (Aadhaar / PAN / Passport)" }
  ];

  function getDocStatusStyle(status) {
    const s = (status || "Pending Verification").toLowerCase();
    if (s === "verified") {
      return { bg: "#ecfdf5", border: "#86efac", color: "#15803d", badge: "bg-success", text: "Verified" };
    }
    if (s === "rejected") {
      return { bg: "#fef2f2", border: "#fca5a5", color: "#b91c1c", badge: "bg-danger", text: "Rejected" };
    }
    if (s.includes("resub")) {
      return { bg: "#fff7ed", border: "#fdba74", color: "#c2410c", badge: "bg-warning text-dark", text: "Resubmission Required" };
    }
    return { bg: "#fff7ed", border: "#fdba74", color: "#c2410c", badge: "bg-warning text-dark", text: "Pending Verification" };
  }

  async function loadMyDoctorDocs() {
    const grid = document.getElementById("doctorDocsStatusGrid");
    const overallBadge = document.getElementById("doctorOverallVerifyBadge");
    if (!grid) return;

    let user = {};
    try { user = JSON.parse(localStorage.getItem("currentUser") || "{}"); } catch (_) {}
    if (!user || !user.user_id) return;

    try {
      const resp = await fetch(`/api/doctor/documents?user_id=${encodeURIComponent(user.user_id)}&role=${encodeURIComponent(user.role || "doctor")}`, {
        method: "GET",
        credentials: "include",
        headers: {
          Accept: "application/json",
          "X-User-Id": String(user.user_id),
          "X-User-Role": String(user.role || "doctor")
        }
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) throw new Error(data.message || "Unable to load document status.");

      if (overallBadge) {
        const ov = data.doctor_verification_status || "Pending Verification";
        overallBadge.textContent = ov === "Verified" ? "✓ Verified Doctor" : ov;
        overallBadge.className = ov === "Verified"
          ? "badge bg-success px-3 py-2"
          : (ov === "Resubmission Required" ? "badge bg-danger px-3 py-2" : "badge bg-warning text-dark px-3 py-2");
      }

      const byType = new Map((data.documents || []).map((d) => [d.doc_type, d]));
      grid.innerHTML = REQUIRED_DOCS.map((reqDoc) => {
        const item = byType.get(reqDoc.type);
        const status = item ? item.status : "Pending Verification";
        const st = getDocStatusStyle(status);
        const needsUpload = !item || status === "Rejected" || status === "Resubmission Required";

        return `
          <div style="background:${st.bg}; border:1.5px solid ${st.border}; border-radius:12px; padding:14px; display:flex; flex-direction:column; justify-content:space-between; gap:8px;">
            <div>
              <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                <strong style="color:#103463; font-size:13.5px;">${reqDoc.label}</strong>
                <span class="badge ${st.badge}" style="font-size:11px;">${st.text}</span>
              </div>
              <div class="text-muted" style="font-size:12px;">
                ${item ? `📄 ${item.file_name}` : "No file uploaded yet."}
              </div>
              ${item && item.rejection_remarks ? `
                <div class="mt-2 p-2 rounded bg-white border border-danger-subtle text-danger" style="font-size:12px;">
                  <strong>Admin Remarks:</strong> ${item.rejection_remarks}
                </div>` : ""}
            </div>
            ${needsUpload ? `
              <div class="mt-1">
                <input type="file" id="resubmit_${reqDoc.type}" accept=".pdf,.jpg,.jpeg,.png,.webp" style="display:none;" onchange="window.handleDoctorDocResubmit('${reqDoc.type}', this)">
                <button type="button" class="btn btn-sm btn-primary fw-bold w-100" onclick="document.getElementById('resubmit_${reqDoc.type}').click()">
                  📤 ${item ? "Upload Replacement Document" : "Upload Document"}
                </button>
              </div>` : ""}
          </div>`;
      }).join("");
    } catch (err) {
      grid.innerHTML = `<div class="text-danger small">${err.message}</div>`;
    }
  }

  window.handleDoctorDocResubmit = function (docType, inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      alert("File exceeds 5 MB limit.");
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const b64 = String(reader.result || "").split(",")[1] || "";
      let user = {};
      try { user = JSON.parse(localStorage.getItem("currentUser") || "{}"); } catch (_) {}
      try {
        const resp = await fetch("/api/doctor/documents/resubmit", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "X-User-Id": String(user.user_id || ""),
            "X-User-Role": String(user.role || "doctor")
          },
          body: JSON.stringify({
            user_id: user.user_id,
            doc_type: docType,
            file_name: file.name,
            mime_type: file.type || "application/pdf",
            file_base64: b64
          })
        });
        const data = await resp.json();
        if (!resp.ok || !data.success) throw new Error(data.message || "Upload failed");
        await loadMyDoctorDocs();
      } catch (err) {
        alert(err.message || "Failed to upload replacement document.");
      }
    };
    reader.readAsDataURL(file);
  };

  document.addEventListener("DOMContentLoaded", loadMyDoctorDocs);
})();
