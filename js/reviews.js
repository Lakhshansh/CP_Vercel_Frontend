/**
 * Multi Therapy - Patient Doctor Review & Rating System UI Controller
 * Handles Patient Home ("My Reviews & Ratings"), Doctor Home ("Patient Reviews & Ratings"),
 * and Admin Dashboard ("Review Moderation & Audit Log").
 */
(function () {
  "use strict";

  function esc(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function renderStarsHtml(rating, size = 16) {
    const val = Math.round(Number(rating || 0));
    let out = `<span style="display:inline-flex;align-items:center;gap:2px;vertical-align:middle;" aria-label="${val} out of 5 stars">`;
    for (let i = 1; i <= 5; i++) {
      const color = i <= val ? "#f59e0b" : "#cbd5e1";
      out += `<span style="color:${color};font-size:${size}px;line-height:1;">★</span>`;
    }
    out += `</span>`;
    return out;
  }

  function buildStarInput(name, initialVal = 5) {
    let html = `<div class="mt-star-input" data-star-name="${name}" data-value="${initialVal}" style="display:inline-flex;gap:4px;">`;
    for (let i = 1; i <= 5; i++) {
      const active = i <= initialVal;
      html += `<button type="button" data-star-val="${i}" aria-label="${i} star" style="background:none;border:none;padding:0 2px;cursor:pointer;font-size:22px;line-height:1;color:${active ? "#f59e0b" : "#cbd5e1"};">★</button>`;
    }
    html += `<input type="hidden" name="${name}" id="rev_${name}" value="${initialVal}"></div>`;
    return html;
  }

  function bindStarInputs(root) {
    (root || document).querySelectorAll(".mt-star-input").forEach((wrap) => {
      const buttons = wrap.querySelectorAll("button[data-star-val]");
      const hidden = wrap.querySelector("input[type='hidden']");
      buttons.forEach((btn) => {
        btn.addEventListener("click", () => {
          const val = parseInt(btn.getAttribute("data-star-val"), 10) || 5;
          wrap.setAttribute("data-value", String(val));
          if (hidden) hidden.value = String(val);
          buttons.forEach((b) => {
            const bv = parseInt(b.getAttribute("data-star-val"), 10);
            b.style.color = bv <= val ? "#f59e0b" : "#cbd5e1";
          });
        });
      });
    });
  }

  // --------------------------------------------------------------------------
  // 1. PATIENT PORTAL: MY REVIEWS & RATINGS (patient-home.html)
  // --------------------------------------------------------------------------
  async function initPatientReviews() {
    const container = document.getElementById("patientReviewsSection");
    if (!container) return;

    const formWrap = document.getElementById("patientReviewFormWrap");
    const listWrap = document.getElementById("patientMyReviewsList");
    const msgEl = document.getElementById("patientReviewMsg");

    function showMsg(text, isErr = false) {
      if (!msgEl) return;
      msgEl.hidden = false;
      msgEl.style.background = isErr ? "#fef2f2" : "#ecfdf5";
      msgEl.style.border = `1px solid ${isErr ? "#fecaca" : "#a7f3d0"}`;
      msgEl.style.color = isErr ? "#991b1b" : "#065f46";
      msgEl.textContent = text;
    }

    async function loadPatientReviews() {
      try {
        const resp = await fetch("/api/reviews?scope=patient", { credentials: "include" });
        if (resp.status === 401) {
          if (formWrap) formWrap.innerHTML = `<div style="padding:14px;background:#f8fafc;border-radius:10px;color:#475569;font-size:13.5px;">Please log in with your Patient account to submit and manage doctor reviews.</div>`;
          if (listWrap) listWrap.innerHTML = "";
          return;
        }
        const data = await resp.json();
        if (!resp.ok || !data.success) throw new Error(data.message || "Unable to load reviews.");

        const eligible = Array.isArray(data.eligible_appointments) ? data.eligible_appointments : [];
        const myReviews = Array.isArray(data.my_reviews) ? data.my_reviews : [];

        if (formWrap) {
          if (eligible.length === 0) {
            formWrap.innerHTML = `
              <div style="padding:16px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:12px;color:#475569;font-size:13.5px;">
                <strong style="color:#103463;">No Completed Appointments Pending Review</strong><br>
                You can submit a doctor review once you have a completed consultation with a doctor.
              </div>`;
          } else {
            formWrap.innerHTML = `
              <form id="patientSubmitReviewForm" style="display:grid;gap:14px;">
                <div>
                  <label style="display:block;font-size:13px;font-weight:700;color:#103463;margin-bottom:6px;">Select Completed Consultation</label>
                  <select id="revAppointmentId" required style="width:100%;padding:10px 12px;border:1.5px solid #cbd5e1;border-radius:10px;font-size:13.5px;">
                    ${eligible.map(a => `<option value="${a.appointment_id}">${esc(a.doctor_name)} (${esc(a.doctor_specialization || "Specialist")}) — ${esc(String(a.appointment_date || "").slice(0, 10))}</option>`).join("")}
                  </select>
                </div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:12px;background:#f8fafc;padding:12px 14px;border-radius:12px;border:1px solid #e2e8f0;">
                  <div><div style="font-size:12px;font-weight:700;color:#334155;margin-bottom:4px;">Overall Rating</div>${buildStarInput("rating", 5)}</div>
                  <div><div style="font-size:12px;font-weight:700;color:#334155;margin-bottom:4px;">Communication</div>${buildStarInput("communication", 5)}</div>
                  <div><div style="font-size:12px;font-weight:700;color:#334155;margin-bottom:4px;">Behaviour</div>${buildStarInput("behaviour", 5)}</div>
                  <div><div style="font-size:12px;font-weight:700;color:#334155;margin-bottom:4px;">Appointment Exp.</div>${buildStarInput("appointment_experience", 5)}</div>
                  <div><div style="font-size:12px;font-weight:700;color:#334155;margin-bottom:4px;">Overall Satisfaction</div>${buildStarInput("overall_satisfaction", 5)}</div>
                </div>
                <div>
                  <label for="revText" style="display:block;font-size:13px;font-weight:700;color:#103463;margin-bottom:6px;">Your Consultation Review</label>
                  <textarea id="revText" rows="3" minlength="5" maxlength="2000" required placeholder="Share your consultation experience with this doctor..." style="width:100%;padding:10px 12px;border:1.5px solid #cbd5e1;border-radius:10px;font-size:13.5px;box-sizing:border-box;"></textarea>
                </div>
                <div>
                  <button type="submit" style="background:#0875F9;color:#ffffff;border:none;border-radius:10px;padding:10px 22px;font-weight:700;font-size:14px;cursor:pointer;">Submit Review</button>
                </div>
              </form>`;
            bindStarInputs(formWrap);

            const form = document.getElementById("patientSubmitReviewForm");
            if (form) {
              form.addEventListener("submit", async (e) => {
                e.preventDefault();
                const payload = {
                  appointment_id: document.getElementById("revAppointmentId")?.value,
                  rating: document.getElementById("rev_rating")?.value,
                  communication: document.getElementById("rev_communication")?.value,
                  behaviour: document.getElementById("rev_behaviour")?.value,
                  appointment_experience: document.getElementById("rev_appointment_experience")?.value,
                  overall_satisfaction: document.getElementById("rev_overall_satisfaction")?.value,
                  review_text: document.getElementById("revText")?.value?.trim()
                };
                const r = await fetch("/api/reviews", {
                  method: "POST",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(payload)
                });
                const resJson = await r.json();
                if (!r.ok || !resJson.success) {
                  showMsg(resJson.message || "Failed to submit review.", true);
                  return;
                }
                showMsg(resJson.message || "Review submitted!");
                await loadPatientReviews();
              });
            }
          }
        }

        if (listWrap) {
          if (myReviews.length === 0) {
            listWrap.innerHTML = `<div style="padding:16px;text-align:center;color:#64748b;font-size:13.5px;">You have not submitted any doctor reviews yet.</div>`;
          } else {
            listWrap.innerHTML = myReviews.map((rev) => {
              const st = rev.status || "Pending";
              const stBg = st === "Approved" ? "#dcfce7" : st === "Rejected" || st === "Removed" ? "#fee2e2" : "#fef3c7";
              const stFg = st === "Approved" ? "#166534" : st === "Rejected" || st === "Removed" ? "#991b1b" : "#92400e";
              return `
                <div style="border:1.5px solid #e2e8f0;border-radius:12px;padding:14px 16px;background:#ffffff;margin-bottom:12px;">
                  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                    <div>
                      <strong style="color:#103463;font-size:15px;">${esc(rev.doctor_name)}</strong>
                      <span style="font-size:12px;color:#64748b;margin-left:6px;">${esc(rev.doctor_specialization || "")}</span>
                    </div>
                    <span style="background:${stBg};color:${stFg};padding:3px 10px;border-radius:999px;font-size:11.5px;font-weight:700;">${esc(st)}</span>
                  </div>
                  <div style="margin-bottom:6px;">${renderStarsHtml(rev.rating, 17)} <strong style="color:#103463;font-size:13px;margin-left:4px;">${rev.rating}/5</strong></div>
                  <div style="font-size:12px;color:#475569;margin-bottom:8px;">
                    Communication: ${rev.communication || rev.rating}/5 &bull;
                    Behaviour: ${rev.behaviour || rev.rating}/5 &bull;
                    Appointment: ${rev.appointment_experience || rev.rating}/5 &bull;
                    Satisfaction: ${rev.overall_satisfaction || rev.rating}/5
                  </div>
                  <p style="margin:0 0 10px;color:#1e293b;font-size:13.5px;line-height:1.5;">${esc(rev.review_text)}</p>
                  ${rev.moderation_remarks ? `<div style="font-size:12px;color:#b91c1c;margin-bottom:8px;"><strong>Admin Note:</strong> ${esc(rev.moderation_remarks)}</div>` : ""}
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="mt-edit-review-btn" data-review='${esc(JSON.stringify({ review_id: rev.review_id, rating: rev.rating, review_text: rev.review_text }))}' style="background:#eff6ff;color:#0875F9;border:1px solid #bfdbfe;border-radius:8px;padding:5px 12px;font-size:12px;font-weight:700;cursor:pointer;">Edit</button>
                    <button type="button" class="mt-del-review-btn" data-review-id="${rev.review_id}" style="background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;border-radius:8px;padding:5px 12px;font-size:12px;font-weight:700;cursor:pointer;">Delete</button>
                  </div>
                </div>`;
            }).join("");

            listWrap.querySelectorAll(".mt-edit-review-btn").forEach((btn) => {
              btn.addEventListener("click", async () => {
                const item = JSON.parse(btn.getAttribute("data-review"));
                const newRatingStr = prompt("Update star rating (1 to 5):", String(item.rating));
                if (newRatingStr === null) return;
                const newRating = parseInt(newRatingStr, 10);
                if (!newRating || newRating < 1 || newRating > 5) {
                  showMsg("Rating must be between 1 and 5.", true);
                  return;
                }
                const newText = prompt("Update your review text:", item.review_text);
                if (newText === null) return;
                const r = await fetch("/api/reviews", {
                  method: "PUT",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    review_id: item.review_id,
                    rating: newRating,
                    communication: newRating,
                    behaviour: newRating,
                    appointment_experience: newRating,
                    overall_satisfaction: newRating,
                    review_text: newText.trim()
                  })
                });
                const resJson = await r.json();
                if (!r.ok || !resJson.success) showMsg(resJson.message || "Update failed.", true);
                else { showMsg(resJson.message); await loadPatientReviews(); }
              });
            });

            listWrap.querySelectorAll(".mt-del-review-btn").forEach((btn) => {
              btn.addEventListener("click", async () => {
                if (!confirm("Delete this review permanently?")) return;
                const id = btn.getAttribute("data-review-id");
                const r = await fetch(`/api/reviews?review_id=${encodeURIComponent(id)}`, {
                  method: "DELETE",
                  credentials: "include"
                });
                const resJson = await r.json();
                if (!r.ok || !resJson.success) showMsg(resJson.message || "Delete failed.", true);
                else { showMsg(resJson.message); await loadPatientReviews(); }
              });
            });
          }
        }
      } catch (err) {
        if (listWrap) listWrap.innerHTML = `<div style="color:#b91c1c;font-size:13px;">${esc(err.message)}</div>`;
      }
    }

    await loadPatientReviews();
  }

  // --------------------------------------------------------------------------
  // 2. DOCTOR DASHBOARD: PATIENT REVIEWS & RATINGS (doctor-home.html)
  // --------------------------------------------------------------------------
  async function initDoctorReviews() {
    const section = document.getElementById("doctorReviewsSection");
    if (!section) return;

    const summaryEl = document.getElementById("doctorReviewsSummary");
    const listEl = document.getElementById("doctorReviewsList");

    try {
      const resp = await fetch("/api/reviews?scope=doctor", { credentials: "include" });
      if (!resp.ok) {
        if (listEl) listEl.innerHTML = `<div class="text-muted small py-2">Be the first patient to review this doctor.</div>`;
        return;
      }
      const data = await resp.json();
      const total = Number(data.total_reviews || 0);
      const avg = data.average_rating != null ? Number(data.average_rating).toFixed(1) : null;
      const dist = data.distribution || { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
      const reviews = Array.isArray(data.reviews) ? data.reviews : [];

      if (summaryEl) {
        let distHtml = "";
        for (let s = 5; s >= 1; s--) {
          const cnt = Number(dist[s] || 0);
          const pct = total > 0 ? Math.round((cnt / total) * 100) : 0;
          distHtml += `
            <div style="display:flex;align-items:center;gap:8px;font-size:12px;margin-bottom:4px;">
              <span style="width:34px;font-weight:700;color:#103463;">${s} ★</span>
              <div style="flex:1;height:8px;background:#e2e8f0;border-radius:999px;overflow:hidden;">
                <div style="width:${pct}%;height:100%;background:#f59e0b;"></div>
              </div>
              <span style="width:28px;text-align:right;color:#64748b;">${cnt}</span>
            </div>`;
        }
        summaryEl.innerHTML = `
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;align-items:center;background:#f8fafc;padding:16px;border-radius:12px;border:1px solid #e2e8f0;margin-bottom:16px;">
            <div>
              <div style="font-size:32px;font-weight:800;color:#103463;line-height:1;">${avg ? `${avg}/5` : "0.0/5"}</div>
              <div style="margin:6px 0;">${renderStarsHtml(avg || 0, 20)}</div>
              <div style="font-size:12.5px;color:#64748b;font-weight:600;">${total} Verified Patient ${total === 1 ? "Review" : "Reviews"}</div>
            </div>
            <div>${distHtml}</div>
          </div>`;
      }

      if (listEl) {
        if (reviews.length === 0) {
          listEl.innerHTML = `<div style="padding:18px;text-align:center;color:#64748b;background:#f8fafc;border-radius:10px;">Be the first patient to review this doctor.</div>`;
        } else {
          listEl.innerHTML = reviews.map((r) => `
            <div style="border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;margin-bottom:10px;background:#ffffff;">
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                <div style="display:flex;align-items:center;gap:8px;">
                  <strong style="color:#103463;font-size:14.5px;">${esc(r.patient_name || "Patient")}</strong>
                  <span style="background:#eff6ff;color:#0875F9;border:1px solid #bfdbfe;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;">✓ Verified Patient Review</span>
                </div>
                <div>${renderStarsHtml(r.rating, 15)} <strong style="font-size:12.5px;color:#103463;">${r.rating}/5</strong></div>
              </div>
              <div style="font-size:12px;color:#64748b;margin-bottom:6px;">
                Communication: ${r.communication || r.rating}/5 &bull; Behaviour: ${r.behaviour || r.rating}/5 &bull; Experience: ${r.appointment_experience || r.rating}/5 &bull; Satisfaction: ${r.overall_satisfaction || r.rating}/5
              </div>
              <p style="margin:0;font-size:13.5px;color:#1e293b;line-height:1.5;">${esc(r.review_text)}</p>
            </div>`).join("");
        }
      }
    } catch (err) {
      if (listEl) listEl.innerHTML = `<div class="text-danger small">${esc(err.message)}</div>`;
    }
  }

  // --------------------------------------------------------------------------
  // 3. ADMIN DASHBOARD: REVIEW MODERATION & AUDIT LOG (admin-dashboard.html)
  // --------------------------------------------------------------------------
  async function initAdminReviewModeration() {
    const section = document.getElementById("adminReviewsModerationSection");
    if (!section) return;
    const bodyEl = document.getElementById("adminReviewsModerationBody");
    if (!bodyEl) return;

    function getAdminHeaders() {
      return {
        "Content-Type": "application/json",
        "x-admin-role": localStorage.getItem("adminRole") || "admin",
        "x-admin-token": localStorage.getItem("adminToken") || "",
        "x-admin-user": localStorage.getItem("adminUsername") || "admin"
      };
    }

    async function loadModerationQueue() {
      try {
        const resp = await fetch("/api/admin/reviews", { credentials: "include", headers: getAdminHeaders() });
        const data = await resp.json();
        if (!resp.ok || !data.success) throw new Error(data.message || "Unable to load reviews.");
        const reviews = Array.isArray(data.reviews) ? data.reviews : [];
        const logs = Array.isArray(data.logs) ? data.logs : [];

        if (reviews.length === 0) {
          bodyEl.innerHTML = `<div class="text-muted small py-3 text-center">No patient doctor reviews submitted yet.</div>`;
          return;
        }

        bodyEl.innerHTML = reviews.map((r) => `
          <div style="border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;margin-bottom:10px;background:#ffffff;">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
              <div>
                <strong style="color:#103463;">${esc(r.patient_name || "Patient")}</strong>
                <span style="color:#64748b;font-size:12.5px;"> &rarr; <strong>${esc(r.doctor_name || "Doctor")}</strong></span>
              </div>
              <div>
                ${renderStarsHtml(r.rating, 14)}
                <span class="badge ms-2 ${r.status === "Approved" ? "bg-success" : r.status === "Pending" ? "bg-warning text-dark" : "bg-danger"}">${esc(r.status)}</span>
              </div>
            </div>
            <p style="margin:0 0 8px;font-size:13px;color:#1e293b;">${esc(r.review_text)}</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-success mt-mod-btn" data-id="${r.review_id}" data-dec="approve">✓ Approve</button>
              <button type="button" class="btn btn-sm btn-warning mt-mod-btn" data-id="${r.review_id}" data-dec="reject">✕ Reject</button>
              <button type="button" class="btn btn-sm btn-outline-danger mt-mod-btn" data-id="${r.review_id}" data-dec="remove">🗑️ Remove</button>
            </div>
          </div>`).join("") +
          (logs.length > 0 ? `<div style="margin-top:14px;font-size:12px;color:#64748b;"><strong>Recent Moderation Audit Log:</strong> ${logs.slice(0, 5).map(l => `#${l.review_id} ${esc(l.action_type)} by ${esc(l.admin_username)}`).join(" | ")}</div>` : "");

        bodyEl.querySelectorAll(".mt-mod-btn").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const reviewId = btn.getAttribute("data-id");
            const decision = btn.getAttribute("data-dec");
            let remarks = "";
            if (decision === "reject" || decision === "remove") {
              remarks = prompt(`Optional moderation remarks for '${decision}':`, "") || "";
            }
            const r = await fetch("/api/admin/reviews/moderate", {
              method: "POST",
              credentials: "include",
              headers: getAdminHeaders(),
              body: JSON.stringify({ review_id: reviewId, decision, remarks })
            });
            if (r.ok) await loadModerationQueue();
          });
        });
      } catch (err) {
        bodyEl.innerHTML = `<div class="text-danger small">${esc(err.message)}</div>`;
      }
    }

    window.loadAdminReviewModeration = loadModerationQueue;
    await loadModerationQueue();
  }

  document.addEventListener("DOMContentLoaded", () => {
    initPatientReviews();
    initDoctorReviews();
    initAdminReviewModeration();
  });
})();
