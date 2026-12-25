/**
 * ============================================================================
 * Multi Therapy - Admin Analytics Dashboard Controller
 * Every Individual Deserves Better Care.
 * Dedicated, secured administration logic and real-time Chart.js visualizer
 * ============================================================================
 */

// ----------------------------------------------------------------------------
// 1. STRICT AUTHENTICATION GUARD
// ----------------------------------------------------------------------------
(function checkAdminAuthGuard() {
  try {
    const rawUser = localStorage.getItem("currentUser");
    const adminRole = (localStorage.getItem("adminRole") || "").toLowerCase();
    const adminToken = localStorage.getItem("adminToken");
    const isSessionActive = sessionStorage.getItem("admin_logged_in") === "true";

    // If completely empty storage and no active session, redirect to admin login
    if (!rawUser && !isSessionActive && !adminRole && !adminToken) {
      window.location.replace("./admin-login.html?redirect=admin-dashboard.html");
      return;
    }

    const user = JSON.parse(rawUser || "{}");
    const role = (user.role || adminRole || "").toLowerCase();
    const username = (user.username || "").toLowerCase();
    const email = (user.email || "").toLowerCase();

    // Verify authorized admin role from database session or stored role
    const isAuthorized = (
      role === "admin" ||
      role === "superadmin" ||
      role === "administrator" ||
      adminRole === "admin" ||
      adminRole === "superadmin" ||
      adminRole === "administrator" ||
      isSessionActive
    );

    if (!isAuthorized) {
      console.warn("[Admin Guard] Unauthorized access attempt detected. Role:", role);
      if (role === "patient") {
        sessionStorage.setItem("cross_role_alert", "Access restricted to Administrator accounts. Redirected to Patient Dashboard.");
        window.location.replace("./patient-home.html");
        return;
      }
      if (role === "therapist" || role === "physiotherapist") {
        sessionStorage.setItem("cross_role_alert", "Access restricted to Administrator accounts. Redirected to Therapist Dashboard.");
        window.location.replace("./therapist-dashboard.html");
        return;
      }
      if (role === "doctor" || role === "practitioner") {
        sessionStorage.setItem("cross_role_alert", "Access restricted to Administrator accounts. Redirected to Doctor Dashboard.");
        window.location.replace("./doctor-home.html");
        return;
      }
      window.location.replace("./admin-login.html?redirect=admin-dashboard.html");
      return;
    }
  } catch (err) {
    console.error("[Admin Guard] Error parsing session:", err);
    if (!sessionStorage.getItem("admin_logged_in") && !localStorage.getItem("adminRole")) {
      window.location.replace("./admin-login.html?redirect=admin-dashboard.html");
    }
  }
})();

// Global chart references for re-rendering
let monthlyChart = null;
let apptChart = null;
let sessionChart = null;
let genderChart = null;

// Fallback demo dataset in case API is completely offline
const FALLBACK_DEMO_DATA = {
  is_live_data: false,
  data_source_label: "Demo Analytics (Database Offline)",
  summary: {
    total_patients: 148,
    total_doctors: 24,
    total_therapists: 18,
    total_appointments: 312,
    total_sessions: 428,
    pending_doctors: 4,
    active_subscriptions: 28
  },
  patient_analytics: {
    gender_distribution: { Male: 82, Female: 61, Other: 5 },
    total: 148
  },
  appointment_analytics: {
    statuses: { Completed: 270, Scheduled: 28, Cancelled: 14 },
    total: 312
  },
  therapy_sessions_analytics: {
    statuses: { Completed: 395, Scheduled: 25, "In Progress": 8 },
    total: 428
  },
  monthly_registrations: [
    { month: "Jun 2026", patients: 18, doctors: 3 },
    { month: "Jul 2026", patients: 24, doctors: 4 },
    { month: "Aug 2026", patients: 31, doctors: 5 },
    { month: "Sep 2026", patients: 36, doctors: 6 },
    { month: "Oct 2026", patients: 42, doctors: 7 },
    { month: "Nov 2026", patients: 12, doctors: 2 }
  ],
  recent_activity: [
    { type: "patient", text: "New patient registered: Aarav Sharma", timeFormatted: "10 mins ago" },
    { type: "doctor", text: "Dr. Lakhshansh Joshi updated credentials", timeFormatted: "2 hours ago" },
    { type: "appointment", text: "Appointment booked for Pediatric Assessment", timeFormatted: "5 hours ago" },
    { type: "doctor", text: "Dr. Ananya Verma submitted registration certificate", timeFormatted: "1 day ago" }
  ],
  recent_patients: [
    { patient_id: 101, name: "Aarav Sharma", age: 7, gender: "Male", contact: "+91 98765 43210", created_at: new Date().toISOString() },
    { patient_id: 102, name: "Diya Patel", age: 5, gender: "Female", contact: "+91 98234 56789", created_at: new Date(Date.now() - 86400000).toISOString() },
    { patient_id: 103, name: "Vihaan Joshi", age: 11, gender: "Male", contact: "+91 94123 45678", created_at: new Date(Date.now() - 172800000).toISOString() }
  ],
  doctor_queue: [
    { doctor_id: 30018, name: "Dr. Lakhshansh Joshi", specialization: "Pediatric Physical Therapist", contact: "+91 98290 12345", email: "dr.joshi@example.com", otp_verified: 0 },
    { doctor_id: 90018, name: "Dr. Ananya Verma", specialization: "Clinical Neurologist", contact: "+91 94140 98765", email: "dr.verma@example.com", otp_verified: 0 }
  ],
  recent_appointments: [
    { appointment_id: 501, patient_name: "Aarav Sharma", doctor_name: "Dr. Lakhshansh Joshi", appointment_date: "2026-11-20", appointment_time: "10:30 AM", status: "Scheduled" },
    { appointment_id: 502, patient_name: "Diya Patel", doctor_name: "Dr. Ananya Verma", appointment_date: "2026-11-21", appointment_time: "02:00 PM", status: "Scheduled" },
    { appointment_id: 503, patient_name: "Vihaan Joshi", doctor_name: "Dr. Lakhshansh Joshi", appointment_date: "2026-11-19", appointment_time: "11:15 AM", status: "Completed" },
    { appointment_id: 504, patient_name: "Ananya Iyer", doctor_name: "Dr. Rohan Mehta", appointment_date: "2026-11-18", appointment_time: "04:30 PM", status: "Completed" }
  ]
};

