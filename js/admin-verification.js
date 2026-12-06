(function () {
  "use strict";

  async function loadAll() {
    const [docsRes, therRes] = await Promise.all([
      MTAdmin.api("/api/admin/doctor-documents").catch(() => ({ documents: [] })),
      MTAdmin.api("/api/admin/therapists").catch(() => ({ therapists: [] }))
    ]);

    const docBody = document.getElementById("docVerifBody");
    const docs = docsRes.documents || [];
    docBody.innerHTML = docs.length
      ? docs.map((d) => `
          <tr>
            <td><strong>${MTAdmin.esc(d.doctor_name || `Doctor #${d.doctor_id}`)}</strong><br><span class="small text-muted">${MTAdmin.esc(d.doctor_email || "")}</span></td>
            <td>${MTAdmin.esc(d.specialization || "-")}</td>
            <td>${MTAdmin.esc(d.doc_type)}<br><span class="small text-muted">${MTAdmin.esc(d.file_name || "")}</span></td>
            <td><span class="badge ${d.status === "approved" ? "bg-success-subtle text-success" : d.status === "rejected" ? "bg-danger-subtle text-danger" : "bg-warning-subtle text-warning"}">${MTAdmin.esc(d.status || "pending")}</span></td>
            <td class="small text-muted">${MTAdmin.esc(d.rejection_remarks || "-")}</td>
            <td class="text-end">
              <a class="btn btn-sm btn-outline-secondary" href="/api/admin/doctor-documents/preview?doc_id=${encodeURIComponent(d.doc_id)}" target="_blank" rel="noopener">Preview</a>
              <button type="button" class="btn btn-sm btn-success" data-doc-approve="${d.doc_id}">Approve</button>
              <button type="button" class="btn btn-sm btn-outline-danger" data-doc-reject="${d.doc_id}">Reject</button>
            </td>
          </tr>
        `).join("")
      : '<tr><td colspan="6" class="text-center py-4 text-muted">No doctor documents uploaded yet.</td></tr>';

    docBody.querySelectorAll("[data-doc-approve]").forEach((b) => {
      b.addEventListener("click", async () => {
        await MTAdmin.api("/api/admin/doctor-documents/verify", {
          method: "POST",
          body: JSON.stringify({ doc_id: b.getAttribute("data-doc-approve"), action: "approve" })
        });
        MTAdmin.toast("Doctor document approved.", "success");
        loadAll();
      });
    });
    docBody.querySelectorAll("[data-doc-reject]").forEach((b) => {
      b.addEventListener("click", async () => {
        const reason = prompt("Enter rejection reason:", "Document unclear or expired");
        if (!reason) return;
        await MTAdmin.api("/api/admin/doctor-documents/verify", {
          method: "POST",
          body: JSON.stringify({ doc_id: b.getAttribute("data-doc-reject"), action: "reject", remarks: reason })
        });
        MTAdmin.toast("Doctor document rejected.", "info");
        loadAll();
      });
    });

    const tBody = document.getElementById("therapistVerifBody");
    const therapists = therRes.therapists || [];
    tBody.innerHTML = therapists.length
      ? therapists.map((t) => `
          <tr>
            <td><strong>${MTAdmin.esc(t.name)}</strong><br><span class="small text-muted">${MTAdmin.esc(t.email || t.contact || "")}</span></td>
            <td>${MTAdmin.esc(t.specialization || "-")}</td>
            <td class="small">${Number(t.assigned_patients || 0)} patients &middot; ${Number(t.total_sessions || 0)} sessions</td>
            <td><span class="badge ${t.verification_status === "verified" ? "bg-success-subtle text-success" : t.verification_status === "rejected" ? "bg-danger-subtle text-danger" : "bg-warning-subtle text-warning"}">${MTAdmin.esc(t.verification_status)}</span></td>
            <td><span class="badge ${t.account_status === "active" ? "bg-primary-subtle text-primary" : "bg-secondary-subtle text-secondary"}">${MTAdmin.esc(t.account_status)}</span></td>
            <td class="text-end">
              <button type="button" class="btn btn-sm btn-success" data-tp-verify="${t.therapist_id}">Verify</button>
              <button type="button" class="btn btn-sm btn-outline-danger" data-tp-reject="${t.therapist_id}">Reject</button>
              <button type="button" class="btn btn-sm btn-outline-warning" data-tp-suspend="${t.therapist_id}" data-cur="${MTAdmin.esc(t.account_status)}">${t.account_status === "suspended" ? "Reactivate" : "Suspend"}</button>
            </td>
          </tr>
        `).join("")
      : '<tr><td colspan="6" class="text-center py-4 text-muted">No therapists found.</td></tr>';

    tBody.querySelectorAll("[data-tp-verify]").forEach((b) => {
      b.addEventListener("click", async () => {
        await MTAdmin.api("/api/admin/therapists", { method: "PUT", body: JSON.stringify({ therapist_id: b.getAttribute("data-tp-verify"), verification_status: "verified" }) });
        MTAdmin.toast("Therapist verified.", "success");
        loadAll();
      });
    });
    tBody.querySelectorAll("[data-tp-reject]").forEach((b) => {
      b.addEventListener("click", async () => {
        const reason = prompt("Rejection reason:", "Qualification verification failed");
        if (!reason) return;
        await MTAdmin.api("/api/admin/therapists", { method: "PUT", body: JSON.stringify({ therapist_id: b.getAttribute("data-tp-reject"), verification_status: "rejected", reason }) });
        MTAdmin.toast("Therapist rejected.", "info");
        loadAll();
      });
    });
    tBody.querySelectorAll("[data-tp-suspend]").forEach((b) => {
      b.addEventListener("click", async () => {
        const nextStatus = b.getAttribute("data-cur") === "suspended" ? "active" : "suspended";
        await MTAdmin.api("/api/admin/therapists", { method: "PUT", body: JSON.stringify({ therapist_id: b.getAttribute("data-tp-suspend"), account_status: nextStatus }) });
        MTAdmin.toast(`Therapist status updated to ${nextStatus}.`, "info");
        loadAll();
      });
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("btnRefreshVerif").addEventListener("click", loadAll);
    loadAll().catch((e) => MTAdmin.toast(e.message, "danger"));
  });
})();
