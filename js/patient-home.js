// ============================================================================
// Multi Therapy - Patient Home Page Client Controller
// ============================================================================

document.addEventListener("DOMContentLoaded", () => {
  initPatientSession();
  initHeaderInteractions();
  initDoctorSearch();
  initTherapistSearch();
  initQuickSearchModal();
});

/**
 * Helper to escape HTML characters
 */
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

/**
 * Extracts a clean, dynamic patient name from session/profile data.
 * Discards admin, placeholders, or generic roles.
 */
function extractPatientDisplayName(u) {
  if (!u) return "";
  const candidates = [
    u.patient_name,
    u.first_name,
    u.name,
    u.full_name,
    u.display_name,
    u.username
  ];
  for (const c of candidates) {
    if (typeof c === "string") {
      // Strip any "Dr." / "Dr" / "Doctor" prefix
      let trimmed = c.trim().replace(/^(?:dr\.?|doctor)\s+/i, "").trim();
      const lower = trimmed.toLowerCase();
      if (
        trimmed.length > 0 &&
        !["admin", "administrator", "patient", "user", "guest", "guest patient", "doctor", "dr.", "dr", "null", "undefined"].includes(lower) &&
        !lower.startsWith("admin") &&
        !lower.startsWith("patient portal")
      ) {
        const parts = trimmed.split(" ");
        const first = parts[0] || trimmed;
        return first.charAt(0).toUpperCase() + first.slice(1);
      }
    }
  }
  const pending = sessionStorage.getItem("signup_pending_name");
  if (pending && typeof pending === "string") {
    let trimmed = pending.trim().replace(/^(?:dr\.?|doctor)\s+/i, "").trim();
    const lower = trimmed.toLowerCase();
    if (trimmed.length > 0 && !["admin", "patient", "doctor", "dr.", "dr"].includes(lower)) {
      const parts = trimmed.split(" ");
      const first = parts[0] || trimmed;
      return first.charAt(0).toUpperCase() + first.slice(1);
    }
  }
  return "";
}

/**
 * Updates the hero greeting to either "Welcome back, {Name}!" or "Welcome back, Patient!".
 */
function updateWelcomeGreeting(patientName) {
  const heroHeading = document.getElementById("heroHeading");
  if (!heroHeading) return;
  const clean = (patientName && typeof patientName === "string") ? patientName.trim() : "";
  if (clean) {
    heroHeading.innerHTML = `Welcome back, <span id="heroPatientName">${escapeHtml(clean)}</span>!`;
  } else {
    // If the patient's name is unavailable, display “Welcome back, Patient!”
    heroHeading.innerHTML = `Welcome back, <span id="heroPatientName">Patient</span>!`;
  }
}

/**
 * 1. Initialize Patient Session & User Info in Navbar
 */
function initPatientSession() {
  let user = null;
  const raw = localStorage.getItem("currentUser");

  if (raw) {
    try {
      user = JSON.parse(raw);
    } catch (e) {
      user = null;
    }
  }

  // Role Guard: Patient Portal requires authenticated Patient session
  if (!user) {
    window.location.replace("./login.html?redirect=patient-home.html");
    return;
  }

  const role = (user.role || "").toLowerCase();
  if (role === "admin" || role === "superadmin" || user.is_admin === true) {
    sessionStorage.setItem("cross_role_alert", "Administrator session detected. Redirected to Admin Dashboard.");
    window.location.replace("./admin-dashboard.html");
    return;
  }
  if (role === "doctor") {
    window.location.replace("./doctor-home.html");
    return;
  }
  if (role === "therapist" || role === "physiotherapist") {
    window.location.replace("./therapist-dashboard.html");
    return;
  }

  const patientName = extractPatientDisplayName(user);
  updateWelcomeGreeting(patientName);

  const displayName = patientName || "Patient";
  const displayRole = "Patient Portal";

  // Navbar Elements
  const nameEl = document.getElementById("navPatientName");
  const roleEl = document.getElementById("navPatientRole");
  const avatarImg = document.getElementById("navPatientAvatar");

  if (nameEl) nameEl.textContent = displayName;
  if (roleEl) roleEl.textContent = displayRole;

  if (avatarImg) {
    if (user && user.profile_photo && (user.profile_photo.startsWith("http") || user.profile_photo.startsWith("data:"))) {
      avatarImg.src = (typeof CdnManager !== "undefined")
        ? CdnManager.buildCdnUrl(user.profile_photo, { width: 80, height: 80, crop: "fill" })
        : user.profile_photo;
    } else {
      avatarImg.src = "./images/patient-avatar.svg";
    }
    avatarImg.onerror = function () {
      this.src = "./images/patient-avatar.svg";
    };
  }

  // Handle Logout Button
  const logoutBtn = document.getElementById("btnLogout");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      try {
        if (typeof apiRequest === "function") {
          await apiRequest("/api/logout", { method: "POST" });
        }
      } catch (err) {
        // Non-blocking logout fallback
      }
      localStorage.removeItem("currentUser");
      localStorage.removeItem("token");
      sessionStorage.clear();
      window.location.href = "./login.html";
    });
  }
}

