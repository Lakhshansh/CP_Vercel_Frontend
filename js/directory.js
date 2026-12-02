
/**
 * Format Doctor Consultation Fee in Indian Rupees (INR ₹)
 * Ensures rounded Indian pricing and proper Indian numbering format (e.g. ₹10,900).
 */
function formatConsultationFee(fee) {
  if (!fee) return "₹10,900";
  if (typeof fee === "string" && fee.includes("₹")) return fee;
  const num = parseFloat(String(fee).replace(/[^0-9.]/g, ""));
  if (isNaN(num)) return "₹10,900";
  // If in foreign currency range (<= 500), convert to INR (~94.78x, rounded to hundreds)
  if (num <= 500) {
    if (Math.round(num) === 115) return "₹10,900";
    const inr = Math.round((num * 94.7826) / 100) * 100;
    return "₹" + inr.toLocaleString("en-IN");
  }
  return "₹" + Math.round(num).toLocaleString("en-IN");
}

/**
 * Directory Page Client Logic - Multi Therapy
 * Handles doctor directory search, specialization/hospital/location filtering,
 * rating/experience sorting, grid/list view toggling, interactive profile modal,
 * and 4-page pagination.
 */

const DIRECTORY_DOCTORS = [];

// State
let allDoctorsList = [...DIRECTORY_DOCTORS];
let filteredDoctors = [...DIRECTORY_DOCTORS];
let currentPage = 1;
const ITEMS_PER_PAGE = 6;
let currentViewMode = "grid"; // 'grid' | 'list'

document.addEventListener("DOMContentLoaded", async () => {
  // Initialize Header Navigation toggle
  const navToggle = document.getElementById("navToggle");
  const navMenu = document.getElementById("navMenu");
  if (navToggle && navMenu) {
    navToggle.addEventListener("click", () => {
      navMenu.classList.toggle("open");
    });
  }

  // Attempt to fetch any registered doctors from backend API without breaking if offline
  await fetchBackendDoctors();

  // Pre-fill filters from URL search parameters if arriving from Home Page
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const paramSpec = urlParams.get("specialization");
    const paramLoc = urlParams.get("location");
    if (paramSpec) {
      const specInput = document.getElementById("searchSpecialization");
      if (specInput) specInput.value = paramSpec;
    }
    if (paramLoc) {
      const locInput = document.getElementById("searchLocation");
      if (locInput) locInput.value = paramLoc;
    }
  } catch (e) {}

  // Initial render
  applyFiltersAndSort();

  // Search Button Event
  const searchBtn = document.getElementById("btnSearchDoctors");
  if (searchBtn) {
    searchBtn.addEventListener("click", () => {
      currentPage = 1;
      applyFiltersAndSort();
      scrollToResults();
    });
  }

  // Header Search Button quick-scroll
  const headerSearchBtn = document.getElementById("btnHeaderSearch");
  if (headerSearchBtn) {
    headerSearchBtn.addEventListener("click", (e) => {
      e.preventDefault();
      const nameInput = document.getElementById("searchDoctorName");
      if (nameInput) {
        nameInput.scrollIntoView({ behavior: "smooth", block: "center" });
        nameInput.focus();
      }
    });
  }

  // Reset Filters Button Event
  const resetBtn = document.getElementById("btnResetFilters");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      const nameInput = document.getElementById("searchDoctorName");
      const specInput = document.getElementById("searchSpecialization");
      const hospInput = document.getElementById("searchHospital");
      const locInput = document.getElementById("searchLocation");
      const sortSelect = document.getElementById("sortDoctors");
      const ratingSelect = document.getElementById("filterMinRating");

      if (nameInput) nameInput.value = "";
      if (specInput) specInput.value = "";
      if (hospInput) hospInput.value = "";
      if (locInput) locInput.value = "";
      if (sortSelect) sortSelect.value = "rating_desc";
      if (ratingSelect) ratingSelect.value = "all";

      currentPage = 1;
      applyFiltersAndSort();
    });
  }

  // Allow enter key inside search inputs
  const searchInputs = ["searchDoctorName", "searchHospital", "searchLocation"];
  searchInputs.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          currentPage = 1;
          applyFiltersAndSort();
          scrollToResults();
        }
      });
    }
  });

  // Specialization change auto-filter
  const specSelect = document.getElementById("searchSpecialization");
  if (specSelect) {
    specSelect.addEventListener("change", () => {
      currentPage = 1;
      applyFiltersAndSort();
    });
  }

  // Sort dropdown change
  const sortSelect = document.getElementById("sortDoctors");
  if (sortSelect) {
    sortSelect.addEventListener("change", () => {
      currentPage = 1;
      applyFiltersAndSort();
    });
  }

  // Star rating filter change
  const ratingFilterSelect = document.getElementById("filterMinRating");
  if (ratingFilterSelect) {
    ratingFilterSelect.addEventListener("change", () => {
      currentPage = 1;
      applyFiltersAndSort();
    });
  }

  // Grid/List View Toggle
  const viewGridBtn = document.getElementById("viewGridBtn");
  const viewListBtn = document.getElementById("viewListBtn");
  const doctorsContainer = document.getElementById("doctorsGridContainer");

  if (viewGridBtn && viewListBtn) {
    viewGridBtn.addEventListener("click", () => {
      currentViewMode = "grid";
      viewGridBtn.classList.add("active");
      viewListBtn.classList.remove("active");
      if (doctorsContainer) {
        doctorsContainer.classList.remove("list-view");
        doctorsContainer.classList.add("grid-view");
      }
    });

    viewListBtn.addEventListener("click", () => {
      currentViewMode = "list";
      viewListBtn.classList.add("active");
      viewGridBtn.classList.remove("active");
      if (doctorsContainer) {
        doctorsContainer.classList.remove("grid-view");
        doctorsContainer.classList.add("list-view");
      }
    });
  }

  // Modal Close Listeners
  setupProfileModal();
});