// ----------------------------------------------------------------------------
// 2. LOGOUT HANDLER
// ----------------------------------------------------------------------------
function handleAdminLogout() {
  if (confirm("Are you sure you want to log out of the Multi Therapy Admin Portal?")) {
    localStorage.removeItem("currentUser");
    localStorage.removeItem("adminRole");
    localStorage.removeItem("adminToken");
    localStorage.removeItem("token");
    localStorage.removeItem("doctorProfile");
    localStorage.removeItem("patientProfile");
    localStorage.removeItem("userRole");
    localStorage.removeItem("user");
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith("mt_doc_photo_") || k.startsWith("doc_") || k.startsWith("patient_")) {
          localStorage.removeItem(k);
        }
      });
    } catch (e) {}
    try {
      sessionStorage.clear();
    } catch (e) {
      sessionStorage.removeItem("admin_logged_in");
      sessionStorage.removeItem("admin_captcha");
    }
    
    // Optional API call to log out on server if endpoint exists
    try {
      fetch("/api/logout", { method: "POST" }).catch(() => {});
    } catch (e) {}

    window.location.replace("./admin-login.html?logout=true");
  }
}

// ----------------------------------------------------------------------------
// 3. FETCH LIVE STATS & METRICS
// ----------------------------------------------------------------------------
async function fetchAdminStats(isRefresh = false) {
  const rawUser = localStorage.getItem("currentUser");
  let user = null;
  try { user = JSON.parse(rawUser || "{}"); } catch (e) {}

  const adminToken = localStorage.getItem("adminToken") || (user && user.token) || "mt_admin_session_active";
  const adminRole = localStorage.getItem("adminRole") || (user && user.role) || "admin";

  const fromEl = document.getElementById("dashFromDate");
  const toEl = document.getElementById("dashToDate");
  const qs = new URLSearchParams();
  if (isRefresh) qs.set("_t", String(Date.now()));
  if (fromEl && fromEl.value) qs.set("from", fromEl.value);
  if (toEl && toEl.value) qs.set("to", toEl.value);
  const url = qs.toString() ? `/api/admin/stats?${qs.toString()}` : "/api/admin/stats";
  const res = await fetch(url, {
    method: "GET",
    credentials: "include",
    headers: {
      "Accept": "application/json",
      "Cache-Control": "no-cache",
      "Authorization": `Bearer ${adminToken}`,
      "X-Admin-Role": adminRole,
      "X-Admin-User": (user && (user.username || user.name)) || "admin"
    }
  });

  if (!res.ok) {
    let errorMsg = `Server returned HTTP ${res.status}`;
    try {
      const errData = await res.json();
      if (errData && (errData.message || errData.error)) {
        errorMsg = errData.message || errData.error;
      }
    } catch(e) {}
    throw new Error(errorMsg);
  }

  const data = await res.json();
  return data;
}

