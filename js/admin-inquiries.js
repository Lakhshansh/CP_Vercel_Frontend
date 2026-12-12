(function () {
  "use strict";
  let items = [];

  function badgeClass(status) {
    const s = String(status || "new").toLowerCase();
    if (s === "resolved" || s === "closed") return "bg-success-subtle text-success border-success-subtle";
    if (s === "in_progress") return "bg-warning-subtle text-warning border-warning-subtle";
    return "bg-primary-subtle text-primary border-primary-subtle";
  }

  async function loadInquiries() {
    const search = encodeURIComponent((document.getElementById("inqSearch")?.value || "").trim());
    const status = encodeURIComponent(document.getElementById("inqStatusFilter")?.value || "all");
    const tbody = document.getElementById("inquiriesTableBody");
    try {
      const data = await MTAdmin.api(`/api/admin/inquiries?search=${search}&status=${status}`);
      const st = data.stats || {};
      document.getElementById("inqStatTotal").textContent = st.total || 0;
      document.getElementById("inqStatNew").textContent = st.new || 0;
      document.getElementById("inqStatProg").textContent = st.in_progress || 0;
      document.getElementById("inqStatResolved").textContent = st.resolved || 0;

      items = Array.isArray(data.inquiries) ? data.inquiries : [];
      if (!items.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No inquiries match the current filter.</td></tr>`;
        return;
      }

      tbody.innerHTML = items.map((r) => `
        <tr>
          <td class="text-muted">#${MTAdmin.esc(r.id)}</td>
          <td>
            <div class="fw-semibold" style="color:#0B2B50;">${MTAdmin.esc(r.name || "—")}</div>
            <div class="text-muted" style="font-size:11.5px;">${MTAdmin.esc(r.email || "")}${r.phone ? ` · ${MTAdmin.esc(r.phone)}` : ""}</div>
          </td>
          <td>${MTAdmin.esc(r.user_type || "General")}</td>
          <td class="fw-medium">${MTAdmin.esc(r.subject || "—")}</td>
          <td class="text-muted">${MTAdmin.esc(r.created_at ? new Date(r.created_at).toLocaleDateString() : "—")}</td>
          <td><span class="badge border ${badgeClass(r.status)}">${MTAdmin.esc(String(r.status || "new").replace("_", " ").toUpperCase())}</span></td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-sm btn-outline-primary btn-inq-view" data-id="${MTAdmin.esc(r.id)}">View</button>
            <button type="button" class="btn btn-sm btn-outline-success btn-inq-status" data-id="${MTAdmin.esc(r.id)}" data-status="resolved">Resolve</button>
            <button type="button" class="btn btn-sm btn-outline-danger btn-inq-del" data-id="${MTAdmin.esc(r.id)}">Delete</button>
          </td>
        </tr>
      `).join("");

      tbody.querySelectorAll(".btn-inq-view").forEach((btn) => {
        btn.addEventListener("click", () => {
          const r = items.find((x) => String(x.id) === String(btn.getAttribute("data-id")));
          if (!r) return;
          document.getElementById("inqModalSubject").textContent = r.subject || "Inquiry Details";
          document.getElementById("inqModalBody").innerHTML = `
            <div class="row g-2 small mb-3">
              <div class="col-md-6"><strong>From:</strong> ${MTAdmin.esc(r.name)} (${MTAdmin.esc(r.email)})</div>
              <div class="col-md-6"><strong>Phone:</strong> ${MTAdmin.esc(r.phone || "—")}</div>
              <div class="col-md-6"><strong>Type:</strong> ${MTAdmin.esc(r.user_type || "General")}</div>
              <div class="col-md-6"><strong>Status:</strong> ${MTAdmin.esc(String(r.status || "new").toUpperCase())}</div>
            </div>
            <div class="p-3 rounded border bg-light small" style="white-space:pre-wrap;">${MTAdmin.esc(r.message || "")}</div>
            <div class="d-flex flex-wrap gap-2 mt-3">
              <button type="button" class="btn btn-sm btn-outline-warning btn-modal-st" data-id="${MTAdmin.esc(r.id)}" data-status="in_progress">Mark In Progress</button>
              <button type="button" class="btn btn-sm btn-outline-success btn-modal-st" data-id="${MTAdmin.esc(r.id)}" data-status="resolved">Mark Resolved</button>
              <button type="button" class="btn btn-sm btn-outline-secondary btn-modal-st" data-id="${MTAdmin.esc(r.id)}" data-status="closed">Close</button>
            </div>
          `;
          const reply = document.getElementById("inqModalReply");
          reply.href = `mailto:${encodeURIComponent(r.email || "")}?subject=${encodeURIComponent("Re: " + (r.subject || "Multi Therapy Support"))}`;
          document.querySelectorAll(".btn-modal-st").forEach((sb) => {
            sb.addEventListener("click", () => updateStatus(sb.getAttribute("data-id"), sb.getAttribute("data-status")));
          });
          bootstrap.Modal.getOrCreateInstance(document.getElementById("inquiryDetailModal")).show();
        });
      });

      tbody.querySelectorAll(".btn-inq-status").forEach((btn) => {
        btn.addEventListener("click", () => updateStatus(btn.getAttribute("data-id"), btn.getAttribute("data-status")));
      });

      tbody.querySelectorAll(".btn-inq-del").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!window.confirm("Delete this contact inquiry permanently?")) return;
          try {
            await MTAdmin.api("/api/admin/inquiries", { method: "DELETE", body: JSON.stringify({ id: Number(btn.getAttribute("data-id")) }) });
            MTAdmin.toast("Inquiry deleted.", "success");
            loadInquiries();
          } catch (err) {
            MTAdmin.toast(err.message, "danger");
          }
        });
      });
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center text-danger py-4">${MTAdmin.esc(err.message || "Failed to load inquiries.")}</td></tr>`;
    }
  }

  async function updateStatus(id, status) {
    try {
      const res = await MTAdmin.api("/api/admin/inquiries", {
        method: "PATCH",
        body: JSON.stringify({ id: Number(id), status })
      });
      MTAdmin.toast(res.message || "Status updated.", "success");
      const mEl = document.getElementById("inquiryDetailModal");
      if (mEl && window.bootstrap) {
        const inst = bootstrap.Modal.getInstance(mEl);
        if (inst) inst.hide();
      }
      loadInquiries();
    } catch (err) {
      MTAdmin.toast(err.message, "danger");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("btnRefreshInquiries").addEventListener("click", loadInquiries);
    document.getElementById("inqStatusFilter").addEventListener("change", loadInquiries);
    let t;
    document.getElementById("inqSearch").addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(loadInquiries, 250);
    });
    loadInquiries();
  });
})();