/**
 * 2. Header Dropdowns (Notifications & User Profile) & Responsive Mobile Navigation
 */
function initHeaderInteractions() {
  const notifBtn = document.getElementById("btnNavNotifications");
  const notifDropdown = document.getElementById("notificationDropdown");
  const userProfile = document.getElementById("navUserProfile");
  const profileDropdown = document.getElementById("profileDropdown");
  const navToggle = document.getElementById("navToggle");
  const navMenu = document.getElementById("navMenu");

  // Notifications Toggle
  if (notifBtn && notifDropdown) {
    notifBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = notifDropdown.classList.contains("open");
      closeAllDropdowns();
      if (!isOpen) notifDropdown.classList.add("open");
    });
  }

  // User Profile Dropdown Toggle
  if (userProfile && profileDropdown) {
    userProfile.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = profileDropdown.classList.contains("open");
      closeAllDropdowns();
      if (!isOpen) {
        profileDropdown.classList.add("open");
        userProfile.classList.add("open");
      }
    });
  }

  // Close dropdowns when clicking outside
  document.addEventListener("click", () => {
    closeAllDropdowns();
  });

  function closeAllDropdowns() {
    if (notifDropdown) notifDropdown.classList.remove("open");
    if (profileDropdown) profileDropdown.classList.remove("open");
    if (userProfile) userProfile.classList.remove("open");
  }

  // Mobile Menu Toggle
  if (navToggle && navMenu) {
    navToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      closeAllDropdowns();
      navMenu.classList.toggle("open");
    });

    // Close when clicking any nav link
    navMenu.querySelectorAll(".ph-nav-link").forEach(link => {
      link.addEventListener("click", () => {
        navMenu.classList.remove("open");
      });
    });

    // Close when clicking outside menu
    document.addEventListener("click", (e) => {
      if (!navMenu.contains(e.target) && e.target !== navToggle) {
        navMenu.classList.remove("open");
      }
    });
  }
}

/**
 * 3. Doctor Search Card Controller
 */
function initDoctorSearch() {
  const form = document.getElementById("doctorSearchForm");
  const searchBtn = document.getElementById("btnSearchDoctorsCard");

  function executeSearch(e) {
    if (e) e.preventDefault();

    const spec = document.getElementById("docSpecialization")?.value || "";
    const loc = document.getElementById("docLocation")?.value || "";
    const avail = document.getElementById("docAvailability")?.value || "";

    const queryParams = new URLSearchParams();
    if (spec) queryParams.set("specialization", spec);
    if (loc) queryParams.set("location", loc);
    if (avail) queryParams.set("availability", avail);

    // Redirect to the existing doctor directory page with filters applied
    window.location.href = `./directory.html?${queryParams.toString()}`;
  }

  if (form) form.addEventListener("submit", executeSearch);
  if (searchBtn) searchBtn.addEventListener("click", executeSearch);

  // Quick Specialization Chips
  const chips = document.querySelectorAll(".ph-tag-chip[data-spec]");
  chips.forEach(chip => {
    chip.addEventListener("click", () => {
      const specVal = chip.getAttribute("data-spec");
      const specSelect = document.getElementById("docSpecialization");
      if (specSelect) {
        specSelect.value = specVal;
        executeSearch();
      }
    });
  });
}