// ----------------------------------------------------------------------------
// 4. POPULATE DASHBOARD UI
// ----------------------------------------------------------------------------
function populateDashboardUI(data) {
  const summary = data.summary || {};

  // KPI Numbers: Ensure strictly 0 instead of -- for empty tables
  const elPatients = document.getElementById("statTotalPatients");
  const elDoctors = document.getElementById("statTotalDoctors");
  const elTherapists = document.getElementById("statTotalTherapists");
  const elAppts = document.getElementById("statTotalAppointments");
  const elSessions = document.getElementById("statTotalSessions");
  const elPending = document.getElementById("statPendingDoctors");
  const elPendingBadge = document.getElementById("kpiPendingBadge");
  const elActiveSubs = document.getElementById("statActiveSubscriptions");

  const valPatients = summary.total_patients != null ? Number(summary.total_patients) : 0;
  const valDoctors = summary.total_doctors != null ? Number(summary.total_doctors) : 0;
  const valTherapists = summary.total_therapists != null ? Number(summary.total_therapists) : 0;
  const valAppts = summary.total_appointments != null ? Number(summary.total_appointments) : 0;
  const valSessions = summary.total_sessions != null ? Number(summary.total_sessions) : 0;
  const valActiveSubs = summary.active_subscriptions != null ? Number(summary.active_subscriptions) : 0;
  const valPending = summary.pending_doctors != null ? Number(summary.pending_doctors) : 0;

  if (elPatients) elPatients.textContent = valPatients.toLocaleString("en-IN");
  if (elDoctors) elDoctors.textContent = valDoctors.toLocaleString("en-IN");
  if (elTherapists) elTherapists.textContent = valTherapists.toLocaleString("en-IN");
  if (elAppts) elAppts.textContent = valAppts.toLocaleString("en-IN");
  if (elSessions) elSessions.textContent = valSessions.toLocaleString("en-IN");
  if (elActiveSubs) elActiveSubs.textContent = valActiveSubs.toLocaleString("en-IN");
  if (elPending) elPending.textContent = valPending.toLocaleString("en-IN");

  const setNum = (id, val, prefix = "") => {
    const el = document.getElementById(id);
    if (el) el.textContent = `${prefix}${Number(val || 0).toLocaleString("en-IN")}`;
  };
  setNum("statTotalUsers", summary.total_users);
  setNum("statTotalHospitals", summary.total_hospitals);
  setNum("statPendingTherapists", summary.pending_therapists);
  setNum("statCompletedAppts", summary.completed_appointments);
  setNum("statCancelledAppts", summary.cancelled_appointments);
  setNum("statExpiredSubs", summary.expired_subscriptions);
  setNum("statTotalRevenue", summary.total_revenue, "₹");
  const pendPayEl = document.getElementById("statPendingPaymentsNote");
  if (pendPayEl) pendPayEl.textContent = `${Number(summary.pending_payments || 0).toLocaleString("en-IN")} Pending Payments`;

  if (elPendingBadge) {
    if (valPending > 0) {
      elPendingBadge.className = "badge-review-needed";
      elPendingBadge.textContent = `${valPending} Need Verification`;
    } else {
      elPendingBadge.className = "badge bg-success-subtle text-success border px-2 py-1";
      elPendingBadge.textContent = "All Doctors Verified";
    }
  }

  // Live Database Status Indicator
  const badgeDb = document.getElementById("liveDbBadge");
  const textDb = document.getElementById("liveDbStatusText");
  const sysDbName = document.getElementById("sysDbName");
  const sysLastSync = document.getElementById("sysLastSync");

  const isLive = data.is_live_data === true;
  if (badgeDb && textDb) {
    if (isLive) {
      badgeDb.classList.remove("badge-demo");
      textDb.textContent = "Live TiDB Cloud";
      badgeDb.title = "Connected to live TiDB Cloud MySQL (AWS Tokyo)";
      if (sysDbName) sysDbName.textContent = "Live TiDB Cloud MySQL (Connected)";
    } else {
      badgeDb.classList.add("badge-demo");
      textDb.textContent = data.data_source_label || "Demo Analytics (DB Offline)";
      badgeDb.title = "Database is offline or unreachable. Displaying labeled demo dataset.";
      if (sysDbName) sysDbName.textContent = "Demo Dataset (Database Offline)";
    }
  }

  const now = new Date();
  const timeFormatted = now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  if (sysLastSync) {
    sysLastSync.textContent = `${timeFormatted} (${now.toLocaleDateString("en-IN", { day: "numeric", month: "short" })})`;
  }

  // Cache latest payload for Quick Search Tables filtering without redundant reloads
  window.__latestDashData = data;

  // Render Charts
  renderMonthlyRegistrationsChart(data.monthly_registrations || []);
  renderAppointmentStatusChart(data.appointment_analytics || {});
  renderSessionStatusChart(data.therapy_sessions_analytics || {});
  renderGenderDemographicsChart(data.patient_analytics || {});

  // Render Tables
  renderDoctorQueueTable(data.doctor_queue || []);
  renderRecentPatientsTable(data.recent_patients || []);
  renderRecentAppointmentsTable(data.recent_appointments || []);

  // Render Activity
  renderActivityList(data.recent_activity || []);

  // Apply active Quick Search Table / Keyword filter if set
  applyQuickTableFilter();

  // Ensure Dashboard Date Filter & Quick Search are wired
  wireDashboardFilters();
}

function wireDashboardFilters() {
  if (window.__dashFiltersWired) return;
  window.__dashFiltersWired = true;
  const btnApply = document.getElementById("btnApplyDashFilter");
  const btnReset = document.getElementById("btnResetDashFilter");
  const searchEl = document.getElementById("dashQuickSearch");
  const tableEl = document.getElementById("dashQuickTable");

  if (btnApply) {
    btnApply.addEventListener("click", async () => {
      const fromEl = document.getElementById("dashFromDate");
      const toEl = document.getElementById("dashToDate");
      const fromVal = fromEl ? fromEl.value.trim() : "";
      const toVal = toEl ? toEl.value.trim() : "";

      if (fromVal && toVal && fromVal > toVal) {
        setDashFilterFeedback("From Date cannot be greater than To Date.", "danger");
        return;
      }

      const origText = btnApply.textContent;
      btnApply.disabled = true;
      btnApply.textContent = "Applying...";
      try {
        const fresh = await fetchAdminStats(true);
        populateDashboardUI(fresh);
        const parts = [];
        if (fromVal) parts.push(`From ${fromVal}`);
        if (toVal) parts.push(`To ${toVal}`);
        if (tableEl && tableEl.value !== "all") parts.push(`Table: ${tableEl.options[tableEl.selectedIndex].text}`);
        if (searchEl && searchEl.value.trim()) parts.push(`Search: "${searchEl.value.trim()}"`);
        setDashFilterFeedback(parts.length ? `Filters applied (${parts.join(" • ")}).` : "Dashboard refreshed.", "success");
      } catch (err) {
        setDashFilterFeedback(err.message || "Failed to apply dashboard filters.", "danger");
      } finally {
        btnApply.disabled = false;
        btnApply.textContent = origText;
      }
    });
  }

  if (btnReset) {
    btnReset.addEventListener("click", async () => {
      if (document.getElementById("dashFromDate")) document.getElementById("dashFromDate").value = "";
      if (document.getElementById("dashToDate")) document.getElementById("dashToDate").value = "";
      if (searchEl) searchEl.value = "";
      if (tableEl) tableEl.value = "all";
      setDashFilterFeedback("", "muted");

      const origText = btnReset.textContent;
      btnReset.disabled = true;
      btnReset.textContent = "Resetting...";
      try {
        const fresh = await fetchAdminStats(true);
        populateDashboardUI(fresh);
      } catch (err) {
        setDashFilterFeedback(err.message || "Failed to reset dashboard.", "danger");
      } finally {
        btnReset.disabled = false;
        btnReset.textContent = origText;
      }
    });
  }

  if (tableEl) {
    tableEl.addEventListener("change", () => applyQuickTableFilter());
  }
  if (searchEl) {
    searchEl.addEventListener("input", () => applyQuickTableFilter());
  }
}

function setDashFilterFeedback(msg, tone) {
  const el = document.getElementById("dashFilterFeedback");
  if (!el) return;
  if (!msg) {
    el.className = "small mt-2 d-none";
    el.textContent = "";
    return;
  }
  const colorClass = tone === "danger" ? "text-danger fw-semibold" : (tone === "success" ? "text-success fw-semibold" : "text-muted");
  el.className = `small mt-2 ${colorClass}`;
  el.textContent = msg;
}

