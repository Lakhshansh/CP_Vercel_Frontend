// ============================================================================
// Multi Therapy - Admin Users Management Client Logic
// Enforces Admin-only access, fetches paginated/filtered users from TiDB via
// /api/admin/users, and never exposes password or password hash fields.
// ============================================================================

(function () {
  "use strict";

  // --------------------------------------------------------------------------
  // 1. Strict Admin Authentication Guard
  // --------------------------------------------------------------------------
  function checkAdminAuthGuard() {
    try {
      const raw = localStorage.getItem("currentUser");
      const adminRole = (localStorage.getItem("adminRole") || "").toLowerCase();
      const isSessionActive = sessionStorage.getItem("admin_logged_in") === "true";

      if (!raw && !isSessionActive && !adminRole) {
        window.location.replace("./admin-login.html");
        return null;
      }

      const user = raw ? JSON.parse(raw) : { role: adminRole || "admin", name: "Multi Therapy Administrator" };
      const role = (user.role || adminRole || "").toLowerCase();

      if (role !== "admin" && role !== "superadmin" && role !== "administrator" && !isSessionActive) {
        if (role === "doctor" || role === "therapist") {
          window.location.replace("./doctor-home.html");
        } else if (role === "patient") {
          window.location.replace("./patient-home.html");
        } else {
          window.location.replace("./admin-login.html");
        }
        return null;
      }

      return user;
    } catch (e) {
      window.location.replace("./admin-login.html");
      return null;
    }
  }

  const verifiedAdmin = checkAdminAuthGuard();
  if (!verifiedAdmin) return;

  // Enforce back/forward cache protection
  window.addEventListener("pageshow", function (event) {
    if (event.persisted || !checkAdminAuthGuard()) {
      checkAdminAuthGuard();
    }
  });

  // --------------------------------------------------------------------------
  // 2. Application State
  // --------------------------------------------------------------------------
  const state = {
    page: 1,
    limit: 10,
    role: "all",
    search: "",
    users: [],
    isLoading: false
  };

  let searchDebounce = null;
  let detailsModal = null;

  // --------------------------------------------------------------------------
  // 3. Helpers
  // --------------------------------------------------------------------------
  function escapeHtml(val) {
    if (val === null || val === undefined) return "";
    return String(val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function formatDate(dateVal) {
    if (!dateVal) return "—";
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return escapeHtml(dateVal);
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  }

  function formatDateTime(dateVal) {
    if (!dateVal) return "—";
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return escapeHtml(dateVal);
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function getRoleBadgeHtml(role) {
    const lower = (role || "Patient").toLowerCase();
    if (lower === "admin") {
      return `<span class="badge-role badge-role-admin">🛡️ Admin</span>`;
    }
    if (lower === "doctor") {
      return `<span class="badge-role badge-role-doctor">🩺 Doctor</span>`;
    }
    return `<span class="badge-role badge-role-patient">👤 Patient</span>`;
  }

  function getStatusBadgeHtml(status) {
    const isPending = (status || "").toLowerCase().includes("pending");
    if (isPending) {
      return `<span class="badge-status-pending">Pending Verification</span>`;
    }
    return `<span class="badge-status-active">Active</span>`;
  }

  // --------------------------------------------------------------------------
  // 4. UI State Toggles (Loading / Empty / Error / Table)
  // --------------------------------------------------------------------------
  function setLoadingState(loading) {
    state.isLoading = loading;
    const loadingEl = document.getElementById("usersLoadingState");
    const emptyEl = document.getElementById("usersEmptyState");
    const tableWrap = document.getElementById("usersTableWrapper");
    const paginationBar = document.getElementById("usersPaginationBar");
    const refreshBtn = document.getElementById("btnRefreshUsers");

    if (loading) {
      loadingEl?.classList.remove("d-none");
      emptyEl?.classList.add("d-none");
      tableWrap?.classList.add("d-none");
      paginationBar?.classList.add("d-none");
      paginationBar?.classList.remove("d-flex");
      if (refreshBtn) refreshBtn.disabled = true;
    } else {
      loadingEl?.classList.add("d-none");
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  function showError(message) {
    const alertEl = document.getElementById("usersErrorAlert");
    const msgEl = document.getElementById("usersErrorMessage");
    if (msgEl) msgEl.textContent = message;
    if (alertEl) {
      alertEl.classList.remove("d-none");
      alertEl.classList.add("d-flex");
    }
  }

  function hideError() {
    const alertEl = document.getElementById("usersErrorAlert");
    if (alertEl) {
      alertEl.classList.add("d-none");
      alertEl.classList.remove("d-flex");
    }
  }

  // --------------------------------------------------------------------------
  // 5. Fetch Users from Backend API
  // --------------------------------------------------------------------------
  async function fetchUsers() {
    hideError();
    setLoadingState(true);

    const params = new URLSearchParams({
      page: String(state.page),
      limit: String(state.limit),
      role: state.role,
      _t: String(Date.now())
    });
    if (state.search) {
      params.set("search", state.search);
    }

    const adminToken = localStorage.getItem("adminToken") || "mt_admin_session_active";
    const headers = {
      "Authorization": `Bearer ${adminToken}`,
      "X-Admin-Role": "admin",
      "X-Admin-Token": adminToken
    };

    try {
      let data = null;
      if (typeof apiRequest === "function") {
        data = await apiRequest(`/api/admin/users?${params.toString()}`, {
          method: "GET",
          headers
        });
      } else {
        const res = await fetch(`/api/admin/users?${params.toString()}`, {
          method: "GET",
          headers,
          credentials: "include"
        });
        data = await res.json();
        if (!res.ok) {
          throw new Error(data.message || data.error || `HTTP ${res.status}`);
        }
      }

      if (!data || data.success === false) {
        throw new Error((data && (data.message || data.error)) || "Failed to load registered users.");
      }

      state.users = Array.isArray(data.users) ? data.users : [];
      renderSummary(data.summary);
      renderUsersTable(state.users);
      renderPagination(data.pagination);
    } catch (err) {
      console.error("[admin-users] Fetch failed:", err);
      showError(err.message || "Unable to fetch registered users from database.");
      document.getElementById("usersTableWrapper")?.classList.add("d-none");
      document.getElementById("usersEmptyState")?.classList.add("d-none");
      const pgBar = document.getElementById("usersPaginationBar");
      pgBar?.classList.add("d-none");
      pgBar?.classList.remove("d-flex");
    } finally {
      setLoadingState(false);
    }
  }

  // --------------------------------------------------------------------------
  // 6. Render Summary KPIs, Table & Pagination
  // --------------------------------------------------------------------------
  function renderSummary(summary) {
    if (!summary) return;
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val != null ? val : 0);
    };
    setVal("kpiTotalUsers", summary.all);
    setVal("kpiPatientUsers", summary.patient);
    setVal("kpiDoctorUsers", summary.doctor);
    setVal("kpiAdminUsers", summary.admin);
  }

  function renderUsersTable(users) {
    const tbody = document.getElementById("usersTableBody");
    const tableWrap = document.getElementById("usersTableWrapper");
    const emptyEl = document.getElementById("usersEmptyState");
    const pgBar = document.getElementById("usersPaginationBar");

    if (!tbody) return;
    tbody.innerHTML = "";

    if (!users || users.length === 0) {
      tableWrap?.classList.add("d-none");
      emptyEl?.classList.remove("d-none");
      pgBar?.classList.add("d-none");
      pgBar?.classList.remove("d-flex");
      return;
    }

    emptyEl?.classList.add("d-none");
    tableWrap?.classList.remove("d-none");

    const rowsHtml = users.map((u, idx) => {
      return `
        <tr>
          <td class="fw-bold text-primary">#${escapeHtml(u.user_id)}</td>
          <td><span class="fw-semibold text-dark">${escapeHtml(u.username || "—")}</span></td>
          <td>${escapeHtml(u.full_name || "—")}</td>
          <td><span class="text-muted">${escapeHtml(u.email || "—")}</span></td>
          <td>${getRoleBadgeHtml(u.role)}</td>
          <td>${getStatusBadgeHtml(u.account_status)}</td>
          <td class="text-nowrap text-muted">${formatDate(u.created_at)}</td>
          <td class="text-end">
            <button type="button" class="btn btn-sm btn-outline-primary fw-semibold px-3 rounded-pill btn-view-user" data-index="${idx}">
              View Details
            </button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.innerHTML = rowsHtml;

    tbody.querySelectorAll(".btn-view-user").forEach((btn) => {
      btn.addEventListener("click", () => {
        const index = parseInt(btn.getAttribute("data-index"), 10);
        const userObj = state.users[index];
        if (userObj) openUserModal(userObj);
      });
    });
  }

  function renderPagination(pg) {
    const pgBar = document.getElementById("usersPaginationBar");
    const infoEl = document.getElementById("usersShowingInfo");
    const listEl = document.getElementById("usersPaginationList");

    if (!pg || !pgBar || !listEl || pg.total === 0) {
      pgBar?.classList.add("d-none");
      pgBar?.classList.remove("d-flex");
      return;
    }

    pgBar.classList.remove("d-none");
    pgBar.classList.add("d-flex");

    const start = (pg.page - 1) * pg.limit + 1;
    const end = Math.min(pg.page * pg.limit, pg.total);
    if (infoEl) {
      infoEl.textContent = `Showing ${start}–${end} of ${pg.total} users`;
    }

    const totalPages = pg.total_pages || 1;
    let html = "";

    html += `
      <li class="page-item ${pg.page <= 1 ? "disabled" : ""}">
        <button class="page-link" type="button" data-page="${pg.page - 1}" ${pg.page <= 1 ? "disabled" : ""}>Previous</button>
      </li>
    `;

    const maxButtons = 5;
    let startPage = Math.max(1, pg.page - Math.floor(maxButtons / 2));
    let endPage = Math.min(totalPages, startPage + maxButtons - 1);
    if (endPage - startPage + 1 < maxButtons) {
      startPage = Math.max(1, endPage - maxButtons + 1);
    }

    for (let p = startPage; p <= endPage; p++) {
      html += `
        <li class="page-item ${p === pg.page ? "active" : ""}">
          <button class="page-link" type="button" data-page="${p}">${p}</button>
        </li>
      `;
    }

    html += `
      <li class="page-item ${pg.page >= totalPages ? "disabled" : ""}">
        <button class="page-link" type="button" data-page="${pg.page + 1}" ${pg.page >= totalPages ? "disabled" : ""}>Next</button>
      </li>
    `;

    listEl.innerHTML = html;
    listEl.querySelectorAll("button.page-link[data-page]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = parseInt(btn.getAttribute("data-page"), 10);
        if (target >= 1 && target <= totalPages && target !== state.page) {
          state.page = target;
          fetchUsers();
        }
      });
    });
  }

  // --------------------------------------------------------------------------
  // 7. User Details Modal (Strictly Safe Metadata — Never Shows Password)
  // --------------------------------------------------------------------------
  function openUserModal(u) {
    const bodyEl = document.getElementById("userDetailsModalBody");
    if (!bodyEl) return;

    const locationStr = [u.city, u.state].filter(Boolean).join(", ") || "—";

    bodyEl.innerHTML = `
      <div class="d-flex align-items-center justify-content-between mb-3 pb-3 border-bottom">
        <div>
          <div class="text-muted small fw-bold">User ID #${escapeHtml(u.user_id)}</div>
          <h6 class="fw-bold fs-5 mb-0 text-dark">${escapeHtml(u.full_name || u.username)}</h6>
        </div>
        <div>${getRoleBadgeHtml(u.role)}</div>
      </div>
      <div class="row g-3 small">
        <div class="col-6">
          <div class="text-muted fw-semibold">Username</div>
          <div class="fw-bold text-dark">${escapeHtml(u.username || "—")}</div>
        </div>
        <div class="col-6">
          <div class="text-muted fw-semibold">Account Status</div>
          <div class="mt-1">${getStatusBadgeHtml(u.account_status)}</div>
        </div>
        <div class="col-12">
          <div class="text-muted fw-semibold">Email Address</div>
          <div class="fw-bold text-dark">${escapeHtml(u.email || "—")}</div>
        </div>
        <div class="col-6">
          <div class="text-muted fw-semibold">Phone</div>
          <div class="fw-bold text-dark">${escapeHtml(u.phone || "—")}</div>
        </div>
        <div class="col-6">
          <div class="text-muted fw-semibold">Created Date</div>
          <div class="fw-bold text-dark">${formatDateTime(u.created_at)}</div>
        </div>
        ${u.specialization ? `
        <div class="col-6">
          <div class="text-muted fw-semibold">Specialization</div>
          <div class="fw-bold text-dark">${escapeHtml(u.specialization)}</div>
        </div>` : ""}
        ${u.hospital_name ? `
        <div class="col-6">
          <div class="text-muted fw-semibold">Organization / Clinic</div>
          <div class="fw-bold text-dark">${escapeHtml(u.hospital_name)}</div>
        </div>` : ""}
        <div class="col-12">
          <div class="text-muted fw-semibold">Location</div>
          <div class="fw-bold text-dark">${escapeHtml(locationStr)}</div>
        </div>
      </div>
    `;

    const modalEl = document.getElementById("userDetailsModal");
    if (modalEl && window.bootstrap && window.bootstrap.Modal) {
      if (!detailsModal) detailsModal = new window.bootstrap.Modal(modalEl);
      detailsModal.show();
    }
  }

  // --------------------------------------------------------------------------
  // 8. Event Listeners & Init
  // --------------------------------------------------------------------------
  document.addEventListener("DOMContentLoaded", () => {
    // Admin profile pill display
    const navUsername = document.getElementById("navUsername");
    const navRole = document.getElementById("navRole");
    const navAvatar = document.getElementById("navAvatar");
    const adminName = verifiedAdmin.name || "Multi Therapy Administrator";
    if (navUsername) navUsername.textContent = adminName;
    if (navRole) navRole.textContent = "Administrator";
    if (navAvatar) navAvatar.textContent = adminName.charAt(0).toUpperCase() || "A";

    const searchInput = document.getElementById("usersSearchInput");
    const clearBtn = document.getElementById("btnClearSearch");
    const searchBtn = document.getElementById("btnSearchUsers");
    const pageSizeSelect = document.getElementById("usersPageSize");

    function triggerSearch() {
      const val = searchInput ? searchInput.value.trim() : "";
      state.search = val;
      state.page = 1;
      if (clearBtn) clearBtn.classList.toggle("d-none", !val);
      fetchUsers();
    }

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        const val = searchInput.value.trim();
        if (clearBtn) clearBtn.classList.toggle("d-none", !val);
        clearTimeout(searchDebounce);
        searchDebounce = setTimeout(() => {
          state.search = val;
          state.page = 1;
          fetchUsers();
        }, 350);
      });
      searchInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          clearTimeout(searchDebounce);
          triggerSearch();
        }
      });
    }

    searchBtn?.addEventListener("click", triggerSearch);

    clearBtn?.addEventListener("click", () => {
      if (searchInput) searchInput.value = "";
      clearBtn.classList.add("d-none");
      state.search = "";
      state.page = 1;
      fetchUsers();
    });

    document.querySelectorAll(".role-filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".role-filter-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.role = btn.getAttribute("data-role") || "all";
        state.page = 1;
        fetchUsers();
      });
    });

    pageSizeSelect?.addEventListener("change", () => {
      state.limit = parseInt(pageSizeSelect.value, 10) || 10;
      state.page = 1;
      fetchUsers();
    });

    document.getElementById("btnRefreshUsers")?.addEventListener("click", fetchUsers);
    document.getElementById("btnRetryUsers")?.addEventListener("click", fetchUsers);

    document.getElementById("btnResetFilters")?.addEventListener("click", () => {
      if (searchInput) searchInput.value = "";
      clearBtn?.classList.add("d-none");
      state.search = "";
      state.role = "all";
      state.page = 1;
      document.querySelectorAll(".role-filter-btn").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-role") === "all");
      });
      fetchUsers();
    });

    fetchUsers();
  });
})();