/**
 * Fetch real doctors from backend /api/doctors if online
 */
async function fetchBackendDoctors() {
  try {
    const res = (typeof apiRequest === "function")
      ? await apiRequest(`/api/doctors/public?_t=${Date.now()}`)
      : await fetch(`/api/doctors/public?_t=${Date.now()}`, { credentials: "include" }).then(r => r.json());

    const backendDocs = (res && Array.isArray(res.doctors)) ? res.doctors : [];
    allDoctorsList = backendDocs.map((bd, idx) => ({
      id: bd.doctor_id || idx + 1,
      name: bd.name && bd.name.startsWith("Dr.") ? bd.name : `Dr. ${bd.name || "Specialist"}`,
      degrees: bd.qualification || "",
      specialization: normalizeSpecialization(bd.specialization),
      rating: bd.rating != null ? Number(bd.rating) : 0,
      reviewsCount: bd.reviews_count != null ? Number(bd.reviews_count) : 0,
      hospital: bd.hospital_name || "",
      location: [bd.clinic_address, bd.city].filter(Boolean).join(", "),
      locationVerified: Boolean(bd.location_verified),
      experienceYears: bd.experience_years != null ? Number(bd.experience_years) : 0,
      availability: [bd.available_days, bd.available_timings].filter(Boolean).join(" • ") || "Schedule Not Set",
      isAvailableToday: Boolean(bd.available_days || bd.available_timings),
      photo: bd.profile_photo || "",
      bio: bd.bio || "",
      consultationFee: bd.consultation_fee != null ? formatConsultationFee(bd.consultation_fee) : "Fee Not Available",
      timing: bd.available_timings || ""
    }));
    filteredDoctors = [...allDoctorsList];
  } catch (err) {
    console.warn("[Directory] Unable to load verified doctors:", err.message);
    allDoctorsList = [];
    filteredDoctors = [];
  }
}

function normalizeSpecialization(spec) {
  if (!spec) return "General Care";
  const s = spec.toLowerCase();
  if (s.includes("neuro")) return "Neurology";
  if (s.includes("physio")) return "Physiotherapy";
  if (s.includes("pediatric")) return "Pediatrics";
  if (s.includes("occupational")) return "Occupational Therapy";
  if (s.includes("speech")) return "Speech Therapy";
  if (s.includes("ortho")) return "Orthopedic Rehabilitation";
  return spec;
}

/**
 * Filter and sort doctors, then render current page
 */
