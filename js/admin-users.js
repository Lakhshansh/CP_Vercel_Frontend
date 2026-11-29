// ============================================================================
// Multi Therapy - Admin Users Management Client Logic
// Enforces Admin-only access, fetches paginated/filtered users from TiDB via
// /api/admin/users, supports View / Add / Edit / Delete, and never exposes
// password or password hash fields.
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

  window.addEventListener("pageshow", function (event) {
    if (event.persisted || !checkAdminAuthGuard()) {
      checkAdminAuthGuard();
    }
  });

  // --------------------------------------------------------------------------
  // 2. State
  // --------------------------------------------------------------------------
  const state = {
    page: 1,
    limit: 10,
    role: "all",
    status: "all",
    search: "",
    users: [],
    deleteTargetId: null
  };

  let searchDebounce = null;
  let detailsModal = null;
  let formModal = null;
  let deleteModal = null;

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
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }

  function formatDateTime(dateVal) {
    if (!dateVal) return "—";
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return escapeHtml(dateVal);
    return d.toLocaleString("en-IN", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit"
    });
  }

  function getRoleBadgeHtml(role) {
    const lower = (role || "Patient").toLowerCase();
    if (lower === "admin") return `<span class="badge-role badge-role-admin">🛡️ Admin</span>`;
    if (lower === "doctor") return `<span class="badge-role badge-role-doctor">🩺 Doctor</span>`;
    if (lower === "therapist") return `<span class="badge-role badge-role-therapist">🧑‍⚕️ Therapist</span>`;
    return `<span class="badge-role badge-role-patient">👤 Patient</span>`;
  }

  function getStatusBadgeHtml(status) {
    const isPending = (status || "").toLowerCase().includes("pending");
    return isPending
      ? `<span class="badge-status-pending">Pending Verification</span>`
      : `<span class="badge-status-active">Active</span>`;
  }

  function getAuthHeaders(includeJson = false) {
    const adminToken = localStorage.getItem("adminToken") || "mt_admin_session_active";
    const h = {
      "Authorization": `Bearer ${adminToken}`,
      "X-Admin-Role": "admin",
      "X-Admin-Token": adminToken
    };
    if (includeJson) h["Content-Type"] = "application/json";
    return h;
  }

  async function callAdminUsersApi(url, options = {}) {
    if (typeof apiRequest === "function") {
      return await apiRequest(url, options);
    }
    const res = await fetch(url, { credentials: "include", ...options });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || data.error || `HTTP ${res.status}`);
    return data;
  }

  // --------------------------------------------------------------------------
  // 4. UI Alerts & Loading States
  // --------------------------------------------------------------------------
  function setLoadingState(loading) {
    const loadingEl = document.getElementById("usersLoadingState");
    const emptyEl = document.getElementById("usersEmptyState");
    const tableWrap = document.getElementById("usersTableWrapper");
    const pgBar = document.getElementById("usersPaginationBar");
    const refreshBtn = document.getElementById("btnRefreshUsers");

    if (loading) {
      loadingEl?.classList.remove("d-none");
      emptyEl?.classList.add("d-none");
      tableWrap?.classList.add("d-none");
      pgBar?.classList.add("d-none");
      pgBar?.classList.remove("d-flex");
      if (refreshBtn) refreshBtn.disabled = true;
    } else {
      loadingEl?.classList.add("d-none");
      if (refreshBtn) refreshBtn.disabled = false;
    }
  }

  function showSuccess(msg) {
    const el = document.getElementById("usersSuccessAlert");
    const msgEl = document.getElementById("usersSuccessMessage");
    if (msgEl) msgEl.textContent = msg;
    if (el) {
      el.classList.remove("d-none");
      el.classList.add("d-flex");
      setTimeout(() => { el.classList.add("d-none"); el.classList.remove("d-flex"); }, 4500);
    }
  }

  function showError(msg) {
    const el = document.getElementById("usersErrorAlert");
    const msgEl = document.getElementById("usersErrorMessage");
    if (msgEl) msgEl.textContent = msg;
    if (el) {
      el.classList.remove("d-none");
      el.classList.add("d-flex");
    }
  }

  function hideError() {
    const el = document.getElementById("usersErrorAlert");
    if (el) {
      el.classList.add("d-none");
      el.classList.remove("d-flex");
    }
  }

  // --------------------------------------------------------------------------
  // 5. Fetch Users
  // --------------------------------------------------------------------------
  async function fetchUsers() {
    hideError();
    setLoadingState(true);

    const params = new URLSearchParams({
      page: String(state.page),
      limit: String(state.limit),
      role: state.role,
      status: state.status,
      _t: String(Date.now())
    });
    if (state.search) params.set("search", state.search);

    try {
      const data = await callAdminUsersApi(`/api/admin/users?${params.toString()}`, {
        method: "GET",
        headers: getAuthHeaders()
      });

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
  // 6. Render 5 Summary Cards, Table & Pagination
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
    setVal("kpiTherapistUsers", summary.therapist);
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

    tbody.innerHTML = users.map((u, idx) => {
      const isPrimaryAdmin = Number(u.user_id) === 1 || (u.username || "").toLowerCase() === "admin";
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
            <div class="action-btn-group">
              <button type="button" class="btn btn-sm btn-outline-primary fw-semibold btn-view-user" data-index="${idx}" title="View User">View</button>
              <button type="button" class="btn btn-sm btn-outline-secondary fw-semibold btn-edit-user" data-index="${idx}" title="Edit User">Edit</button>
              <button type="button" class="btn btn-sm btn-outline-danger fw-semibold btn-delete-user" data-index="${idx}" ${isPrimaryAdmin ? "disabled title=\"Primary admin cannot be deleted\"" : "title=\"Delete User\""}>Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll(".btn-view-user").forEach((btn) => {
      btn.addEventListener("click", () => {
        const u = state.users[parseInt(btn.getAttribute("data-index"), 10)];
        if (u) openViewModal(u);
      });
    });

    tbody.querySelectorAll(".btn-edit-user").forEach((btn) => {
      btn.addEventListener("click", () => {
        const u = state.users[parseInt(btn.getAttribute("data-index"), 10)];
        if (u) openEditModal(u);
      });
    });

    tbody.querySelectorAll(".btn-delete-user").forEach((btn) => {
      btn.addEventListener("click", () => {
        const u = state.users[parseInt(btn.getAttribute("data-index"), 10)];
        if (u) openDeleteModal(u);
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
    if (infoEl) infoEl.textContent = `Showing ${start}–${end} of ${pg.total} users`;

    const totalPages = pg.total_pages || 1;
    let html = `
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
  // 7. Modals: View / Add / Edit / Delete
  // --------------------------------------------------------------------------
  function openViewModal(u) {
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
        <div class="col-12">
          <div class="text-muted fw-semibold">Location</div>
          <div class="fw-bold text-dark">${escapeHtml(locationStr)}</div>
        </div>
      </div>
    `;

    const modalEl = document.getElementById("userDetailsModal");
    if (modalEl && window.bootstrap?.Modal) {
      if (!detailsModal) detailsModal = new window.bootstrap.Modal(modalEl);
      detailsModal.show();
    }
  }

  function openAddModal() {
    document.getElementById("userFormModalLabel").textContent = "Add New User";
    document.getElementById("formUserId").value = "";
    document.getElementById("formUsername").value = "";
    document.getElementById("formFullName").value = "";
    document.getElementById("formEmail").value = "";
    document.getElementById("formRole").value = "Patient";
    document.getElementById("formPhone").value = "";
    document.getElementById("formPassword").value = "";
    document.getElementById("formPasswordGroup").classList.remove("d-none");
    document.getElementById("userFormAlert").classList.add("d-none");

    const modalEl = document.getElementById("userFormModal");
    if (modalEl && window.bootstrap?.Modal) {
      if (!formModal) formModal = new window.bootstrap.Modal(modalEl);
      formModal.show();
    }
  }

  function openEditModal(u) {
    document.getElementById("userFormModalLabel").textContent = `Edit User #${u.user_id}`;
    document.getElementById("formUserId").value = String(u.user_id);
    document.getElementById("formUsername").value = u.username || "";
    document.getElementById("formFullName").value = u.full_name || "";
    document.getElementById("formEmail").value = u.email || "";
    document.getElementById("formRole").value = ["Patient", "Doctor", "Therapist", "Admin"].includes(u.role) ? u.role : "Patient";
    document.getElementById("formPhone").value = u.phone || "";
    document.getElementById("formPassword").value = "";
    document.getElementById("formPasswordGroup").classList.add("d-none");
    document.getElementById("userFormAlert").classList.add("d-none");

    const modalEl = document.getElementById("userFormModal");
    if (modalEl && window.bootstrap?.Modal) {
      if (!formModal) formModal = new window.bootstrap.Modal(modalEl);
      formModal.show();
    }
  }

  function openDeleteModal(u) {
    state.deleteTargetId = u.user_id;
    const txt = document.getElementById("deleteUserConfirmText");
    if (txt) {
      txt.innerHTML = `Are you sure you want to delete <strong>${escapeHtml(u.full_name || u.username)}</strong> (#${escapeHtml(u.user_id)})? This action cannot be undone.`;
    }
    const modalEl = document.getElementById("deleteUserModal");
    if (modalEl && window.bootstrap?.Modal) {
      if (!deleteModal) deleteModal = new window.bootstrap.Modal(modalEl);
      deleteModal.show();
    }
  }

  // --------------------------------------------------------------------------
  // 8. Event Listeners & Init
  // --------------------------------------------------------------------------
  document.addEventListener("DOMContentLoaded", () => {
    // Ensure Navy Sidebar renders on Admin Users page
    if (typeof window.renderMultiTherapySidebar === "function") {
      window.renderMultiTherapySidebar();
    }

    const navUsername = document.getElementById("navUsername");
    const navRole = document.getElementById("navRole");
    const navAvatar = document.getElementById("navAvatar");
    const adminName = verifiedAdmin.name || "Multi Therapy Administrator";
    if (navUsername) navUsername.textContent = adminName;
    if (navRole) navRole.textContent = "Administrator";
    if (navAvatar) navAvatar.textContent = adminName.charAt(0).toUpperCase() || "A";

    const searchInput = document.getElementById("usersSearchInput");
    const roleSelect = document.getElementById("roleFilterSelect");
    const statusSelect = document.getElementById("statusFilterSelect");
    const pageSizeSelect = document.getElementById("usersPageSize");

    function triggerSearch() {
      state.search = searchInput ? searchInput.value.trim() : "";
      state.role = roleSelect ? roleSelect.value : "all";
      state.status = statusSelect ? statusSelect.value : "all";
      state.page = 1;
      fetchUsers();
    }

    function resetAllFilters() {
      if (searchInput) searchInput.value = "";
      if (roleSelect) roleSelect.value = "all";
      if (statusSelect) statusSelect.value = "all";
      state.search = "";
      state.role = "all";
      state.status = "all";
      state.page = 1;
      fetchUsers();
    }

    searchInput?.addEventListener("input", () => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        state.search = searchInput.value.trim();
        state.page = 1;
        fetchUsers();
      }, 350);
    });

    searchInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        clearTimeout(searchDebounce);
        triggerSearch();
      }
    });

    roleSelect?.addEventListener("change", () => {
      state.role = roleSelect.value;
      state.page = 1;
      fetchUsers();
    });

    statusSelect?.addEventListener("change", () => {
      state.status = statusSelect.value;
      state.page = 1;
      fetchUsers();
    });

    pageSizeSelect?.addEventListener("change", () => {
      state.limit = parseInt(pageSizeSelect.value, 10) || 10;
      state.page = 1;
      fetchUsers();
    });

    document.getElementById("btnSearchUsers")?.addEventListener("click", triggerSearch);
    document.getElementById("btnResetFilters")?.addEventListener("click", resetAllFilters);
    document.getElementById("btnEmptyReset")?.addEventListener("click", resetAllFilters);
    document.getElementById("btnRefreshUsers")?.addEventListener("click", fetchUsers);
    document.getElementById("btnRetryUsers")?.addEventListener("click", fetchUsers);
    document.getElementById("btnAddUser")?.addEventListener("click", openAddModal);

    // Add / Edit Form Submit
    document.getElementById("userForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const alertBox = document.getElementById("userFormAlert");
      const saveBtn = document.getElementById("btnSaveUser");
      alertBox?.classList.add("d-none");

      const userId = document.getElementById("formUserId").value.trim();
      const isEdit = Boolean(userId);
      const payload = {
        username: document.getElementById("formUsername").value.trim(),
        full_name: document.getElementById("formFullName").value.trim(),
        email: document.getElementById("formEmail").value.trim(),
        role: document.getElementById("formRole").value,
        phone: document.getElementById("formPhone").value.trim()
      };
      if (!isEdit) {
        payload.password = document.getElementById("formPassword").value;
      } else {
        payload.user_id = parseInt(userId, 10);
      }

      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving...";
      }

      try {
        const res = await callAdminUsersApi("/api/admin/users", {
          method: isEdit ? "PUT" : "POST",
          headers: getAuthHeaders(true),
          body: JSON.stringify(payload)
        });
        formModal?.hide();
        showSuccess(res.message || (isEdit ? "User updated successfully." : "User created successfully."));
        fetchUsers();
      } catch (err) {
        if (alertBox) {
          alertBox.textContent = err.message || "Failed to save user.";
          alertBox.classList.remove("d-none");
        }
      } finally {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = "Save User";
        }
      }
    });

    // Delete Confirm
    document.getElementById("btnConfirmDeleteUser")?.addEventListener("click", async () => {
      if (!state.deleteTargetId) return;
      const btn = document.getElementById("btnConfirmDeleteUser");
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Deleting...";
      }
      try {
        const res = await callAdminUsersApi(`/api/admin/users?user_id=${encodeURIComponent(state.deleteTargetId)}`, {
          method: "DELETE",
          headers: getAuthHeaders()
        });
        deleteModal?.hide();
        showSuccess(res.message || "User deleted successfully.");
        fetchUsers();
      } catch (err) {
        deleteModal?.hide();
        showError(err.message || "Failed to delete user.");
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Delete";
        }
      }
    });

    fetchUsers();
  });
})();
