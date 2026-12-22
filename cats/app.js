(function () {
  'use strict';

  var REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var IS_TOUCH = !window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  var APP_DATA = null;
  var toastTimer = null;

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clamp(v, lo, hi) {
    return Math.min(Math.max(v, lo), hi);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  /* ------------------------------------------------------------------------
     Accessible Frosted Toast with Leading SVG Icon & Progress Bar
     ------------------------------------------------------------------------ */

  var TOAST_ICONS = {
    info: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
    success: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    error: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    copy: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>'
  };

  function showToast(msg, variant, duration) {
    var toast = document.getElementById('toast');
    var iconEl = document.getElementById('toast-icon');
    var msgEl = document.getElementById('toast-message');
    if (!toast || !msgEl) return;

    var type = variant || 'info';
    var ms = duration || 3000;

    toast.classList.remove('show', 'toast--info', 'toast--success', 'toast--error', 'toast--copy');
    toast.classList.add('toast--' + type);
    toast.style.setProperty('--toast-dur', ms + 'ms');

    if (iconEl) iconEl.innerHTML = TOAST_ICONS[type] || TOAST_ICONS.info;
    msgEl.textContent = msg;

    void toast.offsetWidth;
    toast.classList.add('show');

    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove('show');
    }, ms);
  }
  window.sfShowToast = showToast;

  function copyText(value, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(function () {
        showToast(successMsg || ('Copied: ' + value), 'copy');
      }).catch(function () {
        showToast(value, 'info');
      });
    } else {
      showToast(value, 'info');
    }
  }

  /* ------------------------------------------------------------------------
     Render Data-Driven Sections
     ------------------------------------------------------------------------ */

  function hydrateProfile(profile) {
    if (!profile) return;
    var nameEl = document.getElementById('profile-name');
    var bioEl = document.getElementById('profile-bio');
    var iniEl = document.getElementById('avatar-initials');
    var formEl = document.getElementById('contact-form');

    if (nameEl) {
      var nameTextEl = document.getElementById('profile-name-text');
      if (nameTextEl) nameTextEl.textContent = profile.name;
      else nameEl.textContent = profile.name;
      nameEl.setAttribute('data-text', profile.name);
    }
    if (bioEl) bioEl.textContent = profile.bio;
    if (iniEl && profile.initials) iniEl.textContent = profile.initials;
    if (formEl && profile.formEndpoint) formEl.action = profile.formEndpoint;
  }

  function renderAcademic(items) {
    var container = document.getElementById('timeline-nodes');
    if (!container || !Array.isArray(items) || items.length === 0) return;
    container.innerHTML = '';

    items.forEach(function (item) {
      var isDone = item.status === 'completed';
      var li = document.createElement('li');
      li.className = 'timeline-row ' + (isDone ? 'timeline-row--completed' : 'timeline-row--current');
      li.innerHTML =
        '<span class="timeline-marker" aria-hidden="true"></span>' +
        '<div class="timeline-info">' +
          '<div class="timeline-title-line">' +
            '<span class="timeline-stage">' + escapeHtml(item.stage) + '</span>' +
            '<span class="timeline-code">' + escapeHtml(item.badge) + '</span>' +
          '</div>' +
          '<span class="timeline-school">' + escapeHtml(item.school || '') + '</span>' +
        '</div>' +
        '<div class="timeline-meta">' +
          '<span class="timeline-year">' + escapeHtml(item.year || '') + '</span>' +
          '<span class="timeline-state">' + escapeHtml(item.statusLabel || (isDone ? 'Completed' : 'Pursuing')) + '</span>' +
        '</div>';
      container.appendChild(li);
    });
  }

  var EXTERNAL_ARROW_SVG = '<svg class="link-arrow-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/></svg>';
  var COPY_ICON_MINI = '<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';

  function renderLinks(links) {
    var featWrap = document.getElementById('links-featured');
    var socWrap = document.getElementById('links-social');
    if (!featWrap || !socWrap || !Array.isArray(links)) return;

    featWrap.innerHTML = '';
    socWrap.innerHTML = '';

    links.forEach(function (link) {
      var glowStyle = '--card-glow-r:' + link.glowR + ';--card-glow-g:' + link.glowG + ';--card-glow-b:' + link.glowB + ';--glow-rgb:' + link.glowR + ',' + link.glowG + ',' + link.glowB + ';';

      if (link.featured) {
        var card = document.createElement('a');
        card.id = link.id;
        card.className = 'link-card spotlight-card tilt-card';
        card.href = link.href;
        if (link.target === '_blank') {
          card.target = '_blank';
          card.rel = 'noopener noreferrer';
        }
        card.setAttribute('style', glowStyle);
        card.setAttribute('aria-label', link.ariaLabel || link.label);
        card.innerHTML =
          '<div class="link-card-accent" aria-hidden="true"></div>' +
          '<div class="link-card-top">' +
            '<div class="link-icon-wrapper">' +
              '<svg class="link-icon-svg ' + escapeHtml(link.iconStyle) + '" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true">' + link.iconSvg + '</svg>' +
            '</div>' +
            EXTERNAL_ARROW_SVG +
          '</div>' +
          '<div class="link-text-wrapper">' +
            '<span class="link-label">' + escapeHtml(link.label) + '</span>' +
            '<span class="link-sublabel">' + escapeHtml(link.sublabel) + '</span>' +
            (link.description ? '<span class="link-desc">' + escapeHtml(link.description) + '</span>' : '') +
          '</div>';
        featWrap.appendChild(card);
        registerTiltCard(card);
        registerSpotlight(card);
      } else {
        var tile = document.createElement('a');
        tile.id = link.id;
        tile.className = 'social-tile spotlight-card tilt-card';
        tile.href = link.href;
        if (link.target === '_blank') {
          tile.target = '_blank';
          tile.rel = 'noopener noreferrer';
        }
        tile.setAttribute('style', glowStyle);
        tile.setAttribute('aria-label', link.ariaLabel || link.label);
        tile.innerHTML =
          '<div class="link-icon-wrapper">' +
            '<svg class="link-icon-svg ' + escapeHtml(link.iconStyle) + '" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true">' + link.iconSvg + '</svg>' +
          '</div>' +
          '<span class="social-tile-name">' + escapeHtml(link.label) + '</span>' +
          '<span class="social-tile-handle">' + escapeHtml(link.sublabel) + '</span>';

        if (link.id === 'link-discord' && link.copyValue) {
          tile.addEventListener('click', function (e) {
            e.preventDefault();
            copyText(link.copyValue, 'Copied Discord: ' + link.copyValue);
          });
        } else if (link.copyValue) {
          var copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'tile-copy-btn';
          copyBtn.setAttribute('aria-label', 'Copy ' + link.label + ': ' + link.copyValue);
          copyBtn.title = 'Copy ' + link.copyValue;
          copyBtn.innerHTML = COPY_ICON_MINI;
          copyBtn.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            copyText(link.copyValue, 'Copied ' + link.label + ': ' + link.copyValue);
          });
          tile.appendChild(copyBtn);
        }

        socWrap.appendChild(tile);
        registerTiltCard(tile);
        registerSpotlight(tile);
      }
    });
  }

  function renderInterestChips(chips) {
    var grid = document.getElementById('tech-grid');
    var caption = document.getElementById('tech-caption');
    if (!grid || !Array.isArray(chips)) return;
    grid.innerHTML = '';

    var activeChip = null;

    function showCaption(chipEl, label) {
      if (!caption) return;
      if (activeChip && activeChip !== chipEl) activeChip.classList.remove('is-selected');
      activeChip = chipEl;
      chipEl.classList.add('is-selected');
      caption.textContent = label;
      caption.classList.add('visible');
    }

    function hideCaption(chipEl) {
      if (!caption) return;
      chipEl.classList.remove('is-selected');
      if (activeChip === chipEl) {
        activeChip = null;
        caption.classList.remove('visible');
      }
    }

    chips.forEach(function (chip) {
      var strokeAttrs = chip.fill
        ? 'fill="currentColor"'
        : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tech-blob magnetic-target';
      btn.style.setProperty('--blob-dark', chip.dark);
      btn.setAttribute('role', 'listitem');
      btn.setAttribute('aria-label', chip.label);
      btn.title = chip.label;
      btn.innerHTML = '<svg class="tech-blob-icon" viewBox="0 0 24 24" ' + strokeAttrs + ' aria-hidden="true">' + chip.svg + '</svg>';

      btn.addEventListener('mouseenter', function () { showCaption(btn, chip.label); });
      btn.addEventListener('mouseleave', function () { hideCaption(btn); });
      btn.addEventListener('focus', function () { showCaption(btn, chip.label); });
      btn.addEventListener('blur', function () { hideCaption(btn); });
      btn.addEventListener('click', function () {
        if (activeChip === btn && caption.classList.contains('visible')) {
          hideCaption(btn);
        } else {
          showCaption(btn, chip.label);
        }
      });

      grid.appendChild(btn);
      registerMagnetic(btn, 4);
    });
  }

  /* ------------------------------------------------------------------------
     Motion: Scroll Progress, IntersectionObserver Reveals, Spotlight, Tilt, Magnetic
     ------------------------------------------------------------------------ */

  function initScrollProgress() {
    var bar = document.getElementById('scroll-progress-bar');
    if (!bar) return;

    var ticking = false;
    function update() {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      var ratio = max > 0 ? clamp(window.scrollY / max, 0, 1) : 0;
      bar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
      ticking = false;
    }

    window.addEventListener('scroll', function () {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    update();
  }

  function initScrollReveals() {
    var nodes = document.querySelectorAll('.anim-reveal');
    if (!nodes.length) return;

    if (REDUCED_MOTION || typeof IntersectionObserver !== 'function') {
      nodes.forEach(function (n) { n.classList.add('is-visible'); });
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      var batchIdx = 0;
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          var target = entry.target;
          var delay = batchIdx * 130;
          batchIdx++;
          io.unobserve(target);
          setTimeout(function () {
            target.classList.add('is-visible');
          }, delay);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -30px 0px' });

    nodes.forEach(function (n) { io.observe(n); });
  }

  function initDockTracking() {
    var dockItems = document.querySelectorAll('.floating-dock .dock-item[data-nav]');
    var sections = document.querySelectorAll('[data-section]');
    if (!dockItems.length || !sections.length || typeof IntersectionObserver !== 'function') return;

    function setActive(id) {
      if (window.sfDockLockUntil && performance.now() < window.sfDockLockUntil) return;
      dockItems.forEach(function (item) {
        var active = item.dataset.nav === id;
        item.classList.toggle('is-active', active);
        if (active) item.setAttribute('aria-current', 'true');
        else item.removeAttribute('aria-current');
      });
    }

    var io = new IntersectionObserver(function (entries) {
      var best = null;
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          if (!best || e.intersectionRatio > best.intersectionRatio) best = e;
        }
      });
      if (best) setActive(best.target.dataset.section);
    }, { rootMargin: '-32% 0px -48% 0px', threshold: [0.05, 0.25, 0.6] });

    sections.forEach(function (sec) { io.observe(sec); });
  }

  function registerSpotlight(el) {
    if (IS_TOUCH || REDUCED_MOTION || !el) return;
    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect();
      el.style.setProperty('--mouse-x', (e.clientX - r.left).toFixed(1) + 'px');
      el.style.setProperty('--mouse-y', (e.clientY - r.top).toFixed(1) + 'px');
    }, { passive: true });
  }

  function registerMagnetic(el, strength) {
    if (IS_TOUCH || REDUCED_MOTION || !el) return;
    var pull = strength || 4.5;

    el.addEventListener('pointermove', function (e) {
      var r = el.getBoundingClientRect();
      var dx = ((e.clientX - (r.left + r.width / 2)) / (r.width / 2)) * pull;
      var dy = ((e.clientY - (r.top + r.height / 2)) / (r.height / 2)) * pull;
      el.style.setProperty('--mag-x', clamp(dx, -pull, pull).toFixed(2) + 'px');
      el.style.setProperty('--mag-y', clamp(dy, -pull, pull).toFixed(2) + 'px');
    }, { passive: true });

    el.addEventListener('pointerleave', function () {
      el.style.setProperty('--mag-x', '0px');
      el.style.setProperty('--mag-y', '0px');
    });
  }

  var MAX_TILT = 6.5;
  var LERP_F = 0.12;
  var tiltState = new Map();
  var tiltLoopActive = false;

  function startTiltLoop() {
    if (tiltLoopActive || IS_TOUCH || REDUCED_MOTION) return;
    tiltLoopActive = true;
    requestAnimationFrame(tiltLoop);
  }

  function registerTiltCard(card) {
    if (IS_TOUCH || REDUCED_MOTION || !card) return;
    tiltState.set(card, { tx: 0, ty: 0, cx: 0, cy: 0 });

    card.addEventListener('mousemove', function (e) {
      var r = card.getBoundingClientRect();
      var nx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      var ny = ((e.clientY - r.top) / r.height - 0.5) * 2;
      var s = tiltState.get(card);
      s.ty = clamp(nx * MAX_TILT, -MAX_TILT, MAX_TILT);
      s.tx = -clamp(ny * MAX_TILT, -MAX_TILT, MAX_TILT);
      startTiltLoop();
    }, { passive: true });

    card.addEventListener('mouseleave', function () {
      var s = tiltState.get(card);
      s.tx = 0;
      s.ty = 0;
      startTiltLoop();
    });
  }

  function tiltLoop() {
    var running = false;
    tiltState.forEach(function (s, card) {
      s.cx = lerp(s.cx, s.tx, LERP_F);
      s.cy = lerp(s.cy, s.ty, LERP_F);
      var flat = Math.abs(s.cx) < 0.005 && Math.abs(s.cy) < 0.005 && s.tx === 0 && s.ty === 0;
      if (!flat) {
        card.style.setProperty('--tilt-x', s.cx.toFixed(3) + 'deg');
        card.style.setProperty('--tilt-y', s.cy.toFixed(3) + 'deg');
        running = true;
      } else if (card.style.getPropertyValue('--tilt-x')) {
        card.style.removeProperty('--tilt-x');
        card.style.removeProperty('--tilt-y');
      }
    });
    if (running) requestAnimationFrame(tiltLoop);
    else tiltLoopActive = false;
  }

  /* ------------------------------------------------------------------------
     Avatar Fallback & Bio Toggle
     ------------------------------------------------------------------------ */

  function initAvatarFallback() {
    var img = document.getElementById('profile-avatar');
    var ini = document.getElementById('avatar-initials');
    if (!img || !ini) return;

    function showInitials() {
      img.style.opacity = '0';
      ini.classList.add('visible');
    }
    img.addEventListener('error', showInitials);
    if (img.complete && img.naturalWidth === 0) showInitials();
  }

  function initBioToggle() {
    var btn = document.getElementById('bio-toggle-btn');
    var cont = document.getElementById('bio-content');
    if (!btn || !cont) return;

    if (cont.scrollHeight <= 60) {
      btn.style.display = 'none';
      cont.classList.remove('collapsed');
      cont.classList.add('expanded');
      return;
    }

    btn.style.display = '';
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', function () {
      var expanded = cont.classList.contains('expanded');
      if (expanded) {
        cont.style.maxHeight = '';
        cont.classList.replace('expanded', 'collapsed');
        btn.classList.remove('active');
        btn.setAttribute('aria-label', 'Read more');
        btn.setAttribute('aria-expanded', 'false');
      } else {
        cont.style.maxHeight = cont.scrollHeight + 'px';
        cont.classList.replace('collapsed', 'expanded');
        btn.classList.add('active');
        btn.setAttribute('aria-label', 'Show less');
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  }

  /* ------------------------------------------------------------------------
     Contact Form: Auto-Grow, Inline Validation, Check Morph & Confetti
     ------------------------------------------------------------------------ */

  function spawnConfettiBurst(originEl) {
    if (REDUCED_MOTION || !originEl) return;
    var r = originEl.getBoundingClientRect();
    var cx = r.left + r.width / 2;
    var cy = r.top + r.height / 2;
    var colors = ['#cba6f7', '#f5c2e7', '#89dceb', '#fab387', '#a6e3a1', '#f9e2af'];

    for (var i = 0; i < 22; i++) {
      var piece = document.createElement('span');
      piece.className = 'confetti-piece';
      var angle = (Math.PI * 2 * i) / 22 + (Math.random() - 0.5) * 0.25;
      var dist = 58 + Math.random() * 78;
      var dx = Math.cos(angle) * dist;
      var dy = Math.sin(angle) * dist - 24;
      piece.style.left = cx + 'px';
      piece.style.top = cy + 'px';
      piece.style.background = colors[i % colors.length];
      piece.style.setProperty('--dx', dx.toFixed(1) + 'px');
      piece.style.setProperty('--dy', dy.toFixed(1) + 'px');
      piece.style.setProperty('--rot', (Math.random() * 480 - 240).toFixed(0) + 'deg');
      piece.style.setProperty('--dur', (620 + Math.random() * 280).toFixed(0) + 'ms');
      document.body.appendChild(piece);
      (function (el) {
        setTimeout(function () { el.remove(); }, 980);
      })(piece);
    }
  }

  function initContactForm() {
    var form = document.getElementById('contact-form');
    var nameInput = document.getElementById('contact-name');
    var emailInput = document.getElementById('contact-email');
    var messageInput = document.getElementById('contact-message');
    var submitBtn = document.getElementById('contact-submit');
    var submitLabel = document.getElementById('submit-label');
    if (!form || !nameInput || !emailInput || !messageInput || !submitBtn) return;

    var nameErr = document.getElementById('contact-name-error');
    var emailErr = document.getElementById('contact-email-error');
    var msgErr = document.getElementById('contact-message-error');

    var emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    function autoGrow() {
      messageInput.style.height = 'auto';
      messageInput.style.height = Math.min(messageInput.scrollHeight, 280) + 'px';
    }
    messageInput.addEventListener('input', autoGrow);

    function setFieldError(input, errEl, msg) {
      if (msg) {
        input.classList.add('invalid');
        input.setAttribute('aria-invalid', 'true');
        if (errEl) { errEl.textContent = msg; errEl.classList.add('visible'); }
        return false;
      }
      input.classList.remove('invalid');
      input.removeAttribute('aria-invalid');
      if (errEl) { errEl.textContent = ''; errEl.classList.remove('visible'); }
      return true;
    }

    function validateField(input) {
      var val = input.value.trim();
      if (input === nameInput) return setFieldError(nameInput, nameErr, val ? '' : 'Please enter your name.');
      if (input === emailInput) {
        if (!val) return setFieldError(emailInput, emailErr, 'Please enter your email.');
        return setFieldError(emailInput, emailErr, emailRe.test(val) ? '' : 'Enter a valid email address.');
      }
      if (input === messageInput) return setFieldError(messageInput, msgErr, val ? '' : 'Please write a short message.');
      return true;
    }

    [nameInput, emailInput, messageInput].forEach(function (inp) {
      inp.addEventListener('blur', function () {
        if (inp.value.trim() !== '') validateField(inp);
      });
      inp.addEventListener('input', function () {
        if (inp.classList.contains('invalid')) validateField(inp);
      });
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var okName = validateField(nameInput);
      var okEmail = validateField(emailInput);
      var okMsg = validateField(messageInput);

      if (!okName || !okEmail || !okMsg) {
        var firstBad = !okName ? nameInput : (!okEmail ? emailInput : messageInput);
        firstBad.focus();
        showToast('Please check the highlighted fields.', 'error');
        return;
      }

      submitBtn.disabled = true;
      if (submitLabel) submitLabel.textContent = 'Sending...';

      fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { 'Accept': 'application/json' }
      }).then(function (response) {
        if (response.ok) {
          form.reset();
          autoGrow();
          submitBtn.classList.add('is-success');
          if (submitLabel) submitLabel.textContent = 'Message Sent';
          spawnConfettiBurst(submitBtn);
          showToast('Message sent successfully!', 'success', 3400);
          setTimeout(function () {
            submitBtn.classList.remove('is-success');
            if (submitLabel) submitLabel.textContent = 'Send Message';
            submitBtn.disabled = false;
          }, 3000);
        } else {
          showToast('Oops! There was a problem sending.', 'error');
          if (submitLabel) submitLabel.textContent = 'Send Message';
          submitBtn.disabled = false;
        }
      }).catch(function () {
        showToast('Failed to send. Check your connection.', 'error');
        if (submitLabel) submitLabel.textContent = 'Send Message';
        submitBtn.disabled = false;
      });
    });
  }

  /* ------------------------------------------------------------------------
     Terminal Matrix Rain (Scoped Strictly Inside Terminal Window)
     ------------------------------------------------------------------------ */

  function createTerminalMatrix(canvas, winEl) {
    if (!canvas || !winEl) return { toggle: function () { return false; }, resize: function () {}, stop: function () {} };
    var ctx = canvas.getContext('2d');
    var active = false;
    var rafId = null;
    var lastDraw = 0;
    var fontSize = 12;
    var drops = [];
    var w = 0;
    var h = 0;

    function resize() {
      var rect = winEl.getBoundingClientRect();
      w = canvas.width = Math.max(1, Math.floor(rect.width));
      h = canvas.height = Math.max(1, Math.floor(rect.height));
      var cols = Math.floor(w / fontSize);
      drops = [];
      for (var i = 0; i < cols; i++) drops[i] = Math.random() * -40;
    }

    function draw(ts) {
      if (!active) return;
      if (!document.hidden && ts - lastDraw >= 55) {
        ctx.fillStyle = 'rgba(24, 24, 37, 0.14)';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#a6e3a1';
        ctx.font = fontSize + 'px monospace';
        for (var i = 0; i < drops.length; i++) {
          var ch = Math.random() > 0.5 ? '1' : '0';
          if (drops[i] >= 0) ctx.fillText(ch, i * fontSize, drops[i] * fontSize);
          if (drops[i] * fontSize > h && Math.random() > 0.96) drops[i] = 0;
          drops[i]++;
        }
        lastDraw = ts;
      }
      rafId = requestAnimationFrame(draw);
    }

    function start() {
      if (REDUCED_MOTION) return false;
      active = true;
      winEl.classList.add('matrix-active');
      resize();
      rafId = requestAnimationFrame(draw);
      return true;
    }

    function stop() {
      active = false;
      winEl.classList.remove('matrix-active');
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      ctx.clearRect(0, 0, w, h);
    }

    window.addEventListener('resize', function () { if (active) resize(); }, { passive: true });

    return {
      toggle: function () { return active ? (stop(), false) : start(); },
      resize: resize,
      stop: stop
    };
  }

  /* ------------------------------------------------------------------------
     Accessible, XSS-Safe Interactive Terminal Modal
     ------------------------------------------------------------------------ */

  function initMacTerminal() {
    var terminal = document.getElementById('mac-terminal');
    var macWin = document.getElementById('mac-window');
    var closeBtn = document.getElementById('mac-close');
    var minBtn = document.getElementById('mac-minimize');
    var maxBtn = document.getElementById('mac-maximize');
    var restorePill = document.getElementById('term-restore-pill');
    var dockBtn = document.getElementById('dock-terminal-btn');
    var macForm = document.getElementById('mac-form');
    var macInput = document.getElementById('mac-input');
    var macOutput = document.getElementById('mac-output');
    var macPromptText = document.getElementById('mac-prompt-text');
    var statusUser = document.getElementById('term-status-user');
    var statusMode = document.getElementById('term-status-mode');
    var avatarWrap = document.getElementById('avatar-wrapper');
    var chargeCircle = avatarWrap ? avatarWrap.querySelector('.avatar-charge-circle') : null;
    if (!terminal || !macWin || !macForm || !macInput || !macOutput) return null;

    var termMatrix = createTerminalMatrix(document.getElementById('terminal-matrix-canvas'), macWin);

    var CIRCUMFERENCE = 364.4;
    var tapCount = 0;
    var tapTimer = null;
    var lastFocused = null;
    var hasBooted = false;
    var isRoot = false;
    var awaitingSudo = false;
    var bootInterval = null;
    var cmdHistory = [];
    var historyIdx = -1;

    function updateStatusStrip() {
      if (statusUser) statusUser.textContent = isRoot ? 'root' : 'guest';
      if (statusMode) {
        statusMode.textContent = awaitingSudo ? 'AUTH' : (isRoot ? 'ROOT' : 'NORMAL');
        statusMode.classList.toggle('is-root', isRoot);
      }
    }

    function resetCharge() {
      tapCount = 0;
      if (!avatarWrap || !chargeCircle) return;
      avatarWrap.removeAttribute('data-charge');
      avatarWrap.classList.remove('charging-tap', 'charged-burst');
      chargeCircle.style.strokeDashoffset = CIRCUMFERENCE;
    }

    function handleAvatarTap() {
      if (terminal.classList.contains('open')) return;
      tapCount++;
      clearTimeout(tapTimer);

      if (tapCount >= 5) {
        if (avatarWrap && chargeCircle) {
          avatarWrap.setAttribute('data-charge', '5');
          chargeCircle.style.strokeDashoffset = '0';
          avatarWrap.classList.add('charged-burst');
        }
        setTimeout(function () {
          openTerminal(avatarWrap);
          setTimeout(resetCharge, 350);
        }, 240);
      } else if (avatarWrap && chargeCircle) {
        avatarWrap.setAttribute('data-charge', String(tapCount));
        avatarWrap.classList.remove('charging-tap');
        void avatarWrap.offsetWidth;
        avatarWrap.classList.add('charging-tap');
        var pct = Math.min(tapCount, 4) * 0.25;
        chargeCircle.style.strokeDashoffset = CIRCUMFERENCE * (1 - pct);
        tapTimer = setTimeout(resetCharge, 2000);
      }
    }

    if (avatarWrap) {
      avatarWrap.addEventListener('click', handleAvatarTap);
      avatarWrap.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleAvatarTap();
        }
      });
    }

    if (dockBtn) {
      dockBtn.addEventListener('click', function () {
        openTerminal(dockBtn);
      });
    }

    function trapFocus(e) {
      if (e.key !== 'Tab' || !terminal.classList.contains('open')) return;
      if (document.activeElement === macInput && !e.shiftKey && macInput.value.trim() !== '') return;

      var focusables = terminal.querySelectorAll('button:not([disabled]), input:not([disabled])');
      if (!focusables.length) return;
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
      var inField = tag === 'input' || tag === 'textarea';
      if ((e.ctrlKey && e.altKey && e.key.toLowerCase() === 't') || (e.key === '`' && !inField)) {
        e.preventDefault();
        if (terminal.classList.contains('open')) closeTerminal();
        else openTerminal(document.activeElement);
      } else if (e.key === 'Escape' && terminal.classList.contains('open')) {
        e.preventDefault();
        closeTerminal();
      }
      trapFocus(e);
    });

    function openTerminal(trigger) {
      if (trigger && typeof trigger.focus === 'function') lastFocused = trigger;
      if (restorePill) restorePill.hidden = true;
      terminal.classList.add('open');
      terminal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      updateStatusStrip();

      if (!hasBooted) {
        hasBooted = true;
        macInput.disabled = true;
        macOutput.innerHTML = '';
        var bootMsgs = [
          '<span class="term-green">[ OK ]</span> Started udev Kernel Device Manager.',
          '<span class="term-green">[ OK ]</span> Started Network Manager.',
          '<span class="term-green">[ OK ]</span> Reached target Network.',
          '<span class="term-green">[ OK ]</span> Started Display Manager.',
          'Starting <span class="term-yellow">Terminus...</span>'
        ];
        var i = 0;
        var container = document.createElement('div');
        macOutput.appendChild(container);
        bootInterval = setInterval(function () {
          if (i < bootMsgs.length) {
            container.innerHTML += bootMsgs[i] + '<br>';
            macOutput.parentElement.scrollTop = macOutput.parentElement.scrollHeight;
            i++;
          } else {
            clearInterval(bootInterval);
            bootInterval = null;
            var dateStr = new Date().toString().split(' ').slice(0, 4).join(' ');
            container.innerHTML += '<br>Last login: ' + escapeHtml(dateStr) + ' on tty1<br>Type <span class="term-cyan">help</span> for commands (Tab autocompletes).<br>';
            macOutput.parentElement.scrollTop = macOutput.parentElement.scrollHeight;
            macInput.disabled = false;
            macInput.focus();
          }
        }, REDUCED_MOTION ? 10 : 120);
      } else {
        setTimeout(function () { macInput.focus(); }, 60);
      }
    }

    function closeTerminal() {
      terminal.classList.remove('open');
      terminal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
      if (restorePill) restorePill.hidden = true;
      if (bootInterval) {
        clearInterval(bootInterval);
        bootInterval = null;
        macInput.disabled = false;
      }
      if (lastFocused && typeof lastFocused.focus === 'function') {
        lastFocused.focus();
      }
    }

    function minimizeTerminal() {
      terminal.classList.remove('open');
      terminal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
      if (restorePill) restorePill.hidden = false;
    }

    function maximizeTerminal() {
      macWin.classList.toggle('is-maximized');
      setTimeout(function () { termMatrix.resize(); }, 320);
      macInput.focus();
    }

    if (closeBtn) closeBtn.addEventListener('click', closeTerminal);
    if (minBtn) minBtn.addEventListener('click', minimizeTerminal);
    if (maxBtn) maxBtn.addEventListener('click', maximizeTerminal);
    if (restorePill) restorePill.addEventListener('click', function () { openTerminal(restorePill); });
    terminal.addEventListener('click', function (e) {
      if (e.target === terminal) closeTerminal();
    });

    var CMD_LIST = [
      'help', 'whoami', 'links', 'clear', 'date', 'ls', 'cat',
      'neofetch', 'coffee', 'hack', 'matrix', 'retro',
      'cats', 'meow', 'neko',
      'pacman', 'sudo', 'currentlyreading', 'exit'
    ];
    var FILE_LIST = ['about.md', 'books.txt', 'top_secret.txt'];

    macInput.addEventListener('keydown', function (e) {
      if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        var trimmed = macInput.value.trimStart().toLowerCase();
        if (!trimmed) return;
        var parts = trimmed.split(/\s+/);
        var match = null;
        if (parts.length === 1) {
          match = CMD_LIST.find(function (c) { return c.indexOf(parts[0]) === 0; });
          if (match) macInput.value = match;
        } else if (parts[0] === 'cat' && parts.length === 2) {
          match = FILE_LIST.find(function (f) { return f.indexOf(parts[1]) === 0; });
          if (match) macInput.value = 'cat ' + match;
        }
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!cmdHistory.length) return;
        historyIdx = historyIdx === -1 ? cmdHistory.length - 1 : Math.max(0, historyIdx - 1);
        macInput.value = cmdHistory[historyIdx] || '';
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (historyIdx === -1) return;
        if (historyIdx < cmdHistory.length - 1) {
          historyIdx++;
          macInput.value = cmdHistory[historyIdx];
        } else {
          historyIdx = -1;
          macInput.value = '';
        }
      }
    });

    function getBooks() {
      if (APP_DATA && Array.isArray(APP_DATA.books)) return APP_DATA.books;
      return ['Aqeedah Al-Wastiyyah', 'Kitab At Tawheed'];
    }

    var commands = {
      help: function () {
        return 'Available commands:\n' +
          '  <span class="term-green">whoami</span>           - Display bio\n' +
          '  <span class="term-green">links</span>            - List social profiles\n' +
          '  <span class="term-green">ls</span> / <span class="term-green">cat &lt;file&gt;</span> - Browse virtual files\n' +
          '  <span class="term-green">neofetch</span>         - System information\n' +
          '  <span class="term-green">matrix</span>           - Toggle terminal matrix rain\n' +
          '  <span class="term-green">cats</span> / <span class="term-green">meow</span>      - Summon a pixel cat parade\n' +
          '  <span class="term-green">neko</span>             - Toggle cursor companion cat\n' +
          '  <span class="term-green">retro</span>            - Toggle page-wide CRT scanlines\n' +
          '  <span class="term-green">coffee</span>           - Brew a cup of coffee\n' +
          '  <span class="term-green">hack</span>             - Initiate mainframe bypass\n' +
          '  <span class="term-green">pacman -S &lt;pkg&gt;</span>  - Arch package install sim\n' +
          '  <span class="term-green">currentlyreading</span> - Random book from shelf\n' +
          '  <span class="term-green">sudo su</span>          - Elevate privileges\n' +
          '  <span class="term-green">date</span> / <span class="term-green">clear</span> / <span class="term-green">exit</span>';
      },
      whoami: function () {
        var bioEl = document.getElementById('profile-bio');
        return escapeHtml(bioEl ? bioEl.textContent.trim() : 'Shahzeb Faisal');
      },
      currentlyreading: function () {
        var books = getBooks();
        var book = books[Math.floor(Math.random() * books.length)];
        return 'Currently reading:\n<span class="term-yellow">' + escapeHtml(book) + '</span>';
      },
      retro: function () {
        var on = document.documentElement.classList.toggle('retro-mode');
        showToast(on ? 'Retro CRT overlay enabled' : 'Retro CRT overlay disabled', 'info', 2200);
        return on
          ? '<span class="term-green">Retro CRT mode enabled across page.</span>'
          : '<span class="term-yellow">Retro CRT mode disabled.</span>';
      },
      matrix: function () {
        if (REDUCED_MOTION) {
          return '<span class="term-yellow">Matrix animation disabled due to prefers-reduced-motion.</span>';
        }
        var on = termMatrix.toggle();
        return on
          ? '<span class="term-green">Matrix rain active inside terminal. Run `matrix` again to stop.</span>'
          : '<span class="term-yellow">Matrix rain stopped.</span>';
      },
      cats: function () {
        if (window.sfCatParty) window.sfCatParty(18);
        var count = window.sfGetPetCount ? window.sfGetPetCount() : 0;
        return '<span class="term-magenta">(=^･ω･^=) Summoning 18 pixel cats!</span> (Pets this session: ' + count + ')';
      },
      meow: function () {
        if (window.sfCatParty) window.sfCatParty(10);
        return '<span class="term-cyan">meow! mrrp! purr~ nya~</span>';
      },
      neko: function () {
        if (!window.sfToggleNeko) return 'Neko unavailable.';
        var on = window.sfToggleNeko();
        return on
          ? '<span class="term-green">Cursor companion cat enabled.</span>'
          : '<span class="term-yellow">Cursor companion cat hidden.</span>';
      },
      pacman: function (el, args) {
        if (args.length < 3 || args[1] !== '-s') {
          return 'error: no operation specified\nUsage: pacman -S &lt;package&gt;';
        }
        var pkg = escapeHtml(args[2]);
        var steps = [
          'resolving dependencies...',
          'looking for conflicting packages...',
          'Packages (1) ' + pkg + '-1.0.0',
          'Total Installed Size:  2.45 MiB',
          ':: Proceed with installation? [Y/n] Y',
          '(1/1) checking keys in keyring       [####################] 100%',
          '(1/1) installing ' + pkg + '           [####################] 100%',
          '<span class="term-green">Successfully installed ' + pkg + '.</span>'
        ];
        var i = 0;
        el.innerHTML = steps[0];
        var iv = setInterval(function () {
          i++;
          if (i >= steps.length) clearInterval(iv);
          else {
            el.innerHTML += '\n' + steps[i];
            el.parentElement.scrollTop = el.parentElement.scrollHeight;
          }
        }, 220);
        return null;
      },
      links: function () {
        if (!APP_DATA || !Array.isArray(APP_DATA.links)) return 'No links loaded.';
        return APP_DATA.links.map(function (l) {
          return '<span class="term-cyan">' + escapeHtml(l.label) + '</span>: ' + escapeHtml(l.copyValue || l.href);
        }).join('\n');
      },
      date: function () { return escapeHtml(new Date().toString()); },
      ls: function () { return 'about.md  books.txt  <span class="term-red">top_secret.txt</span>'; },
      cat: function (el, args) {
        if (!args[1]) return 'cat: missing file operand\nTry: ls';
        var file = args[1];
        if (file === 'about.md') {
          return '# Shahzeb Faisal\nLahore, PK · O-Levels (LGS \'26 ✓) → Pursuing A-Levels (ISL \'28)\n' +
            escapeHtml((APP_DATA && APP_DATA.profile && APP_DATA.profile.bio) || '');
        }
        if (file === 'books.txt') {
          return getBooks().map(function (b, idx) {
            return '  ' + (idx + 1) + '. <span class="term-yellow">' + escapeHtml(b) + '</span>';
          }).join('\n');
        }
        if (file === 'top_secret.txt') {
          window.open('https://www.youtube.com/watch?v=amaB9lrgTvg', '_blank', 'noopener,noreferrer');
          return 'Opening highly classified document...';
        }
        return 'cat: ' + escapeHtml(file) + ': No such file or directory';
      },
      neofetch: function () {
        var ua = navigator.userAgent;
        var os = /Windows/i.test(ua) ? 'Windows' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Mac/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : 'Unknown';
        var ascii = [
          '  <span class="term-magenta">      /\\      </span>',
          '  <span class="term-magenta">     /  \\     </span>',
          '  <span class="term-magenta">    /\\   \\    </span>',
          '  <span class="term-blue">   /      \\   </span>',
          '  <span class="term-blue">  /   ,,   \\  </span>',
          '  <span class="term-cyan"> /   |  |  -\\ </span>',
          '  <span class="term-cyan">/_-\'\'    \'\'-_\\</span>'
        ];
        var info = [
          '<span class="term-green">' + (isRoot ? 'root' : 'guest') + '@shahzeb</span>',
          'OS: ' + escapeHtml(os),
          'Host: shahzebfaisal.com',
          'Shell: zsh 5.9',
          'Theme: Catppuccin Mocha',
          'Status: A-Levels @ ISL \'28',
          'UI: Neu + Glass · Cyber Glitch'
        ];
        var lines = [];
        for (var i = 0; i < 7; i++) lines.push(ascii[i] + '  ' + info[i]);
        return lines.join('\n');
      },
      coffee: function (el) {
        var frames = [
          'Brewing...\n[                ] 0%',
          'Brewing...\n[████            ] 25%',
          'Brewing...\n[████████        ] 50%',
          'Brewing...\n[████████████    ] 75%',
          'Brewing...\n[████████████████] 100%\nHere is your mocha! ☕'
        ];
        var i = 0;
        el.textContent = frames[0];
        var iv = setInterval(function () {
          i++;
          if (i >= frames.length) clearInterval(iv);
          else {
            el.textContent = frames[i];
            el.parentElement.scrollTop = el.parentElement.scrollHeight;
          }
        }, 320);
        return null;
      },
      hack: function (el) {
        var steps = [
          '<span class="term-green">Connecting to mainframe...</span>',
          '<span class="term-yellow">Bypassing security protocols...</span>',
          '<span class="term-red">Decrypting packets... [███████   ] 70%</span>',
          '<span class="term-red">Decrypting packets... [██████████] 100%</span>',
          '<span class="term-green">ACCESS GRANTED.</span> Welcome aboard.'
        ];
        var i = 0;
        el.innerHTML = steps[0];
        var iv = setInterval(function () {
          i++;
          if (i >= steps.length) clearInterval(iv);
          else {
            el.innerHTML += '\n' + steps[i];
            el.parentElement.scrollTop = el.parentElement.scrollHeight;
          }
        }, 420);
        return null;
      },
      sudo: function () {
        return '<span class="term-red">guest is not in the sudoers file. This incident will be reported.</span>';
      }
    };

    macForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var cmd = macInput.value.trim();

      if (awaitingSudo) {
        var sudoLine = document.createElement('div');
        sudoLine.textContent = '[sudo] password for guest: ' + (cmd ? '********' : '');
        macOutput.appendChild(sudoLine);

        if (cmd === 'root' || cmd === 'arch btw') {
          isRoot = true;
          macPromptText.innerHTML = '<span class="term-red">root@shahzeb #</span>';
        } else if (cmd !== '') {
          var errLine = document.createElement('div');
          errLine.textContent = 'Sorry, try again.';
          macOutput.appendChild(errLine);
        }

        if (cmd !== '') {
          awaitingSudo = false;
          macInput.type = 'text';
          macPromptText.style.display = 'inline';
        }
        updateStatusStrip();
        macInput.value = '';
        macOutput.parentElement.scrollTop = macOutput.parentElement.scrollHeight;
        return;
      }

      if (!cmd) return;
      cmdHistory.push(cmd);
      historyIdx = -1;

      var cmdLine = document.createElement('div');
      var promptSpan = document.createElement('span');
      promptSpan.className = 'mac-prompt';
      if (isRoot) promptSpan.innerHTML = '<span class="term-red">root@shahzeb #</span>';
      else promptSpan.textContent = 'guest@shahzeb ~ %';
      cmdLine.appendChild(promptSpan);
      cmdLine.appendChild(document.createTextNode(' ' + cmd));
      macOutput.appendChild(cmdLine);

      var lowerCmd = cmd.toLowerCase();
      var args = lowerCmd.split(/\s+/);
      var baseCmd = args[0];

      if (baseCmd === 'clear') {
        macOutput.innerHTML = '';
      } else if (baseCmd === 'exit') {
        if (isRoot) {
          isRoot = false;
          macPromptText.textContent = 'guest@shahzeb ~ %';
          updateStatusStrip();
        } else {
          closeTerminal();
        }
      } else if (lowerCmd === 'sudo su' || lowerCmd === 'sudo -i') {
        awaitingSudo = true;
        macInput.type = 'password';
        macPromptText.style.display = 'none';
        var sudoPrompt = document.createElement('div');
        sudoPrompt.textContent = '[sudo] password for guest: ';
        macOutput.appendChild(sudoPrompt);
        updateStatusStrip();
      } else if (lowerCmd === 'rm -rf /') {
        var warn = document.createElement('div');
        warn.innerHTML = '<span class="term-red">ERROR: Permission denied. Nice try.</span>';
        macOutput.appendChild(warn);
      } else {
        var response = document.createElement('div');
        macOutput.appendChild(response);
        var handler = commands[baseCmd];
        if (handler) {
          var out = handler(response, args);
          if (out) response.innerHTML = out;
        } else {
          response.textContent = 'zsh: command not found: ' + baseCmd;
        }
      }

      macInput.value = '';
      macOutput.parentElement.scrollTop = macOutput.parentElement.scrollHeight;
    });

    return { open: openTerminal, close: closeTerminal };
  }

  /* ------------------------------------------------------------------------
     Compulsory Boot Preloader (runs on all platforms & repeat loads)
     ------------------------------------------------------------------------ */

  var DEFAULT_PRELOADER_LINES = [
    { tag: 'TIME', t: '[    0.000000]', text: 'Linux version 6.9.12-arch1-1 (linux@archlinux) (gcc 14.1.1)' },
    { tag: 'TIME', t: '[    0.000412]', text: 'Command line: BOOT_IMAGE=/vmlinuz-linux root=UUID=8f9a2c-arch1 rw quiet' },
    { tag: 'TIME', t: '[    0.012840]', text: "x86/fpu: Supporting XSAVE feature 0x001: 'x87 floating point registers'" },
    { tag: 'TIME', t: '[    0.084120]', text: 'Memory: 32768MB available' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Started Initializing cgroups.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Created slice System Slice.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Mounted /boot/efi.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Reached target Local File Systems.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Started Load/Save Random Seed.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Started Apply Kernel Variables.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Started Network Time Synchronization.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Reached target System Initialization.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Started D-Bus System Message Bus.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Started Network Manager.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Reached target Network is Online.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Started User Login Management.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Started Arch Linux Keyring Sync.' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Reached target Graphical Interface.' },
    { tag: 'INFO', t: '[ INFO ]', text: 'Starting portfolio graphical session for shahzeb...' },
    { tag: 'OK',   t: '[  OK  ]', text: 'Environment ready. Launching UI.' }
  ];

  function runPreloader(lines, onComplete) {
    var overlay = document.getElementById('biometric-preloader');
    var termText = document.getElementById('preloader-text');
    var bootLines = (Array.isArray(lines) && lines.length) ? lines : DEFAULT_PRELOADER_LINES;

    if (!overlay || !termText) {
      if (overlay) overlay.remove();
      onComplete();
      return;
    }

    var done = false;
    var timer = null;

    function finish() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      overlay.classList.add('fade-out');
      setTimeout(function () {
        overlay.remove();
        document.body.style.overflow = '';
        onComplete();
      }, 450);
    }

    document.body.style.overflow = 'hidden';

    var idx = 0;
    function printNext() {
      if (done) return;
      if (idx < bootLines.length) {
        var item = bootLines[idx++];
        var lineEl = document.createElement('div');
        var tagSpan = document.createElement('span');
        tagSpan.className = item.tag === 'OK' ? 'boot-ok' : (item.tag === 'INFO' ? 'boot-info' : 'boot-time');
        tagSpan.textContent = item.t + ' ';
        lineEl.appendChild(tagSpan);
        lineEl.appendChild(document.createTextNode(item.text));
        termText.appendChild(lineEl);
        overlay.scrollTop = overlay.scrollHeight;
        timer = setTimeout(printNext, Math.floor(Math.random() * 18) + 12);
      } else {
        timer = setTimeout(finish, 260);
      }
    }
    printNext();
  }

  /* ------------------------------------------------------------------------
     Entrance Animations & Data Bootstrap
     ------------------------------------------------------------------------ */

  function triggerProfileEntrance() {
    var maxDelay = 0;
    document.querySelectorAll('.anim-ready').forEach(function (el) {
      var delay = parseInt(el.dataset.delay, 10) || 0;
      if (delay > maxDelay) maxDelay = delay;
      setTimeout(function () { el.classList.add('anim-in'); }, delay);
    });
    // Start Journey / Links / Contact / Footer reveals strictly AFTER the main profile card
    setTimeout(initScrollReveals, REDUCED_MOTION ? 0 : Math.max(300, maxDelay + 100));
  }

  function loadPortfolioData() {
    return fetch('./data.json', { cache: 'no-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .catch(function (err) {
        console.warn('Could not load data.json:', err);
        return null;
      });
  }

  function boot() {
    initAvatarFallback();
    initBioToggle();
    initContactForm();
    initScrollProgress();
    initDockTracking();

    document.querySelectorAll('.spotlight-card').forEach(registerSpotlight);
    document.querySelectorAll('.magnetic-target').forEach(function (el) {
      registerMagnetic(el, el.id === 'avatar-wrapper' ? 5 : 4);
    });

    initMacTerminal();

    // Clear stale theme/rice keys left over from earlier versions
    try {
      localStorage.removeItem('sf-theme');
      localStorage.removeItem('sf-rice');
    } catch (e) {}

    var preloaderStarted = false;
    function launchPreloader(lines) {
      if (preloaderStarted) return;
      preloaderStarted = true;
      runPreloader(lines, triggerProfileEntrance);
    }

    // Use data.json preloaderLines when available quickly, but never skip or stall on slow networks.
    var fallbackTimer = setTimeout(function () {
      launchPreloader(DEFAULT_PRELOADER_LINES);
    }, 350);

    loadPortfolioData().then(function (data) {
      clearTimeout(fallbackTimer);
      APP_DATA = data;
      if (data) {
        hydrateProfile(data.profile);
        renderAcademic(data.academic);
        renderLinks(data.links);
        renderInterestChips(data.interests);
      }
      launchPreloader(data && data.preloaderLines);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
