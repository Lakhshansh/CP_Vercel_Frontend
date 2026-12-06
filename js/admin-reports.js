(function () {
  "use strict";

  function buildQs(format = "json") {
    return new URLSearchParams({
      type: document.getElementById("repType").value,
      from: document.getElementById("repFrom").value,
      to: document.getElementById("repTo").value,
      format
    }).toString();
  }

  async function runReport() {
    const data = await MTAdmin.api(`/api/admin/reports?${buildQs("json")}`);
    const rows = data.rows || [];
    document.getElementById("repCountBadge").textContent = `${rows.length} rows`;
    const head = document.getElementById("repHead");
    const body = document.getElementById("repBody");
    if (!rows.length) {
      head.innerHTML = "";
      body.innerHTML = '<tr><td class="text-center py-4 text-muted">No records matched the selected filter.</td></tr>';
      return;
    }
    const cols = Object.keys(rows[0]);
    head.innerHTML = `<tr>${cols.map((c) => `<th>${MTAdmin.esc(c)}</th>`).join("")}</tr>`;
    body.innerHTML = rows.map((r) => `<tr>${cols.map((c) => `<td class="small">${MTAdmin.esc(r[c] ?? "")}</td>`).join("")}</tr>`).join("");
  }

  function downloadExport(format) {
    window.open(`/api/admin/reports?${buildQs(format)}`, "_blank", "noopener");
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("btnRunReport").addEventListener("click", () => runReport().catch((e) => MTAdmin.toast(e.message, "danger")));
    document.getElementById("btnExportCsv").addEventListener("click", () => downloadExport("csv"));
    document.getElementById("btnExportExcel").addEventListener("click", () => downloadExport("excel"));
    runReport().catch((e) => MTAdmin.toast(e.message, "danger"));
  });
})();
