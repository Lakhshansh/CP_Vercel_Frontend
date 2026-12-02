// ============================================================================
// Multi Therapy - Admin Real-Time Notification System Controller
// Powers Header Bell, Live Unread Badge, Dropdown Panel, Real-Time Polling,
// Mark Read / Unread, Mark All Read, Delete, Cross-Tab Sync, and History Page.
// Strictly restricted to authorized Admin users.
// ============================================================================

(function () {
  "use strict";

  if (typeof window === "undefined") return;

  const POLL_INTERVAL_MS = 10000;
  const BROADCAST_KEY = "mt_admin_notif_sync";

  const EVENT_META = {
    new_patient: { label: "Patient Reg", icon: "👤", color: "#0866f5", bg: "#eff6ff" },
    new_doctor: { label: "Doctor Reg", icon: "🩺", color: "#d97706", bg: "#fffbeb" },
    new_therapist: { label: "Therapist Reg", icon: "🧑‍⚕️", color: "#7c3aed", bg: "#f5f3ff" },
    new_appointment: { label: "Appointment", icon: "📅", color: "#0284c7", bg: "#e0f2fe" },
    new_hospital: { label: "Hospital Reg", icon: "🏥", color: "#059669", bg: "#ecfdf5" },
    new_payment: { label: "Payment", icon: "💳", color: "#059669", bg: "#ecfdf5" },
    subscription_expired: { label: "Subscription", icon: "⏳", color: "#dc2626", bg: "#fef2f2" },
    new_support_request: { label: "Support", icon: "📩", color: "#b45309", bg: "#fef3c7" }
  };

  let pollTimer = null;
  let broadcastChannel = null;
  let latestState = {
    notifications: [],
    unread_count: 0,
    total_count: 0,
    read_count: 0,
    today_count: 0,
    type_counts: {}
  };
  let initialLoadDone = false;
  let lastHighestId = 0;

  let historyFilters = {
    status: "all",
    event_type: "all",
    search: "",
    page: 1,
    limit: 15
  };

  function getBasePath() {
    const path = window.location.pathname.replace(/\\/g, "/");
    const segments = path.split("/").filter(Boolean);
    if (segments.length > 1) return "../".repeat(segments.length - 1);
    return "./";
  }

  function isAuthorizedAdmin() {
    try {
      const rawUser = localStorage.getItem("currentUser");
      const user = rawUser ? JSON.parse(rawUser) : null;
      const role = ((user && user.role) || "").toLowerCase();
      const adminRole = (localStorage.getItem("adminRole") || "").toLowerCase();
      const isSess = sessionStorage.getItem("admin_logged_in") === "true";

      if (["patient", "doctor", "practitioner", "therapist", "caregiver", "hospital"].includes(role)) {
        return false;
      }
      return (
        ["admin", "superadmin", "administrator"].includes(role) ||
        ["admin", "superadmin", "administrator"].includes(adminRole) ||
        isSess
      );
    } catch (_) {
      return false;
    }
  }

  function getAdminHeaders(extra = {}) {
    let user = {};
    try {
      user = JSON.parse(localStorage.getItem("currentUser") || "{}") || {};
    } catch (_) {}
    const adminToken = localStorage.getItem("adminToken") || user.token || "mt_admin_session_active";
    const adminRole = localStorage.getItem("adminRole") || user.role || "admin";
    return {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "Cache-Control": "no-cache",
      "Authorization": `Bearer ${adminToken}`,
      "X-Admin-Token": adminToken,
      "X-Admin-Role": adminRole,
      "X-Admin-User": user.username || user.name || "admin",
      ...extra
    };
  }

  function escapeHtml(str) {
    if (str == null) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function formatRelativeTime(isoStr) {
    if (!isoStr) return "";
    try {
      const ts = new Date(isoStr).getTime();
      if (isNaN(ts)) return "";
      const diffMins = Math.floor((Date.now() - ts) / 60000);
      if (diffMins < 1) return "Just now";
      if (diffMins < 60) return `${diffMins}m ago`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `${diffHours}h ago`;
      const diffDays = Math.floor(diffHours / 24);
      if (diffDays === 1) return "Yesterday";
      if (diffDays < 7) return `${diffDays}d ago`;
      return new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    } catch (_) {
      return "";
    }
  }

  function formatFullDateTime(isoStr) {
    if (!isoStr) return "--";
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return String(isoStr);
      return d.toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (_) {
      return String(isoStr);
    }
  }

  function getEventMeta(type) {
    return EVENT_META[type] || { label: "Alert", icon: "🔔", color: "#0866f5", bg: "#eff6ff" };
  }

  function broadcastUpdate() {
    try {
      if (broadcastChannel) broadcastChannel.postMessage({ ts: Date.now() });
      localStorage.setItem(BROADCAST_KEY, String(Date.now()));
    } catch (_) {}
  }

  function showToast(title, message, meta) {
    let container = document.getElementById("mtAdminToastContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "mtAdminToastContainer";
      container.style.cssText = "position:fixed;bottom:84px;right:20px;z-index:12000;display:flex;flex-direction:column;gap:10px;max-width:340px;width:calc(100vw - 32px);pointer-events:none;";
      document.body.appendChild(container);
    }
    const toast = document.createElement("div");
    toast.style.cssText = "background:#ffffff;border:1.5px solid #bfdbfe;border-left:4px solid " + (meta.color || "#0866f5") + ";border-radius:12px;padding:12px 14px;box-shadow:0 12px 28px rgba(10,31,59,0.18);display:flex;gap:10px;align-items:flex-start;pointer-events:auto;animation:mtProfileDropFade 0.2s ease;";
    toast.innerHTML = `
      <div style="width:32px;height:32px;border-radius:50%;background:${meta.bg};color:${meta.color};display:flex;align-items:center;justify-content:center;font-size:15px;flex-shrink:0;">${meta.icon}</div>
      <div style="flex:1;min-width:0;">
        <div style="font-size:12.5px;font-weight:800;color:#0f172a;margin-bottom:2px;">${escapeHtml(title)}</div>
        <div style="font-size:11.5px;color:#475569;line-height:1.4;overflow-wrap:anywhere;">${escapeHtml(message)}</div>
      </div>
      <button type="button" aria-label="Dismiss alert" style="background:none;border:none;color:#94a3b8;font-size:16px;line-height:1;cursor:pointer;padding:0;">&times;</button>
    `;
    toast.querySelector("button").onclick = () => toast.remove();
    container.appendChild(toast);
    setTimeout(() => { if (toast.parentElement) toast.remove(); }, 6000);
  }

  async function apiFetchNotifications(params = {}) {
    if (!isAuthorizedAdmin()) return null;
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    });
    qs.set("_t", String(Date.now()));
    const url = `${getBasePath()}api/admin/notifications?${qs.toString()}`.replace(/^\.\//, "/");
    const res = await fetch(url, {
      method: "GET",
      credentials: "include",
      headers: getAdminHeaders()
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) return null;
      throw new Error(`HTTP ${res.status}`);
    }
    return res.json();
  }

  async function apiUpdateNotification(payload) {
    if (!isAuthorizedAdmin()) return null;
    const url = `${getBasePath()}api/admin/notifications`.replace(/^\.\//, "/");
    const res = await fetch(url, {
      method: "PATCH",
      credentials: "include",
      headers: getAdminHeaders(),
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function apiDeleteNotification(params) {
    if (!isAuthorizedAdmin()) return null;
    const qs = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null) qs.set(k, String(v));
    });
    const url = `${getBasePath()}api/admin/notifications?${qs.toString()}`.replace(/^\.\//, "/");
    const res = await fetch(url, {
      method: "DELETE",
      credentials: "include",
      headers: getAdminHeaders()
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function updateAllBadges(unreadCount) {
    const count = Math.max(0, Number(unreadCount || 0));
    const display = count > 99 ? "99+" : String(count);

    const headerBadges = document.querySelectorAll("#headerNotifBadge, .shared-notif-badge, .doc-notif-badge");
    headerBadges.forEach((b) => {
      b.textContent = display;
      b.style.display = "flex";
      b.style.background = count > 0 ? "#ef4444" : "#64748b";
    });

    const sidebarBadge = document.getElementById("sbAdminNotifBadge");
    if (sidebarBadge) {
      sidebarBadge.textContent = display;
      sidebarBadge.style.display = count > 0 ? "inline-flex" : "none";
    }
  }

  function renderHeaderDropdown() {
    const dropdown = document.getElementById("headerNotifDropdown");
    if (!dropdown) return;

    const base = getBasePath();
    const list = latestState.notifications || [];
    const unread = Number(latestState.unread_count || 0);

    const headerHtml = `
      <div class="shared-notif-header mt-admin-notif-hdr">
        <div style="display:flex;align-items:center;gap:7px;">
          <strong style="color:#103463;font-size:13.5px;">Admin Notifications</strong>
          <span class="badge ${unread > 0 ? "bg-danger" : "bg-secondary"}" style="font-size:10.5px;border-radius:999px;">${unread} Unread</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          ${unread > 0 ? `<button type="button" class="mt-notif-link-btn" data-notif-action="mark-all">✓ Mark all read</button>` : ""}
          <button type="button" class="mt-notif-icon-btn" title="Refresh notifications" aria-label="Refresh notifications" data-notif-action="refresh">↻</button>
        </div>
      </div>
    `;

    let bodyHtml = "";
    if (list.length === 0) {
      bodyHtml = `
        <div class="mt-notif-empty">
          <div style="font-size:26px;margin-bottom:6px;">🔔</div>
          <div style="font-weight:700;color:#334155;">No notifications yet</div>
          <div style="font-size:11.5px;color:#64748b;margin-top:2px;">Real-time admin alerts will appear here.</div>
        </div>
      `;
    } else {
      bodyHtml = `<div class="mt-notif-scroll-list">` + list.slice(0, 12).map((n) => {
        const meta = getEventMeta(n.event_type);
        const isUnread = !n.is_read;
        const targetHref = (n.action_url || "./admin-notifications.html").replace(/^\.\//, base);
        return `
          <div class="shared-notif-item mt-admin-notif-row ${isUnread ? "is-unread" : ""}" data-notif-id="${n.notification_id}" data-target-url="${escapeHtml(targetHref)}">
            <div class="mt-notif-avatar" style="background:${meta.bg};color:${meta.color};">${meta.icon}</div>
            <div class="mt-notif-content">
              <div class="mt-notif-top-line">
                <span class="mt-notif-type-chip" style="color:${meta.color};background:${meta.bg};">${escapeHtml(meta.label)}</span>
                <span class="mt-notif-time">${escapeHtml(formatRelativeTime(n.created_at))}</span>
              </div>
              <div class="mt-notif-title">
                ${isUnread ? `<span class="mt-unread-dot" aria-label="Unread"></span>` : ""}
                <span>${escapeHtml(n.title)}</span>
              </div>
              <div class="mt-notif-msg">${escapeHtml(n.message)}</div>
              <div class="mt-notif-row-actions">
                <button type="button" class="mt-notif-mini-btn" data-notif-action="${isUnread ? "mark-read" : "mark-unread"}" data-id="${n.notification_id}" title="${isUnread ? "Mark as read" : "Mark as unread"}">
                  ${isUnread ? "✓ Read" : "↺ Unread"}
                </button>
                <button type="button" class="mt-notif-mini-btn danger" data-notif-action="delete" data-id="${n.notification_id}" title="Delete notification">
                  🗑️ Delete
                </button>
              </div>
            </div>
          </div>
        `;
      }).join("") + `</div>`;
    }

    const footerHtml = `
      <div class="mt-notif-dropdown-footer">
        <a href="${base}admin-notifications.html" class="mt-notif-history-link">
          <span>View Notification History</span>
          <span>&rarr;</span>
        </a>
      </div>
    `;

    dropdown.innerHTML = headerHtml + bodyHtml + footerHtml;
  }

  async function refreshNotifications({ forceSync = false, toastOnNew = false } = {}) {
    if (!isAuthorizedAdmin()) return;
    try {
      const data = await apiFetchNotifications({ limit: 15, sync: forceSync ? "1" : "0" });
      if (!data || !data.success) return;

      const incomingList = Array.isArray(data.notifications) ? data.notifications : [];
      const maxId = incomingList.reduce((acc, n) => Math.max(acc, Number(n.notification_id || 0)), 0);

      if (initialLoadDone && toastOnNew && maxId > lastHighestId) {
        const brandNew = incomingList.filter((n) => Number(n.notification_id || 0) > lastHighestId && !n.is_read);
        if (brandNew.length > 0) {
          const newest = brandNew[0];
          showToast(newest.title, newest.message, getEventMeta(newest.event_type));
          const bell = document.getElementById("btnHeaderNotifications");
          if (bell) {
            bell.classList.remove("mt-bell-pulse");
            void bell.offsetWidth;
            bell.classList.add("mt-bell-pulse");
          }
        }
      }

      if (maxId > lastHighestId) lastHighestId = maxId;
      initialLoadDone = true;

      latestState = {
        notifications: incomingList,
        unread_count: Number(data.unread_count || 0),
        total_count: Number(data.total_count || 0),
        read_count: Number(data.read_count || 0),
        today_count: Number(data.today_count || 0),
        type_counts: data.type_counts || {}
      };

      updateAllBadges(latestState.unread_count);
      renderHeaderDropdown();

      if (document.getElementById("adminNotifHistoryList")) {
        loadHistoryPage();
      }
    } catch (err) {
      console.warn("[AdminNotifications] Poll notice:", err.message);
    }
  }

  async function markNotificationRead(id, markRead = true) {
    try {
      const res = await apiUpdateNotification({ id: Number(id), is_read: Boolean(markRead) });
      if (res && res.success) {
        latestState.unread_count = Number(res.unread_count || 0);
        latestState.notifications = (latestState.notifications || []).map((n) =>
          Number(n.notification_id) === Number(id) ? { ...n, is_read: Boolean(markRead) } : n
        );
        updateAllBadges(latestState.unread_count);
        renderHeaderDropdown();
        broadcastUpdate();
        if (document.getElementById("adminNotifHistoryList")) {
          await loadHistoryPage();
        }
      }
    } catch (err) {
      console.warn("[AdminNotifications] Mark read error:", err.message);
    }
  }

  async function markAllAsRead() {
    try {
      const res = await apiUpdateNotification({ mark_all: true });
      if (res && res.success) {
        latestState.unread_count = 0;
        latestState.notifications = (latestState.notifications || []).map((n) => ({ ...n, is_read: true }));
        updateAllBadges(0);
        renderHeaderDropdown();
        broadcastUpdate();
        if (document.getElementById("adminNotifHistoryList")) {
          await loadHistoryPage();
        }
      }
    } catch (err) {
      console.warn("[AdminNotifications] Mark all read error:", err.message);
    }
  }

  async function deleteNotification(id) {
    try {
      const res = await apiDeleteNotification({ id: Number(id) });
      if (res && res.success) {
        latestState.unread_count = Number(res.unread_count || 0);
        latestState.notifications = (latestState.notifications || []).filter((n) => Number(n.notification_id) !== Number(id));
        updateAllBadges(latestState.unread_count);
        renderHeaderDropdown();
        broadcastUpdate();
        if (document.getElementById("adminNotifHistoryList")) {
          await loadHistoryPage();
        }
      }
    } catch (err) {
      console.warn("[AdminNotifications] Delete error:", err.message);
    }
  }

  async function clearReadNotifications() {
    try {
      const res = await apiDeleteNotification({ clear_read: "1" });
      if (res && res.success) {
        latestState.unread_count = Number(res.unread_count || 0);
        latestState.notifications = (latestState.notifications || []).filter((n) => !n.is_read);
        updateAllBadges(latestState.unread_count);
        renderHeaderDropdown();
        broadcastUpdate();
        if (document.getElementById("adminNotifHistoryList")) {
          await loadHistoryPage();
        }
      }
    } catch (err) {
      console.warn("[AdminNotifications] Clear read error:", err.message);
    }
  }

  // --------------------------------------------------------------------------
  // Notification History Page Controller (admin-notifications.html)
  // --------------------------------------------------------------------------
  async function loadHistoryPage() {
    const listEl = document.getElementById("adminNotifHistoryList");
    if (!listEl || !isAuthorizedAdmin()) return;

    try {
      const data = await apiFetchNotifications({
        page: historyFilters.page,
        limit: historyFilters.limit,
        status: historyFilters.status,
        event_type: historyFilters.event_type,
        search: historyFilters.search
      });
      if (!data || !data.success) {
        listEl.innerHTML = `<div class="mt-hist-empty">Unable to load notification history. Please refresh.</div>`;
        return;
      }

      updateAllBadges(data.unread_count);

      const kpiTotal = document.getElementById("notifKpiTotal");
      const kpiUnread = document.getElementById("notifKpiUnread");
      const kpiRead = document.getElementById("notifKpiRead");
      const kpiToday = document.getElementById("notifKpiToday");
      if (kpiTotal) kpiTotal.textContent = Number(data.total_count || 0).toLocaleString("en-IN");
      if (kpiUnread) kpiUnread.textContent = Number(data.unread_count || 0).toLocaleString("en-IN");
      if (kpiRead) kpiRead.textContent = Number(data.read_count || 0).toLocaleString("en-IN");
      if (kpiToday) kpiToday.textContent = Number(data.today_count || 0).toLocaleString("en-IN");

      const items = data.notifications || [];
      if (items.length === 0) {
        listEl.innerHTML = `
          <div class="mt-hist-empty">
            <div style="font-size:38px;margin-bottom:8px;">🔔</div>
            <div style="font-size:16px;font-weight:800;color:#1e293b;">No matching notifications found</div>
            <div style="font-size:13px;color:#64748b;margin-top:4px;">Try switching filter tabs or clearing your search query.</div>
          </div>
        `;
      } else {
        const base = getBasePath();
        listEl.innerHTML = items.map((n) => {
          const meta = getEventMeta(n.event_type);
          const isUnread = !n.is_read;
          const targetHref = (n.action_url || "./admin-dashboard.html").replace(/^\.\//, base);

          let metaDetailsHtml = "";
          if (n.metadata && typeof n.metadata === "object") {
            const pills = [];
            if (n.metadata.email) pills.push(`📧 ${n.metadata.email}`);
            if (n.metadata.phone) pills.push(`📞 ${n.metadata.phone}`);
            if (n.metadata.amount) pills.push(`💰 ₹${Number(n.metadata.amount).toLocaleString("en-IN")}`);
            if (n.metadata.specialization) pills.push(`🩺 ${n.metadata.specialization}`);
            if (n.metadata.expired_on) pills.push(`⏳ Expired ${n.metadata.expired_on}`);
            if (n.metadata.razorpay_payment_id) pills.push(`🧾 ${n.metadata.razorpay_payment_id}`);
            if (pills.length) {
              metaDetailsHtml = `<div class="mt-hist-meta-tags">${pills.map(p => `<span>${escapeHtml(p)}</span>`).join("")}</div>`;
            }
          }

          return `
            <article class="mt-hist-card ${isUnread ? "is-unread" : ""}" data-id="${n.notification_id}">
              <div class="mt-hist-icon" style="background:${meta.bg};color:${meta.color};">${meta.icon}</div>
              <div class="mt-hist-body">
                <div class="mt-hist-top">
                  <div class="mt-hist-badges">
                    <span class="mt-hist-type" style="background:${meta.bg};color:${meta.color};">${escapeHtml(n.event_label || meta.label)}</span>
                    ${isUnread
                      ? `<span class="mt-hist-status unread">● Unread</span>`
                      : `<span class="mt-hist-status read">✓ Read</span>`}
                  </div>
                  <span class="mt-hist-date" title="${escapeHtml(formatFullDateTime(n.created_at))}">
                    ${escapeHtml(formatRelativeTime(n.created_at))} · ${escapeHtml(formatFullDateTime(n.created_at))}
                  </span>
                </div>
                <h3 class="mt-hist-title">${escapeHtml(n.title)}</h3>
                <p class="mt-hist-msg">${escapeHtml(n.message)}</p>
                ${metaDetailsHtml}
                <div class="mt-hist-actions">
                  ${targetHref && !targetHref.includes("admin-notifications.html") ? `
                    <a href="${escapeHtml(targetHref)}" class="btn btn-sm btn-outline-primary fw-bold" data-hist-open="${n.notification_id}">
                      Open Record &rarr;
                    </a>
                  ` : ""}
                  <button type="button" class="btn btn-sm ${isUnread ? "btn-primary" : "btn-outline-secondary"} fw-bold" data-hist-action="${isUnread ? "mark-read" : "mark-unread"}" data-id="${n.notification_id}">
                    ${isUnread ? "✓ Mark as Read" : "↺ Mark Unread"}
                  </button>
                  <button type="button" class="btn btn-sm btn-outline-danger fw-bold" data-hist-action="delete" data-id="${n.notification_id}">
                    🗑️ Delete
                  </button>
                </div>
              </div>
            </article>
          `;
        }).join("");
      }

      // Render pagination
      const pagEl = document.getElementById("adminNotifPagination");
      const infoEl = document.getElementById("adminNotifPageInfo");
      const pag = data.pagination || { page: 1, total_pages: 1, filtered_total: items.length };
      if (infoEl) {
        infoEl.textContent = `Showing ${items.length} of ${pag.filtered_total || 0} notifications (Page ${pag.page} of ${pag.total_pages})`;
      }
      if (pagEl) {
        let html = `<button type="button" class="btn btn-sm btn-outline-secondary" ${pag.page <= 1 ? "disabled" : ""} data-hist-page="${pag.page - 1}">&laquo; Prev</button>`;
        html += `<span class="px-2 small fw-bold text-secondary">Page ${pag.page} / ${pag.total_pages}</span>`;
        html += `<button type="button" class="btn btn-sm btn-outline-secondary" ${pag.page >= pag.total_pages ? "disabled" : ""} data-hist-page="${pag.page + 1}">Next &raquo;</button>`;
        pagEl.innerHTML = html;
      }
    } catch (err) {
      listEl.innerHTML = `<div class="mt-hist-empty text-danger">Failed to load notifications: ${escapeHtml(err.message)}</div>`;
    }
  }

  function wireHistoryPageControls() {
    const root = document.getElementById("adminNotifHistoryPage");
    if (!root || root.dataset.wired === "true") return;
    root.dataset.wired = "true";

    // Read initial URL param (?type=...)
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const tParam = (urlParams.get("type") || "").trim();
      if (tParam) {
        historyFilters.event_type = tParam;
        const typeSelect = document.getElementById("filterNotifType");
        if (typeSelect) typeSelect.value = tParam;
      }
    } catch (_) {}

    const searchInput = document.getElementById("searchAdminNotifs");
    if (searchInput) {
      let debounce = null;
      searchInput.addEventListener("input", () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          historyFilters.search = searchInput.value.trim();
          historyFilters.page = 1;
          loadHistoryPage();
        }, 250);
      });
    }

    const typeSelect = document.getElementById("filterNotifType");
    if (typeSelect) {
      typeSelect.addEventListener("change", () => {
        historyFilters.event_type = typeSelect.value || "all";
        historyFilters.page = 1;
        loadHistoryPage();
      });
    }

    root.querySelectorAll("[data-status-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        root.querySelectorAll("[data-status-tab]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        historyFilters.status = btn.getAttribute("data-status-tab") || "all";
        historyFilters.page = 1;
        loadHistoryPage();
      });
    });

    const btnMarkAll = document.getElementById("btnHistMarkAllRead");
    if (btnMarkAll) btnMarkAll.addEventListener("click", markAllAsRead);

    const btnClearRead = document.getElementById("btnHistClearRead");
    if (btnClearRead) {
      btnClearRead.addEventListener("click", () => {
        if (confirm("Remove all read notifications from history?")) clearReadNotifications();
      });
    }

    const btnRefresh = document.getElementById("btnHistRefresh");
    if (btnRefresh) {
      btnRefresh.addEventListener("click", async () => {
        btnRefresh.disabled = true;
        await refreshNotifications({ forceSync: true, toastOnNew: false });
        btnRefresh.disabled = false;
      });
    }

    root.addEventListener("click", (e) => {
      const actionBtn = e.target.closest("[data-hist-action]");
      if (actionBtn) {
        const act = actionBtn.getAttribute("data-hist-action");
        const id = actionBtn.getAttribute("data-id");
        if (act === "mark-read") markNotificationRead(id, true);
        else if (act === "mark-unread") markNotificationRead(id, false);
        else if (act === "delete") deleteNotification(id);
        return;
      }

      const openLink = e.target.closest("[data-hist-open]");
      if (openLink) {
        const id = openLink.getAttribute("data-hist-open");
        if (id) markNotificationRead(id, true);
        return;
      }

      const pageBtn = e.target.closest("[data-hist-page]");
      if (pageBtn && !pageBtn.disabled) {
        const p = parseInt(pageBtn.getAttribute("data-hist-page") || "1", 10);
        if (p >= 1) {
          historyFilters.page = p;
          loadHistoryPage();
        }
      }
    });
  }

  function wireHeaderListeners() {
    const notifBtn = document.getElementById("btnHeaderNotifications");
    const notifDropdown = document.getElementById("headerNotifDropdown");
    if (notifBtn && notifDropdown && notifBtn.dataset.adminNotifWired !== "true") {
      notifBtn.dataset.adminNotifWired = "true";
      notifBtn.onclick = function (e) {
        e.stopPropagation();
        const isOpen = notifDropdown.classList.toggle("show");
        notifBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
        if (isOpen) {
          refreshNotifications({ forceSync: true, toastOnNew: false });
        }
      };
    }

    if (notifDropdown && notifDropdown.dataset.adminDelegated !== "true") {
      notifDropdown.dataset.adminDelegated = "true";
      notifDropdown.addEventListener("click", (e) => {
        e.stopPropagation();
        const actionBtn = e.target.closest("[data-notif-action]");
        if (actionBtn) {
          e.preventDefault();
          const act = actionBtn.getAttribute("data-notif-action");
          const id = actionBtn.getAttribute("data-id");
          if (act === "mark-all") markAllAsRead();
          else if (act === "refresh") refreshNotifications({ forceSync: true });
          else if (act === "mark-read") markNotificationRead(id, true);
          else if (act === "mark-unread") markNotificationRead(id, false);
          else if (act === "delete") deleteNotification(id);
          return;
        }

        const row = e.target.closest(".mt-admin-notif-row");
        if (row) {
          const id = row.getAttribute("data-notif-id");
          const targetUrl = row.getAttribute("data-target-url");
          if (id) markNotificationRead(id, true);
          if (targetUrl) {
            window.location.href = targetUrl;
          }
        }
      });
    }

    if (!document.body.dataset.mtAdminNotifOutsideWired) {
      document.body.dataset.mtAdminNotifOutsideWired = "true";
      document.addEventListener("click", (e) => {
        const dd = document.getElementById("headerNotifDropdown");
        const btn = document.getElementById("btnHeaderNotifications");
        if (dd && dd.classList.contains("show") && !dd.contains(e.target) && e.target !== btn && (!btn || !btn.contains(e.target))) {
          dd.classList.remove("show");
          if (btn) btn.setAttribute("aria-expanded", "false");
        }
      });
    }
  }

  function startPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (document.visibilityState === "visible" && isAuthorizedAdmin()) {
        refreshNotifications({ toastOnNew: true });
      }
    }, POLL_INTERVAL_MS);

    if (!window.__mtAdminNotifLifecycleWired) {
      window.__mtAdminNotifLifecycleWired = true;
      window.addEventListener("focus", () => {
        if (isAuthorizedAdmin()) refreshNotifications({ toastOnNew: true });
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && isAuthorizedAdmin()) {
          refreshNotifications({ toastOnNew: true });
        }
      });
      try {
        if (typeof BroadcastChannel !== "undefined") {
          broadcastChannel = new BroadcastChannel("mt_admin_notifications");
          broadcastChannel.onmessage = () => {
            if (isAuthorizedAdmin()) refreshNotifications({ toastOnNew: false });
          };
        }
      } catch (_) {}
      window.addEventListener("storage", (e) => {
        if (e.key === BROADCAST_KEY && isAuthorizedAdmin()) {
          refreshNotifications({ toastOnNew: false });
        }
      });
    }
  }

  function init() {
    if (!isAuthorizedAdmin()) {
      window.__mtAdminNotificationsActive = false;
      return;
    }
    window.__mtAdminNotificationsActive = true;
    wireHeaderListeners();
    wireHistoryPageControls();
    renderHeaderDropdown();
    refreshNotifications({ forceSync: true, toastOnNew: false });
    startPolling();
  }

  window.AdminNotifications = {
    init,
    refresh: refreshNotifications,
    markAsRead: (id) => markNotificationRead(id, true),
    markAsUnread: (id) => markNotificationRead(id, false),
    markAllAsRead,
    deleteNotification,
    clearReadNotifications,
    loadHistoryPage,
    wireHeaderListeners
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