function applyQuickTableFilter() {
  const tableEl = document.getElementById("dashQuickTable");
  const searchEl = document.getElementById("dashQuickSearch");
  const panel = document.getElementById("dashQuickSearchResultsPanel");
  const titleEl = document.getElementById("dashQuickSearchResultsTitle");
  const countEl = document.getElementById("dashQuickSearchResultsCount");
  const headEl = document.getElementById("dashQuickSearchResultsHead");
  const bodyEl = document.getElementById("dashQuickSearchResultsBody");

  const selectedTable = tableEl ? tableEl.value : "all";
  const q = searchEl ? searchEl.value.trim().toLowerCase() : "";

  // Filter standard dashboard tables when viewing All Dashboard Tables
  document.querySelectorAll(".admin-dashboard-main table:not(#dashQuickSearchResultsPanel table) tbody tr").forEach((tr) => {
    tr.style.display = !q || tr.textContent.toLowerCase().includes(q) ? "" : "none";
  });

  if (!panel || !headEl || !bodyEl) return;
  if (selectedTable === "all") {
    panel.classList.add("d-none");
    return;
  }

  const data = window.__latestDashData || {};
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  let title = "Filtered Records";
  let headers = [];
  let rows = [];

  if (selectedTable === "patients") {
    title = "Total Patients — Filtered Records";
    headers = ["ID", "Patient Name", "Age / Gender", "Contact", "OTP Verified"];
    rows = (data.recent_patients || []).map((p) => [
      `#PT-${p.patient_id}`,
      p.name || "Unnamed",
      `${p.age || "-"} / ${p.gender || "-"}`,
      p.contact || p.email || "-",
      p.otp_verified ? "Verified" : "Pending"
    ]);
  } else if (selectedTable === "doctors") {
    title = "Total Doctors — Filtered Records";
    headers = ["ID", "Doctor Name", "Specialization", "Email", "Verification Status"];
    rows = (data.doctor_queue || []).map((d) => [
      `#DR-${d.doctor_id}`,
      d.name || "Unnamed",
      d.specialization || "General",
      d.email || d.contact || "-",
      d.verification_status || (d.otp_verified ? "Verified" : "Pending")
    ]);
  } else if (selectedTable === "therapists") {
    title = "Total Therapists — Filtered Records";
    headers = ["ID", "Therapist Name", "Specialization", "Email", "Status"];
    rows = (data.therapists_list || []).map((t) => [
      `#TH-${t.therapist_id}`,
      t.name || "Unnamed",
      t.specialization || "Therapy",
      t.email || "-",
      `${t.verification_status || "Pending"} (${t.account_status || "active"})`
    ]);
  } else if (selectedTable === "appointments") {
    title = "Appointments — Filtered Records";
    headers = ["ID", "Patient", "Specialist", "Date & Time", "Status"];
    rows = (data.recent_appointments || []).map((a) => [
      `#APT-${a.appointment_id}`,
      a.patient_name || "Patient",
      a.doctor_name || "Assigned Specialist",
      `${a.appointment_date || "-"} ${a.appointment_time || ""}`.trim(),
      a.status || "Scheduled"
    ]);
  } else if (selectedTable === "sessions") {
    title = "Therapy Sessions — Filtered Records";
    headers = ["ID", "Patient", "Therapist", "Therapy Type", "Date / Status"];
    rows = (data.therapy_sessions_list || []).map((s) => [
      `#SES-${s.session_id}`,
      s.patient_name || `Patient #${s.patient_id || "-"}`,
      s.therapist_name || `Therapist #${s.therapist_id || "-"}`,
      s.therapy_type || "Session",
      `${s.session_date || "-"} • ${s.status || "Scheduled"}`
    ]);
  }

  const filtered = q ? rows.filter((r) => r.join(" ").toLowerCase().includes(q)) : rows;
  if (titleEl) titleEl.textContent = title;
  if (countEl) countEl.textContent = `${filtered.length} record${filtered.length === 1 ? "" : "s"}`;
  headEl.innerHTML = `<tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>`;
  bodyEl.innerHTML = filtered.length
    ? filtered.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${headers.length}" class="text-center text-muted py-3">No matching records found for this filter.</td></tr>`;
  panel.classList.remove("d-none");
}

// ----------------------------------------------------------------------------
// 5. CHART.JS VISUALIZATIONS
// ----------------------------------------------------------------------------
function renderMonthlyRegistrationsChart(monthlyData) {
  const ctx = document.getElementById("chartMonthlyReg");
  if (!ctx) return;
  if (typeof Chart === "undefined") {
    if (ctx.parentElement) {
      ctx.parentElement.innerHTML = '<div class="d-flex align-items-center justify-content-center h-100 text-muted small py-4"><span>📊 Analytics chart visualizer loading...</span></div>';
    }
    return;
  }

  const labels = monthlyData.map(d => d.month);
  const patientCounts = monthlyData.map(d => d.patients);
  const doctorCounts = monthlyData.map(d => d.doctors);

  if (monthlyChart) {
    monthlyChart.destroy();
  }

  monthlyChart = new Chart(ctx, {
    type: "bar",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Registered Patients",
          data: patientCounts,
          backgroundColor: "rgba(8, 102, 245, 0.85)",
          borderColor: "#0866f5",
          borderWidth: 1.5,
          borderRadius: 6
        },
        {
          label: "Registered Doctors",
          data: doctorCounts,
          backgroundColor: "rgba(5, 150, 105, 0.85)",
          borderColor: "#059669",
          borderWidth: 1.5,
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "top",
          labels: { font: { family: "Plus Jakarta Sans", weight: "600", size: 12 }, boxWidth: 14 }
        },
        tooltip: {
          padding: 10,
          cornerRadius: 8,
          bodyFont: { family: "Plus Jakarta Sans" }
        }
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            precision: 0,
            font: { family: "Plus Jakarta Sans", size: 11 }
          },
          grid: { color: "#f1f5f9" }
        },
        x: {
          ticks: { font: { family: "Plus Jakarta Sans", size: 11 } },
          grid: { display: false }
        }
      }
    }
  });
}

