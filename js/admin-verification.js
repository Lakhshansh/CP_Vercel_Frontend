(function () {
  "use strict";

  async function withButtonLoading(btn, busyLabel, fn) {
    if (!btn) return fn();
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = busyLabel;
    try {
      await fn();
    } catch (err) {
      MTAdmin.toast((err && err.message) || "Action failed.", "danger");
    } finally {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  }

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
              <button type="button" class="btn btn-sm btn-success" data-doc-approve="${MTAdmin.esc(d.doc_id)}">Approve</button>
              <button type="button" class="btn btn-sm btn-outline-danger" data-doc-reject="${MTAdmin.esc(d.doc_id)}">Reject</button>
            </td>
          </tr>
        `).join("")
      : '<tr><td colspan="6" class="text-center py-4 text-muted">No doctor documents uploaded yet.</td></tr>';

    docBody.querySelectorAll("[data-doc-approve]").forEach((b) => {
      b.addEventListener("click", () => withButtonLoading(b, "Approving...", async () => {
        await MTAdmin.api("/api/admin/doctor-documents/verify", {
          method: "POST",
          body: JSON.stringify({ doc_id: b.getAttribute("data-doc-approve"), action: "approve" })
        });
        MTAdmin.toast("Doctor document approved.", "success");
        await loadAll();
      }));
    });
    docBody.querySelectorAll("[data-doc-reject]").forEach((b) => {
      b.addEventListener("click", () => {
        const reason = window.prompt("Enter rejection reason:", "Document unclear or expired");
        if (!reason || !reason.trim()) return;
        withButtonLoading(b, "Rejecting...", async () => {
          await MTAdmin.api("/api/admin/doctor-documents/verify", {
            method: "POST",
            body: JSON.stringify({ doc_id: b.getAttribute("data-doc-reject"), action: "reject", remarks: reason.trim() })
          });
          MTAdmin.toast("Doctor document rejected.", "info");
          await loadAll();
        });
      });
    });

    const tBody = document.getElementById("therapistVerifBody");
    const therapists = therRes.therapists || [];
    tBody.innerHTML = therapists.length
      ? therapists.map((t) => {
          const vStat = String(t.verification_status || "pending").toLowerCase();
          const aStat = String(t.account_status || "active").toLowerCase();
          const vBadge = vStat === "verified" ? "bg-success-subtle text-success" : vStat === "rejected" ? "bg-danger-subtle text-danger" : "bg-warning-subtle text-warning";
          const aBadge = aStat === "active" ? "bg-primary-subtle text-primary" : "bg-danger-subtle text-danger";
          return `
            <tr data-therapist-row="${MTAdmin.esc(t.therapist_id)}">
              <td>
                <strong>${MTAdmin.esc(t.name)}</strong>
                <br><span class="small text-muted">${MTAdmin.esc(t.email || t.contact || `ID #${t.therapist_id}`)}</span>
                ${t.rejection_reason ? `<div class="small text-danger mt-1">Reason: ${MTAdmin.esc(t.rejection_reason)}</div>` : ""}
              </td>
              <td>${MTAdmin.esc(t.specialization || "-")}</td>
              <td class="small">${Number(t.assigned_patients || 0)} patients &middot; ${Number(t.total_sessions || 0)} sessions</td>
              <td><span class="badge tp-verif-badge ${vBadge}">${MTAdmin.esc(vStat)}</span></td>
              <td><span class="badge tp-acct-badge ${aBadge}">${MTAdmin.esc(aStat)}</span></td>
              <td class="text-end text-nowrap">
                <button type="button" class="btn btn-sm btn-success" data-tp-verify="${MTAdmin.esc(t.therapist_id)}">Verify</button>
                <button type="button" class="btn btn-sm btn-outline-danger" data-tp-reject="${MTAdmin.esc(t.therapist_id)}">Reject</button>
                <button type="button" class="btn btn-sm btn-outline-warning" data-tp-suspend="${MTAdmin.esc(t.therapist_id)}" data-cur="${MTAdmin.esc(aStat)}">${aStat === "suspended" ? "Reactivate" : "Suspend"}</button>
              </td>
            </tr>
          `;
        }).join("")
      : '<tr><td colspan="6" class="text-center py-4 text-muted">No therapists found.</td></tr>';

    tBody.querySelectorAll("[data-tp-verify]").forEach((b) => {
      b.addEventListener("click", () => withButtonLoading(b, "Verifying...", async () => {
        const tid = b.getAttribute("data-tp-verify");
        const res = await MTAdmin.api("/api/admin/therapists", {
          method: "PATCH",
          body: JSON.stringify({ therapist_id: Number(tid), action: "verify", verification_status: "verified" })
        });
        const row = tBody.querySelector(`[data-therapist-row="${tid}"]`);
        if (row) {
          const vb = row.querySelector(".tp-verif-badge");
          if (vb) { vb.className = "badge tp-verif-badge bg-success-subtle text-success"; vb.textContent = "verified"; }
        }
        MTAdmin.toast(res.message || "Therapist verified.", "success");
        await loadAll();
      }));
    });

    tBody.querySelectorAll("[data-tp-reject]").forEach((b) => {
      b.addEventListener("click", () => {
        const reason = window.prompt("Enter rejection reason:", "Qualification verification failed");
        if (!reason || !reason.trim()) return;
        withButtonLoading(b, "Rejecting...", async () => {
          const tid = b.getAttribute("data-tp-reject");
          const res = await MTAdmin.api("/api/admin/therapists", {
            method: "PATCH",
            body: JSON.stringify({ therapist_id: Number(tid), action: "reject", verification_status: "rejected", reason: reason.trim() })
          });
          const row = tBody.querySelector(`[data-therapist-row="${tid}"]`);
          if (row) {
            const vb = row.querySelector(".tp-verif-badge");
            if (vb) { vb.className = "badge tp-verif-badge bg-danger-subtle text-danger"; vb.textContent = "rejected"; }
          }
          MTAdmin.toast(res.message || "Therapist rejected.", "info");
          await loadAll();
        });
      });
    });

    tBody.querySelectorAll("[data-tp-suspend]").forEach((b) => {
      b.addEventListener("click", () => {
        const cur = b.getAttribute("data-cur");
        const nextStatus = cur === "suspended" ? "active" : "suspended";
        const actionWord = nextStatus === "suspended" ? "suspend" : "reactivate";
        if (!window.confirm(`Are you sure you want to ${actionWord} this therapist account?`)) return;
        withButtonLoading(b, nextStatus === "suspended" ? "Suspending..." : "Reactivating...", async () => {
          const tid = b.getAttribute("data-tp-suspend");
          const res = await MTAdmin.api("/api/admin/therapists", {
            method: "PATCH",
            body: JSON.stringify({ therapist_id: Number(tid), action: nextStatus === "suspended" ? "suspend" : "reactivate", account_status: nextStatus })
          });
          const row = tBody.querySelector(`[data-therapist-row="${tid}"]`);
          if (row) {
            const ab = row.querySelector(".tp-acct-badge");
            if (ab) {
              ab.className = `badge tp-acct-badge ${nextStatus === "active" ? "bg-primary-subtle text-primary" : "bg-danger-subtle text-danger"}`;
              ab.textContent = nextStatus;
            }
          }
          MTAdmin.toast(res.message || `Therapist status updated to ${nextStatus}.`, "success");
          await loadAll();
        });
      });
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    const refreshBtn = document.getElementById("btnRefreshVerif");
    if (refreshBtn) refreshBtn.addEventListener("click", () => loadAll().catch((e) => MTAdmin.toast(e.message, "danger")));
    loadAll().catch((e) => MTAdmin.toast(e.message, "danger"));
  });
})();
