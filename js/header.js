/**
 * Multi Therapy - Global Professional Dark Navy Header Component
 * Standardizes the approved Dark Navy (#06172F) Header UI across all pages:
 * - 58x58px circular logo with blue border on the left
 * - Multi Therapy brand title & tagline ("Every Individual Deserves Better Care.")
 * - Center Navigation Links (Role-Aware):
 *     * PATIENT: Patient Dashboard (links to patient-home.html)
 *     * DOCTOR: Doctor Dashboard (links to doctor-home.html) + Clinical Management
 *     * THERAPIST: Therapist Dashboard (links to doctor-home.html) + Clinical Management
 *     * ADMIN: Admin Dashboard (links to admin-dashboard.html)
 *     * GUEST: Home, Patient Home, Doctor Home, Clinical Management, Patient Login, Doctor Login, Admin Login
 * - Right Controls (When Logged In):
 *     * Notification bell with active badge count and dropdown
 *     * User Profile Dropdown:
 *         - My Profile
 *         - Account Settings
 *         - My Dashboard
 *         - Logout
 *     * Prominent Logout Button: Bright red pill button with icon and bold label
 *     * Contact Support button
 * - Universal Auth State Enforcement:
 *     * When logged in: Hide all Patient Login, Doctor Login, Admin Login, and all Sign Up buttons.
 *     * When logged out: Separate login for Patient, Doctor, and Admin, plus Sign Up options.
 * - Centralized Global Logout Controller: Clears sessions and redirects cleanly to index.html.
 * - Browser Back Protection (bfcache eviction on pageshow).
 * - Fully responsive with mobile hamburger toggle and zero overflow.
 */

