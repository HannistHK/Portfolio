/* ==========================================================================
   Secret Caty Portfolio (/cats) — Hanging & Perched Pixel Cats Engine
   Crisp integer-grid SVG pixel art in Catppuccin Mocha palettes
   ========================================================================== */

(function () {
  'use strict';

  var REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var IS_COARSE = window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches;

  /* ------------------------------------------------------------------------
     Catppuccin Mocha Coat Palettes
     Slots: O=outline, B=body, S=patch/stripe, W=cream/white, P=pink, E=eye, R=blush
     ------------------------------------------------------------------------ */
  var COATS = {
    mauve:    { O: '#11111b', B: '#cba6f7', S: '#9370db', W: '#f5f0ff', P: '#f5c2e7', E: '#11111b', R: '#eba0ac' },
    pink:     { O: '#11111b', B: '#f5c2e7', S: '#eba0ac', W: '#fff5fb', P: '#f38ba8', E: '#11111b', R: '#f38ba8' },
    peach:    { O: '#11111b', B: '#fab387', S: '#e68a5c', W: '#fff6ef', P: '#f5c2e7', E: '#11111b', R: '#f38ba8' },
    sky:      { O: '#11111b', B: '#89dceb', S: '#74c7ec', W: '#effaff', P: '#f5c2e7', E: '#11111b', R: '#f5c2e7' },
    lavender: { O: '#11111b', B: '#b4befe', S: '#89b4fa', W: '#f0f3ff', P: '#f5c2e7', E: '#11111b', R: '#f5c2e7' },
    cream:    { O: '#11111b', B: '#f9e2af', S: '#fab387', W: '#fffdf5', P: '#f5c2e7', E: '#11111b', R: '#f38ba8' },
    calico:   { O: '#11111b', B: '#cdd6f4', S: '#fab387', W: '#ffffff', P: '#f5c2e7', E: '#11111b', R: '#f38ba8' },
    void:     { O: '#0a0a12', B: '#181825', S: '#313244', W: '#45475a', P: '#f5c2e7', E: '#a6e3a1', R: '#cba6f7' },
    mint:     { O: '#11111b', B: '#a6e3a1', S: '#94e2d5', W: '#f2fff5', P: '#f5c2e7', E: '#11111b', R: '#f5c2e7' }
  };

  /* ------------------------------------------------------------------------
     Hand-crafted Pixel Matrices (every row exact equal width)
     ------------------------------------------------------------------------ */

  var SIT_A = [
    '..OO....OO......',
    '.OBBO..OBBO.....',
    '.OBPBOOBPBO.....',
    '.OBBBBBBBBO.....',
    '.OBEBBBBEBO.....',
    '.OBRBPPBRBO.....',
    '..OBBWWBBO...O..',
    '..OBWWWWBO..OBO.',
    '.OBBWWWWBBO.OBO.',
    '.OBBSWWSSBOOBO..',
    '.OBBBBBBBBOBO...',
    '.OBBBBBBBBOO....',
    '..OOWWOOWWO.....',
    '...OO..OO.......'
  ];

  var SIT_B = [
    '..OO....OO......',
    '.OBBO..OBBO.....',
    '.OBPBOOBPBO.....',
    '.OBBBBBBBBO.....',
    '.OBEBBBBEBO.....',
    '.OBRBPPBRBO.....',
    '..OBBWWBBO....O.',
    '..OBWWWWBO...OBO',
    '.OBBWWWWBBO..OBO',
    '.OBBSWWSSBO.OBO.',
    '.OBBBBBBBBOBBO..',
    '.OBBBBBBBBOO....',
    '..OOWWOOWWO.....',
    '...OO..OO.......'
  ];

  var SIT_BLINK = [
    '..OO....OO......',
    '.OBBO..OBBO.....',
    '.OBPBOOBPBO.....',
    '.OBBBBBBBBO.....',
    '.OBOBBBBOBO.....',
    '.OBRBPPBRBO.....',
    '..OBBWWBBO...O..',
    '..OBWWWWBO..OBO.',
    '.OBBWWWWBBO.OBO.',
    '.OBBSWWSSBOOBO..',
    '.OBBBBBBBBOBO...',
    '.OBBBBBBBBOO....',
    '..OOWWOOWWO.....',
    '...OO..OO.......'
  ];

  // Draped cat resting directly on top of the circular PFP ring! (16x11)
  var DRAPE_A = [
    '...OO....OO.....',
    '..OBBO..OBBO....',
    '..OBPBOOBPBO....',
    '..OBBBBBBBBO..O.',
    '..OBEBBBBEBO.OBO',
    '..OBRBPPBRBO.OBO',
    '..OBBBBBBBBOBBO.',
    '.OOWWBBBBBWWO...',
    '.OWWWOOOOOWWWO..',
    '..OO......OOO...',
    '................'
  ];

  var DRAPE_B = [
    '...OO....OO.....',
    '..OBBO..OBBO....',
    '..OBPBOOBPBO....',
    '..OBBBBBBBBO...O',
    '..OBEBBBBEBO..OB',
    '..OBRBPPBRBO.OBO',
    '..OBBBBBBBBOBBO.',
    '.OOWWBBBBBWWO...',
    '.OWWWOOOOOWWWO..',
    '..OO......OOO...',
    '................'
  ];

  var DRAPE_BLINK = [
    '...OO....OO.....',
    '..OBBO..OBBO....',
    '..OBPBOOBPBO....',
    '..OBBBBBBBBO..O.',
    '..OBOBBBBOBO.OBO',
    '..OBRBPPBRBO.OBO',
    '..OBBBBBBBBOBBO.',
    '.OOWWBBBBBWWO...',
    '.OWWWOOOOOWWWO..',
    '..OO......OOO...',
    '................'
  ];

  // Hanging / dangling cat clinging by front paws! (14x14)
  var HANG_A = [
    '.OOWW....WWOO.',
    '.OWBWO..OWBWO.',
    '..OBBO..OBBO..',
    '..OBPBOOBPBO..',
    '..OBBBBBBBBO..',
    '..OBEBBBBEBO..',
    '..OBRBPPBRBO..',
    '...OBBWWBBO...',
    '...OBWWWWBO...',
    '...OBSWWSBO...',
    '...OBBBBBBOO..',
    '...OBBOOBBBO..',
    '...OWW..WWOBO.',
    '....OO..OO.OO.'
  ];

  var HANG_B = [
    '.OOWW....WWOO.',
    '.OWBWO..OWBWO.',
    '..OBBO..OBBO..',
    '..OBPBOOBPBO..',
    '..OBBBBBBBBO..',
    '..OBEBBBBEBO..',
    '..OBRBPPBRBO..',
    '...OBBWWBBO...',
    '...OBWWWWBO...',
    '...OBSWWSBO...',
    '..OOBBBBBBO...',
    '.OBBBOOBBBO...',
    '.OBOWW..WWO...',
    '.OO.OO..OO....'
  ];

  var HANG_BLINK = [
    '.OOWW....WWOO.',
    '.OWBWO..OWBWO.',
    '..OBBO..OBBO..',
    '..OBPBOOBPBO..',
    '..OBBBBBBBBO..',
    '..OBOBBBBOBO..',
    '..OBRBPPBRBO..',
    '...OBBWWBBO...',
    '...OBWWWWBO...',
    '...OBSWWSBO...',
    '...OBBBBBBOO..',
    '...OBBOOBBBO..',
    '...OWW..WWOBO.',
    '....OO..OO.OO.'
  ];

  // Sleeping curled loaf cat, 16x10
  var LOAF_A = [
    '....OO...OO.....',
    '...OBBO.OBBO....',
    '...OBPBOOBPBO...',
    '..OBBBBBBBBBBO..',
    '.OBBOBBBBBOBBBO.',
    'OBBBRBPPBRBSBBBO',
    'OBSSBBBBBBBBBBBO',
    'OBBBBBWWWWBBBSBO',
    '.OOWWOOOOOOWWOO.',
    '..OOOOOOOOOOOO..'
  ];

  var LOAF_B = [
    '................',
    '....OO...OO.....',
    '...OBBO.OBBO....',
    '...OBPBOOBPBO...',
    '..OBBBBBBBBBBO..',
    '.OBBOBBBBBOBBBO.',
    'OBBBRBPPBRBSBBBO',
    'OBSSBBBBBBBBBBBO',
    '.OOWWOOOOOOWWOO.',
    '..OOOOOOOOOOOO..'
  ];

  // Peeking cat gripping top edge of card, 14x9
  var PEEK_A = [
    '..OO....OO....',
    '.OBBO..OBBO...',
    '.OBPBOOBPBO...',
    '.OBBBBBBBBO...',
    '.OBEBBBBEBO...',
    '.OBRBPPBRBO...',
    'OOWWOBBBOWWO..',
    'OWWWOBBBOWWWO.',
    '.OOOOOOOOOOOO.'
  ];

  var PEEK_BLINK = [
    '..OO....OO....',
    '.OBBO..OBBO...',
    '.OBPBOOBPBO...',
    '.OBBBBBBBBO...',
    '.OBOBBBBOBO...',
    '.OBRBPPBRBO...',
    'OOWWOBBBOWWO..',
    'OWWWOBBBOWWWO.',
    '.OOOOOOOOOOOO.'
  ];

  // Side-view trotting cat (for cursor companion neko only), 16x11
  var WALK_A = [
    '.OO......OO..OO.',
    'OBBO....OBPOOBPO',
    '.OBO...OBBBBBBBO',
    '..OBO..OBBBEBBBO',
    '..OBOOOOBBBBBPBO',
    '...OBSSBBBBBBBBO',
    '...OBBBBBWWWBBO.',
    '...OBBWBBBBBWBO.',
    '...OBOOB..OBOOB.',
    '...OO.OO..OO.OO.',
    '................'
  ];

  var WALK_B = [
    '.........OO..OO.',
    '.OO.....OBPOOBPO',
    'OBBO...OBBBBBBBO',
    '.OBO...OBBBEBBBO',
    '..OBOOOOBBBBBPBO',
    '...OBSSBBBBBBBBO',
    '...OBBBBBWWWBBO.',
    '...OBBWBBBBBWBO.',
    '....OBOB..OBOB..',
    '....OOOO..OOOO..',
    '................'
  ];

  var WALK_BLINK = [
    '.OO......OO..OO.',
    'OBBO....OBPOOBPO',
    '.OBO...OBBBBBBBO',
    '..OBO..OBBBOBBBO',
    '..OBOOOOBBBBBPBO',
    '...OBSSBBBBBBBBO',
    '...OBBBBBWWWBBO.',
    '...OBBWBBBBBWBO.',
    '...OBOOB..OBOOB.',
    '...OO.OO..OO.OO.',
    '................'
  ];

  var HEART_MATRIX = [
    '.PP.PP.',
    'PPPPPPP',
    'PWWPPPP',
    '.PPPPP.',
    '..PPP..',
    '...P...'
  ];

  /* ------------------------------------------------------------------------
     SVG Pixel Renderer
     ------------------------------------------------------------------------ */

  var SVG_NS = 'http://www.w3.org/2000/svg';

  function renderMatrixToSvg(matrix, palette, pixelSize) {
    var h = matrix.length;
    var w = matrix[0].length;
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.setAttribute('width', String(w * pixelSize));
    svg.setAttribute('height', String(h * pixelSize));
    svg.setAttribute('class', 'pixel-cat-svg');
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('aria-hidden', 'true');

    for (var y = 0; y < h; y++) {
      var row = matrix[y];
      for (var x = 0; x < row.length; x++) {
        var ch = row[x];
        if (ch === '.' || !palette[ch]) continue;
        var rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', String(x));
        rect.setAttribute('y', String(y));
        rect.setAttribute('width', '1');
        rect.setAttribute('height', '1');
        rect.setAttribute('fill', palette[ch]);
        svg.appendChild(rect);
      }
    }
    return svg;
  }

  /* ------------------------------------------------------------------------
     Pet / Boop Interactions + Hearts + Speech Bubbles
     ------------------------------------------------------------------------ */

  var MEOWS = ['meow!', 'mrrp!', 'purr~', 'nya~', 'prrrt!', ':3', 'mew!', 'pspsps?'];
  var petCount = 0;
  try { petCount = parseInt(sessionStorage.getItem('sf-cat-pets') || '0', 10) || 0; } catch (e) {}

  function spawnHeart(x, y) {
    var wrap = document.createElement('div');
    wrap.className = 'cat-heart';
    wrap.style.left = x + 'px';
    wrap.style.top = y + 'px';
    wrap.style.setProperty('--hx', (Math.random() * 28 - 14).toFixed(0) + 'px');
    wrap.appendChild(renderMatrixToSvg(HEART_MATRIX, { P: '#f5c2e7', W: '#fff5fb' }, 2.2));
    document.body.appendChild(wrap);
    setTimeout(function () { wrap.remove(); }, 1000);
  }

  function spawnBubble(x, y, text) {
    var b = document.createElement('div');
    b.className = 'cat-bubble';
    b.textContent = text;
    b.style.left = x + 'px';
    b.style.top = (y - 10) + 'px';
    document.body.appendChild(b);
    setTimeout(function () { b.remove(); }, 1200);
  }

  function boopCat(el, customText) {
    petCount++;
    try { sessionStorage.setItem('sf-cat-pets', String(petCount)); } catch (e) {}

    el.classList.remove('is-booped');
    void el.offsetWidth;
    el.classList.add('is-booped');
    setTimeout(function () { el.classList.remove('is-booped'); }, 480);

    var r = el.getBoundingClientRect();
    var cx = r.left + r.width / 2;
    var cy = r.top;

    spawnHeart(cx, cy);
    spawnBubble(cx, cy, customText || MEOWS[Math.floor(Math.random() * MEOWS.length)]);

    if (petCount === 10 && window.sfShowToast) {
      window.sfShowToast('10 cats petted! You are officially cat-approved.', 'success', 3200);
    } else if (petCount === 25 && window.sfShowToast) {
      window.sfShowToast('25 pets! Achievement: Cat Whisperer', 'success', 3400);
    }
  }

  /* ------------------------------------------------------------------------
     Animated Sprite Builder
     ------------------------------------------------------------------------ */

  function createAnimatedCat(opts) {
    var coat = COATS[opts.coat] || COATS.mauve;
    var px = opts.px || 2.6;
    var type = opts.type || 'sit';
    var frameMap = {
      sit:   { idle: [SIT_A, SIT_B],     blink: SIT_BLINK,   interval: opts.interval || 480 },
      drape: { idle: [DRAPE_A, DRAPE_B], blink: DRAPE_BLINK, interval: opts.interval || 540 },
      hang:  { idle: [HANG_A, HANG_B],   blink: HANG_BLINK,  interval: opts.interval || 620 },
      loaf:  { idle: [LOAF_A, LOAF_B],   blink: LOAF_A,      interval: opts.interval || 1400 },
      peek:  { idle: [PEEK_A, PEEK_A],   blink: PEEK_BLINK,  interval: opts.interval || 650 },
      walk:  { idle: [WALK_A, WALK_B],   blink: WALK_BLINK,  interval: opts.interval || 170 }
    };
    var cfg = frameMap[type] || frameMap.sit;

    var el = document.createElement('div');
    el.className = 'pixel-cat ' + (opts.className || '');
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', opts.label || ('Pet the ' + opts.coat + ' pixel cat'));
    el.title = 'Click to pet!';

    var inner = document.createElement('div');
    var animClass = '';
    if (opts.swing) animClass = opts.swing;
    else if (type === 'loaf') animClass = 'cat-breathe';
    else if (type === 'sit') animClass = 'cat-bob';
    else if (type === 'hang') animClass = 'cat-swing';

    inner.className = 'cat-inner ' + animClass;
    if (opts.flip) inner.style.transform = 'scaleX(-1)';
    el.appendChild(inner);

    var renderedIdle = cfg.idle.map(function (m) { return renderMatrixToSvg(m, coat, px); });
    var renderedBlink = renderMatrixToSvg(cfg.blink, coat, px);
    var currentIdx = 0;

    function showSvg(svgNode) {
      while (inner.firstChild) inner.removeChild(inner.firstChild);
      inner.appendChild(svgNode);
    }
    showSvg(renderedIdle[0]);

    var isBlinking = false;
    if (!REDUCED_MOTION) {
      setInterval(function () {
        if (document.hidden || isBlinking) return;
        currentIdx = (currentIdx + 1) % renderedIdle.length;
        showSvg(renderedIdle[currentIdx]);
      }, cfg.interval);

      if (type !== 'loaf') {
        (function scheduleBlink() {
          setTimeout(function () {
            if (!document.hidden) {
              isBlinking = true;
              showSvg(renderedBlink);
              setTimeout(function () {
                isBlinking = false;
                showSvg(renderedIdle[currentIdx]);
              }, 160);
            }
            scheduleBlink();
          }, 2200 + Math.random() * 3800);
        })();
      }
    }

    if (opts.zzz) {
      var z1 = document.createElement('span');
      z1.className = 'cat-zzz';
      z1.setAttribute('aria-hidden', 'true');
      z1.textContent = 'z';
      var z2 = document.createElement('span');
      z2.className = 'cat-zzz cat-zzz--2';
      z2.setAttribute('aria-hidden', 'true');
      z2.textContent = 'Z';
      el.appendChild(z1);
      el.appendChild(z2);
    }

    el.addEventListener('click', function (e) {
      e.stopPropagation();
      e.preventDefault();
      boopCat(el, opts.meow);
    });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        boopCat(el, opts.meow);
      }
    });

    return {
      el: el,
      inner: inner,
      setFacing: function (right) { inner.style.transform = right ? 'scaleX(1)' : 'scaleX(-1)'; }
    };
  }

  /* ------------------------------------------------------------------------
     Mount Cats Hanging On Every Element (Including PFP Ring!)
     ------------------------------------------------------------------------ */

  function addPerch(targetEl, node) {
    if (!targetEl || !targetEl.parentNode) return;
    var anchor = targetEl.parentNode;
    if (anchor.classList.contains('cat-anchor')) {
      anchor.appendChild(node);
      return;
    }
    var wrap = document.createElement('div');
    wrap.className = 'cat-anchor';
    anchor.insertBefore(wrap, targetEl);
    wrap.appendChild(targetEl);
    wrap.appendChild(node);
  }

  function mountElementCats() {
    // 1. PFP Ring cat (draped right on top!)
    var avatarWrap = document.getElementById('avatar-wrapper');
    if (avatarWrap) {
      avatarWrap.appendChild(createAnimatedCat({
        type: 'drape', coat: 'mauve', px: 2.7,
        className: 'cat-perch cat-pfp--top', meow: 'comfy ring~'
      }).el);
    }

    // 2. Profile Card perched & bottom-hanging cats
    var profileCard = document.getElementById('profile');
    if (profileCard) {
      addPerch(profileCard, createAnimatedCat({ type: 'sit', coat: 'sky', px: 2.7, flip: true, className: 'cat-perch cat-perch--profile-right', meow: 'mrrp!' }).el);
      addPerch(profileCard, createAnimatedCat({ type: 'hang', coat: 'lavender', px: 2.5, swing: 'cat-swing', className: 'cat-perch cat-hang--profile-bl', meow: 'wheee!' }).el);
    }

    // 3. Name heading peeking cat
    var identity = document.querySelector('.profile-identity');
    if (identity) {
      identity.appendChild(createAnimatedCat({
        type: 'peek', coat: 'peach', px: 2.0,
        className: 'cat-perch cat-hang--name', meow: 'boop!'
      }).el);
    }

    // 4. Journey Timeline card (sleeping loaf + hanging sky cat!)
    var journeyCard = document.getElementById('timeline-card');
    if (journeyCard) {
      addPerch(journeyCard, createAnimatedCat({ type: 'loaf', coat: 'peach', px: 2.7, zzz: true, className: 'cat-perch cat-perch--timeline', meow: 'zzZ... meow' }).el);
      addPerch(journeyCard, createAnimatedCat({ type: 'hang', coat: 'pink', px: 2.45, swing: 'cat-swing', className: 'cat-perch cat-hang--timeline-bl', meow: 'study hard!' }).el);
    }

    // 5. Links featured & social grids (peeking + dangling off cards!)
    var linksFeat = document.getElementById('links-featured');
    if (linksFeat) {
      addPerch(linksFeat, createAnimatedCat({ type: 'peek', coat: 'calico', px: 2.6, className: 'cat-perch cat-perch--links-github', meow: 'hi :3' }).el);
      addPerch(linksFeat, createAnimatedCat({ type: 'hang', coat: 'lavender', px: 2.4, swing: 'cat-swing-slow', className: 'cat-perch cat-hang--links-linkedin', meow: 'meow!' }).el);
    }

    var linksSocial = document.getElementById('links-social');
    if (linksSocial) {
      addPerch(linksSocial, createAnimatedCat({ type: 'peek', coat: 'pink', px: 2.3, className: 'cat-perch cat-perch--links-social-top', meow: 'pspsps!' }).el);
      addPerch(linksSocial, createAnimatedCat({ type: 'hang', coat: 'void', px: 2.45, swing: 'cat-swing', className: 'cat-perch cat-hang--links-social-br', meow: '*stares*' }).el);
    }

    // 6. Contact Card & Submit Button cats
    var contactCard = document.querySelector('.contact-card');
    if (contactCard) {
      addPerch(contactCard, createAnimatedCat({ type: 'peek', coat: 'void', px: 2.6, className: 'cat-perch cat-perch--contact-tl', meow: '*blinks*' }).el);
      addPerch(contactCard, createAnimatedCat({ type: 'sit', coat: 'cream', px: 2.6, flip: true, className: 'cat-perch cat-perch--contact-tr', meow: 'purr~' }).el);
      addPerch(contactCard, createAnimatedCat({ type: 'hang', coat: 'mauve', px: 2.5, swing: 'cat-swing-slow', className: 'cat-perch cat-hang--contact-bl', meow: 'say hi!' }).el);
    }

    var submitBtn = document.getElementById('contact-submit');
    if (submitBtn && submitBtn.parentNode) {
      submitBtn.parentNode.appendChild(createAnimatedCat({
        type: 'hang', coat: 'mint', px: 2.35, swing: 'cat-swing-side',
        className: 'cat-perch cat-hang--submit', meow: 'send it!'
      }).el);
    }

    // 7. Floating Dock perched cat (cleanly on top rim!)
    var dock = document.getElementById('floating-dock');
    if (dock) {
      dock.appendChild(createAnimatedCat({
        type: 'sit', coat: 'cream', px: 2.35,
        className: 'cat-perch cat-perch--dock', meow: 'beep!'
      }).el);
    }
  }

  /* ------------------------------------------------------------------------
     Desktop Side-Margin Cats (Cushions + Little Hanging Bars!)
     ------------------------------------------------------------------------ */

  function mountSideCats(layer) {
    var spots = [
      { left: '4vw',  top: '20vh', type: 'hang', coat: 'pink',  px: 2.9, swing: 'cat-swing',      bar: true },
      { right: '4vw', top: '24vh', type: 'loaf', coat: 'cream', px: 3.1, zzz: true,               cushion: true },
      { left: '5vw',  top: '60vh', type: 'loaf', coat: 'mint',  px: 3.0, zzz: true,               cushion: true },
      { right: '5vw', top: '62vh', type: 'hang', coat: 'sky',   px: 2.9, swing: 'cat-swing-slow', bar: true }
    ];

    spots.forEach(function (s) {
      var holder = document.createElement('div');
      holder.className = 'side-cat';
      if (s.left) holder.style.left = s.left;
      if (s.right) holder.style.right = s.right;
      holder.style.top = s.top;

      if (s.bar) {
        var bar = document.createElement('div');
        bar.className = 'side-cat-bar';
        bar.setAttribute('aria-hidden', 'true');
        holder.appendChild(bar);
      }

      holder.appendChild(createAnimatedCat({
        type: s.type, coat: s.coat, px: s.px, swing: s.swing, flip: s.flip, zzz: s.zzz
      }).el);

      if (s.cushion) {
        var cushion = document.createElement('div');
        cushion.className = 'side-cat-cushion';
        cushion.setAttribute('aria-hidden', 'true');
        holder.appendChild(cushion);
      }
      layer.appendChild(holder);
    });
  }

  /* ------------------------------------------------------------------------
     Oneko-Style Cursor Companion Cat (Desktop Fine Pointer)
     ------------------------------------------------------------------------ */

  var nekoEnabled = true;
  var nekoEl = null;

  function mountNekoCat(layer) {
    if (REDUCED_MOTION || IS_COARSE) return;

    var cat = createAnimatedCat({
      type: 'walk', coat: 'calico', px: 2.3, interval: 170,
      className: 'neko-cat',
      label: 'Cursor companion pixel cat — click to pet!',
      meow: 'found u!'
    });
    nekoEl = cat.el;
    layer.appendChild(nekoEl);

    var isMobileWidth = function () {
      return window.innerWidth <= 768 || (window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches);
    };

    var nx = Math.max(80, window.innerWidth * 0.22);
    var ny = 120;
    var tx = nx;
    var ty = ny;

    function syncNekoVisibility() {
      var hidden = !nekoEnabled || isMobileWidth();
      nekoEl.style.display = hidden ? 'none' : '';
      nekoEl.setAttribute('aria-hidden', hidden ? 'true' : 'false');
    }
    syncNekoVisibility();
    window.addEventListener('resize', syncNekoVisibility, { passive: true });

    window.addEventListener('pointermove', function (e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      tx = e.clientX + 24;
      ty = e.clientY + 20;
    }, { passive: true });

    var speed = 135;
    var lastTs = performance.now();
    function follow(now) {
      var dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      if (nekoEnabled && !isMobileWidth() && !document.hidden) {
        var dx = tx - nx;
        var dy = ty - ny;
        var dist = Math.hypot(dx, dy);
        if (dist > 14) {
          var step = Math.min(dist, speed * dt);
          nx += (dx / dist) * step;
          ny += (dy / dist) * step;
          cat.setFacing(dx >= 0);
        }
        nekoEl.style.transform = 'translate3d(' + nx.toFixed(1) + 'px, ' + ny.toFixed(1) + 'px, 0)';
      }
      requestAnimationFrame(follow);
    }
    requestAnimationFrame(follow);
  }

  /* ------------------------------------------------------------------------
     Terminal Party Burst (`cats` / `meow` / `neko`)
     ------------------------------------------------------------------------ */

  function spawnCatParty(count) {
    if (REDUCED_MOTION) return;
    var n = count || 14;
    var coatKeys = Object.keys(COATS);
    var matrices = [SIT_A, HANG_A, DRAPE_A, LOAF_A, PEEK_A];
    for (var i = 0; i < n; i++) {
      var wrap = document.createElement('div');
      wrap.className = 'party-cat';
      wrap.style.left = (Math.random() * 94 + 2).toFixed(1) + 'vw';
      wrap.style.setProperty('--pdur', (2.1 + Math.random() * 1.8).toFixed(2) + 's');
      wrap.style.setProperty('--prot', (Math.random() * 720 - 360).toFixed(0) + 'deg');
      wrap.style.animationDelay = (Math.random() * 0.65).toFixed(2) + 's';
      var coat = COATS[coatKeys[Math.floor(Math.random() * coatKeys.length)]];
      var mat = matrices[Math.floor(Math.random() * matrices.length)];
      wrap.appendChild(renderMatrixToSvg(mat, coat, 2.8));
      document.body.appendChild(wrap);
      (function (el) {
        setTimeout(function () { el.remove(); }, 4600);
      })(wrap);
    }
  }

  window.sfCatParty = spawnCatParty;
  window.sfGetPetCount = function () { return petCount; };
  window.sfToggleNeko = function () {
    nekoEnabled = !nekoEnabled;
    if (nekoEl) nekoEl.style.display = nekoEnabled ? '' : 'none';
    return nekoEnabled;
  };

  /* ------------------------------------------------------------------------
     Init
     ------------------------------------------------------------------------ */

  function initCats() {
    var layer = document.createElement('div');
    layer.className = 'pixel-cats-layer';
    layer.id = 'pixel-cats-layer';
    document.body.appendChild(layer);

    mountElementCats();
    mountSideCats(layer);
    mountNekoCat(layer);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCats);
  } else {
    initCats();
  }
})();
