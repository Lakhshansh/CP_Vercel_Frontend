/**
 * Multi Therapy - Global Professional Healthcare Footer Component
 * Standardizes the 4-column professional footer across all pages,
 * adjusts relative links for clean routing, and dynamically manages auth state:
 * - When Logged In: Hides all login and signup links from the footer; shows role-specific dashboard link.
 * - When Logged Out: Shows separate Patient Login, Doctor Login, Admin Login, Patient Sign Up, and Doctor Sign Up links.
 */

(function () {
  'use strict';

  /**
   * Determine the appropriate relative base path depending on the current pathname depth.
   */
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

  /**
   * Get current auth user details.
   */
  function getAuth() {
    let user = null;
    const storage = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : (typeof localStorage !== 'undefined' ? localStorage : null);
    const sStorage = (typeof window !== 'undefined' && window.sessionStorage) ? window.sessionStorage : (typeof sessionStorage !== 'undefined' ? sessionStorage : null);

    try {
      const raw = storage ? (storage.getItem('currentUser') || (sStorage ? sStorage.getItem('currentUser') : null)) : null;
      if (raw) user = JSON.parse(raw);
    } catch (e) { }

    const adminRole = (storage ? (storage.getItem('adminRole') || '') : '').toLowerCase();
    const isAdmin = (sStorage && sStorage.getItem('admin_logged_in') === 'true') || adminRole === 'superadmin' || adminRole === 'admin';
    const isLoggedIn = !!(user && (user.user_id || user.username || user.email || user.role)) || isAdmin;
    let role = (user && user.role ? user.role : (isAdmin ? 'admin' : '')).toLowerCase();
    if (role === 'physiotherapist') role = 'doctor';
    return { isLoggedIn, role };
  }

  /**
   * Return the canonical HTML template for the 4-column professional footer.
   */
  function getFooterHTML(base) {
    const auth = getAuth();
    const filename = typeof window !== 'undefined' ? (window.location.pathname.split('/').pop().split('?')[0].split('#')[0] || 'index.html') : '';
    const cleanFilename = filename.replace(/\.html$/, '');
    const isDashboard = ['patient-home', 'doctor-home', 'therapist-dashboard', 'admin-dashboard'].includes(cleanFilename);
    let aptLink = `${base}patient-appointments.html`;
    if (auth.isLoggedIn && (auth.role === 'doctor' || auth.role === 'therapist')) {
      aptLink = `${base}doctor-appointments.html`;
    }
    const patientsLink = (auth.isLoggedIn && (auth.role === 'doctor' || auth.role === 'therapist' || auth.role === 'admin'))
      ? `${base}patients.html`
      : `${base}login.html?redirect=patients.html`;

    return `
    <div class="mt-footer-container">
      <div class="mt-footer-grid">
        
        <!-- Column 1: Multi Therapy Branding -->
        <div class="mt-footer-col mt-col-divider">
          <div class="mt-footer-brand-wrap">
            <img src="${base}images/multi_therapy_logo_100x100.png" alt="Multi Therapy Logo" class="mt-footer-logo" width="54" height="54" loading="lazy">
            <div class="mt-footer-brand-text">
              <div class="mt-footer-brand-title">Multi Therapy</div>
              <div class="mt-footer-brand-tagline">CARE • SUPPORT • PROGRESS • TOGETHER</div>
            </div>
          </div>
          <p class="mt-footer-desc">
            A comprehensive clinical management platform empowering Cerebral Palsy patients, doctors, physiotherapists, and family caregivers.
          </p>
        </div>

        <!-- Column 2: Quick Links -->
        <div class="mt-footer-col mt-col-divider">
          <h4 class="mt-footer-heading">Quick Links</h4>
          <ul class="mt-footer-links">
            <li><a href="${base}index.html"><span class="mt-footer-link-bullet">›</span> Home</a></li>
            <li><a href="${base}index.html#about"><span class="mt-footer-link-bullet">›</span> About Us</a></li>
            <li><a href="${base}index.html#services"><span class="mt-footer-link-bullet">›</span> Services</a></li>
            <li><a href="${base}subscription-pricing.html"><span class="mt-footer-link-bullet">›</span> Subscription Plans</a></li>
            ${!auth.isLoggedIn && !isDashboard ? `
              <li class="mt-footer-guest-only"><a href="${base}login.html"><span class="mt-footer-link-bullet">›</span> Patient Login</a></li>
              <li class="mt-footer-guest-only"><a href="${base}doctor-login.html"><span class="mt-footer-link-bullet">›</span> Doctor Login</a></li>
              <li class="mt-footer-guest-only"><a href="${base}admin-login.html"><span class="mt-footer-link-bullet">›</span> Admin Login</a></li>
            ` : ''}
            <li class="mt-footer-auth-patient"><a href="${base}patient-home.html"><span class="mt-footer-link-bullet">›</span> Patient Dashboard</a></li>
            <li class="mt-footer-auth-doctor"><a href="${base}doctor-home.html"><span class="mt-footer-link-bullet">›</span> Doctor Dashboard</a></li>
            <li class="mt-footer-auth-admin"><a href="${base}admin-dashboard.html"><span class="mt-footer-link-bullet">›</span> Admin Dashboard</a></li>
            <li><a href="${base}index.html#contact" id="footerContactLink"><span class="mt-footer-link-bullet">›</span> Contact</a></li>
          </ul>
        </div>

        <!-- Column 3: Clinical Portals -->
        <div class="mt-footer-col mt-col-divider">
          <h4 class="mt-footer-heading">Clinical Portals</h4>
          <ul class="mt-footer-links">
            <li><a href="${aptLink}"><span class="mt-footer-link-bullet">›</span> Appointments</a></li>
            <li><a href="${base}therapy-sessions.html"><span class="mt-footer-link-bullet">›</span> Therapy Sessions</a></li>
            <li><a href="${patientsLink}"><span class="mt-footer-link-bullet">›</span> Patients Directory</a></li>
            <li><a href="${base}doctors.html"><span class="mt-footer-link-bullet">›</span> Doctors Directory</a></li>
            <li><a href="${base}therapists.html"><span class="mt-footer-link-bullet">›</span> Therapists</a></li>
            ${!auth.isLoggedIn && !isDashboard ? `
              <li class="mt-footer-guest-only"><a href="${base}signup.html"><span class="mt-footer-link-bullet">›</span> Patient Sign Up</a></li>
              <li class="mt-footer-guest-only"><a href="${base}doctor-signup.html"><span class="mt-footer-link-bullet">›</span> Doctor Sign Up</a></li>
            ` : ''}
          </ul>
        </div>

        <!-- Column 4: Support & Location -->
        <div class="mt-footer-col">
          <h4 class="mt-footer-heading">Support &amp; Location</h4>
          <div class="mt-footer-contact-list">
            
            <div class="mt-footer-contact-item">
              <div class="mt-footer-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                  <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91C2.13 13.66 2.59 15.36 3.45 16.86L2.05 22L7.3 20.62C8.75 21.41 10.38 21.83 12.04 21.83C17.5 21.83 21.95 17.38 21.95 11.92C21.95 9.27 20.92 6.78 19.05 4.91C17.18 3.03 14.69 2 12.04 2M12.05 3.67C14.25 3.67 16.31 4.53 17.87 6.09C19.42 7.65 20.28 9.72 20.28 11.92C20.28 16.46 16.58 20.15 12.04 20.15C10.56 20.15 9.11 19.76 7.85 19L7.55 18.83L4.43 19.65L5.26 16.61L5.06 16.29C4.24 15 3.8 13.47 3.8 11.91C3.81 7.37 7.5 3.67 12.05 3.67M8.53 7.33C8.37 7.33 8.1 7.39 7.87 7.64C7.65 7.89 7.02 8.48 7.02 9.68C7.02 10.88 7.89 12.04 8.01 12.2C8.13 12.37 9.72 14.82 12.16 15.87C12.74 16.12 13.19 16.27 13.55 16.38C14.13 16.57 14.67 16.54 15.08 16.48C15.55 16.41 16.51 15.9 16.71 15.33C16.92 14.76 16.92 14.28 16.86 14.17C16.79 14.07 16.63 14.01 16.38 13.89C16.14 13.77 14.93 13.18 14.71 13.1C14.48 13.02 14.32 12.98 14.16 13.22C13.99 13.46 13.53 14.01 13.39 14.17C13.25 14.33 13.11 14.35 12.87 14.23C12.63 14.11 11.85 13.85 10.92 13.03C10.2 12.39 9.71 11.6 9.57 11.36C9.43 11.12 9.55 10.99 9.68 10.87C9.79 10.76 9.92 10.59 10.05 10.44C10.17 10.29 10.21 10.18 10.29 10.02C10.37 9.86 10.33 9.72 10.27 9.6C10.21 9.48 9.73 8.29 9.53 7.81C9.33 7.33 9.14 7.4 8.99 7.39C8.85 7.38 8.69 7.38 8.53 7.38V7.33Z"/>
                </svg>
              </div>
              <div>
                <div style="font-size: 11.5px; color: #00d2ff; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">WhatsApp</div>
                <a href="https://wa.me/919468650893" target="_blank" rel="noopener noreferrer" style="font-weight: 700; font-size: 14.5px;">+91 9468650893</a>
              </div>
            </div>

            <div class="mt-footer-contact-item">
              <div class="mt-footer-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                  <polyline points="22,6 12,13 2,6"/>
                </svg>
              </div>
              <div>
                <div style="font-size: 11.5px; color: #00d2ff; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">Email</div>
                <a href="mailto:info@multitherapy.org">info@multitherapy.org</a>
              </div>
            </div>

            <div class="mt-footer-contact-item">
              <div class="mt-footer-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"/>
                  <polyline points="12 6 12 12 16 14"/>
                </svg>
              </div>
              <div>
                <div style="font-size: 11.5px; color: #00d2ff; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">Working Hours</div>
                <span>Mon–Sat, 9:00 AM–6:00 PM</span>
              </div>
            </div>

            <div class="mt-footer-contact-item">
              <div class="mt-footer-icon-box" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/>
                  <circle cx="12" cy="10" r="3"/>
                </svg>
              </div>
              <div>
                <div class="mt-footer-contact-label" style="font-size: 11.5px; color: #00d2ff; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 3px;">Location</div>
                <div class="mt-footer-org-name" style="font-size: 14px; font-weight: 700; color: #ffffff; line-height: 1.35; margin-bottom: 3px;">Approach Autism Society</div>
                <div class="mt-footer-address-text" style="font-size: 13px; color: #cbd5e1; line-height: 1.55;">
                  A-79, Nemi Nagar, Manish Marg,<br>
                  Gandhi Path Road, Vaishali Nagar,<br>
                  Jaipur, Rajasthan – 302021
                </div>
              </div>
            </div>

          </div>
        </div>

      </div>

      <!-- Footer Bottom -->
      <div class="mt-footer-bottom">
        <div class="mt-footer-copyright">
          <span>&copy; 2026 Multi Therapy. All rights reserved.</span>
          <span style="opacity: 0.5;">•</span>
          <span style="color: #38bdf8; font-size: 12px; font-weight: 600;">Care • Support • Progress • Together</span>
        </div>
        <div class="mt-footer-social-wrap" aria-label="Social media links">
          <a href="https://www.youtube.com/@MultiTherapy-u7z" target="_blank" rel="noopener noreferrer" class="mt-social-btn" title="YouTube" aria-label="Multi Therapy on YouTube">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.5 12 3.5 12 3.5s-7.505 0-9.377.55a3.016 3.016 0 0 0-2.122 2.136C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.55 9.376.55 9.376.55s7.505 0 9.377-.55a3.016 3.016 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>
          </a>
          <a href="https://www.instagram.com/multi.therap?fqnt=cjJjMDIxZjI5NXFp" target="_blank" rel="noopener noreferrer" class="mt-social-btn" title="Instagram" aria-label="Follow Multi Therapy on Instagram">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/></svg>
          </a>
          <a href="https://www.linkedin.com/company/multitherapy" target="_blank" rel="noopener noreferrer" class="mt-social-btn" title="LinkedIn" aria-label="Multi Therapy on LinkedIn">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z"/></svg>
          </a>
          <a href="https://www.facebook.com/profile.php?id=61597058715020" target="_blank" rel="noopener noreferrer" class="mt-social-btn" title="Facebook" aria-label="Multi Therapy on Facebook">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
          </a>
        </div>
      </div>

    </div>
    `;
  }

  /**
   * Synchronize visibility of footer elements based on auth role.
   */
  function updateFooterAuthState() {
    const auth = getAuth();
    const filename = typeof window !== 'undefined' ? (window.location.pathname.split('/').pop().split('?')[0].split('#')[0] || 'index.html') : '';
    const cleanFilename = filename.replace(/\.html$/, '');
    const isDashboard = ['patient-home', 'doctor-home', 'therapist-dashboard', 'admin-dashboard'].includes(cleanFilename);

    if (isDashboard || auth.isLoggedIn) {
      document.querySelectorAll('.mt-footer-links a[href*="login"], .mt-footer-links a[href*="signup"], .mt-footer-guest-only').forEach(el => {
        const li = el.closest('li') || el;
        li.style.setProperty('display', 'none', 'important');
        if (isDashboard && typeof li.remove === 'function') li.remove();
      });
    }

    // 1. When logged in: hide all guest-only links (Patient Login, Doctor Login, Admin Login, Patient Sign Up, Doctor Sign Up)
    document.querySelectorAll('.mt-footer-guest-only').forEach(el => {
      el.style.setProperty('display', auth.isLoggedIn ? 'none' : 'block', 'important');
    });

    // 2. Role-specific dashboard links
    document.querySelectorAll('.mt-footer-auth-patient').forEach(el => {
      el.style.setProperty('display', (auth.isLoggedIn && auth.role === 'patient') ? 'block' : 'none', 'important');
    });

    document.querySelectorAll('.mt-footer-auth-doctor').forEach(el => {
      el.style.setProperty('display', (auth.isLoggedIn && (auth.role === 'doctor' || auth.role === 'therapist')) ? 'block' : 'none', 'important');
    });

    document.querySelectorAll('.mt-footer-auth-admin').forEach(el => {
      el.style.setProperty('display', (auth.isLoggedIn && auth.role === 'admin') ? 'block' : 'none', 'important');
    });
  }

  /**
   * Initialize and harmonize the footer across the page.
   */
  function initFooter() {
    const base = getBasePath();

    // 1. Identify all footers currently in the document
    const footers = document.querySelectorAll('footer');

    if (footers.length === 0) {
      const footerEl = document.createElement('footer');
      footerEl.className = 'mt-unified-footer';
      footerEl.setAttribute('role', 'contentinfo');
      footerEl.innerHTML = getFooterHTML(base);
      document.body.appendChild(footerEl);
    } else {
      const primaryFooter = footers[footers.length - 1];
      primaryFooter.className = 'mt-unified-footer';
      primaryFooter.setAttribute('role', 'contentinfo');
      primaryFooter.innerHTML = getFooterHTML(base);

      for (let i = 0; i < footers.length - 1; i++) {
        if (typeof footers[i].remove === 'function') {
          footers[i].remove();
        } else if (footers[i].parentNode) {
          footers[i].parentNode.removeChild(footers[i]);
        }
      }
    }

    // Apply auth state visibility
    updateFooterAuthState();
  }

  // Cross-tab and runtime listener
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', function (e) {
      if (e.key === 'currentUser' || e.key === 'adminRole' || e.key === 'adminToken') {
        updateFooterAuthState();
      }
    });

    window.addEventListener('userLoggedIn', function () {
      updateFooterAuthState();
    });

    window.addEventListener('userLoggedOut', function () {
      updateFooterAuthState();
    });
  }

  // Export public initializer
  window.renderMultiTherapyFooter = initFooter;
  window.updateFooterAuthState = updateFooterAuthState;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFooter);
  } else {
    initFooter();
  }

  // Non-blocking public CMS content & announcement loader (sanitized textContent/URLs only)
  if (typeof fetch === 'function' && typeof document !== 'undefined') {
    fetch('/api/cms/public', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var s = data && data.settings ? data.settings : null;
        if (!s) return;

        var ann = data && data.announcement && data.announcement.status === 'published' ? data.announcement : null;
        var msg = ann
          ? ((ann.title ? ann.title + ': ' : '') + (ann.message || '')).trim()
          : (s && s.site_announcement ? String(s.site_announcement).trim() : '');
        var existingBar = document.getElementById('mtCmsAnnouncementBanner');
        if (!msg) {
          if (existingBar) existingBar.remove();
        } else if (!existingBar) {
          var dismissKey = 'mt_dismiss_ann_' + (ann && ann.id ? ann.id : '') + '_' + msg.slice(0, 40);
          var dismissed = false;
          try { dismissed = sessionStorage.getItem(dismissKey) === '1'; } catch (_) {}
          if (!dismissed) {
            var bar = document.createElement('div');
            bar.id = 'mtCmsAnnouncementBanner';
            bar.setAttribute('role', 'status');
            bar.style.cssText = 'background:#0B2B50;color:#fff;padding:10px 16px;font-size:13.5px;font-weight:500;border-bottom:2px solid #1266D5;display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;position:relative;';

            var textWrap = document.createElement('span');
            textWrap.style.cssText = 'text-align:center;';
            textWrap.textContent = (ann && ann.date ? '[' + ann.date + '] ' : '') + msg;
            bar.appendChild(textWrap);

            if (ann && ann.link && /^(https?:\/\/|\/|\.\/)/i.test(ann.link) && !/javascript:/i.test(ann.link)) {
              var linkEl = document.createElement('a');
              linkEl.href = ann.link;
              linkEl.textContent = 'Learn More →';
              linkEl.style.cssText = 'color:#93c5fd;font-weight:700;text-decoration:underline;white-space:nowrap;';
              if (/^https?:\/\//i.test(ann.link)) {
                linkEl.target = '_blank';
                linkEl.rel = 'noopener noreferrer';
              }
              bar.appendChild(linkEl);
            }

            var closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.setAttribute('aria-label', 'Close announcement');
            closeBtn.textContent = '×';
            closeBtn.style.cssText = 'background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.28);color:#fff;border-radius:6px;width:24px;height:24px;line-height:20px;cursor:pointer;font-size:16px;padding:0;';
            closeBtn.addEventListener('click', function () {
              try { sessionStorage.setItem(dismissKey, '1'); } catch (_) {}
              bar.remove();
            });
            bar.appendChild(closeBtn);

            document.body.insertBefore(bar, document.body.firstChild);
          }
        }

        if (s.footer_text) {
          var copySpan = document.querySelector('.mt-footer-copyright span:first-child');
          if (copySpan) copySpan.textContent = String(s.footer_text).trim();
        }

        var safeHttps = function (u) {
          var val = String(u || '').trim();
          return /^https:\/\/[^\s"'<>]+$/i.test(val) ? val : '';
        };
        var igUrl = safeHttps(s.social_instagram);
        if (igUrl) {
          var igEl = document.querySelector('.mt-footer-social-wrap a[title="Instagram"]');
          if (igEl) igEl.setAttribute('href', igUrl);
        }
        var fbUrl = safeHttps(s.social_facebook);
        if (fbUrl) {
          var fbEl = document.querySelector('.mt-footer-social-wrap a[title="Facebook"]');
          if (fbEl) fbEl.setAttribute('href', fbUrl);
        }
        var ytUrl = safeHttps(s.social_youtube);
        if (ytUrl) {
          var ytEl = document.querySelector('.mt-footer-social-wrap a[title="YouTube"]');
          if (ytEl) ytEl.setAttribute('href', ytUrl);
        }
        var liUrl = safeHttps(s.social_linkedin);
        if (liUrl) {
          var liEl = document.querySelector('.mt-footer-social-wrap a[title="LinkedIn"]');
          if (liEl) liEl.setAttribute('href', liUrl);
        }
        var waUrl = safeHttps(s.social_whatsapp);
        if (waUrl) {
          document.querySelectorAll('a[href*="wa.me"]').forEach(function (el) {
            el.setAttribute('href', waUrl);
          });
        }

        if (s.homepage_banner_title) {
          var titleVal = String(s.homepage_banner_title).trim();
          var applyTitle = function () {
            var heroSubSpan = document.querySelector('#heroHeading .cp-title-sub');
            var heroH1 = heroSubSpan || document.getElementById('heroHeading') || document.querySelector('.cp-hero-title');
            if (heroH1) heroH1.textContent = titleVal;
            document.querySelectorAll('.shared-brand-subtitle, .mt-brand-subtitle').forEach(function (el) {
              el.textContent = titleVal;
            });
          };
          applyTitle();
          setTimeout(applyTitle, 250);
          setTimeout(applyTitle, 800);
        }
        if (s.homepage_banner_subtitle) {
          var heroSub = document.querySelector('.cp-hero-subtitle');
          if (heroSub) heroSub.textContent = String(s.homepage_banner_subtitle).trim();
        }
        if (s.contact_phone) {
          var phoneVal = String(s.contact_phone).trim();
          var applyPhone = function () {
            document.querySelectorAll('a[href^="tel:"], .mt-footer-phone, [data-cms="contact_phone"]').forEach(function (el) {
              if (el.tagName === 'A' && el.getAttribute('href').indexOf('tel:') === 0) {
                el.setAttribute('href', 'tel:' + phoneVal.replace(/[^+\d]/g, ''));
              }
              el.textContent = phoneVal;
            });
            document.querySelectorAll('a[href*="wa.me"]').forEach(function (el) {
              if (el.children.length === 0 && /\+?\d[\d\s-]{7,}/.test(el.textContent)) {
                el.textContent = phoneVal;
              }
              el.querySelectorAll('strong, span').forEach(function (st) {
                if (st.children.length === 0 && /\+?\d[\d\s-]{7,}/.test(st.textContent)) {
                  st.textContent = phoneVal;
                }
              });
            });
          };
          applyPhone();
          setTimeout(applyPhone, 250);
        }
        if (s.contact_email) {
          var emailVal = String(s.contact_email).trim();
          if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
            document.querySelectorAll('a[href^="mailto:"]').forEach(function (el) {
              el.setAttribute('href', 'mailto:' + emailVal);
              if (el.textContent.indexOf('@') !== -1) el.textContent = emailVal;
            });
          }
        }
      })
      .catch(function () {});
  }
})();