function applyFiltersAndSort() {
  const nameQuery = (document.getElementById("searchDoctorName")?.value || "").trim().toLowerCase();
  const specQuery = (document.getElementById("searchSpecialization")?.value || "").trim();
  const hospQuery = (document.getElementById("searchHospital")?.value || "").trim().toLowerCase();
  const locQuery = (document.getElementById("searchLocation")?.value || "").trim().toLowerCase();
  const sortMode = document.getElementById("sortDoctors")?.value || "rating_desc";
  const minRatingVal = document.getElementById("filterMinRating")?.value || "all";

  // Filter
  filteredDoctors = allDoctorsList.filter(doc => {
    // Name filter
    if (nameQuery && !doc.name.toLowerCase().includes(nameQuery)) {
      return false;
    }
    // Specialization filter
    if (specQuery && specQuery !== "") {
      if (doc.specialization.toLowerCase() !== specQuery.toLowerCase()) {
        return false;
      }
    }
    // Hospital filter
    if (hospQuery && !doc.hospital.toLowerCase().includes(hospQuery)) {
      return false;
    }
    // Location filter
    if (locQuery && !doc.location.toLowerCase().includes(locQuery)) {
      return false;
    }
    // Star rating filter
    if (minRatingVal === "reviewed") {
      if ((Number(doc.reviewsCount) || 0) <= 0 && (Number(doc.rating) || 0) <= 0) return false;
    } else if (minRatingVal !== "all") {
      const threshold = parseFloat(minRatingVal);
      if (!isNaN(threshold) && (Number(doc.rating) || 0) < threshold) return false;
    }
    return true;
  });

  // Sort (highest rating at top by default)
  filteredDoctors.sort((a, b) => {
    if (sortMode === "rating_desc") {
      const rDiff = (Number(b.rating) || 0) - (Number(a.rating) || 0);
      if (rDiff !== 0) return rDiff;
      const revDiff = (Number(b.reviewsCount) || 0) - (Number(a.reviewsCount) || 0);
      if (revDiff !== 0) return revDiff;
      return (Number(b.experienceYears) || 0) - (Number(a.experienceYears) || 0);
    } else if (sortMode === "experience_desc" || sortMode === "exp_desc") {
      return (Number(b.experienceYears) || 0) - (Number(a.experienceYears) || 0);
    } else if (sortMode === "name_asc") {
      return a.name.localeCompare(b.name);
    } else if (sortMode === "name_desc") {
      return b.name.localeCompare(a.name);
    }
    return 0;
  });

  // Render cards and pagination
  renderDoctorCards();
  renderPagination();
}

/**
 * Render the current slice of doctor cards
 */