function renderAppointmentStatusChart(apptAnalytics) {
  const ctx = document.getElementById("chartAppointmentStatus");
  if (!ctx) return;
  if (typeof Chart === "undefined") {
    if (ctx.parentElement) {
      ctx.parentElement.innerHTML = '<div class="d-flex align-items-center justify-content-center h-100 text-muted small py-4"><span>📅 Appointment status visualizer loading...</span></div>';
    }
    return;
  }

  const statuses = apptAnalytics.statuses || {
    Completed: apptAnalytics.completed || 0,
    Scheduled: apptAnalytics.scheduled || 0,
    Cancelled: apptAnalytics.cancelled || 0
  };

  const labels = Object.keys(statuses);
  const counts = Object.values(statuses);

  // If all zeroes, provide default placeholder
  const hasData = counts.some(c => c > 0);
  const displayLabels = hasData ? labels : ["No Records"];
  const displayCounts = hasData ? counts : [1];
  const displayColors = hasData ? ["#059669", "#0866f5", "#dc2626", "#d97706"] : ["#cbd5e1"];

  if (apptChart) {
    apptChart.destroy();
  }

  apptChart = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: displayLabels,
      datasets: [
        {
          data: displayCounts,
          backgroundColor: displayColors,
          borderWidth: 2,
          borderColor: "#ffffff"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "bottom",
          labels: { font: { family: "Plus Jakarta Sans", weight: "600", size: 12 }, boxWidth: 12 }
        }
      },
      cutout: "65%"
    }
  });
}

function renderSessionStatusChart(sessionAnalytics) {
  const ctx = document.getElementById("chartSessionStatus");
  if (!ctx) return;
  if (typeof Chart === "undefined") {
    if (ctx.parentElement) {
      ctx.parentElement.innerHTML = '<div class="d-flex align-items-center justify-content-center h-100 text-muted small py-4"><span>⏱️ Session analytics visualizer loading...</span></div>';
    }
    return;
  }

  const statuses = sessionAnalytics.statuses || {
    Completed: sessionAnalytics.completed || 0,
    Scheduled: sessionAnalytics.scheduled || 0,
    "In Progress": sessionAnalytics.in_progress || 0
  };

  const labels = Object.keys(statuses);
  const counts = Object.values(statuses);

  const hasData = counts.some(c => c > 0);
  const displayLabels = hasData ? labels : ["No Sessions"];
  const displayCounts = hasData ? counts : [1];
  const displayColors = hasData ? ["#0866f5", "#7c3aed", "#0891b2", "#10b981"] : ["#cbd5e1"];

  if (sessionChart) {
    sessionChart.destroy();
  }

  sessionChart = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: displayLabels,
      datasets: [
        {
          data: displayCounts,
          backgroundColor: displayColors,
          borderWidth: 2,
          borderColor: "#ffffff"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "bottom",
          labels: { font: { family: "Plus Jakarta Sans", weight: "600", size: 12 }, boxWidth: 12 }
        }
      },
      cutout: "65%"
    }
  });
}

function renderGenderDemographicsChart(patientAnalytics) {
  const ctx = document.getElementById("chartGenderDemographics");
  if (!ctx) return;
  if (typeof Chart === "undefined") {
    if (ctx.parentElement) {
      ctx.parentElement.innerHTML = '<div class="d-flex align-items-center justify-content-center h-100 text-muted small py-4"><span>👥 Demographics visualizer loading...</span></div>';
    }
    return;
  }

  const dist = patientAnalytics.gender_distribution || { Male: 0, Female: 0, Other: 0 };
  const labels = Object.keys(dist);
  const counts = Object.values(dist);

  const hasData = counts.some(c => c > 0);
  const displayLabels = hasData ? labels : ["No Patients"];
  const displayCounts = hasData ? counts : [1];
  const displayColors = hasData ? ["#0866f5", "#ec4899", "#f59e0b", "#64748b"] : ["#cbd5e1"];

  if (genderChart) {
    genderChart.destroy();
  }

  genderChart = new Chart(ctx, {
    type: "doughnut",
    data: {
      labels: displayLabels,
      datasets: [
        {
          data: displayCounts,
          backgroundColor: displayColors,
          borderWidth: 2,
          borderColor: "#ffffff"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "bottom",
          labels: { font: { family: "Plus Jakarta Sans", weight: "600", size: 12 }, boxWidth: 12 }
        }
      },
      cutout: "65%"
    }
  });
}