(function () {
  'use strict';

  // 1. Instant auth class synchronization on html element to prevent UI flicker
  try {
    const earlyStorage = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null;
    const earlySession = (typeof window !== 'undefined' && window.sessionStorage) ? window.sessionStorage : null;
    let earlyUser = null;
    if (earlyStorage) {
      const raw = earlyStorage.getItem('currentUser') || (earlySession ? earlySession.getItem('currentUser') : null);
      if (raw && raw !== 'null' && raw !== 'undefined') {
        try { earlyUser = JSON.parse(raw); } catch (_) {}
      }
    }
    const earlyAdminRole = (earlyStorage ? (earlyStorage.getItem('adminRole') || '') : '').toLowerCase();
    const earlyIsAdminSession = earlySession ? (earlySession.getItem('admin_logged_in') === 'true') : false;
    const earlyAdminToken = earlyStorage ? (earlyStorage.getItem('adminToken') || '') : '';
    const earlyIsAdmin = earlyAdminRole === 'admin' || earlyAdminRole === 'superadmin' || earlyIsAdminSession || !!earlyAdminToken || (earlyUser && (earlyUser.role === 'admin' || earlyUser.role === 'superadmin' || earlyUser.is_admin === true));

    const earlyRawRole = (earlyUser && earlyUser.role ? String(earlyUser.role).toLowerCase() : '');
    const earlyIsTherapist = !earlyIsAdmin && earlyUser && (earlyRawRole === 'therapist' || earlyRawRole === 'physiotherapist');
    const earlyIsDoctor = !earlyIsAdmin && !earlyIsTherapist && earlyUser && (earlyRawRole === 'doctor' || earlyRawRole === 'practitioner');
    const earlyIsPatient = !earlyIsAdmin && !earlyIsDoctor && !earlyIsTherapist && !!earlyUser;
    const earlyIsLoggedIn = !!(earlyUser || earlyIsAdmin);

    if (typeof document !== 'undefined' && document.documentElement) {
      const root = document.documentElement;
      if (earlyIsLoggedIn) {
        root.classList.add('is-logged-in');
        root.classList.remove('is-logged-out');
        root.classList.remove('is-role-doctor', 'is-role-patient', 'is-role-therapist', 'is-role-admin');

        if (earlyIsAdmin) {
          root.classList.add('is-role-admin');
        } else if (earlyIsTherapist) {
          root.classList.add('is-role-therapist');
        } else if (earlyIsDoctor) {
          root.classList.add('is-role-doctor');
        } else {
          root.classList.add('is-role-patient');
        }
      } else {
        root.classList.add('is-logged-out');
        root.classList.remove('is-logged-in', 'is-role-admin', 'is-role-doctor', 'is-role-therapist', 'is-role-patient');
      }
    }
  } catch (_) {}

  function getBasePath() {
    if (typeof window === 'undefined') return './';
    const path = window.location.pathname.replace(/\\/g, '/');
    const segments = path.split('/').filter(Boolean);
    if (segments.length > 1) {
      const depth = segments.length - 1;
      return '../'.repeat(depth);
    }
    return './';
  }

  function getActiveKey() {
    if (typeof window === 'undefined') return 'home';
    const rawFile = window.location.pathname.split('/').pop().split('?')[0].split('#')[0] || 'index.html';
    const clean = rawFile.replace(/\.html$/, '');

    if (clean === '' || clean === 'index' || clean === 'home') return 'home';
    if (clean === 'patient-home') return 'patient-home';
    if (clean === 'doctor-home') return 'doctor-home';
    if (clean === 'therapist-dashboard') return 'therapist-dashboard';
    if (clean === 'doctors') return 'doctors';
    if (clean === 'patients') return 'patients';
    if (clean === 'therapists') return 'therapists';
    if (clean === 'appointments' || clean === 'patient-appointments' || clean === 'doctor-appointments') return 'appointments';
    if (clean === 'therapy-sessions') return 'therapy-sessions';
    if (clean === 'exercises') return 'exercises';
    if (clean === 'caregivers') return 'caregivers';
    if (clean === 'patient-login' || clean === 'login' || clean === 'patient-forgot') return 'patient-login';
    if (clean === 'doctor-login' || clean === 'doctor-forgot') return 'doctor-login';
    if (clean === 'admin-login') return 'admin-login';
    if (clean === 'doctor-profile') return 'doctor-profile';
    if (clean === 'patient-profile') return 'patient-profile';
    const lowerClean = clean.toLowerCase();
    if (lowerClean === 'signup' || lowerClean === 'doctor-signup' || lowerClean === 'patient-signup' || clean === 'Patient-SignUP') return 'signup';
    if (clean === 'admin-dashboard' || clean.startsWith('admin-')) return 'admin';
    return '';
  }

  /**
   * Retrieves and normalizes the current authenticated user session and role.
   * Distinctly resolves the 4 primary user roles:
   * 1. patient
   * 2. doctor
   * 3. therapist
   * 4. admin
   */
  function getAuthUser() {
    let user = null;
    const storage = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
    const sStorage = (typeof window !== 'undefined' && window.sessionStorage) ? window.sessionStorage : (typeof sessionStorage !== 'undefined' ? sessionStorage : null);

    try {
      const raw = storage ? (storage.getItem('currentUser') || (sStorage ? sStorage.getItem('currentUser') : null)) : null;
      if (raw && raw !== 'null' && raw !== 'undefined') user = JSON.parse(raw);
    } catch (e) {
      user = null;
    }

    const adminRole = (storage ? (storage.getItem('adminRole') || '') : '').toLowerCase();
    const adminToken = storage ? (storage.getItem('adminToken') || '') : '';
    const isAdminSession = sStorage ? (sStorage.getItem('admin_logged_in') === 'true') : false;

    let isLoggedIn = false;
    let normalizedRole = 'guest';

    if (user && (user.user_id || user.username || user.email || user.role)) {
      isLoggedIn = true;
      const rawRole = (user.role || '').toLowerCase();
      if (rawRole === 'therapist' || rawRole === 'physiotherapist') {
        normalizedRole = 'therapist';
      } else if (rawRole === 'doctor' || rawRole === 'practitioner') {
        normalizedRole = 'doctor';
      } else if (rawRole === 'admin' || rawRole === 'superadmin' || user.is_admin === true) {
        normalizedRole = 'admin';
      } else {
        normalizedRole = 'patient';
      }
    } else if (adminRole === 'superadmin' || adminRole === 'admin' || isAdminSession || adminToken) {
      isLoggedIn = true;
      normalizedRole = 'admin';
      user = {
        name: 'Multi Therapy Administrator',
        username: 'admin',
        role: 'Administrator'
      };
    }

    // Strict page-level override: on Admin Dashboard, role is always admin
    const currentPath = (typeof window !== 'undefined' && window.location.pathname) ? window.location.pathname.toLowerCase() : '';
    const isAdminDashboardPage = currentPath.includes('admin-dashboard') || currentPath.includes('admin-');
    if (isAdminDashboardPage) {
      normalizedRole = 'admin';
    }

    let displayName = 'User';
    let displayRole = 'Member';
    let profileUrl = 'patient-profile.html';
    let settingsUrl = 'patient-profile.html#changePasswordForm';
    let dashboardUrl = 'patient-home.html';
    let dashboardName = 'Patient Dashboard';
    let dashboardHint = 'Patient Dashboard';

    if (isLoggedIn && user) {
      if (normalizedRole === 'doctor') {
        displayName = user.doctor_name || (user.name ? (user.name.startsWith('Dr.') ? user.name : 'Dr. ' + user.name) : (user.username ? ('Dr. ' + user.username) : 'Doctor'));
        displayRole = user.doctor_specialization || user.specialization || 'Doctor';
        profileUrl = 'doctor-profile.html';
        settingsUrl = 'doctor-profile.html#changePasswordForm';
        dashboardUrl = 'doctor-home.html';
        dashboardName = 'Doctor Dashboard';
        dashboardHint = 'Doctor Dashboard';
      } else if (normalizedRole === 'therapist') {
        displayName = user.therapist_name || user.name || (user.username ? user.username : 'Therapist');
        displayRole = user.therapist_specialization || user.specialization || 'Therapist';
        profileUrl = 'doctor-profile.html';
        settingsUrl = 'doctor-profile.html#changePasswordForm';
        dashboardUrl = 'therapist-dashboard.html';
        dashboardName = 'Therapist Dashboard';
        dashboardHint = 'Therapist Dashboard';
      } else if (normalizedRole === 'admin') {
        displayName = (user.name && !user.name.toLowerCase().startsWith('dr.') && !user.name.toLowerCase().includes('lakhshansh')) ? user.name : 'Multi Therapy Administrator';
        displayRole = 'Administrator';
        profileUrl = 'admin-dashboard.html#adminProfileSection';
        settingsUrl = 'admin-users.html';
        dashboardUrl = 'admin-dashboard.html';
        dashboardName = 'Admin Dashboard';
        dashboardHint = 'Admin Portal';
      } else {
        displayName = user.patient_name || user.first_name || user.name || user.username || 'Patient';
        displayRole = 'Patient';
        profileUrl = 'patient-profile.html';
        settingsUrl = 'patient-profile.html#changePasswordForm';
        dashboardUrl = 'patient-home.html';
        dashboardName = 'Patient Dashboard';
        dashboardHint = 'Patient Dashboard';
      }
    }

    const cleanName = displayName.replace(/^Dr\.?\s*/i, '').trim();
    const initial = (normalizedRole === 'admin' ? 'A' : (cleanName.charAt(0) || displayName.charAt(0) || 'U')).toUpperCase();

    // Admin accounts NEVER display doctor/patient profile photos; never use a generic shared fallback key
    const docKey = (user && (user.user_id || user.username)) ? ('mt_doc_photo_' + (user.user_id || user.username)) : null;
    const rawPhoto = (normalizedRole === 'admin') ? null : (user && (user.profile_photo || user.photo || user.profile_photo_url || ((normalizedRole === 'doctor' && storage && docKey) ? storage.getItem(docKey) : null)));
    const hasPhoto = !!(rawPhoto && typeof rawPhoto === 'string' && rawPhoto.trim() !== '' &&
      !rawPhoto.includes('doctor-avatar.svg') && !rawPhoto.includes('patient-avatar.svg') &&
      !rawPhoto.includes('undefined') && !rawPhoto.includes('null'));

    return {
      isLoggedIn,
      role: normalizedRole,
      user,
      displayName,
      displayRole,
      profileUrl,
      settingsUrl,
      dashboardUrl,
      dashboardName,
      dashboardHint,
      initial,
      hasPhoto,
      photoSrc: hasPhoto ? rawPhoto : null
    };
  }

  /**
   * Generates canonical HTML for the Dark Navy header.
   */
  function getHeaderHTML(base, activeKey, auth) {
    if (!auth) auth = getAuthUser();

    const isHome = activeKey === 'home';
    const isPatientHome = activeKey === 'patient-home';
    const isDoctorHome = activeKey === 'doctor-home';
    const isTherapistDash = activeKey === 'therapist-dashboard';
    const isAdminDash = activeKey === 'admin';
    const isDashboard = isPatientHome || isDoctorHome || isTherapistDash || isAdminDash;
    const isClinical = ['doctors', 'patients', 'therapists', 'appointments', 'therapy-sessions', 'exercises', 'caregivers'].includes(activeKey);
    const isPatientLogin = activeKey === 'patient-login';
    const isDoctorLogin = activeKey === 'doctor-login';
    const isAdminLogin = activeKey === 'admin-login';
    const isSignup = activeKey === 'signup';
    const isLoginPage = isPatientLogin || isDoctorLogin || isAdminLogin || ['patient-login', 'login', 'doctor-login', 'admin-login'].includes(activeKey);

    const isDoc = activeKey === 'doctors';
    const isPt = activeKey === 'patients';
    const isTp = activeKey === 'therapists';
    const isApt = activeKey === 'appointments';
    const isTs = activeKey === 'therapy-sessions';
    const isEx = activeKey === 'exercises';

    // Target links for profile dropdown
    const profileHref = `${base}${auth.profileUrl}`;
    const settingsHref = `${base}${auth.settingsUrl}`;
    const dashboardHref = `${base}${auth.dashboardUrl}`;
    const patientsLink = (auth.isLoggedIn && (auth.role === 'doctor' || auth.role === 'therapist' || auth.role === 'admin'))
      ? `${base}patients.html`
      : `${base}login.html?redirect=patients.html`;

    return `
    <div class="shared-header-inner mt-navbar-inner">

      <!-- Multi Therapy Brand Identity -->
      <a href="${base}index.html" class="shared-brand mt-brand" title="Multi Therapy Home">
        <img src="${base}images/multi_therapy_logo_100x100.png" alt="Multi Therapy Logo" class="shared-logo mt-logo" width="58" height="58">
        <div class="shared-brand-text">
          <span class="shared-brand-title mt-brand-title">Multi Therapy</span>
          <span class="shared-brand-subtitle mt-brand-subtitle">Every Individual Deserves Better Care.</span>
        </div>
      </a>

      <!-- Center Navigation Links (Role-Aware) -->
      <nav class="shared-nav-center mt-nav-center" aria-label="Main Navigation">
        <ul class="shared-nav-list mt-nav-list" id="navMenu">
          ${!auth.isLoggedIn && !isDashboard ? `
            <!-- GUEST / LOGGED-OUT NAVIGATION (on public pages) -->
            ${isHome || isPatientLogin || isDoctorLogin ? `
              <!-- HOME, PATIENT LOGIN & DOCTOR LOGIN NAVIGATION -->
              <li><a href="${base}index.html" class="shared-nav-link mt-nav-link ${isHome ? 'active' : ''}" id="navHome">Home</a></li>
              <li><a href="${base}index.html#services" class="shared-nav-link mt-nav-link" id="navServices">Services</a></li>
              <li><a href="${base}index.html#about" class="shared-nav-link mt-nav-link" id="navAbout">About</a></li>
              <li><a href="${base}login.html" class="shared-nav-link mt-nav-link ${isPatientLogin ? 'active' : ''}" id="navPatientLogin">Patient Login</a></li>
              <li><a href="${base}doctor-login.html" class="shared-nav-link mt-nav-link ${isDoctorLogin ? 'active' : ''}" id="navDoctorLogin">Doctor Login</a></li>
              <li><a href="${base}admin-login.html" class="shared-nav-link mt-nav-link" id="navAdminLogin">Admin Login</a></li>
              <li class="d-md-none"><a href="${base}index.html#contact" class="shared-nav-link mt-nav-link" id="navContact">Contact</a></li>
            ` : isAdminLogin ? `
              <!-- ADMIN LOGIN PAGE NAVIGATION ONLY -->
              <li><a href="${base}index.html" class="shared-nav-link mt-nav-link" id="navHome">Home</a></li>
              <li><a href="${base}index.html#services" class="shared-nav-link mt-nav-link" id="navServices">Services</a></li>
              <li><a href="${base}index.html#about" class="shared-nav-link mt-nav-link" id="navAbout">About</a></li>
              <li><a href="${base}login.html" class="shared-nav-link mt-nav-link" id="navPatientLogin">Patient Login</a></li>
              <li><a href="${base}doctor-login.html" class="shared-nav-link mt-nav-link" id="navDoctorLogin">Doctor Login</a></li>
              <li class="d-md-none"><a href="${base}index.html#contact" class="shared-nav-link mt-nav-link" id="navContact">Contact</a></li>
            ` : isSignup ? `
              <!-- SIGNUP PAGES NAVIGATION ONLY (doctor-signup.html & Patient-SignUP.html) -->
              <li><a href="${base}index.html" class="shared-nav-link mt-nav-link" id="navHome">Home</a></li>
              <li><a href="${base}login.html" class="shared-nav-link mt-nav-link" id="navPatientLogin">Patient Login</a></li>
              <li><a href="${base}doctor-login.html" class="shared-nav-link mt-nav-link" id="navDoctorLogin">Doctor Login</a></li>
              <li><a href="${base}admin-login.html" class="shared-nav-link mt-nav-link" id="navAdminLogin">Admin Login</a></li>
              <li class="d-md-none"><a href="${base}index.html#contact" class="shared-nav-link mt-nav-link" id="navContact">Contact</a></li>
            ` : `
              <!-- NON-HOMEPAGE GUEST NAVIGATION (Directory & General Pages) -->
              <li><a href="${base}index.html" class="shared-nav-link mt-nav-link ${isHome ? 'active' : ''}" id="navHome">Home</a></li>
              <li><a href="${base}patient-home.html" class="shared-nav-link mt-nav-link" id="navPatientHome">Patient Home</a></li>
              <li><a href="${base}doctor-home.html" class="shared-nav-link mt-nav-link" id="navDoctorHome">Doctor Home</a></li>

              <!-- Clinical Management Dropdown -->
              <li class="nav-item-dropdown ${isClinical ? 'active' : ''}">
                <a href="javascript:void(0)" class="nav-dropdown-toggle shared-nav-link mt-nav-link ${isClinical ? 'active' : ''}" aria-haspopup="true" aria-expanded="false" id="navClinicalDropdown">
                  <span>Clinical Management</span>
                  <svg class="dropdown-arrow-icon" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M2.5 4.5L6 8L9.5 4.5"></path>
                  </svg>
                </a>
                <div class="nav-dropdown-menu" aria-label="Clinical Management Submenu">
                  <a href="${base}doctors.html" class="nav-dropdown-link ${isDoc ? 'active' : ''}" id="dropDoctors">
                    <span class="nav-dropdown-icon">👨‍⚕️</span>
                    <span class="nav-dropdown-text">Doctors</span>
                  </a>
                  <a href="${patientsLink}" class="nav-dropdown-link ${isPt ? 'active' : ''}" id="dropPatients">
                    <span class="nav-dropdown-icon">👥</span>
                    <span class="nav-dropdown-text">Patients</span>
                  </a>
                  <a href="${base}therapists.html" class="nav-dropdown-link ${isTp ? 'active' : ''}" id="dropTherapists">
                    <span class="nav-dropdown-icon">👨‍⚕️</span>
                    <span class="nav-dropdown-text">Therapists</span>
                  </a>
                  <a href="${base}patient-appointments.html" class="nav-dropdown-link ${isApt ? 'active' : ''}" id="dropAppointments">
                    <span class="nav-dropdown-icon">📅</span>
                    <span class="nav-dropdown-text">Appointments</span>
                  </a>
                  <a href="${base}therapy-sessions.html" class="nav-dropdown-link ${isTs ? 'active' : ''}" id="dropTherapySessions">
                    <span class="nav-dropdown-icon">💪</span>
                    <span class="nav-dropdown-text">Therapy Sessions</span>
                  </a>
                  <a href="${base}exercises.html" class="nav-dropdown-link ${isEx ? 'active' : ''}" id="dropExercises">
                    <span class="nav-dropdown-icon">🏃</span>
                    <span class="nav-dropdown-text">Exercises</span>
                  </a>
                </div>
              </li>

              ${!isLoginPage ? `
                <li><a href="${base}patient-login.html" class="shared-nav-link mt-nav-link ${isPatientLogin ? 'active' : ''}" id="navPatientLogin">Patient Login</a></li>
                <li><a href="${base}doctor-login.html" class="shared-nav-link mt-nav-link ${isDoctorLogin ? 'active' : ''}" id="navDoctorLogin">Doctor Login</a></li>
                <li><a href="${base}admin-login.html" class="shared-nav-link mt-nav-link ${isAdminLogin ? 'active' : ''}" id="navAdminLogin">Admin Login</a></li>
              ` : ''}
            `}
          ` : ''}

          ${!auth.isLoggedIn && isPatientHome ? `
            <!-- GUEST / INITIAL DOM ON PATIENT HOME: Show ONLY Patient Home -->
            <li><a href="${base}patient-home.html" class="shared-nav-link mt-nav-link active" id="navPatientHome" title="Patient Home">Patient Home</a></li>
          ` : ''}

          ${!auth.isLoggedIn && isDoctorHome ? `
            <!-- GUEST / INITIAL DOM ON DOCTOR HOME: Show ONLY Doctor Home and Clinical Management -->
            <li><a href="${base}doctor-home.html" class="shared-nav-link mt-nav-link active" id="navDoctorHome" title="Doctor Home">Doctor Home</a></li>
            <li class="nav-item-dropdown ${isClinical ? 'active' : ''}">
              <a href="javascript:void(0)" class="nav-dropdown-toggle shared-nav-link mt-nav-link ${isClinical ? 'active' : ''}" aria-haspopup="true" aria-expanded="false" id="navClinicalDropdown">
                <span>Clinical Management</span>
                <svg class="dropdown-arrow-icon" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2.5 4.5L6 8L9.5 4.5"></path>
                </svg>
              </a>
              <div class="nav-dropdown-menu" aria-label="Clinical Management Submenu">
                <a href="${base}patients.html" class="nav-dropdown-link" id="dropPatients">
                  <span class="nav-dropdown-icon">👥</span>
                  <span class="nav-dropdown-text">Patients</span>
                </a>
                <a href="${base}doctor-appointments.html" class="nav-dropdown-link" id="dropAppointments">
                  <span class="nav-dropdown-icon">📅</span>
                  <span class="nav-dropdown-text">Appointments</span>
                </a>
                <a href="${base}therapy-sessions.html" class="nav-dropdown-link" id="dropTherapySessions">
                  <span class="nav-dropdown-icon">💪</span>
                  <span class="nav-dropdown-text">Therapy Sessions</span>
                </a>
                <a href="${base}exercises.html" class="nav-dropdown-link" id="dropExercises">
                  <span class="nav-dropdown-icon">🏃</span>
                  <span class="nav-dropdown-text">Exercises</span>
                </a>
              </div>
            </li>
          ` : ''}

          ${auth.isLoggedIn && auth.role === 'doctor' ? `
            <!-- DOCTOR NAVIGATION: Show Doctor Home and Clinical Management -->
            <li><a href="${base}doctor-home.html" class="shared-nav-link mt-nav-link ${isDoctorHome ? 'active' : ''}" id="navDoctorHome" title="Doctor Home">Doctor Home</a></li>

            <!-- Clinical Management Dropdown -->
            <li class="nav-item-dropdown ${isClinical ? 'active' : ''}">
              <a href="javascript:void(0)" class="nav-dropdown-toggle shared-nav-link mt-nav-link ${isClinical ? 'active' : ''}" aria-haspopup="true" aria-expanded="false" id="navClinicalDropdown">
                <span>Clinical Management</span>
                <svg class="dropdown-arrow-icon" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2.5 4.5L6 8L9.5 4.5"></path>
                </svg>
              </a>
              <div class="nav-dropdown-menu" aria-label="Clinical Management Submenu">
                <a href="${base}patients.html" class="nav-dropdown-link ${isPt ? 'active' : ''}" id="dropPatients">
                  <span class="nav-dropdown-icon">👥</span>
                  <span class="nav-dropdown-text">Patients</span>
                </a>
                <a href="${base}doctor-appointments.html" class="nav-dropdown-link ${isApt ? 'active' : ''}" id="dropAppointments">
                  <span class="nav-dropdown-icon">📅</span>
                  <span class="nav-dropdown-text">Appointments</span>
                </a>
                <a href="${base}therapy-sessions.html" class="nav-dropdown-link ${isTs ? 'active' : ''}" id="dropTherapySessions">
                  <span class="nav-dropdown-icon">💪</span>
                  <span class="nav-dropdown-text">Therapy Sessions</span>
                </a>
                <a href="${base}exercises.html" class="nav-dropdown-link ${isEx ? 'active' : ''}" id="dropExercises">
                  <span class="nav-dropdown-icon">🏃</span>
                  <span class="nav-dropdown-text">Exercises</span>
                </a>
              </div>
            </li>
          ` : ''}

          ${auth.isLoggedIn && auth.role === 'therapist' ? `
            <!-- THERAPIST NAVIGATION: Show Therapist Dashboard and Clinical Management -->
            <li><a href="${base}therapist-dashboard.html" class="shared-nav-link mt-nav-link ${isTherapistDash ? 'active' : ''}" id="navTherapistHome" title="Therapist Dashboard">Therapist Dashboard</a></li>

            <!-- Clinical Management Dropdown -->
            <li class="nav-item-dropdown ${isClinical ? 'active' : ''}">
              <a href="javascript:void(0)" class="nav-dropdown-toggle shared-nav-link mt-nav-link ${isClinical ? 'active' : ''}" aria-haspopup="true" aria-expanded="false" id="navClinicalDropdown">
                <span>Clinical Management</span>
                <svg class="dropdown-arrow-icon" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2.5 4.5L6 8L9.5 4.5"></path>
                </svg>
              </a>
              <div class="nav-dropdown-menu" aria-label="Clinical Management Submenu">
                <a href="${base}therapy-sessions.html" class="nav-dropdown-link ${isTs ? 'active' : ''}" id="dropTherapySessions">
                  <span class="nav-dropdown-icon">💪</span>
                  <span class="nav-dropdown-text">Therapy Sessions</span>
                </a>
                <a href="${base}patients.html" class="nav-dropdown-link ${isPt ? 'active' : ''}" id="dropPatients">
                  <span class="nav-dropdown-icon">👥</span>
                  <span class="nav-dropdown-text">Patients</span>
                </a>
                <a href="${base}doctor-appointments.html" class="nav-dropdown-link ${isApt ? 'active' : ''}" id="dropAppointments">
                  <span class="nav-dropdown-icon">📅</span>
                  <span class="nav-dropdown-text">Appointments</span>
                </a>
                <a href="${base}exercises.html" class="nav-dropdown-link ${isEx ? 'active' : ''}" id="dropExercises">
                  <span class="nav-dropdown-icon">🏃</span>
                  <span class="nav-dropdown-text">Exercises</span>
                </a>
              </div>
            </li>
          ` : ''}

          ${auth.isLoggedIn && auth.role === 'admin' ? `
            <!-- ADMIN NAVIGATION: Show ONLY Admin Dashboard -->
            <li><a href="${base}admin-dashboard.html" class="shared-nav-link mt-nav-link ${isAdminDash ? 'active' : ''}" id="navAdminDash" title="Admin Dashboard">Admin Dashboard</a></li>
          ` : ''}

          ${auth.isLoggedIn && auth.role === 'patient' ? `
            <!-- PATIENT NAVIGATION: Show ONLY Patient Home -->
            <li><a href="${base}patient-home.html" class="shared-nav-link mt-nav-link ${isPatientHome ? 'active' : ''}" id="navPatientHome" title="Patient Home">Patient Home</a></li>
          ` : ''}
        </ul>
      </nav>

      <!-- Right-Side Controls (Role-Aware) -->
      <div class="shared-nav-right mt-nav-right">

        ${auth.isLoggedIn ? `
          <!-- 1. Notification Icon with Badge Count & Dropdown -->
          <div class="shared-notif-wrap" id="headerNotifWrap" style="position: relative; display: inline-flex;">
            <button type="button" class="shared-notif-btn doc-notif-btn" id="btnHeaderNotifications" aria-label="Clinical Notifications" title="Clinical Notifications">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
              </svg>
              <span class="shared-notif-badge doc-notif-badge" id="headerNotifBadge" aria-hidden="true">0</span>
            </button>

            <!-- Notification Dropdown -->
            <div class="shared-notif-dropdown doc-notif-dropdown" id="headerNotifDropdown" role="menu">
              ${auth.role === 'admin' ? `
                <div class="shared-notif-header">
                  <strong>Admin Notifications</strong>
                  <span class="badge bg-primary" style="font-size: 11px;">Live</span>
                </div>
                <div style="text-align:center;padding:18px 10px;color:#64748b;font-size:12px;">Loading live admin notifications...</div>
              ` : `
                <div class="shared-notif-header">
                  <strong>Clinical Notifications</strong>
                  <span class="badge bg-primary" style="font-size: 11px;">Active</span>
                </div>
                <div class="shared-notif-item">
                  <span style="font-size: 16px;">⚡</span>
                  <div>
                    <div style="font-weight: 700; font-size: 12.5px; color: #0f172a;">Resend Email Active</div>
                    <div style="font-size: 11px; color: #64748b;">Clinical OTP & message delivery ready.</div>
                  </div>
                </div>
                <div class="shared-notif-item">
                  <span style="font-size: 16px;">🗓️</span>
                  <div>
                    <div style="font-weight: 700; font-size: 12.5px; color: #0f172a;">Clinical Schedule Synced</div>
                    <div style="font-size: 11px; color: #64748b;">Appointments and sessions online.</div>
                  </div>
                </div>
                <div class="shared-notif-item">
                  <span style="font-size: 16px;">✅</span>
                  <div>
                    <div style="font-weight: 700; font-size: 12.5px; color: #0f172a;">TiDB Database Online</div>
                    <div style="font-size: 11px; color: #64748b;">Multi Therapy cloud connected.</div>
                  </div>
                </div>
              `}
            </div>
          </div>

          <!-- 2. User Profile Dropdown Pill -->
          <div id="userProfileWrap" class="shared-profile-wrap ${auth.hasPhoto ? 'has-photo' : ''}" style="position: relative; display: inline-flex;">
            <button type="button" class="shared-user-pill mt-user" id="userProfileBtn" aria-expanded="false" aria-haspopup="true" aria-controls="userProfileDropdown" title="User Profile Menu">
              <img id="navAvatarImg" class="shared-avatar-img mt-user-photo ${auth.hasPhoto ? '' : 'd-none'}" src="${auth.photoSrc || ''}" alt="" ${auth.hasPhoto ? '' : 'hidden style="display: none !important;"'}>
              <div id="navAvatar" class="shared-avatar-fallback mt-user-default" ${auth.hasPhoto ? 'style="display: none !important;"' : ''}>${auth.initial}</div>
              <div class="shared-user-text mt-user-text">
                <div class="shared-user-name mt-user-name" id="navUsername">${auth.displayName}</div>
                <div class="shared-user-role mt-user-role" id="navRole">${auth.displayRole}</div>
              </div>
              <svg class="shared-profile-caret mt-arrow" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2.5 4.5L6 8L9.5 4.5"></path>
              </svg>
            </button>

            <!-- User Profile Dropdown Menu -->
            <div class="shared-profile-dropdown" id="userProfileDropdown" role="menu" aria-label="User Account Menu">
              <div class="profile-dropdown-header">
                <div class="profile-dropdown-user-info">
                  <div class="profile-dropdown-avatar">${auth.initial}</div>
                  <div class="profile-dropdown-user-details">
                    <div class="profile-dropdown-name">${auth.displayName}</div>
                    <div class="profile-dropdown-role-badge">${auth.displayRole}</div>
                  </div>
                </div>
              </div>
              <div class="profile-dropdown-divider"></div>
              <div class="profile-dropdown-items">
                <!-- 1. My Profile -->
                <a href="${profileHref}" class="profile-dropdown-item" id="dropItemProfile" role="menuitem">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                  </svg>
                  <span>My Profile</span>
                </a>

                <!-- 2. Account Settings -->
                <a href="${settingsHref}" class="profile-dropdown-item" id="dropItemSettings" role="menuitem">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="3"></circle>
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                  </svg>
                  <span>Account Settings</span>
                </a>

                <!-- 3. My Dashboard -->
                <a href="${dashboardHref}" class="profile-dropdown-item" id="dropItemDashboard" role="menuitem">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="7" height="9"></rect>
                    <rect x="14" y="3" width="7" height="5"></rect>
                    <rect x="14" y="12" width="7" height="9"></rect>
                    <rect x="3" y="16" width="7" height="5"></rect>
                  </svg>
                  <span>My Dashboard</span>
                  <span class="profile-dropdown-badge">${auth.dashboardHint}</span>
                </a>
              </div>
              <div class="profile-dropdown-divider"></div>
              <div class="profile-dropdown-footer">
                <!-- 4. Logout from Dropdown -->
                <button type="button" class="profile-dropdown-item profile-dropdown-logout" id="dropdownLogoutBtn" role="menuitem">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
                    <polyline points="16 17 21 12 16 7"></polyline>
                    <line x1="21" y1="12" x2="9" y2="12"></line>
                  </svg>
                  <span>Logout</span>
                </button>
              </div>
            </div>
          </div>

          <!-- 3. Prominent Logout Button -->
          <button type="button" id="logoutBtn" class="shared-logout-btn mt-logout-btn" title="Sign Out of Multi Therapy">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
              <polyline points="16 17 21 12 16 7"></polyline>
              <line x1="21" y1="12" x2="9" y2="12"></line>
            </svg>
            <span>Logout</span>
          </button>
        ` : ''}

        ${!auth.isLoggedIn ? `
          <!-- Public Actions -->
          <div id="publicNavActions" class="shared-public-actions">
            <!-- Contact Button (Always visible) -->
            <a href="${base}index.html#contact" class="shared-btn-contact doc-btn-contact" id="btnHeaderContact" title="Contact Multi Therapy Support">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>
              </svg>
              <span>Contact</span>
            </a>

            ${!isDashboard && !isLoginPage && !isSignup && !isHome ? `
              <!-- Sign Up Button (Guest Only on Other Pages) -->
              <a href="${base}signup.html" class="shared-btn-signup doc-btn-signup" id="btnHeaderSignup" title="Sign Up">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                  <circle cx="12" cy="7" r="4"/>
                </svg>
                <span>Sign Up</span>
              </a>
            ` : ''}
          </div>
        ` : ''}

        <!-- Mobile Hamburger Toggle -->
        <button type="button" class="shared-nav-toggle doc-nav-toggle" id="navToggle" aria-label="Toggle Navigation Menu">
          ☰
        </button>

      </div>
    </div>
    `;
  }

  /**
   * Automatically ensure healthcare-theme.css is linked in document head
   */
  function injectHealthcareTheme() {
    if (typeof document === 'undefined') return;
    if (!document.querySelector('link[href*="healthcare-theme.css"]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = getBasePath() + 'css/healthcare-theme.css';
      (document.head || document.documentElement).appendChild(link);
    }
  }

  /**
   * Automatically ensure sidebar.js is loaded (only on authenticated/authorized dashboard views)
   */
  function injectSidebarScript() {
    if (typeof document === 'undefined') return;
    const rawFile = window.location.pathname.split('/').pop().split('?')[0].split('#')[0] || 'index.html';
    const clean = rawFile.replace(/\.html$/, '');
    if (['admin-login', 'login', 'patient-login', 'doctor-login', 'signup', 'doctor-signup', 'forgot', 'doctor-forgot', 'patient-forgot', 'index', ''].includes(clean)) {
      return;
    }
    if (!document.querySelector('script[src*="sidebar.js"]') && typeof window.renderMultiTherapySidebar !== 'function') {
      const script = document.createElement('script');
      script.src = getBasePath() + 'js/sidebar.js?v=20261203e';
      script.defer = true;
      (document.body || document.documentElement).appendChild(script);
    }
  }

  function injectAdminNotificationsScript(auth) {
    if (typeof document === 'undefined' || !auth || !auth.isLoggedIn || auth.role !== 'admin') return;
    if (window.AdminNotifications) {
      window.AdminNotifications.init();
      return;
    }
    if (!document.querySelector('script[src*="admin-notifications.js"]')) {
      const script = document.createElement('script');
      script.src = getBasePath() + 'js/admin-notifications.js?v=20261203e';
      script.defer = true;
      (document.body || document.documentElement).appendChild(script);
    }
  }

  /**
   * Injects resilient CSS rules to enforce visibility for each authentication state & role.
   */
  function injectAuthStyles() {
    if (typeof document === 'undefined') return;
    if (document.getElementById('mtAuthVisibilityStyles')) return;
    const style = document.createElement('style');
    style.id = 'mtAuthVisibilityStyles';
    style.textContent = `
      /* When authenticated: hide all signup and login buttons across all pages */
      body.is-logged-in .shared-btn-signup,
      body.is-logged-in #btnHeaderSignup,
      body.is-logged-in .doc-btn-signup,
      body.is-logged-in .btn-header-signup,
      body.is-logged-in #navPatientLogin,
      body.is-logged-in #navDoctorLogin,
      body.is-logged-in #navAdminLogin,
      body.is-logged-in #btnPatientLogin,
      body.is-logged-in #btnDoctorLogin,
      body.is-logged-in #btnHeaderLogin,
      body.is-logged-in .shared-btn-login,
      body.is-logged-in .mt-login-btn,
      body.is-logged-in .mt-signup-btn,
      body.is-logged-in #homeLoginButtonsGroup,
      body.is-logged-in .home-login-btn,
      body.is-logged-in .mt-auth-guest-only,
      html.is-logged-in .shared-btn-signup,
      html.is-logged-in #btnHeaderSignup,
      html.is-logged-in .doc-btn-signup,
      html.is-logged-in .btn-header-signup,
      html.is-logged-in #navPatientLogin,
      html.is-logged-in #navDoctorLogin,
      html.is-logged-in #navAdminLogin,
      html.is-logged-in #btnPatientLogin,
      html.is-logged-in #btnDoctorLogin,
      html.is-logged-in #btnHeaderLogin,
      html.is-logged-in .shared-btn-login,
      html.is-logged-in .mt-login-btn,
      html.is-logged-in .mt-signup-btn,
      html.is-logged-in #homeLoginButtonsGroup,
      html.is-logged-in .home-login-btn,
      html.is-logged-in .mt-auth-guest-only {
        display: none !important;
      }

      /* Role: DOCTOR (Hide Home, Patient Home, Admin Dashboard) */
      body.is-role-doctor #navHome,
      body.is-role-doctor #navPatientHome,
      body.is-role-doctor #navAdminDash,
      body.is-role-doctor #navTherapistHome,
      html.is-role-doctor #navHome,
      html.is-role-doctor #navPatientHome,
      html.is-role-doctor #navAdminDash,
      html.is-role-doctor #navTherapistHome {
        display: none !important;
      }

      /* Role: THERAPIST (Hide Home, Patient Home, Admin Dashboard, Doctor Home) */
      body.is-role-therapist #navHome,
      body.is-role-therapist #navPatientHome,
      body.is-role-therapist #navAdminDash,
      body.is-role-therapist #navDoctorHome,
      html.is-role-therapist #navHome,
      html.is-role-therapist #navPatientHome,
      html.is-role-therapist #navAdminDash,
      html.is-role-therapist #navDoctorHome {
        display: none !important;
      }

      /* Role: ADMIN (Hide Home, Doctor Home, Patient Home, Therapist Home, Clinical Management) */
      body.is-role-admin #navHome,
      body.is-role-admin #navDoctorHome,
      body.is-role-admin #navTherapistHome,
      body.is-role-admin #navPatientHome,
      body.is-role-admin #navClinicalDropdown,
      body.is-role-admin .nav-item-dropdown,
      html.is-role-admin #navHome,
      html.is-role-admin #navDoctorHome,
      html.is-role-admin #navTherapistHome,
      html.is-role-admin #navPatientHome,
      html.is-role-admin #navClinicalDropdown,
      html.is-role-admin .nav-item-dropdown {
        display: none !important;
      }

      /* Role: PATIENT (Hide Home, Doctor Home, Therapist Home, Admin Dashboard, Clinical Management) */
      body.is-role-patient #navHome,
      body.is-role-patient #navDoctorHome,
      body.is-role-patient #navTherapistHome,
      body.is-role-patient #navAdminDash,
      body.is-role-patient #navClinicalDropdown,
      body.is-role-patient .nav-item-dropdown,
      html.is-role-patient #navHome,
      html.is-role-patient #navDoctorHome,
      html.is-role-patient #navTherapistHome,
      html.is-role-patient #navAdminDash,
      html.is-role-patient #navClinicalDropdown,
      html.is-role-patient .nav-item-dropdown {
        display: none !important;
      }

      /* When user is logged out: hide profile pill, dropdown, notifications, and logout */
      body.is-logged-out #userProfileWrap,
      body.is-logged-out .shared-profile-wrap,
      body.is-logged-out #logoutBtn,
      body.is-logged-out .shared-logout-btn,
      body.is-logged-out .mt-logout-btn,
      body.is-logged-out #headerNotifWrap,
      body.is-logged-out .shared-notif-wrap,
      body.is-logged-out #btnHeaderNotifications,
      body.is-logged-out .mt-auth-logged-in-only,
      html.is-logged-out #userProfileWrap,
      html.is-logged-out .shared-profile-wrap,
      html.is-logged-out #logoutBtn,
      html.is-logged-out .shared-logout-btn,
      html.is-logged-out .mt-logout-btn,
      html.is-logged-out #headerNotifWrap,
      html.is-logged-out .shared-notif-wrap,
      html.is-logged-out #btnHeaderNotifications,
      html.is-logged-out .mt-auth-logged-in-only {
        display: none !important;
      }

      /* When user is logged in: ensure profile pill, notifications, and logout button are visible */
      body.is-logged-in #userProfileWrap,
      body.is-logged-in #logoutBtn,
      body.is-logged-in .shared-logout-btn,
      body.is-logged-in .mt-logout-btn,
      body.is-logged-in #headerNotifWrap,
      body.is-logged-in #btnHeaderNotifications,
      html.is-logged-in #userProfileWrap,
      html.is-logged-in #logoutBtn,
      html.is-logged-in .shared-logout-btn,
      html.is-logged-in .mt-logout-btn,
      html.is-logged-in #headerNotifWrap,
      html.is-logged-in #btnHeaderNotifications {
        display: inline-flex !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  /**
   * Performs a comprehensive DOM pass to suppress or adapt login/signup buttons and links.
   */
  function suppressLoginSignupAcrossDOM(auth) {
    if (typeof document === 'undefined' || !document.body) return;

    const root = document.documentElement;
    const body = document.body;

    if (auth.isLoggedIn) {
      body.classList.add('is-logged-in');
      body.classList.remove('is-logged-out');
      body.classList.remove('is-role-doctor', 'is-role-therapist', 'is-role-patient', 'is-role-admin');
      body.classList.add('is-role-' + auth.role);

      if (root) {
        root.classList.add('is-logged-in');
        root.classList.remove('is-logged-out');
        root.classList.remove('is-role-doctor', 'is-role-therapist', 'is-role-patient', 'is-role-admin');
        root.classList.add('is-role-' + auth.role);
      }
    } else {
      body.classList.add('is-logged-out');
      body.classList.remove('is-logged-in');
      body.classList.remove('is-role-doctor', 'is-role-therapist', 'is-role-patient', 'is-role-admin');

      if (root) {
        root.classList.add('is-logged-out');
        root.classList.remove('is-logged-in');
        root.classList.remove('is-role-doctor', 'is-role-therapist', 'is-role-patient', 'is-role-admin');
      }
    }

    const rawFilename = window.location.pathname.split('/').pop().split('?')[0].split('#')[0] || 'index.html';
    const cleanFilename = rawFilename.replace(/\.html$/, '');
    const isAuthFormPage = ['patient-login', 'login', 'doctor-login', 'admin-login', 'signup', 'doctor-signup'].includes(cleanFilename);
    const isDashboardPage = ['patient-home', 'doctor-home', 'therapist-dashboard', 'admin-dashboard'].includes(cleanFilename);

    // On all dashboard pages: unconditionally remove all Login and Sign Up buttons and preview banners
    if (isDashboardPage) {
      if (document.body) document.body.classList.add('page-' + cleanFilename);
      if (document.documentElement) document.documentElement.classList.add('page-' + cleanFilename);
      document.querySelectorAll('#navPatientLogin, #navDoctorLogin, #navAdminLogin, #btnHeaderLogin, #btnPatientLogin, #btnDoctorLogin, #btnHeaderSignup, .shared-btn-signup, .doc-btn-signup, .btn-header-signup, .mt-signup-btn, .shared-btn-login, .mt-login-btn, #homeLoginButtonsGroup, .home-login-btn, a[href*="login"], a[href*="signup"]').forEach(el => {
        if (el.closest('#userProfileWrap') || el.id === 'logoutBtn' || el.classList.contains('shared-logout-btn') || el.classList.contains('profile-dropdown-item')) return;
        const parentLi = el.closest('li');
        if (parentLi) {
          parentLi.style.setProperty('display', 'none', 'important');
          if (typeof parentLi.remove === 'function') parentLi.remove();
        } else {
          el.style.setProperty('display', 'none', 'important');
          if (typeof el.remove === 'function') el.remove();
        }
      });
      const b1 = document.getElementById('guestDocPreviewBanner');
      if (b1) { b1.style.setProperty('display', 'none', 'important'); if (typeof b1.remove === 'function') b1.remove(); }
      const b2 = document.getElementById('guestPreviewBanner');
      if (b2) { b2.style.setProperty('display', 'none', 'important'); if (typeof b2.remove === 'function') b2.remove(); }
    }

    // On Admin Login page (admin-login.html):
    // HIDE: Patient Home, Doctor Home, Clinical Management dropdown, Admin Login, Sign Up
    // SHOW: Home, Patient Login (login.html), Doctor Login (doctor-login.html), Contact, Services, About
    if (cleanFilename === 'admin-login') {
      document.querySelectorAll('#navPatientHome, #navDoctorHome, #navClinicalDropdown, .nav-item-dropdown, #navAdminLogin, #btnHomeAdminLogin, #homeLoginButtonsGroup, #btnHeaderSignup, #navSignup, .shared-btn-signup, .doc-btn-signup, .btn-header-signup').forEach(el => {
        const parentLi = el.closest('li');
        if (parentLi) {
          parentLi.style.setProperty('display', 'none', 'important');
          if (typeof parentLi.remove === 'function') parentLi.remove();
        } else {
          el.style.setProperty('display', 'none', 'important');
          if (typeof el.remove === 'function') el.remove();
        }
      });

      document.querySelectorAll('#navHome, #navServices, #navAbout, #navPatientLogin, #navDoctorLogin, #btnHeaderContact, .shared-btn-contact, #publicNavActions, #navContact').forEach(el => {
        el.style.removeProperty('display');
        const parentLi = el.closest('li');
        if (parentLi) parentLi.style.removeProperty('display');
      });
    }

    if (auth.isLoggedIn) {
      // 1. Hide all Sign Up elements
      document.querySelectorAll('#btnHeaderSignup, .shared-btn-signup, .doc-btn-signup, .btn-header-signup, .mt-signup-btn').forEach(el => {
        el.style.setProperty('display', 'none', 'important');
        const parentLi = el.closest('li');
        if (parentLi) parentLi.style.setProperty('display', 'none', 'important');
      });

      // 2. Hide all Login elements
      document.querySelectorAll('#navPatientLogin, #navDoctorLogin, #navAdminLogin, #btnHeaderLogin, #btnPatientLogin, #btnDoctorLogin, .shared-btn-login, .mt-login-btn, #homeLoginButtonsGroup, .home-login-btn, #btnHomeAdminLogin, #btnHomePatientLogin, #btnHomeDoctorLogin').forEach(el => {
        el.style.setProperty('display', 'none', 'important');
        const parentLi = el.closest('li');
        if (parentLi) parentLi.style.setProperty('display', 'none', 'important');
      });

      // 3. Remove/hide links to auth pages across non-auth forms
      if (!isAuthFormPage) {
        document.querySelectorAll('a').forEach(el => {
          if (el.closest('#userProfileWrap') || el.id === 'logoutBtn' || el.classList.contains('shared-logout-btn') || el.classList.contains('profile-dropdown-item')) return;
          const href = (el.getAttribute('href') || '').toLowerCase();
          const text = (el.textContent || '').trim().toLowerCase();

          if (href.includes('logout') || text.includes('logout')) return;

          const isAuthHref = href.includes('login') || href.includes('signup');
          const isAuthText = text === 'patient login' || text === 'doctor login' || text === 'admin login' || text === 'sign up' || text === 'patient sign up' || text === 'doctor sign up' || text === 'login';

          if (isAuthHref || isAuthText) {
            const parentCard = el.closest('.cp-access-card');
            if (parentCard) {
              // Adapt homepage portal cards
              if (auth.role === 'patient' && (el.id === 'btnPatientLogin' || parentCard.id === 'cardPatientLogin')) {
                el.style.removeProperty('display');
                el.setAttribute('href', './patient-home.html');
                el.innerHTML = '<span>Go to Patient Dashboard &rarr;</span>';
                return;
              } else if (auth.role === 'doctor' && (el.id === 'btnDoctorLogin' || parentCard.id === 'cardDoctorLogin')) {
                el.style.removeProperty('display');
                el.setAttribute('href', './doctor-home.html');
                el.innerHTML = '<span>Go to Doctor Dashboard &rarr;</span>';
                return;
              } else if (auth.role === 'admin') {
                el.style.removeProperty('display');
                el.setAttribute('href', './admin-dashboard.html');
                el.innerHTML = '<span>Go to Admin Dashboard &rarr;</span>';
                return;
              }
            }
            el.style.setProperty('display', 'none', 'important');
            const parentLi = el.closest('li');
            if (parentLi) parentLi.style.setProperty('display', 'none', 'important');
          }
        });
      }

      // 4. Role-specific Navigation Purification:
      if (auth.role === 'admin') {
        // Admin: Show ONLY Admin Dashboard. Hide Home, Doctor Home, Patient Home, Therapist Home, Clinical Management
        document.querySelectorAll('#navHome, #navDoctorHome, #navTherapistHome, #navPatientHome, #navClinicalDropdown, .nav-item-dropdown').forEach(el => {
          el.style.setProperty('display', 'none', 'important');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.setProperty('display', 'none', 'important');
        });
        const adminDash = document.getElementById('navAdminDash');
        if (adminDash) {
          adminDash.style.removeProperty('display');
          const p = adminDash.closest('li');
          if (p) p.style.removeProperty('display');
        }
      } else if (auth.role === 'doctor') {
        // Doctor: Show ONLY Doctor Dashboard and Clinical Management. Hide Home, Patient Home, Therapist Home, Admin Dashboard
        document.querySelectorAll('#navHome, #navPatientHome, #navTherapistHome, #navAdminDash').forEach(el => {
          el.style.setProperty('display', 'none', 'important');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.setProperty('display', 'none', 'important');
        });
        const docHome = document.getElementById('navDoctorHome');
        if (docHome) {
          docHome.style.removeProperty('display');
          const p = docHome.closest('li');
          if (p) p.style.removeProperty('display');
        }
        const clinDrop = document.getElementById('navClinicalDropdown') || document.querySelector('.nav-item-dropdown');
        if (clinDrop) {
          clinDrop.style.removeProperty('display');
          const p = clinDrop.closest('li');
          if (p) p.style.removeProperty('display');
        }
      } else if (auth.role === 'therapist') {
        // Therapist: Show ONLY Therapist Dashboard and Clinical Management. Hide Home, Patient Home, Doctor Home, Admin Dashboard
        document.querySelectorAll('#navHome, #navPatientHome, #navDoctorHome, #navAdminDash').forEach(el => {
          el.style.setProperty('display', 'none', 'important');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.setProperty('display', 'none', 'important');
        });
        const thHome = document.getElementById('navTherapistHome');
        if (thHome) {
          thHome.style.removeProperty('display');
          const p = thHome.closest('li');
          if (p) p.style.removeProperty('display');
        }
        const clinDrop = document.getElementById('navClinicalDropdown') || document.querySelector('.nav-item-dropdown');
        if (clinDrop) {
          clinDrop.style.removeProperty('display');
          const p = clinDrop.closest('li');
          if (p) p.style.removeProperty('display');
        }
      } else if (auth.role === 'patient') {
        // Patient: Show ONLY Patient Dashboard. Hide Home, Doctor Home, Therapist Home, Admin Dashboard, Clinical Management
        document.querySelectorAll('#navHome, #navDoctorHome, #navTherapistHome, #navAdminDash, #navClinicalDropdown, .nav-item-dropdown').forEach(el => {
          el.style.setProperty('display', 'none', 'important');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.setProperty('display', 'none', 'important');
        });
        const ptHome = document.getElementById('navPatientHome');
        if (ptHome) {
          ptHome.style.removeProperty('display');
          const p = ptHome.closest('li');
          if (p) p.style.removeProperty('display');
        }
      }

      // Ensure profile pill, notifications, and logout are displayed
      document.querySelectorAll('#userProfileWrap, .shared-profile-wrap, #logoutBtn, .shared-logout-btn, #headerNotifWrap, #btnHeaderNotifications').forEach(el => {
        el.style.removeProperty('display');
        el.style.setProperty('display', 'inline-flex', 'important');
      });

      // Synchronize landing page cards if on index.html
      adaptLandingPage(auth);

    } else {
      // Guest mode: ensure login & signup buttons are visible
      document.querySelectorAll('#userProfileWrap, .shared-profile-wrap, #logoutBtn, .shared-logout-btn, #headerNotifWrap, #btnHeaderNotifications').forEach(el => {
        el.style.setProperty('display', 'none', 'important');
      });

      if (cleanFilename === 'admin-login') {
        // Enforce admin-login header visibility on guest mode
        document.querySelectorAll('#navPatientHome, #navDoctorHome, #navClinicalDropdown, .nav-item-dropdown, #navAdminLogin, #btnHomeAdminLogin, #homeLoginButtonsGroup, #btnHeaderSignup, #navSignup, .shared-btn-signup, .doc-btn-signup, .btn-header-signup').forEach(el => {
          el.style.setProperty('display', 'none', 'important');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.setProperty('display', 'none', 'important');
        });

        document.querySelectorAll('#navHome, #navServices, #navAbout, #navPatientLogin, #navDoctorLogin, #btnHeaderContact, .shared-btn-contact, #publicNavActions, #navContact').forEach(el => {
          el.style.removeProperty('display');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.removeProperty('display');
        });
      } else if (cleanFilename === 'signup' || cleanFilename === 'doctor-signup' || cleanFilename.toLowerCase() === 'patient-signup' || cleanFilename === 'Patient-SignUP') {
        // Enforce signup pages header visibility on guest mode
        // HIDE: Patient Home, Doctor Home, Clinical Management dropdown, Sign Up
        document.querySelectorAll('#navPatientHome, #navDoctorHome, #navClinicalDropdown, .nav-item-dropdown, #homeLoginButtonsGroup, #btnHomeAdminLogin, #btnHeaderSignup, #navSignup, #navSignupMobile, .shared-btn-signup, .doc-btn-signup, .btn-header-signup').forEach(el => {
          el.style.setProperty('display', 'none', 'important');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.setProperty('display', 'none', 'important');
        });

        // SHOW: Home, Patient Login, Doctor Login, Admin Login, Contact
        document.querySelectorAll('#navHome, #navPatientLogin, #navDoctorLogin, #navAdminLogin, #btnHeaderContact, .shared-btn-contact, #publicNavActions, #navContact').forEach(el => {
          el.style.removeProperty('display');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.removeProperty('display');
        });

        // Ensure Patient Login links to login.html
        const ptLogin = document.getElementById('navPatientLogin');
        if (ptLogin) ptLogin.setAttribute('href', './login.html');
      } else if (cleanFilename === 'index' || cleanFilename === '' || cleanFilename === 'home' || cleanFilename === 'login' || cleanFilename === 'patient-login' || cleanFilename === 'doctor-login') {
        // Enforce home, patient-login, and doctor-login header visibility on guest mode
        // HIDE: Patient Home, Doctor Home, Clinical Management dropdown, Sign Up, old home login buttons group
        document.querySelectorAll('#navPatientHome, #navDoctorHome, #navClinicalDropdown, .nav-item-dropdown, #homeLoginButtonsGroup, #btnHomeAdminLogin, #btnHomePatientLogin, #btnHomeDoctorLogin, #btnHeaderSignup, #navSignup, #navSignupMobile, .shared-btn-signup, .doc-btn-signup, .btn-header-signup').forEach(el => {
          el.style.setProperty('display', 'none', 'important');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.setProperty('display', 'none', 'important');
        });

        // SHOW: Home, Services, About, Patient Login, Doctor Login, Admin Login, Contact
        document.querySelectorAll('#navHome, #navServices, #navAbout, #navPatientLogin, #navDoctorLogin, #navAdminLogin, #btnHeaderContact, .shared-btn-contact, #publicNavActions, #navContact').forEach(el => {
          el.style.removeProperty('display');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.removeProperty('display');
        });

        // Ensure Patient Login links to login.html
        const ptLogin = document.getElementById('navPatientLogin');
        if (ptLogin) ptLogin.setAttribute('href', './login.html');
      } else {
        document.querySelectorAll('#navHome, #navPatientHome, #navDoctorHome, #navClinicalDropdown, .nav-item-dropdown').forEach(el => {
          el.style.removeProperty('display');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.removeProperty('display');
        });

        document.querySelectorAll('#navPatientLogin, #navDoctorLogin, #navAdminLogin, #btnHeaderSignup').forEach(el => {
          el.style.removeProperty('display');
          const parentLi = el.closest('li');
          if (parentLi) parentLi.style.removeProperty('display');
        });
      }

      // Synchronize landing page cards for guests
      adaptLandingPage(auth);
    }
  }

  /**
   * Adapts the landing page Quick Access cards and CTA buttons based on authentication state.
   */
  function adaptLandingPage(auth) {
    const filename = window.location.pathname.split('/').pop().split('?')[0].split('#')[0] || 'index.html';
    if (filename !== '' && filename !== 'index.html') return;

    // Unconditionally remove any separate Patient Home or Doctor Dashboard buttons from Homepage cards
    document.querySelectorAll('#btnPatientHome, #btnDoctorHome').forEach(el => {
      el.style.setProperty('display', 'none', 'important');
      if (typeof el.remove === 'function') el.remove();
    });

    const btnPatientLogin = document.getElementById('btnPatientLogin');
    const btnDoctorLogin = document.getElementById('btnDoctorLogin');

    if (auth.isLoggedIn) {
      if (auth.role === 'patient') {
        if (btnPatientLogin) {
          btnPatientLogin.style.removeProperty('display');
          btnPatientLogin.href = './patient-home.html';
          const span = btnPatientLogin.querySelector('span');
          if (span) span.textContent = 'Go to Patient Dashboard';
        }
        if (btnDoctorLogin) {
          btnDoctorLogin.style.removeProperty('display');
          btnDoctorLogin.href = './doctor-login.html';
          const span = btnDoctorLogin.querySelector('span');
          if (span) span.textContent = 'Doctor Login';
        }
      } else if (auth.role === 'doctor') {
        if (btnDoctorLogin) {
          btnDoctorLogin.style.removeProperty('display');
          btnDoctorLogin.href = './doctor-home.html';
          const span = btnDoctorLogin.querySelector('span');
          if (span) span.textContent = 'Go to Doctor Dashboard';
        }
        if (btnPatientLogin) {
          btnPatientLogin.style.removeProperty('display');
          btnPatientLogin.href = './patient-login.html';
          const span = btnPatientLogin.querySelector('span');
          if (span) span.textContent = 'Patient Login';
        }
      } else if (auth.role === 'therapist') {
        if (btnDoctorLogin) {
          btnDoctorLogin.style.removeProperty('display');
          btnDoctorLogin.href = './therapist-dashboard.html';
          const span = btnDoctorLogin.querySelector('span');
          if (span) span.textContent = 'Go to Therapist Dashboard';
        }
        if (btnPatientLogin) {
          btnPatientLogin.style.removeProperty('display');
          btnPatientLogin.href = './patient-login.html';
          const span = btnPatientLogin.querySelector('span');
          if (span) span.textContent = 'Patient Login';
        }
      } else if (auth.role === 'admin') {
        if (btnPatientLogin) {
          btnPatientLogin.style.removeProperty('display');
          btnPatientLogin.href = './patients.html';
          const span = btnPatientLogin.querySelector('span');
          if (span) span.textContent = 'Manage Patients';
        }
        if (btnDoctorLogin) {
          btnDoctorLogin.style.removeProperty('display');
          btnDoctorLogin.href = './doctors.html';
          const span = btnDoctorLogin.querySelector('span');
          if (span) span.textContent = 'Manage Doctors';
        }
      }
    } else {
      if (btnPatientLogin) {
        btnPatientLogin.style.removeProperty('display');
        btnPatientLogin.href = './patient-login.html';
        const span = btnPatientLogin.querySelector('span');
        if (span) span.textContent = 'Patient Login';
      }
      if (btnDoctorLogin) {
        btnDoctorLogin.style.removeProperty('display');
        btnDoctorLogin.href = './doctor-login.html';
        const span = btnDoctorLogin.querySelector('span');
        if (span) span.textContent = 'Doctor Login';
      }
    }
  }

  /**
   * Centralized global logout action.
   */
  function handleGlobalLogout(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();

    try {
      const storage = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
      const sStorage = (typeof window !== 'undefined' && window.sessionStorage) ? window.sessionStorage : (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
      if (storage) {
        storage.removeItem('currentUser');
        storage.removeItem('adminRole');
        storage.removeItem('adminToken');
        storage.removeItem('token');
        storage.removeItem('doctorProfile');
        storage.removeItem('patientProfile');
        storage.removeItem('userRole');
        storage.removeItem('user');
        // Clear all cached doctor photo keys: mt_doc_photo_*
        try {
          Object.keys(storage).forEach(k => {
            if (k.startsWith('mt_doc_photo_') || k.startsWith('doc_') || k.startsWith('patient_')) {
              storage.removeItem(k);
            }
          });
        } catch (e) {}
      }
      if (sStorage) {
        try {
          sStorage.clear();
        } catch (e) {
          sStorage.removeItem('currentUser');
          sStorage.removeItem('admin_logged_in');
          sStorage.removeItem('doctorLoginOtp');
          sStorage.removeItem('captcha');
          sStorage.removeItem('doctorCaptcha');
        }
      }
    } catch (err) {
      console.warn('Logout storage cleanup error:', err);
    }

    try {
      if (typeof apiRequest === 'function') {
        apiRequest('/api/logout', { method: 'POST' }).catch(() => {});
      } else if (typeof fetch === 'function') {
        fetch('/api/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
      }
    } catch (err) {}

    try {
      window.dispatchEvent(new CustomEvent('userLoggedOut'));
    } catch (err) {}

    const base = getBasePath();
    window.location.replace(`${base}index.html`);
  }

  /**
   * Attach event listeners to navigation buttons, logout, and notification dropdown.
   */
  function attachHeaderEvents(header) {
    if (!header) return;

    // Mobile Hamburger Navigation Toggle
    const navToggle = header.querySelector('#navToggle');
    const navMenu = header.querySelector('#navMenu');
    if (navToggle && navMenu) {
      navToggle.onclick = function (e) {
        e.stopPropagation();
        navMenu.classList.toggle('open');
      };

      document.addEventListener('click', function (e) {
        if (!navMenu.contains(e.target) && e.target !== navToggle) {
          navMenu.classList.remove('open');
        }
      });
    }

    // Notification Dropdown Toggle
    const notifBtn = header.querySelector('#btnHeaderNotifications');
    const notifDropdown = header.querySelector('#headerNotifDropdown');
    if (notifBtn && notifDropdown) {
      notifBtn.onclick = function (e) {
        e.stopPropagation();
        notifDropdown.classList.toggle('show');
      };

      document.addEventListener('click', function (e) {
        if (!notifDropdown.contains(e.target) && e.target !== notifBtn) {
          notifDropdown.classList.remove('show');
        }
      });
    }

    // User Profile Dropdown Toggle
    const userProfileBtn = header.querySelector('#userProfileBtn');
    const userProfileWrap = header.querySelector('#userProfileWrap');
    const userProfileDropdown = header.querySelector('#userProfileDropdown');
    if (userProfileBtn && userProfileDropdown) {
      userProfileBtn.onclick = function (e) {
        e.stopPropagation();
        const isOpen = userProfileDropdown.classList.toggle('show');
        userProfileBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        if (userProfileWrap) userProfileWrap.classList.toggle('open', isOpen);
      };

      const closeUserDropdown = () => {
        userProfileDropdown.classList.remove('show');
        userProfileBtn.setAttribute('aria-expanded', 'false');
        if (userProfileWrap) userProfileWrap.classList.remove('open');
        if (document.activeElement && userProfileWrap && userProfileWrap.contains(document.activeElement)) {
          document.activeElement.blur();
        }
      };

      const dropItemProfile = header.querySelector('#dropItemProfile');
      if (dropItemProfile) {
        dropItemProfile.addEventListener('click', function (e) {
          if (typeof window.openAdminProfileModal === 'function') {
            e.preventDefault();
            closeUserDropdown();
            window.openAdminProfileModal();
          } else {
            closeUserDropdown();
          }
        });
      }

      const dropItemSettings = header.querySelector('#dropItemSettings');
      if (dropItemSettings) {
        dropItemSettings.addEventListener('click', function () {
          closeUserDropdown();
        });
      }

      const dropItemDashboard = header.querySelector('#dropItemDashboard');
      if (dropItemDashboard) {
        dropItemDashboard.addEventListener('click', function (e) {
          closeUserDropdown();
          const currentFile = window.location.pathname.split('/').pop().replace(/\.html$/, '') || 'index';
          const targetHref = dropItemDashboard.getAttribute('href') || '';
          const targetFile = targetHref.split('/').pop().split('#')[0].split('?')[0].replace(/\.html$/, '');
          if (targetFile && targetFile === currentFile) {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        });
      }

      document.addEventListener('click', function (e) {
        if (userProfileWrap && !userProfileWrap.contains(e.target)) {
          closeUserDropdown();
        }
      });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && userProfileDropdown.classList.contains('show')) {
          closeUserDropdown();
          userProfileBtn.focus();
        }
      });
    }

    // Global Logout Button Handlers (prominent header button + dropdown logout item)
    const logoutBtns = document.querySelectorAll('#logoutBtn, .mt-logout-btn, .shared-logout-btn, #btnLogout, #dropdownLogoutBtn, .profile-dropdown-logout');
    logoutBtns.forEach(btn => {
      btn.onclick = handleGlobalLogout;
    });
  }

  /**
   * Primary initializer for Multi Therapy Dark Navy Header.
   */
  function initHeader() {
    const base = getBasePath();
    const activeKey = getActiveKey();
    const auth = getAuthUser();

    // 1. Inject auth styling & theme
    injectHealthcareTheme();
    injectAuthStyles();
    injectSidebarScript();
    injectAdminNotificationsScript(auth);

    if (activeKey === 'home' && typeof document !== 'undefined' && document.body) {
      document.body.classList.add('page-home');
    }

    // 2. Identify primary header or create if none exists
    let header = document.querySelector('header');
    if (!header) {
      header = document.createElement('header');
      if (document.body) {
        document.body.insertBefore(header, document.body.firstChild);
      }
    }

    if (header) {
      header.className = 'shared-header mt-navbar';
      header.setAttribute('role', 'banner');

      if (activeKey === 'admin-login' || activeKey === 'signup' || activeKey === 'home' || activeKey === 'patient-login' || activeKey === 'doctor-login') {
        header.style.setProperty('background', '#0B2B50', 'important');
        header.style.setProperty('border-bottom', '1px solid rgba(255, 255, 255, 0.12)', 'important');
        header.style.setProperty('box-shadow', '0 4px 20px rgba(0, 0, 0, 0.3)', 'important');
      }

      // Preserve existing live DB status if present on admin pages
      const existingDbBadge = document.getElementById('liveDbBadge');
      const hadDbBadge = !!existingDbBadge;

      // Update inner HTML
      header.innerHTML = getHeaderHTML(base, activeKey, auth);

      // Re-insert live DB badge if this was admin dashboard or admin session
      if (hadDbBadge || (auth.isLoggedIn && auth.role === 'admin' && activeKey === 'admin')) {
        const notifWrap = header.querySelector('.shared-notif-wrap') || header.querySelector('.shared-nav-right');
        if (notifWrap) {
          const dbWrap = document.createElement('div');
          dbWrap.id = 'liveDbBadge';
          dbWrap.className = 'badge-live-db';
          dbWrap.title = 'Real-time Database Connection Status';
          dbWrap.style.cssText = 'display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 9999px; background: rgba(5, 150, 105, 0.15); border: 1px solid rgba(5, 150, 105, 0.35); color: #34d399; font-size: 11.5px; font-weight: 700; margin-right: 6px;';
          dbWrap.innerHTML = '<span class="pulse-dot" style="width: 7px; height: 7px; border-radius: 50%; background: #10b981; display: inline-block;"></span><span id="liveDbStatusText">Live TiDB Cloud</span>';
          notifWrap.parentElement.insertBefore(dbWrap, notifWrap);
        }
      }

      // Attach event listeners
      attachHeaderEvents(header);
      if (auth.isLoggedIn && auth.role === 'admin' && window.AdminNotifications && typeof window.AdminNotifications.wireHeaderListeners === 'function') {
        window.AdminNotifications.wireHeaderListeners();
      }

      // Synchronize DOM elements (hide login/signup buttons if authenticated)
      suppressLoginSignupAcrossDOM(auth);

      // Trigger user profile updates if api.js is loaded
      try {
        if (typeof window.renderNavbarUser === 'function' && auth.user) {
          window.renderNavbarUser(auth.user);
        }
      } catch (e) {
        console.warn('Navbar user update:', e);
      }
    }
  }

  // Cross-tab, runtime session, and bfcache Back navigation protection listener
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', function (e) {
      if (e.key === 'currentUser' || e.key === 'adminRole' || e.key === 'adminToken') {
        initHeader();
      }
    });

    window.addEventListener('userLoggedIn', function () {
      initHeader();
    });

    window.addEventListener('userLoggedOut', function () {
      initHeader();
    });

    // Guard against bfcache Back button exposure of protected pages after logout
    window.addEventListener('pageshow', function (event) {
      const isBackNav = event.persisted || (window.performance && window.performance.navigation && window.performance.navigation.type === 2);
      const auth = getAuthUser();
      const rawFile = window.location.pathname.split('/').pop().split('?')[0].split('#')[0] || 'index.html';
      const cleanFilename = rawFile.replace(/\.html$/, '');
      const isProtected = ['patient-home', 'doctor-home', 'therapist-dashboard', 'admin-dashboard', 'admin-users', 'admin-notifications', 'doctor-profile', 'patient-profile', 'patients'].includes(cleanFilename);

      if (isProtected && !auth.isLoggedIn) {
        if (cleanFilename === 'patients') {
          window.location.replace(getBasePath() + 'login.html?redirect=patients.html');
          return;
        }
        window.location.replace(getBasePath() + 'index.html');
        return;
      }

      if (cleanFilename === 'patient-home' && auth.role === 'admin') {
        window.location.replace(getBasePath() + 'admin-dashboard.html');
        return;
      }

      if (cleanFilename === 'patient-home' && (auth.role === 'doctor' || auth.role === 'therapist')) {
        window.location.replace(getBasePath() + 'doctor-home.html');
        return;
      }

      if (cleanFilename === 'doctor-home' && auth.role === 'patient') {
        window.location.replace(getBasePath() + 'patient-home.html');
        return;
      }

      if (cleanFilename === 'doctor-home' && auth.role === 'admin') {
        window.location.replace(getBasePath() + 'admin-dashboard.html');
        return;
      }

      if (cleanFilename === 'patients' && auth.role === 'patient') {
        window.location.replace(getBasePath() + 'patient-home.html');
        return;
      }

      if (cleanFilename.startsWith('admin-') && cleanFilename !== 'admin-login') {
        const isAdmin = auth.role === 'admin' || auth.role === 'superadmin' ||
                        (auth.user && (auth.user.role === 'admin' || String(auth.user.role).toLowerCase() === 'administrator')) ||
                        sessionStorage.getItem('admin_logged_in') === 'true' ||
                        localStorage.getItem('adminRole') === 'admin' ||
                        localStorage.getItem('adminRole') === 'superadmin';
        if (!isAdmin) {
          window.location.replace(getBasePath() + 'admin-login.html');
          return;
        }
      }

      initHeader();
    });
  }

  // Public Exports
  window.renderMultiTherapyHeader = initHeader;
  window.getMultiTherapyHeaderHTML = getHeaderHTML;
  window.getAuthUser = getAuthUser;
  window.getCurrentUser = getAuthUser;
  window.handleGlobalLogout = handleGlobalLogout;

  if (typeof window !== 'undefined') {
    window.addEventListener('userProfileUpdated', initHeader);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHeader);
  } else {
    initHeader();
  }
})();