/**
 * 4. Searchable India Location Picker & Therapist Search Card Controller
 */
function initIndiaLocationPicker() {
  const picker = document.getElementById("therapistLocationPicker");
  if (!picker) return;

  const trigger = document.getElementById("therapistLocationTrigger");
  const display = document.getElementById("therapistLocationDisplay");
  const clearBtn = document.getElementById("btnClearTherapistLocation");
  const dropdown = document.getElementById("therapistLocationDropdown");
  const searchInput = document.getElementById("therapistLocationSearch");
  const stateFilter = document.getElementById("therapistStateFilter");
  const listEl = document.getElementById("therapistLocationList");
  const hiddenLoc = document.getElementById("therapistLocation");
  const hiddenState = document.getElementById("therapistState");
  const hiddenCity = document.getElementById("therapistCity");

  const dataset = (typeof window !== "undefined" && window.INDIA_LOCATIONS) ? window.INDIA_LOCATIONS : {};
  const stateNames = Object.keys(dataset).sort((a, b) => a.localeCompare(b));

  if (stateFilter && stateNames.length > 0) {
    stateFilter.innerHTML = `<option value="">All States &amp; UTs (${stateNames.length})</option>` +
      stateNames.map(s => `<option value="${s.replace(/"/g, "&quot;")}">${s}</option>`).join("");
  }

  function setSelection(label, locVal, stateVal, cityVal) {
    if (display) display.textContent = label || "All Locations";
    if (hiddenLoc) hiddenLoc.value = locVal || "";
    if (hiddenState) hiddenState.value = stateVal || "";
    if (hiddenCity) hiddenCity.value = cityVal || "";
    if (clearBtn) clearBtn.hidden = !(locVal || stateVal || cityVal);
    if (dropdown) dropdown.hidden = true;
    if (trigger) trigger.setAttribute("aria-expanded", "false");
  }

  function renderLocationList() {
    if (!listEl) return;
    const q = (searchInput ? searchInput.value : "").trim().toLowerCase();
    const selState = stateFilter ? stateFilter.value : "";
    const items = [];

    items.push({
      label: "All Locations",
      sub: "All India",
      locVal: "",
      stateVal: "",
      cityVal: "",
      isActive: !hiddenLoc?.value && !hiddenState?.value && !hiddenCity?.value
    });

    if (q) {
      // Search states & cities across India (or within selected state)
      const targetStates = selState ? [selState] : stateNames;
      for (const st of targetStates) {
        if (st.toLowerCase().includes(q)) {
          items.push({
            label: `${st} (All Cities)`,
            sub: "State / UT",
            locVal: st,
            stateVal: st,
            cityVal: "",
            isActive: hiddenState?.value === st && !hiddenCity?.value
          });
        }
        const cities = dataset[st] || [];
        for (const c of cities) {
          if (c.toLowerCase().includes(q)) {
            items.push({
              label: `${c}, ${st}`,
              sub: st,
              locVal: `${c}, ${st}`,
              stateVal: st,
              cityVal: c,
              isActive: hiddenCity?.value === c && hiddenState?.value === st
            });
            if (items.length >= 90) break;
          }
        }
        if (items.length >= 90) break;
      }
    } else if (selState) {
      items.push({
        label: `All of ${selState}`,
        sub: "Entire State / UT",
        locVal: selState,
        stateVal: selState,
        cityVal: "",
        isActive: hiddenState?.value === selState && !hiddenCity?.value
      });
      const cities = dataset[selState] || [];
      cities.forEach(c => {
        items.push({
          label: `${c}, ${selState}`,
          sub: selState,
          locVal: `${c}, ${selState}`,
          stateVal: selState,
          cityVal: c,
          isActive: hiddenCity?.value === c && hiddenState?.value === selState
        });
      });
    } else {
      stateNames.forEach(st => {
        const count = (dataset[st] || []).length;
        items.push({
          label: st,
          sub: `${count} cities`,
          locVal: st,
          stateVal: st,
          cityVal: "",
          drillState: true,
          isActive: hiddenState?.value === st && !hiddenCity?.value
        });
      });
    }

    if (items.length === 1 && q) {
      listEl.innerHTML = `<div style="padding: 14px; text-align: center; font-size: 12.5px; color: #64748b;">No Indian state or city matching "<strong>${q.replace(/</g, "&lt;")}</strong>".</div>`;
      return;
    }

    listEl.innerHTML = "";
    items.forEach(it => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `ph-loc-item${it.isActive ? " active" : ""}`;
      btn.setAttribute("role", "option");
      btn.innerHTML = `<span>${it.label}</span><span class="ph-loc-item-sub">${it.sub}</span>`;
      btn.addEventListener("click", () => {
        if (it.drillState && stateFilter) {
          stateFilter.value = it.stateVal;
          setSelection(`${it.stateVal} (All Cities)`, it.locVal, it.stateVal, "");
          // Keep dropdown open if user clicked a state so they can pick a city or keep state
          if (dropdown) dropdown.hidden = false;
          if (trigger) trigger.setAttribute("aria-expanded", "true");
          renderLocationList();
        } else {
          setSelection(it.label, it.locVal, it.stateVal, it.cityVal);
        }
      });
      listEl.appendChild(btn);
    });
  }

  if (trigger && dropdown) {
    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = dropdown.hidden;
      dropdown.hidden = !willOpen;
      trigger.setAttribute("aria-expanded", String(willOpen));
      if (willOpen) {
        renderLocationList();
        if (searchInput) setTimeout(() => searchInput.focus(), 20);
      }
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (searchInput) searchInput.value = "";
      if (stateFilter) stateFilter.value = "";
      setSelection("All Locations", "", "", "");
      renderLocationList();
    });
  }

  if (searchInput) searchInput.addEventListener("input", renderLocationList);
  if (stateFilter) stateFilter.addEventListener("change", renderLocationList);

  document.addEventListener("click", (e) => {
    if (!picker.contains(e.target) && dropdown && !dropdown.hidden) {
      dropdown.hidden = true;
      if (trigger) trigger.setAttribute("aria-expanded", "false");
    }
  });

  window.resetTherapistLocationFilter = () => {
    if (searchInput) searchInput.value = "";
    if (stateFilter) stateFilter.value = "";
    setSelection("All Locations", "", "", "");
  };

  renderLocationList();
}