function renderDoctorCards() {
  const container = document.getElementById("doctorsGridContainer");
  const countBadge = document.getElementById("doctorsCountBadge");
  if (!container) return;

  if (countBadge) {
    const total = filteredDoctors.length;
    countBadge.textContent = total === 1 ? "1 Doctor Found" : `Showing ${total} Available Doctors`;
  }

  if (filteredDoctors.length === 0) {
    const emptyMsg = allDoctorsList.length === 0
      ? "No verified doctors available yet."
      : "No Doctors Found Matching Your Criteria";
    const emptyDesc = allDoctorsList.length === 0
      ? "Doctors will appear here once their credentials are verified by Admin."
      : "Try adjusting your doctor name, specialization, or clinic location search filters.";
    container.innerHTML = `
      <div class="empty-doctors-state">
        <div class="empty-icon">🩺</div>
        <h3 class="empty-title">${emptyMsg}</h3>
        <p class="empty-desc">${emptyDesc}</p>
        ${allDoctorsList.length > 0 ? `<button type="button" class="btn-clear-empty" onclick="document.getElementById('btnResetFilters').click()">Clear All Filters</button>` : ""}
      </div>
    `;
    return;
  }

  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const pageDoctors = filteredDoctors.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  container.innerHTML = pageDoctors.map(doc => {
    // Generate avatar initials
    const initials = doc.name.replace(/^Dr\.?\s*/i, "").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
    const hasPhoto = Boolean(doc.photo && doc.photo.length > 5);

    return `
      <article class="doctor-card" data-doctor-id="${doc.id}">
        <!-- Card Top Header -->
        <div class="doc-card-top">
          <div class="doc-avatar-wrap">
            ${hasPhoto
              ? `<img src="${typeof CdnManager !== 'undefined' ? CdnManager.buildCdnUrl(doc.photo, { width: 140, height: 140, crop: 'fill' }) : doc.photo}" alt="${escapeHtml(doc.name)}" class="doc-avatar-img" onerror="this.onerror=null;this.src='';this.parentElement.innerHTML='<div class=\\'doc-avatar-fallback\\'>${initials}</div>';">`
              : `<div class="doc-avatar-fallback">${initials}</div>`
            }
            <span class="doc-online-status" title="${doc.availability}"></span>
          </div>

          <div class="doc-meta-header">
            <div class="doc-verified-pill">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
              <span>Verified Doctor</span>
            </div>
            <h3 class="doc-name">${escapeHtml(doc.name)}</h3>
            <span class="doc-spec-badge">${escapeHtml(doc.specialization)}</span>
          </div>
        </div>

        <!-- Rating & Reviews -->
        <div class="doc-rating-row">
          <div class="doc-stars">
            ${doc.reviewsCount > 0 && doc.rating > 0
              ? `<span class="star-icon">★</span><span class="rating-val">${doc.rating.toFixed(1)}</span><span class="reviews-count">(${doc.reviewsCount} ${doc.reviewsCount === 1 ? 'review' : 'reviews'})</span>`
              : `<span class="reviews-count" style="color:#64748b;">No patient reviews yet</span>`}
          </div>
          <span class="doc-exp-tag">💼 ${doc.experienceYears}+ Yrs Exp</span>
        </div>

        <!-- Doctor Details Info List -->
        <ul class="doc-details-list">
          <li class="doc-detail-item">
            <svg class="detail-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 21h18"></path>
              <path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16"></path>
              <line x1="9" y1="9" x2="15" y2="9"></line>
              <line x1="12" y1="6" x2="12" y2="12"></line>
            </svg>
            <span class="detail-text" title="${escapeHtml(doc.hospital)}">${escapeHtml(doc.hospital)}</span>
          </li>
          <li class="doc-detail-item">
            <svg class="detail-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
              <circle cx="12" cy="10" r="3"></circle>
            </svg>
            <span class="detail-text">${escapeHtml(doc.location || "Location pending update")}${doc.locationVerified ? ' <span style="color:#059669;font-weight:700;font-size:11px;">✓ Verified Location</span>' : ''}</span>
          </li>
          <li class="doc-detail-item availability-item">
            <svg class="detail-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <polyline points="12 6 12 12 16 14"></polyline>
            </svg>
            <span class="detail-text ${doc.isAvailableToday ? 'text-available' : ''}">
              ${escapeHtml(doc.availability)}
            </span>
          </li>
          <li class="doc-detail-item fee-item">
            <svg class="detail-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="2" y="4" width="20" height="16" rx="2"></rect>
              <line x1="2" y1="10" x2="22" y2="10"></line>
            </svg>
            <span class="detail-text" style="color: #0b3c73; font-weight: 700;">
              Consultation: ${escapeHtml(formatConsultationFee(doc.consultationFee))}
            </span>
          </li>
        </ul>

        <!-- Action Buttons -->
        <div class="doc-card-actions">
          <button type="button" class="btn-doc-profile" onclick="openDoctorProfileModal('${doc.id}')">
            View Profile
          </button>
          <a href="./appointments.html?doctor_id=${encodeURIComponent(doc.id)}&doctor=${encodeURIComponent(doc.name)}" class="btn-doc-book">
            <span>Book Appointment</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <line x1="5" y1="12" x2="19" y2="12"></line>
              <polyline points="12 5 19 12 12 19"></polyline>
            </svg>
          </a>
        </div>
      </article>
    `;
  }).join("");
}

/**
 * Render Pagination for Pages 1-4 with Prev & Next
 */
function renderPagination() {
  const paginationWrap = document.getElementById("paginationContainer");
  if (!paginationWrap) return;

  const totalPages = Math.max(1, Math.min(4, Math.ceil(filteredDoctors.length / ITEMS_PER_PAGE)));

  // If filtered down to less than 1 page
  if (filteredDoctors.length <= ITEMS_PER_PAGE) {
    paginationWrap.innerHTML = `
      <nav class="pagination-nav" aria-label="Doctors Directory Pagination">
        <button type="button" class="page-btn active" disabled>1</button>
      </nav>
    `;
    return;
  }

  let html = `<nav class="pagination-nav" aria-label="Doctors Directory Pagination">`;

  // Previous Button
  const isPrevDisabled = currentPage <= 1;
  html += `
    <button type="button" class="page-btn page-control-btn" ${isPrevDisabled ? 'disabled' : ''} onclick="goToPage(${currentPage - 1})">
      ← Prev
    </button>
  `;

  // Numbered buttons (1, 2, 3, 4)
  for (let p = 1; p <= totalPages; p++) {
    const isActive = p === currentPage;
    html += `
      <button type="button" class="page-btn ${isActive ? 'active' : ''}" onclick="goToPage(${p})" aria-current="${isActive ? 'page' : 'false'}">
        ${p}
      </button>
    `;
  }

  // Next Button
  const isNextDisabled = currentPage >= totalPages;
  html += `
    <button type="button" class="page-btn page-control-btn" ${isNextDisabled ? 'disabled' : ''} onclick="goToPage(${currentPage + 1})">
      Next →
    </button>
  `;

  html += `</nav>`;
  paginationWrap.innerHTML = html;
}

