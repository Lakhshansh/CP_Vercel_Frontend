(function () {
  "use strict";
  let currentPage = 1;
  let totalPages = 0;
  let editModal = null;

  function parseJson(v) {
    if (!v) return {};
    if (typeof v === "object") return v;
    try { return JSON.parse(v); } catch (_) { return {}; }
  }

  async function loadPages() {
    const search = document.getElementById("pageSearchInput").value.trim();
    const category = document.getElementById("pageCategoryFilter").value;
    const status = document.getElementById("pageStatusFilter").value;
    const qs = new URLSearchParams({ search, category, status, page: String(currentPage), limit: "25" });
    const data = await MTAdmin.api(`/api/admin/pages?${qs.toString()}`);
    totalPages = data.total || 0;
    document.getElementById("pagesCountLabel").textContent = `Showing ${(data.pages || []).length} of ${totalPages} pages (Page ${currentPage})`;

    const tbody = document.getElementById("pagesTableBody");
    if (!data.pages || !data.pages.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-muted">No matching website pages found.</td></tr>';
      return;
    }
    tbody.innerHTML = data.pages.map((p) => `
      <tr>
        <td class="fw-semibold">${MTAdmin.esc(p.title)}</td>
        <td><code>${MTAdmin.esc(p.route_url)}</code></td>
        <td><span class="badge bg-light text-dark border">${MTAdmin.esc(p.category)}</span></td>
        <td><span class="badge ${p.visibility === "public" ? "bg-info-subtle text-info" : p.visibility === "hidden" ? "bg-secondary-subtle text-secondary" : "bg-warning-subtle text-warning"}">${MTAdmin.esc(p.visibility)}</span></td>
        <td><span class="badge ${p.status === "published" ? "bg-success-subtle text-success" : "bg-warning-subtle text-warning"}">${MTAdmin.esc(p.status)}</span></td>
        <td class="small text-muted">${MTAdmin.esc(p.updated_by || "-")}</td>
        <td class="text-end">
          <button type="button" class="btn btn-sm btn-outline-primary" data-edit-page="${p.page_id}">Edit / History</button>
        </td>
      </tr>
    `).join("");

    tbody.querySelectorAll("[data-edit-page]").forEach((btn) => {
      btn.addEventListener("click", () => openEditModal(btn.getAttribute("data-edit-page")));
    });
  }

  function renderPreview() {
    const h = document.getElementById("editHeading").value;
    const sub = document.getElementById("editSubheading").value;
    const cta = document.getElementById("editCtaText").value;
    const img = document.getElementById("editBannerImg").value;
    const body = document.getElementById("editBodyHtml").value;
    document.getElementById("pageLivePreview").innerHTML = `
      ${img ? `<div class="small text-muted mb-2">Banner: <code>${MTAdmin.esc(img)}</code></div>` : ""}
      <h4 class="fw-bold" style="color:#0B2B50;">${MTAdmin.esc(h)}</h4>
      <p class="text-muted small mb-2">${MTAdmin.esc(sub)}</p>
      <div class="small mb-3">${MTAdmin.esc(body).slice(0, 300)}</div>
      ${cta ? `<span class="badge" style="background:#1266D5;">${MTAdmin.esc(cta)}</span>` : ""}
    `;
  }

  async function openEditModal(pageId) {
    const data = await MTAdmin.api(`/api/admin/pages?id=${encodeURIComponent(pageId)}`);
    const p = data.page;
    const content = parseJson(p.draft_content || p.published_content);
    document.getElementById("editPageId").value = p.page_id;
    document.getElementById("editPageModalLabel").textContent = `Edit Page: ${p.title} (${p.route_url})`;
    document.getElementById("editPageTitle").value = p.title || "";
    document.getElementById("editPageVisibility").value = p.visibility || "public";
    document.getElementById("editSeoTitle").value = p.seo_title || "";
    document.getElementById("editSeoDesc").value = p.seo_description || "";
    document.getElementById("editHeading").value = content.heading || "";
    document.getElementById("editSubheading").value = content.subheading || "";
    document.getElementById("editCtaText").value = content.cta_text || "";
    document.getElementById("editCtaUrl").value = content.cta_url || "";
    document.getElementById("editBannerImg").value = content.banner_image || "";
    document.getElementById("editBodyHtml").value = content.body_html || "";
    document.getElementById("editNote").value = "";
    renderPreview();

    const revEl = document.getElementById("pageRevisionsList");
    const revs = data.revisions || [];
    revEl.innerHTML = revs.length
      ? revs.map((r) => `
          <div class="d-flex justify-content-between align-items-center border-bottom py-2 small">
            <div>
              <strong>v${r.version_num}</strong> (${MTAdmin.esc(r.status)})<br>
              <span class="text-muted">${MTAdmin.esc(r.note || "")} &middot; ${MTAdmin.esc(r.created_by || "")}</span>
            </div>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-restore-rev="${r.revision_id}">Restore</button>
          </div>
        `).join("")
      : '<div class="small text-muted">No revisions saved yet.</div>';

    revEl.querySelectorAll("[data-restore-rev]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Restore this previous revision as the live published version?")) return;
        await MTAdmin.api("/api/admin/pages", {
          method: "POST",
          body: JSON.stringify({ action: "restore", page_id: p.page_id, revision_id: btn.getAttribute("data-restore-rev") })
        });
        MTAdmin.toast("Revision restored and published.", "success");
        await openEditModal(p.page_id);
        await loadPages();
      });
    });

    if (!editModal) editModal = new bootstrap.Modal(document.getElementById("editPageModal"));
    editModal.show();
  }

  async function saveDraft(andPublish = false) {
    const pageId = document.getElementById("editPageId").value;
    await MTAdmin.api("/api/admin/pages", {
      method: "PUT",
      body: JSON.stringify({
        page_id: pageId,
        title: document.getElementById("editPageTitle").value,
        visibility: document.getElementById("editPageVisibility").value,
        seo_title: document.getElementById("editSeoTitle").value,
        seo_description: document.getElementById("editSeoDesc").value,
        note: document.getElementById("editNote").value || (andPublish ? "Published edit" : "Draft update"),
        content: {
          heading: document.getElementById("editHeading").value,
          subheading: document.getElementById("editSubheading").value,
          cta_text: document.getElementById("editCtaText").value,
          cta_url: document.getElementById("editCtaUrl").value,
          banner_image: document.getElementById("editBannerImg").value,
          body_html: document.getElementById("editBodyHtml").value
        }
      })
    });
    if (andPublish) {
      await MTAdmin.api("/api/admin/pages", {
        method: "POST",
        body: JSON.stringify({ action: "publish", page_id: pageId })
      });
      MTAdmin.toast("Page saved and published.", "success");
    } else {
      MTAdmin.toast("Draft saved.", "info");
    }
    await openEditModal(pageId);
    await loadPages();
  }

  document.addEventListener("DOMContentLoaded", () => {
    ["pageSearchInput", "pageCategoryFilter", "pageStatusFilter"].forEach((id) => {
      document.getElementById(id).addEventListener("input", () => { currentPage = 1; loadPages().catch((e) => MTAdmin.toast(e.message, "danger")); });
      document.getElementById(id).addEventListener("change", () => { currentPage = 1; loadPages().catch((e) => MTAdmin.toast(e.message, "danger")); });
    });
    document.getElementById("pagesPrevBtn").addEventListener("click", () => { if (currentPage > 1) { currentPage--; loadPages(); } });
    document.getElementById("pagesNextBtn").addEventListener("click", () => { if (currentPage * 25 < totalPages) { currentPage++; loadPages(); } });
    document.getElementById("btnRefreshPreview").addEventListener("click", renderPreview);
    document.getElementById("btnSaveDraftPage").addEventListener("click", () => saveDraft(false).catch((e) => MTAdmin.toast(e.message, "danger")));
    document.getElementById("btnPublishPage").addEventListener("click", () => saveDraft(true).catch((e) => MTAdmin.toast(e.message, "danger")));
    document.getElementById("btnUnpublishPage").addEventListener("click", async () => {
      const pageId = document.getElementById("editPageId").value;
      await MTAdmin.api("/api/admin/pages", { method: "POST", body: JSON.stringify({ action: "unpublish", page_id: pageId }) });
      MTAdmin.toast("Page unpublished to draft.", "info");
      await loadPages();
    });
    loadPages().catch((e) => MTAdmin.toast(e.message, "danger"));
  });
})();