function initTherapistSearch() {
  initIndiaLocationPicker();

  const form = document.getElementById("therapistSearchForm");
  const searchBtn = document.getElementById("btnSearchTherapistsCard");

  async function executeTherapistSearch(e) {
    if (e) e.preventDefault();

    const type = document.getElementById("therapistType")?.value || "";
    const loc = document.getElementById("therapistLocation")?.value || "";
    const state = document.getElementById("therapistState")?.value || "";
    const city = document.getElementById("therapistCity")?.value || "";
    const aiEnabled = Boolean(document.getElementById("enableAiTherapistSearch")?.checked);

    const params = new URLSearchParams();
    if (type) params.set("therapy_type", type);
    if (loc) params.set("location", loc);
    if (city) params.set("city", city);
    if (state) params.set("state", state);
    if (aiEnabled) params.set("ai", "1");

    const modal = document.getElementById("therapistModal");
    const resultsContainer = document.getElementById("therapistResultsList");
    const titleEl = document.getElementById("therapistModalTitle");

    if (modal && resultsContainer) {
      if (titleEl) titleEl.textContent = aiEnabled ? "AI Analyzing Therapists..." : "Searching Therapists...";
      resultsContainer.innerHTML = `<div style="padding: 24px; text-align: center; color: #64748b;">${aiEnabled ? "Finding AI-recommended verified therapists..." : "Loading verified therapists from database..."}</div>`;
      modal.classList.add("open");
    }

    try {
      let resp = await fetch(`/api/therapists?${params.toString()}`, { credentials: "include" });
      let data = await resp.json().catch(() => null);
      if ((!resp.ok || !data || !data.success) && aiEnabled) {
        // Fallback cleanly to normal search if AI service is unavailable
        params.delete("ai");
        resp = await fetch(`/api/therapists?${params.toString()}`, { credentials: "include" });
        data = await resp.json().catch(() => null);
      }
      if (!resp.ok || !data || !data.success) {
        throw new Error((data && data.message) || "Unable to fetch therapists.");
      }
      displayTherapistResults(Array.isArray(data.therapists) ? data.therapists : [], type, loc || "All Locations", Boolean(data.ai_enabled));
    } catch (err) {
      if (resultsContainer) {
        if (titleEl) titleEl.textContent = "Search Error";
        resultsContainer.innerHTML = `<div style="padding: 20px; text-align: center; color: #b91c1c;">${err.message || "Unable to load therapists right now."}</div>`;
      }
    }
  }

  if (form) form.addEventListener("submit", executeTherapistSearch);
  if (searchBtn) searchBtn.addEventListener("click", executeTherapistSearch);
}