/**
 * Page Navigation
 */
function goToPage(page) {
  const totalPages = Math.max(1, Math.min(4, Math.ceil(filteredDoctors.length / ITEMS_PER_PAGE)));
  if (page < 1 || page > totalPages) return;
  currentPage = page;
  renderDoctorCards();
  renderPagination();
  scrollToResults();
}

function scrollToResults() {
  const resultsHeader = document.getElementById("availableDoctorsHeading");
  if (resultsHeader) {
    resultsHeader.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

/**
 * Doctor Profile Modal setup and open
 */
function setupProfileModal() {
  const modal = document.getElementById("doctorProfileModal");
  const closeBtn = document.getElementById("modalProfileCloseBtn");

  if (closeBtn && modal) {
    closeBtn.addEventListener("click", () => {
      closeDoctorProfileModal();
    });
  }

  if (modal) {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) {
        closeDoctorProfileModal();
      }
    });
  }

  // ESC key closes modal
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeDoctorProfileModal();
    }
  });
}

async function openDoctorProfileModal(doctorId) {
  const doc = allDoctorsList.find(d => String(d.id) === String(doctorId));
  if (!doc) return;

  const modal = document.getElementById("doctorProfileModal");
  if (!modal) return;

  document.getElementById("modalDocName").textContent = doc.name;
  document.getElementById("modalDocDegrees").textContent = doc.degrees || doc.specialization;
  document.getElementById("modalDocSpec").textContent = doc.specialization;
  document.getElementById("modalDocRating").textContent = (doc.reviewsCount > 0 && doc.rating > 0)
    ? `${doc.rating.toFixed(1)} ★ (${doc.reviewsCount} verified patient ${doc.reviewsCount === 1 ? "review" : "reviews"})`
    : "No verified patient reviews yet";
  document.getElementById("modalDocHospital").textContent = doc.hospital || "Clinic details on request";
  document.getElementById("modalDocLocation").textContent = (doc.location || "Location pending update") + (doc.locationVerified ? " (Verified)" : "");
  document.getElementById("modalDocExperience").textContent = `${doc.experienceYears}+ Years Clinical Practice`;
  document.getElementById("modalDocAvailability").textContent = doc.availability;
  document.getElementById("modalDocTiming").textContent = doc.timing || "Schedule by appointment";
  document.getElementById("modalDocFee").textContent = formatConsultationFee(doc.consultationFee);
  document.getElementById("modalDocBio").textContent = doc.bio || "Verified medical specialist on Multi Therapy.";

  const bookBtn = document.getElementById("modalDocBookBtn");
  if (bookBtn) {
    bookBtn.href = `./appointments.html?doctor_id=${encodeURIComponent(doc.id)}&doctor=${encodeURIComponent(doc.name)}`;
  }

  const revListEl = document.getElementById("modalDocReviewsList");
  if (revListEl) {
    revListEl.innerHTML = `<span style="color:#64748b;">Loading verified patient reviews...</span>`;
    fetch(`/api/reviews?doctor_id=${encodeURIComponent(doc.id)}`)
      .then(r => r.json())
      .then(res => {
        const revs = (res && res.success && Array.isArray(res.reviews)) ? res.reviews : [];
        if (revs.length === 0) {
          revListEl.innerHTML = `<div style="color:#64748b;">No verified patient feedback submitted yet.</div>`;
          return;
        }
        revListEl.innerHTML = revs.slice(0, 5).map(rv => `
          <div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;margin-bottom:8px;background:#f8fafc;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <strong style="color:#103463;font-size:13px;">${escapeHtml(rv.patient_name || "Verified Patient")}</strong>
              <span style="color:#f59e0b;font-weight:700;">★ ${Number(rv.rating || 0)}/5</span>
            </div>
            <div style="color:#334155;font-size:12.5px;">${escapeHtml(rv.review_text || "")}</div>
          </div>
        `).join("");
      })
      .catch(() => {
        revListEl.innerHTML = `<div style="color:#64748b;">Unable to load reviews right now.</div>`;
      });
  }

  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}

function closeDoctorProfileModal() {
  const modal = document.getElementById("doctorProfileModal");
  if (!modal) return;
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

function escapeHtml(text) {
  if (!text) return "";
  return text
    .toString()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Global exposure for onclick handlers
window.openDoctorProfileModal = openDoctorProfileModal;
window.closeDoctorProfileModal = closeDoctorProfileModal;
window.goToPage = goToPage;