// ----------------------------------------------------------------------------
// 6. OPERATIONAL TABLES POPULATION
// ----------------------------------------------------------------------------
function renderDoctorQueueTable(queue) {
  const tbody = document.getElementById("doctorQueueBody");
  const badgeCount = document.getElementById("badgeDoctorQueueCount");
  if (!tbody) return;

  if (!queue || queue.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-3">All medical practitioners are currently verified. No pending reviews in queue.</td></tr>`;
    if (badgeCount) badgeCount.textContent = "0 Pending";
    return;
  }

  const pendingCount = queue.filter(d => String(d.verification_status || (Number(d.otp_verified) === 1 ? "Verified" : "Pending")).toLowerCase() !== "verified").length;
  if (badgeCount) {
    badgeCount.textContent = `${pendingCount} Review Pending`;
    badgeCount.className = pendingCount > 0 ? "badge bg-warning text-dark border px-2 py-1" : "badge bg-success-subtle text-success border px-2 py-1";
  }

  tbody.innerHTML = queue.map(d => {
    const verStr = String(d.verification_status || (Number(d.otp_verified) === 1 ? "Verified" : "Pending")).toLowerCase();
    const isVerified = verStr === "verified" || verStr === "approved";
    const badgeHtml = isVerified
      ? `<span class="status-badge badge-verified">✓ Verified</span>`
      : verStr === "rejected"
      ? `<span class="status-badge bg-danger-subtle text-danger">✗ Rejected</span>`
      : `<span class="status-badge badge-pending">⏳ Pending Admin Verify</span>`;

    const locParts = [d.hospital_name, d.hospital_address, d.city].filter(Boolean);
    const locText = locParts.join(", ") || "Location not provided";
    const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locText)}`;
    const locVerified = Number(d.location_verified) === 1;
    const locBadge = locVerified
      ? `<span class="badge bg-success-subtle text-success border border-success-subtle" style="font-size:10.5px;">✓ Location Verified</span>`
      : `<span class="badge bg-warning-subtle text-dark border border-warning-subtle" style="font-size:10.5px;">Location Unverified</span>`;

    const ratingNum = d.rating != null ? Number(d.rating) : 0;
    const revCount = d.reviews_count != null ? Number(d.reviews_count) : 0;
    const ratingHtml = ratingNum > 0
      ? `<div class="fw-bold text-dark">⭐ ${ratingNum.toFixed(1)} / 5</div><div class="small text-muted">${revCount} patient review${revCount === 1 ? "" : "s"}</div>`
      : `<div class="small text-muted">No ratings yet</div>`;

    return `
      <tr>
        <td>
          <div class="fw-bold">${escapeHtml(d.name || "Dr. Unnamed")} <span class="text-muted small">#${d.doctor_id}</span></div>
          <div class="small text-muted">${escapeHtml(d.contact || "--")} • ${escapeHtml(d.email || "--")}</div>
        </td>
        <td>
          <span class="badge bg-light text-dark border">${escapeHtml(d.specialization || "General Specialist")}</span>
        </td>
        <td>
          <div class="small fw-semibold">${escapeHtml(locText)}</div>
          <div class="d-flex align-items-center gap-1 flex-wrap mt-1">
            ${locBadge}
            ${locParts.length > 0 ? `<a href="${mapUrl}" target="_blank" rel="noopener" class="btn btn-sm btn-outline-primary py-0 px-2" style="font-size:11px;">📍 Map</a>` : ""}
            ${!locVerified
              ? `<button type="button" class="btn btn-sm btn-outline-success py-0 px-2" style="font-size:11px;" onclick="verifyDoctorLocation(${Number(d.doctor_id)}, 'verify')">✓ Verify Loc</button>`
              : `<button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" style="font-size:11px;" onclick="verifyDoctorLocation(${Number(d.doctor_id)}, 'reject')">✗ Unverify</button>`}
          </div>
        </td>
        <td>
          ${ratingHtml}
          <a href="#adminReviewsModerationSection" class="small text-primary text-decoration-none">View Feedback →</a>
        </td>
        <td>
          <div class="mb-1">${badgeHtml}</div>
          <div class="d-flex gap-1 flex-wrap">
            ${!isVerified ? `<button type="button" class="btn btn-sm btn-success py-0 px-2" style="font-size:11px;" onclick="verifyDoctorAccount(${Number(d.doctor_id)}, 'verify')">✓ Grant Access</button>` : ""}
            ${isVerified ? `<button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" style="font-size:11px;" onclick="verifyDoctorAccount(${Number(d.doctor_id)}, 'reject')">Revoke</button>` : ""}
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

window.verifyDoctorLocation = async function (doctorId, decision) {
  try {
    const res = await fetch("/api/admin/stats?action=verify-doctor-location", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doctor_id: doctorId, decision })
    }).then(r => r.json());
    if (res && res.success) {
      await loadAdminDashboardData();
    } else {
      alert((res && res.message) || "Could not update location verification.");
    }
  } catch (e) {
    alert("Error updating location verification: " + (e.message || e));
  }
};

window.verifyDoctorAccount = async function (doctorId, decision) {
  try {
    const res = await fetch("/api/admin/stats?action=verify-doctor-account", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doctor_id: doctorId, decision })
    }).then(r => r.json());
    if (res && res.success) {
      await loadAdminDashboardData();
    } else {
      alert((res && res.message) || "Could not update doctor verification.");
    }
  } catch (e) {
    alert("Error updating doctor verification: " + (e.message || e));
  }
};