/**
 * Display Therapist Search Results in Interactive Modal (Database-backed)
 */
function displayTherapistResults(therapists, selectedType, selectedLoc, aiEnabled = false) {
  const modal = document.getElementById("therapistModal");
  const resultsContainer = document.getElementById("therapistResultsList");
  const titleEl = document.getElementById("therapistModalTitle");

  if (!modal || !resultsContainer) {
    const params = new URLSearchParams();
    if (selectedLoc && selectedLoc !== "All Locations") params.set("location", selectedLoc);
    window.location.href = `./therapists.html?${params.toString()}`;
    return;
  }

  if (titleEl) {
    titleEl.textContent = `${aiEnabled ? "🤖 AI-Recommended Therapists" : "Verified Therapists Found"} (${therapists.length})${selectedLoc && selectedLoc !== "All Locations" ? ` — ${selectedLoc}` : ""}`;
  }

  if (!therapists || therapists.length === 0) {
    resultsContainer.innerHTML = `
      <div style="text-align: center; padding: 28px 16px; color: #475569;">
        <div style="font-size: 30px; margin-bottom: 8px;">📍</div>
        <div style="font-weight: 800; color: #103463; font-size: 15px; margin-bottom: 6px;">No Verified Therapists Found in ${selectedLoc || "Selected Location"}</div>
        <p style="font-size: 13px; color: #64748b; margin-bottom: 14px;">No admin-verified therapists currently match your selected city/state or therapy filter.</p>
        <button type="button" onclick="if(window.resetTherapistLocationFilter) window.resetTherapistLocationFilter(); document.getElementById('therapistSearchForm').dispatchEvent(new Event('submit', {cancelable:true}));" style="background: #059669; color: #ffffff; border: none; border-radius: 8px; padding: 9px 18px; font-weight: 700; font-size: 13px; cursor: pointer;">
          Show All Locations
        </button>
      </div>
    `;
    modal.classList.add("open");
    return;
  }

  resultsContainer.innerHTML = therapists.map(t => `
    <div style="background: #ffffff; border: ${t.ai_recommended ? "1.5px solid #059669" : "1px solid #e2e8f0"}; border-radius: 12px; padding: 14px 18px; margin-bottom: 12px; box-shadow: 0 2px 6px rgba(0,0,0,0.03);">
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-weight: 800; font-size: 15px; color: #103463;">${t.name}</span>
            <span style="background: #eff6ff; color: #0875F9; border: 1px solid #bfdbfe; font-weight: 700; padding: 2px 8px; border-radius: 999px; font-size: 11px;">✓ Verified</span>
            ${t.ai_recommended ? `<span style="background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; font-weight: 800; padding: 2px 8px; border-radius: 999px; font-size: 11px;">🤖 AI Recommendation</span>` : ""}
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; font-size: 12px; color: #64748b;">
            ${t.specialization ? `<span style="background: #ecfdf5; color: #059669; font-weight: 700; padding: 2px 8px; border-radius: 4px;">${t.specialization}</span>` : ""}
            ${t.qualification ? `<span>🎓 ${t.qualification}</span>` : ""}
            ${t.location ? `<span>📍 ${t.location}</span>` : ""}
            ${t.availability ? `<span>🕒 ${t.availability}</span>` : ""}
            ${t.rating != null ? `<span>⭐ ${t.rating}</span>` : ""}
          </div>
        </div>
        <a href="./patient-appointments.html" style="background: #059669; color: #ffffff; text-decoration: none; padding: 8px 16px; font-size: 13px; font-weight: 700; border-radius: 8px; white-space: nowrap;">
          Book Session
        </a>
      </div>
      ${t.ai_reason ? `<div style="margin-top: 8px; padding: 8px 10px; background: #f0fdf4; border-radius: 8px; font-size: 12px; color: #065f46;"><strong>Why recommended:</strong> ${t.ai_reason}</div>` : ""}
    </div>
  `).join("");

  modal.classList.add("open");
}

/**
 * 5. Quick Search Modal (Header search icon)
 */
function initQuickSearchModal() {
  const searchBtn = document.getElementById("btnNavSearch");
  const modal = document.getElementById("searchModal");
  const closeBtn = document.getElementById("searchModalClose");
  const input = document.getElementById("quickSearchInput");
  const resultsBox = document.getElementById("quickSearchResults");

  if (!searchBtn || !modal) return;

  searchBtn.addEventListener("click", () => {
    modal.classList.add("open");
    if (input) {
      input.value = "";
      setTimeout(() => input.focus(), 100);
    }
  });

  if (closeBtn) {
    closeBtn.addEventListener("click", () => {
      modal.classList.remove("open");
    });
  }

  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.remove("open");
  });

  if (input && resultsBox) {
    const searchableItems = [
      { title: "Available Verified Doctors", link: "./directory.html", category: "Doctors" },
      { title: "Book Therapy Appointment", link: "./patient-appointments.html", category: "Appointments" },
      { title: "Occupational Therapy Services", link: "#services", category: "Services" },
      { title: "Speech & Communication Therapy", link: "#services", category: "Services" },
      { title: "Exercise Management & Routines", link: "./exercises.html", category: "Exercises" }
    ];

    input.addEventListener("input", () => {
      const val = input.value.trim().toLowerCase();
      if (!val) {
        resultsBox.innerHTML = `<div style="color: #94a3b8; font-size: 13px; padding: 10px 0;">Type to search doctors, therapists, services, or records...</div>`;
        return;
      }

      const matches = searchableItems.filter(i => i.title.toLowerCase().includes(val) || i.category.toLowerCase().includes(val));

      if (matches.length === 0) {
        resultsBox.innerHTML = `<div style="color: #64748b; font-size: 13px; padding: 12px 0;">No matching results found for "${escapeHtml(val)}".</div>`;
        return;
      }

      resultsBox.innerHTML = matches.map(m => `
        <a href="${m.link}" style="display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; border-radius: 8px; text-decoration: none; color: #1e293b; background: #f8fafc; margin-bottom: 6px; transition: background 0.15s ease;">
          <span style="font-weight: 600; font-size: 13.5px;">${escapeHtml(m.title)}</span>
          <span style="font-size: 11px; font-weight: 700; color: #0284c7; background: #e0f2fe; padding: 2px 8px; border-radius: 4px;">${m.category}</span>
        </a>
      `).join("");
    });
  }
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}



// Back-Forward Cache (bfcache) Protection after logout
window.addEventListener("pageshow", (event) => {
  if (event.persisted || (window.performance && window.performance.navigation && window.performance.navigation.type === 2)) {
    initPatientSession();
  }
});