function renderRecentPatientsTable(patients) {
  const tbody = document.getElementById("recentPatientsBody");
  if (!tbody) return;

  if (!patients || patients.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-3">No patient registration records found.</td></tr>`;
    return;
  }

  tbody.innerHTML = patients.map(p => {
    const dateStr = p.created_at
      ? new Date(p.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
      : "Recently";

    return `
      <tr>
        <td class="text-muted fw-bold">#${p.patient_id}</td>
        <td>
          <div class="fw-bold text-dark">${escapeHtml(p.name || "Patient")}</div>
          <div class="text-muted small">${escapeHtml(p.email || "")}</div>
        </td>
        <td>
          <span>${p.age ? p.age + " yrs" : "--"}</span> / 
          <span class="fw-semibold">${escapeHtml(p.gender || "Unspecified")}</span>
        </td>
        <td class="small fw-semibold">${escapeHtml(p.contact || "--")}</td>
        <td class="small text-muted">${dateStr}</td>
      </tr>
    `;
  }).join("");
}

function renderRecentAppointmentsTable(appts) {
  const tbody = document.getElementById("recentAppointmentsBody");
  if (!tbody) return;

  if (!appts || appts.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-3">No appointments scheduled or recorded.</td></tr>`;
    return;
  }

  tbody.innerHTML = appts.map(a => {
    const statusLower = (a.status || "Scheduled").toLowerCase();
    let badgeClass = "bg-primary-subtle text-primary border";
    if (statusLower === "completed") badgeClass = "bg-success-subtle text-success border";
    else if (statusLower === "cancelled") badgeClass = "bg-danger-subtle text-danger border";
    else if (statusLower === "pending") badgeClass = "bg-warning-subtle text-warning border";

    let dateStr = "--";
    if (a.appointment_date) {
      const parsedDate = new Date(String(a.appointment_date).length === 10 ? `${a.appointment_date}T00:00:00` : a.appointment_date);
      dateStr = isNaN(parsedDate.getTime())
        ? String(a.appointment_date)
        : parsedDate.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    } else if (a.created_at) {
      dateStr = new Date(a.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    }

    let timeStr = "";
    if (a.appointment_time) {
      const parts = String(a.appointment_time).split(":");
      if (parts.length >= 2 && !String(a.appointment_time).toLowerCase().includes("m")) {
        const h = parseInt(parts[0], 10);
        const m = parts[1];
        if (!isNaN(h)) {
          timeStr = `${h % 12 || 12}:${m} ${h >= 12 ? "PM" : "AM"}`;
        } else {
          timeStr = String(a.appointment_time);
        }
      } else {
        timeStr = String(a.appointment_time);
      }
    }

    let specialistName = a.doctor_name || a.therapist_name || "";
    if (!specialistName && a.notes) {
      const match = String(a.notes).match(/Specialist:\s*([^|\n]+)/i);
      if (match && match[1]) specialistName = match[1].trim();
    }
    if (!specialistName) {
      specialistName = a.doctor_id ? `Dr. #${a.doctor_id}` : "Assigned Specialist";
    }

    return `
      <tr>
        <td class="text-muted fw-bold">#${a.appointment_id || "--"}</td>
        <td>
          <div class="fw-bold text-dark">${escapeHtml(a.patient_name || `Patient #${a.patient_id || ""}`)}</div>
        </td>
        <td>
          <div class="fw-semibold text-secondary">${escapeHtml(specialistName)}</div>
        </td>
        <td>
          <div class="small fw-semibold">${escapeHtml(dateStr)}</div>
          <div class="text-muted small">${escapeHtml(timeStr)}</div>
        </td>
        <td>
          <span class="badge ${badgeClass} px-2 py-1">${escapeHtml(a.status || "Scheduled")}</span>
        </td>
      </tr>
    `;
  }).join("");
}

function renderActivityList(activities) {
  const list = document.getElementById("recentActivityList");
  if (!list) return;

  if (!activities || activities.length === 0) {
    list.innerHTML = `<li class="activity-item"><div class="activity-content"><div class="text-muted small">No recent activity recorded.</div></div></li>`;
    return;
  }

  list.innerHTML = activities.map(act => {
    let dotClass = "";
    if (act.type === "doctor") dotClass = "dot-doctor";
    else if (act.type === "appointment") dotClass = "dot-appt";
    else if (act.type === "pending") dotClass = "dot-pending";

    return `
      <li class="activity-item">
        <div class="activity-dot ${dotClass}"></div>
        <div class="activity-content">
          <div class="activity-text">${escapeHtml(act.text || "")}</div>
          <div class="activity-time">${escapeHtml(act.timeFormatted || act.time || "Just now")}</div>
        </div>
      </li>
    `;
  }).join("");
}

function escapeHtml(str) {
  if (typeof str !== "string") return "";
  return str.replace(/[&<>"']/g, function (m) {
    return {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[m];
  });
}

// ----------------------------------------------------------------------------
// 7. INITIALIZATION & EVENT LISTENERS
// ----------------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", async () => {
  wireDashboardFilters();
  // Populate Admin Name & Avatar in Header & Modal
  try {
    const rawUser = localStorage.getItem("currentUser");
    let adminName = "Multi Therapy Administrator";
    let adminRole = "Administrator";
    let adminEmail = "admin@multitherapy.org";
    let adminUsername = "admin";
    let adminId = "1";

    if (rawUser) {
      try {
        const user = JSON.parse(rawUser);
        if (user.username) adminUsername = user.username;
        if (user.user_id) adminId = String(user.user_id);
        if (user.email && !user.email.includes("doctor")) adminEmail = user.email;
        if (user.name && !user.name.toLowerCase().startsWith("dr.") && !user.name.toLowerCase().includes("lakhshansh")) {
          adminName = user.name;
        }
      } catch (e) {}
    }

    // Sanitize localStorage.currentUser to prevent doctor profile contamination
    const cleanAdmin = {
      user_id: parseInt(adminId, 10) || 1,
      username: adminUsername,
      name: adminName,
      role: "admin",
      role_display: "Administrator",
      email: adminEmail
    };
    localStorage.setItem("currentUser", JSON.stringify(cleanAdmin));
    localStorage.setItem("adminRole", "admin");
    sessionStorage.setItem("admin_logged_in", "true");

    const headerName = document.getElementById("headerAdminName") || document.getElementById("navUsername");
    const headerRole = document.getElementById("headerAdminRole") || document.getElementById("navRole");
    const headerAvatar = document.getElementById("headerAdminAvatar") || document.getElementById("navAvatar");
    const modalName = document.getElementById("modalAdminName");
    const modalEmail = document.getElementById("modalAdminEmail");
    const modalRole = document.getElementById("modalAdminRole");
    const modalId = document.getElementById("modalAdminId");

    if (headerName) headerName.textContent = adminName;
    if (headerRole) headerRole.textContent = adminRole;
    if (headerAvatar) headerAvatar.textContent = "A";
    if (modalName) modalName.textContent = adminName;
    if (modalEmail) modalEmail.textContent = adminEmail;
    if (modalRole) modalRole.textContent = adminRole;
    if (modalId) modalId.textContent = `#${adminId}`;
  } catch (e) {}

  // Wire up Logout buttons
  const btnLogout = document.getElementById("btnAdminLogout") || document.getElementById("logoutBtn");
  if (btnLogout) {
    btnLogout.addEventListener("click", handleAdminLogout);
  }
  const modalBtnLogout = document.getElementById("modalBtnLogout");
  if (modalBtnLogout) {
    modalBtnLogout.addEventListener("click", handleAdminLogout);
  }

  // Wire up Admin Profile Modal
  const modalOverlay = document.getElementById("adminProfileModal");
  const btnOpenProfile = document.getElementById("btnOpenAdminProfile");
  const btnCloseProfile = document.getElementById("btnCloseAdminProfile");

  function openModal() {
    if (modalOverlay) {
      modalOverlay.classList.add("active");
      modalOverlay.setAttribute("aria-hidden", "false");
    }
  }

  function closeModal() {
    if (modalOverlay) {
      modalOverlay.classList.remove("active");
      modalOverlay.setAttribute("aria-hidden", "true");
    }
  }

  window.openAdminProfileModal = openModal;
  window.closeAdminProfileModal = closeModal;

  if (btnOpenProfile) btnOpenProfile.addEventListener("click", openModal);
  if (btnCloseProfile) btnCloseProfile.addEventListener("click", closeModal);
  const handleProfileHash = () => {
    const h = (window.location.hash || "").toLowerCase();
    if (h === "#adminprofilesection" || h === "#profile") {
      openModal();
    }
  };
  handleProfileHash();
  window.addEventListener("hashchange", handleProfileHash);
  if (modalOverlay) {
    modalOverlay.addEventListener("click", (e) => {
      if (e.target === modalOverlay) closeModal();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modalOverlay && modalOverlay.classList.contains("active")) {
      closeModal();
    }
  });

  // Wire up Refresh Data button
  const btnRefresh = document.getElementById("btnRefreshData");
  const refreshIcon = document.getElementById("refreshIconSvg");
  const btnRefreshText = btnRefresh ? btnRefresh.querySelector("span") : null;

  async function loadData(isRefresh = false) {
    if (refreshIcon) refreshIcon.style.animation = "spin 0.8s linear infinite";
    if (btnRefresh) btnRefresh.disabled = true;
    if (btnRefreshText) btnRefreshText.textContent = isRefresh ? "Syncing TiDB..." : "Loading Data...";
    const alertBanner = document.getElementById("dashAlertBanner");

    try {
      const stats = await fetchAdminStats(isRefresh);
      if (stats && stats.admin_profile) {
        const ap = stats.admin_profile;
        const headerName = document.getElementById("headerAdminName") || document.getElementById("navUsername");
        const headerRole = document.getElementById("headerAdminRole") || document.getElementById("navRole");
        const headerAvatar = document.getElementById("headerAdminAvatar") || document.getElementById("navAvatar");
        const modalName = document.getElementById("modalAdminName");
        const modalEmail = document.getElementById("modalAdminEmail");
        const modalRole = document.getElementById("modalAdminRole");
        const modalId = document.getElementById("modalAdminId");

        if (headerName) headerName.textContent = ap.name || "Multi Therapy Administrator";
        if (headerRole) headerRole.textContent = ap.role || "Administrator";
        if (headerAvatar) headerAvatar.textContent = "A";
        if (modalName) modalName.textContent = ap.name || "Multi Therapy Administrator";
        if (modalEmail) modalEmail.textContent = ap.email || "admin@multitherapy.org";
        if (modalRole) modalRole.textContent = ap.role || "Administrator";
        if (modalId && ap.user_id) modalId.textContent = `#${ap.user_id}`;
      }
      populateDashboardUI(stats);
      if (alertBanner) {
        if (!stats.is_live_data && stats.is_demo_data) {
          alertBanner.className = "alert alert-warning d-flex align-items-center justify-content-between p-3";
          alertBanner.innerHTML = `
            <div class="d-flex align-items-center gap-2">
              <span style="font-size: 18px;">⚠️</span>
              <div>
                <strong>TiDB Cloud Offline / Demo Mode:</strong> Displaying labeled demo dataset. Real-time sync will automatically re-establish once the database cluster is reachable.
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-outline-warning text-dark fw-bold" onclick="document.getElementById('btnRefreshData')?.click()">Retry</button>
          `;
        } else {
          alertBanner.className = "alert d-none";
          alertBanner.innerHTML = "";
        }
      }
    } catch (err) {
      console.error("[Admin Dashboard] Failed to load statistics:", err);
      // DO NOT LOG OUT A VALID ADMIN!
      populateDashboardUI(FALLBACK_DEMO_DATA);
      if (alertBanner) {
        alertBanner.className = "alert alert-danger d-flex align-items-center justify-content-between p-3";
        alertBanner.innerHTML = `
          <div class="d-flex align-items-center gap-2">
            <span style="font-size: 18px;">❌</span>
            <div>
              <strong>Failed to fetch analytics:</strong> ${escapeHtml(err.message || 'Database connection error')}. Displaying offline fallback data.
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-outline-danger fw-bold" onclick="document.getElementById('btnRefreshData')?.click()">Retry Now</button>
        `;
      }
    } finally {
      if (refreshIcon) refreshIcon.style.animation = "";
      if (btnRefresh) btnRefresh.disabled = false;
      if (btnRefreshText) btnRefreshText.textContent = "Refresh Live Data";
      if (window.location.hash === "#adminReviewsModerationSection") {
        const revEl = document.getElementById("adminReviewsModerationSection");
        if (revEl) {
          setTimeout(() => revEl.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
        }
      }
    }
  }

  if (btnRefresh) {
    btnRefresh.addEventListener("click", () => loadData(true));
  }

  // Initial load
  await loadData(false);
});


// Back-Forward Cache (bfcache) Protection after logout
window.addEventListener("pageshow", (event) => {
  if (event.persisted || (window.performance && window.performance.navigation && window.performance.navigation.type === 2)) {
    const raw = localStorage.getItem("currentUser");
    const adminRole = (localStorage.getItem("adminRole") || "").toLowerCase();
    const isSessionActive = sessionStorage.getItem("admin_logged_in") === "true";
    if (!raw && !isSessionActive && !adminRole) {
      window.location.replace("./admin-login.html?redirect=admin-dashboard.html");
    }
  }
});
