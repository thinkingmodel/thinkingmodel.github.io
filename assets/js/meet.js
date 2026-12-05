/* =========================================================
   MEET ABHINAV: story engine for /meet.html (9:16 story)

   One rule keeps it honest in both directions: scroll position
   is the single source of truth. Each chapter's ScrollTrigger
   reports a progress (0 to 1). From that number alone the engine
   decides which shot is on screen, where the camera sits, where
   each character stands, and which lines show. Scrolling back,
   jumping ahead or reloading on a #chapter link all land in the
   same state.

   Navigation (story bars, timeline, arrows, keys, drag) never sets
   state directly. It only moves the scroll position.
   ========================================================= */
(function () {
  'use strict';

  var root = document.getElementById('meet');
  if (!root) return;

  if (!window.gsap || !window.ScrollTrigger) {
    root.classList.add('is-static');
    root.querySelectorAll('.shot:first-child').forEach(function (s) { s.classList.add('is-current'); });
    return;
  }

  gsap.registerPlugin(ScrollTrigger);
  if (window.ScrollToPlugin) gsap.registerPlugin(ScrollToPlugin);

  var reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  var still = reduceMQ.matches || localStorage.getItem('meet-still') === '1';

  var sections = Array.prototype.slice.call(root.querySelectorAll('.ch'));
  var marks = Array.prototype.slice.call(root.querySelectorAll('.journey__mark'));
  var fillEl = root.querySelector('.journey__fill');
  var nowEl = root.querySelector('.journey__now');
  var liveEl = document.getElementById('meet-live');
  var stepBtns = root.querySelectorAll('.journey__step');
  var motionBtn = root.querySelector('.journey__motion');
  var track = root.querySelector('.journey__track');
  var active = -1;

  function num(v, d) { var n = parseFloat(v); return isNaN(n) ? d : n; }
  function byAt(a, b) { return a.at - b.at; }
  function all(el, sel) { return Array.prototype.slice.call(el.querySelectorAll(sel)); }

  function drawPaths(tl, els, from, to) {
    if (!els.length) return;
    var span = (to - from) / els.length;
    els.forEach(function (el, i) {
      tl.fromTo(el, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: span * 1.6, ease: 'none' }, from + i * span);
    });
  }

  /* ── Camera: slow pan and push on each photo for as long as it is on screen ──
     The pan is a GPU translate across the part of the photo that object-fit:
     cover crops away, so it moves in sub-pixels instead of repainting the image
     each frame (which is what made object-position pans judder). */
  function parsePos(str) {
    var m = String(str || '50% 50%').match(/(-?[\d.]+)%\s+(-?[\d.]+)%/);
    return m ? { x: +m[1] / 100, y: +m[2] / 100 } : { x: .5, y: .5 };
  }
  function panTo(img, pos, axis) {
    var box = img.parentNode, fw = box.clientWidth, fh = box.clientHeight;
    var nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh || !fw || !fh) return 0;
    var k = Math.max(fw / nw, fh / nh);
    var over = axis === 'x' ? nw * k - fw : nh * k - fh;
    return (.5 - pos[axis]) * over;
  }
  function cameraMoves(tl, shots) {
    shots.forEach(function (s, k) {
      if (!s.img) return;
      var start = Math.max(0, s.at - .04);
      var end = k + 1 < shots.length ? shots[k + 1].at + .04 : 1;
      var zoom = num(s.el.dataset.zoom, 1.08);
      var from = parsePos(s.el.dataset.from), to = parsePos(s.el.dataset.to);
      s.img.style.objectPosition = '50% 50%';
      tl.fromTo(s.img,
        { scale: 1, x: function () { return panTo(s.img, from, 'x'); }, y: function () { return panTo(s.img, from, 'y'); }, force3D: true },
        { scale: zoom, x: function () { return panTo(s.img, to, 'x'); }, y: function () { return panTo(s.img, to, 'y'); }, force3D: true, duration: end - start, ease: 'none' },
        start);
      /* sizes are only known once the photo has loaded */
      if (!s.img.complete) s.img.addEventListener('load', function () { remeasure(tl); }, { once: true });
    });
  }
  function remeasure(tl) {
    var p = tl.progress();
    tl.invalidate();
    tl.progress(p ? 0 : 1).progress(p);
  }

  /* ── Actors: walk on, move, walk off ── */
  var ENTER_FROM = {
    right: { xPercent: 45, yPercent: 0, rotate: 4 },
    left: { xPercent: -45, yPercent: 0, rotate: -4 },
    below: { xPercent: 0, yPercent: 14, rotate: 0 }
  };

  function actorMoves(tl, actors) {
    actors.forEach(function (a) {
      var from = ENTER_FROM[a.from] || ENTER_FROM.below;
      /* Centred on its x through gsap, which owns every transform on the actor */
      gsap.set(a.el, { xPercent: -50 });
      if (a.enter <= 0) {
        tl.set(a.el, { autoAlpha: 1 }, 0);
      } else {
        tl.fromTo(a.el,
          { autoAlpha: 0, xPercent: -50 + from.xPercent, yPercent: from.yPercent, rotate: from.rotate, scale: .9 },
          { autoAlpha: 1, xPercent: -50, yPercent: 0, rotate: 0, scale: 1, duration: .07, ease: 'back.out(1.5)' },
          a.enter);
      }
      a.moves.forEach(function (m) {
        tl.to(a.el, { left: m.x + '%', height: m.h + '%', duration: .08, ease: 'power3.inOut' }, m.at);
      });
      if (a.exit) {
        tl.to(a.el, { autoAlpha: 0, xPercent: -50 + from.xPercent, rotate: from.rotate, duration: .06, ease: 'power2.in' }, a.exit);
      }
    });
  }

  /* ── Chapter effects ── */
  var effects = {
    rewind: function (sec, tl) {
      tl.fromTo(sec.querySelector('.rewind'), { autoAlpha: 0 }, { autoAlpha: 1, duration: .08, ease: 'none' }, .8)
        .fromTo(sec.querySelector('.rewind__bars'), { xPercent: 0 }, { xPercent: 40, duration: .2, ease: 'none' }, .8)
        .fromTo(sec.querySelector('.rewind__label'), { scale: .86, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: .07 }, .82)
        .to(sec.querySelectorAll('.actor'), { x: 140, autoAlpha: 0, duration: .1, ease: 'power1.in', stagger: .02 }, .84)
        .to(sec.querySelectorAll('.ch-head, .ch-body'), { autoAlpha: 0, x: 40, duration: .1, ease: 'power1.in' }, .86)
        .to(sec.querySelector('.bubbles'), { autoAlpha: 0, duration: .06 }, .84);
    },

    /* Side quest: a game HUD. The wanted level climbs with every denial. */
    hud: function (sec, tl) {
      var on = all(sec, '.hud__star-on');
      tl.fromTo(sec.querySelector('.hud__toast'), { xPercent: -130, autoAlpha: 0 }, { xPercent: 0, autoAlpha: 1, duration: .05, ease: 'back.out(1.6)' }, .02)
        .to(sec.querySelector('.hud__toast'), { xPercent: -130, autoAlpha: 0, duration: .05, ease: 'power2.in' }, .3)
        .fromTo(sec.querySelector('.hud__wanted'), { autoAlpha: 0 }, { autoAlpha: 1, duration: .03 }, .48);
      [.5, .5, .6, .7, .7].forEach(function (at, k) {
        tl.fromTo(on[k], { autoAlpha: 0, scale: 2.2 }, { autoAlpha: 1, scale: 1, duration: .03, ease: 'back.out(2)' }, at + k * .012);
      });
      tl.fromTo(sec.querySelector('.hud__passed'), { autoAlpha: 0, scale: 1.5 }, { autoAlpha: 1, scale: 1, duration: .04, ease: 'back.out(1.8)' }, .86);
    },

    /* Intermission: a film-leader countdown, then the letterbox opens */
    cinema: function (sec, tl) {
      var numEl = sec.querySelector('.cine__num');
      var count = { v: 3.99 };
      tl.fromTo(sec.querySelector('.cine__leader'), { autoAlpha: 1 }, { autoAlpha: 0, duration: .03, ease: 'none' }, .12)
        .fromTo(sec.querySelector('.cine__sweep'), { rotation: 0 }, { rotation: 1080, svgOrigin: '100 100', duration: .12, ease: 'none' }, 0)
        .fromTo(count, { v: 3.99 }, {
          v: 1, duration: .12, ease: 'none',
          onUpdate: function () { numEl.textContent = Math.max(1, Math.floor(count.v)); }
        }, 0)
        .fromTo(sec.querySelectorAll('.cine__bar'), { scaleY: 0 }, { scaleY: 1, duration: .06, ease: 'power2.out' }, .12)
        .to(sec.querySelectorAll('.cine__bar'), { scaleY: 0, duration: .06, ease: 'power2.in' }, .94);
    },

    blueprint: function (sec, tl) {
      drawPaths(tl, all(sec, '.fx-gear .draw'), .02, .5);
      tl.fromTo(sec.querySelector('.fx-gear'), { rotate: -6, transformOrigin: '50% 40%' }, { rotate: 8, duration: 1, ease: 'none' }, 0);
      all(sec, '.fx-note').forEach(function (n, i) {
        tl.fromTo(n, { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: -14, duration: .34, ease: 'none' }, .1 + i * .13);
      });
      tl.fromTo(sec.querySelector('.set__grid'), { y: 0 }, { y: -40, duration: 1, ease: 'none' }, 0);
    },

    constellation: function (sec, tl) {
      var c = sec.querySelector('.fx-constellation');
      drawPaths(tl, all(c, '.draw'), .06, .3);
      tl.fromTo(c, { autoAlpha: .9 }, { autoAlpha: 0, duration: .05 }, .37);
      /* The 85K moment: counter climbs while the camera pans onto the Astromate panel */
      var numEl = sec.querySelector('.astro-count__num');
      var target = num(numEl && numEl.dataset.target, 85000);
      var counter = { v: 0 };
      tl.to(counter, {
        v: target, duration: .26, ease: 'power2.out',
        onUpdate: function () { numEl.textContent = Math.round(counter.v).toLocaleString('en-US'); }
      }, .44)
        .fromTo(sec.querySelector('.astro-count'), { scale: 1 }, { scale: 1.07, duration: .04, yoyo: true, repeat: 1, transformOrigin: 'left center' }, .7);
    },

    pixels: function (sec, tl) {
      /* Stars collapse into a pixel grid, the grid becomes a planet,
         a detector boxes it, then convolution layers stack up. */
      var g = sec.querySelector('.px-grid');
      var art = [
        '..............',
        '.....oooo.....',
        '...oooooooo...',
        '..oooOOoooooR.',
        '.ooOOooooooRR.',
        'RRRRRRRRRRRRR.',
        '.RRooooooRRoo.',
        '.oooooooRRooo.',
        '..ooooRRoooo..',
        '...RRRRooo....',
        '.....oooo.....',
        '..............'
      ];
      var colors = { o: '#c99a5a', O: '#f3dfb0', R: '#e8cf9c', '.': '#16143a' };
      var size = 22, ox = 40, oy = 60, NS = 'http://www.w3.org/2000/svg';
      var rects = [];
      art.forEach(function (row, y) {
        row.split('').forEach(function (ch, x) {
          var r = document.createElementNS(NS, 'rect');
          var px = ox + x * (size - 4), py = oy + y * (size - 4);
          r.setAttribute('x', px); r.setAttribute('y', py);
          r.setAttribute('width', size - 2); r.setAttribute('height', size - 2);
          r.setAttribute('rx', 2); r.setAttribute('fill', colors[ch]);
          r.dataset.x = px; r.dataset.y = py;
          g.appendChild(r);
          rects.push(r);
        });
      });
      rects.forEach(function (r) {
        tl.fromTo(r,
          { attr: { x: Math.random() * 420, y: Math.random() * 520 - 60 }, scale: .16, transformOrigin: 'center', fill: '#ffffff' },
          { attr: { x: +r.dataset.x, y: +r.dataset.y }, scale: 1, fill: r.getAttribute('fill'), duration: .2, ease: 'power2.inOut' },
          .04 + Math.random() * .08);
      });
      var kernel = sec.querySelector('.kernel');
      tl.fromTo(sec.querySelector('.detect'), { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: .06, ease: 'none' }, .3)
        .fromTo(sec.querySelector('.detect-label'), { autoAlpha: 0, y: 6 }, { autoAlpha: 1, y: 0, duration: .03 }, .35)
        .fromTo(kernel, { autoAlpha: 0, attr: { x: 40, y: 60 } }, { autoAlpha: 1, duration: .01 }, .36)
        .to(kernel, { keyframes: [
          { attr: { x: 224, y: 60 }, duration: .025 },
          { attr: { x: 40, y: 130 }, duration: .01 },
          { attr: { x: 224, y: 130 }, duration: .025 },
          { attr: { x: 40, y: 190 }, duration: .01 },
          { attr: { x: 224, y: 190 }, duration: .025 }
        ], ease: 'none' }, .37)
        .to(kernel, { autoAlpha: 0, duration: .01 }, .47);
      all(sec, '.conv').forEach(function (c, i) {
        tl.fromTo(c, { autoAlpha: 0, x: -24 }, { autoAlpha: .85, x: 0, duration: .03 }, .38 + i * .025);
      });
    }
  };

  /* ── Build chapter models from the DOM ── */
  /* Split narration into words so each line can write itself in */
  all(root, '.narr').forEach(function (p) {
    var words = p.textContent.trim().split(/\s+/);
    p.setAttribute('aria-label', p.textContent.trim());
    p.innerHTML = words.map(function (w, k) {
      return '<span class="w" aria-hidden="true" style="--w:' + k + '">' + w.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</span>';
    }).join(' ');
  });

  var chapters = sections.map(function (sec, i) {
    var slots = {};
    all(sec, '.beat[data-slot]').forEach(function (el) {
      var s = el.dataset.slot;
      (slots[s] = slots[s] || []).push({ el: el, at: num(el.dataset.at, 0), until: num(el.dataset.until, Infinity) });
    });
    Object.keys(slots).forEach(function (k) { slots[k].sort(byAt); });

    var shots = all(sec, '.shot').map(function (el) {
      return { el: el, at: num(el.dataset.at, 0), img: el.querySelector('.shot__img') };
    });

    var actors = all(sec, '.actor').map(function (el) {
      var moves = [];
      try { moves = JSON.parse(el.dataset.moves || '[]'); } catch (e) { moves = []; }
      return {
        el: el, who: el.dataset.who, from: el.dataset.from,
        enter: num(el.dataset.enter, 0), exit: num(el.dataset.exit, 0), moves: moves
      };
    });

    var tl = gsap.timeline({ paused: true });
    cameraMoves(tl, shots);
    actorMoves(tl, actors);
    var fx = effects[sec.dataset.fx];
    if (fx) fx(sec, tl);
    tl.set({}, {}, 1);   /* pad to exactly 1 so timeline progress == chapter progress */

    return {
      sec: sec, i: i, id: sec.id, title: sec.dataset.title,
      slots: slots, shots: shots, ambient: all(sec, '.ambient__layer'), shot: -1, tl: tl, p: 0,
      bars: all(sec, '.story-bar'),
      tabs: all(sec, '.facet-tab')
    };
  });

  /* ── Render one chapter at progress p. A pure function of p. ── */
  function render(ch, p) {
    ch.p = p;

    Object.keys(ch.slots).forEach(function (slot) {
      var list = ch.slots[slot], on = -1;
      for (var k = 0; k < list.length; k++) if (p >= list[k].at) on = k;
      list.forEach(function (b, k) { b.el.classList.toggle('is-on', k === on && p < b.until); });
      if (slot === 'facet') {
        var key = on >= 0 ? list[on].el.dataset.facet : '';
        var left = 0;
        ch.tabs.forEach(function (t) {
          t.setAttribute('aria-selected', t.dataset.facet === key ? 'true' : 'false');
          /* a tab only appears once its interest has been revealed */
          var seen = p >= num(t.dataset.gotoAt, 0);
          t.hidden = !seen;
          if (!seen) left++;
        });
        var more = ch.sec.querySelector('.facet-more');
        if (more) { more.hidden = !left; more.textContent = '+' + left + ' more'; }
      }
    });

    var cur = 0;
    for (var k = 0; k < ch.shots.length; k++) if (p >= ch.shots[k].at) cur = k;
    if (cur !== ch.shot) {
      ch.shot = cur;
      ch.shots.forEach(function (s, k) { s.el.classList.toggle('is-current', k === cur); });
      ch.ambient.forEach(function (a, k) { a.classList.toggle('is-current', k === cur); });
    }

    ch.bars.forEach(function (b, k) {
      b.style.setProperty('--f', k < ch.i ? 1 : k === ch.i ? p.toFixed(3) : 0);
    });

    if (still || reduceMQ.matches) {
      ch.tl.progress(p);
    } else {
      ch.target = p;   /* the follower below glides the timeline there */
    }

    if (ch.i === active) paintRail();
  }

  /* ── Active chapter: whichever section holds the middle of the screen ── */
  function findActive() {
    var mid = window.innerHeight / 2, best = 0;
    for (var i = 0; i < sections.length; i++) {
      if (sections[i].getBoundingClientRect().top <= mid) best = i;
    }
    return best;
  }

  function setActive(i) {
    if (i === active) return;
    active = i;
    var ch = chapters[i];
    root.dataset.active = ch.id;
    marks.forEach(function (m, k) {
      if (k === i) m.setAttribute('aria-current', 'step'); else m.removeAttribute('aria-current');
      m.classList.toggle('is-past', k < i);
    });
    stepBtns[0].disabled = i === 0;
    stepBtns[1].disabled = i === chapters.length - 1;
    var name = marks[i] && marks[i].querySelector('.journey__name');
    if (nowEl) nowEl.textContent = name ? name.textContent : ch.title;
    if (liveEl) liveEl.textContent = 'Chapter: ' + ch.title;
    if (history.replaceState) history.replaceState(null, '', i === 0 ? location.pathname : '#' + ch.id);
    paintRail();
  }

  function paintRail() {
    if (active < 0) return;
    var f = Math.min(1, (active + chapters[active].p) / (chapters.length - 1));
    fillEl.style.setProperty('--fill', f.toFixed(4));
  }

  /* ── Scroll triggers: one per chapter, plus one for the whole story ── */
  function topOffset() {
    return parseFloat(getComputedStyle(root).getPropertyValue('--story-top')) || 52;
  }

  chapters.forEach(function (ch) {
    ScrollTrigger.create({
      trigger: ch.sec,
      start: function () { return 'top ' + topOffset() + 'px'; },
      end: 'bottom bottom',
      onUpdate: function (self) { render(ch, self.progress); },
      onRefresh: function (self) { render(ch, self.progress); }
    });
  });

  ScrollTrigger.create({
    trigger: root,
    start: 'top bottom',
    end: 'bottom bottom',
    onToggle: function (self) { root.classList.toggle('is-live', self.isActive); },
    onUpdate: function () { setActive(findActive()); },
    onRefresh: function () { setActive(findActive()); }
  });

  /* ── Navigation: everything below only moves the scroll position ── */
  function chapterY(i, at) {
    var sec = sections[i];
    var start = sec.getBoundingClientRect().top + window.pageYOffset - topOffset();
    var span = sec.offsetHeight - (window.innerHeight - topOffset());
    return Math.round(start + Math.max(0, span) * (at || 0)) + 2;
  }

  function jumpTo(y) {
    window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    ScrollTrigger.update();
  }

  function glideTo(y, dur) {
    if (still || reduceMQ.matches || !window.ScrollToPlugin) { jumpTo(y); return; }
    gsap.to(window, { scrollTo: { y: y, autoKill: true }, duration: dur, ease: 'power2.inOut' });
  }

  var warping = false;
  function goTo(i, at) {
    i = Math.max(0, Math.min(chapters.length - 1, i));
    var y = chapterY(i, at);
    var dist = Math.abs(i - Math.max(active, 0));
    gsap.killTweensOf(window);
    if (still || reduceMQ.matches) { jumpTo(y); return; }
    if (dist > 1) {
      /* Far jump: fade through a warp instead of scrubbing every chapter in between */
      if (warping) return;
      warping = true;
      root.classList.add('is-warping');
      setTimeout(function () {
        jumpTo(y);
        setTimeout(function () { root.classList.remove('is-warping'); warping = false; }, 140);
      }, 260);
      return;
    }
    glideTo(y, 1.1);
  }

  root.addEventListener('click', function (e) {
    var t = e.target.closest('[data-goto], [data-step], [data-goto-at]');
    if (!t) return;
    if (t.hasAttribute('data-goto')) goTo(+t.dataset.goto, 0);
    else if (t.hasAttribute('data-step')) goTo(active + (+t.dataset.step), 0);
    else glideTo(chapterY(+t.closest('.ch').dataset.index, +t.dataset.gotoAt + .01), .8);
  });

  document.addEventListener('keydown', function (e) {
    if (!root.classList.contains('is-live')) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); goTo(active + 1, 0); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(active - 1, 0); }
  });

  /* Drag along the timeline to scrub the whole story */
  var dragging = false;
  function scrubTo(clientX) {
    var r = track.getBoundingClientRect();
    var f = Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * (chapters.length - 1);
    var i = Math.min(chapters.length - 1, Math.floor(f));
    jumpTo(chapterY(i, f - i));
  }
  track.addEventListener('pointerdown', function (e) {
    if (e.target.closest('.journey__mark')) return;
    dragging = true;
    track.classList.add('is-dragging');
    track.setPointerCapture(e.pointerId);
    gsap.killTweensOf(window);
    scrubTo(e.clientX);
  });
  track.addEventListener('pointermove', function (e) { if (dragging) scrubTo(e.clientX); });
  ['pointerup', 'pointercancel'].forEach(function (ev) {
    track.addEventListener(ev, function () { dragging = false; track.classList.remove('is-dragging'); });
  });

  /* ── Motion toggle ── */
  /* One continuous follower instead of a fresh tween per scroll event: the
     timeline eases toward where the scroll says it should be, frame-rate
     independent, so pans and pushes glide rather than lurch. */
  gsap.ticker.add(function (time, dt) {
    var k = 1 - Math.exp(-Math.min(dt, 100) / 140);
    chapters.forEach(function (ch) {
      if (ch.target == null) return;
      var cur = ch.tl.progress(), d = ch.target - cur;
      if (Math.abs(d) < .0004) { if (d) ch.tl.progress(ch.target); ch.target = null; return; }
      ch.tl.progress(cur + d * k);
    });
  });
  var resizeT;
  window.addEventListener('resize', function () {
    clearTimeout(resizeT);
    resizeT = setTimeout(function () { chapters.forEach(function (ch) { remeasure(ch.tl); }); }, 150);
  });

  function applyStill() {
    root.classList.toggle('is-still', still);
    motionBtn.setAttribute('aria-pressed', still ? 'true' : 'false');
    motionBtn.title = still ? 'Resume motion' : 'Pause motion';
  }
  motionBtn.addEventListener('click', function () {
    still = !still;
    localStorage.setItem('meet-still', still ? '1' : '0');
    applyStill();
    chapters.forEach(function (ch) { gsap.killTweensOf(ch.tl); ch.target = null; ch.tl.progress(ch.p); });
  });
  applyStill();

  /* ── Poke a character: a hop and a line of their own ── */
  var quips = {};
  ['young', 'present'].forEach(function (w) {
    try { quips[w] = JSON.parse(root.dataset['quips' + w.charAt(0).toUpperCase() + w.slice(1)] || '[]'); }
    catch (err) { quips[w] = []; }
  });
  var quipIdx = { young: 0, present: 0 };

  root.addEventListener('click', function (e) {
    var body = e.target.closest('.actor__body');
    if (!body) return;
    var actor = body.parentNode, who = actor.dataset.who, list = quips[who];
    if (!list || !list.length) return;
    var frame = actor.closest('.frame');
    var bubble = frame.querySelector('.bubble--quip');
    var speaking = frame.querySelector('.bubble--' + who + '.beat.is-on');
    bubble.classList.remove('bubble--young', 'bubble--present');
    bubble.classList.add('bubble--' + who);
    bubble.querySelector('.bubble__who').textContent = who === 'young' ? 'Young Abhinav' : 'Abhinav';
    bubble.querySelector('.bubble__text').textContent = list[quipIdx[who]++ % list.length];
    if (speaking) speaking.style.visibility = 'hidden';
    bubble.classList.add('is-on');
    if (!still) {
      actor.classList.remove('is-poked');
      void actor.offsetWidth;
      actor.classList.add('is-poked');
    }
    clearTimeout(actor._quipTimer);
    actor._quipTimer = setTimeout(function () {
      bubble.classList.remove('is-on');
      actor.classList.remove('is-poked');
      if (speaking) speaking.style.visibility = '';
    }, 2600);
  });

  /* ── Opening: the first frame arrives like a title sequence ── */
  function openingTitles() {
    if (still || reduceMQ.matches || active > 0) return;
    var first = sections[0];
    gsap.timeline({ defaults: { ease: 'expo.out' } })
      .from(first.querySelector('.frame-media'), { scale: .92, autoAlpha: 0, duration: 1.6 }, 0)
      .from(first.querySelectorAll('.actor__body'), { yPercent: 10, autoAlpha: 0, duration: 1.4 }, .35)
      .from(first.querySelectorAll('.ch-kicker, .ch-title, .ch-body'), { y: 30, autoAlpha: 0, duration: 1.2, stagger: .14 }, .2)
      .from(first.querySelector('.story-bars'), { autoAlpha: 0, duration: 1 }, .8);
  }


  /* ── Autoplay: the story plays itself at reading pace ──
     The director advances the scroll position, so every animation still comes
     from scroll and rewinds exactly. Any deliberate input (wheel, touch, keys,
     the timeline, the story bars, dragging the scrollbar) takes over at once;
     play picks up again a moment after the reader lets go. The pause button
     stops it until pressed again, and holding the frame pauses it like a story. */
  var playBtns = all(root, '.play-btn');
  var playing = !reduceMQ.matches;   /* the reader's choice */
  var holding = false;               /* finger or mouse held on the frame */
  var userUntil = 0;                 /* reader has the wheel until this time */
  var started = false;
  var RESUME_MS = 2600;

  function readSecs(el) {
    var words = (el.textContent || '').trim().split(/\s+/).filter(Boolean).length;
    return words ? 1.7 + words / 3.2 : 0;
  }

  /* Pace map per chapter: keypoints at each beat or cut, and how long the
     segment after each keypoint should take to read. */
  chapters.forEach(function (ch) {
    var pts = {};
    function add(at, secs) {
      var k = Math.round(at * 1000);
      pts[k] = Math.max(pts[k] || 0, 0) + secs;
    }
    add(0, 1.2);
    all(ch.sec, '.beat[data-at]').forEach(function (el) {
      if (el.dataset.slot === 'hint') return;
      add(num(el.dataset.at, 0), readSecs(el));
    });
    ch.shots.forEach(function (s) { add(s.at, 1.6); });
    var keys = Object.keys(pts).map(Number).sort(function (a, b) { return a - b; });
    ch.pace = keys.map(function (k, j) {
      var from = k / 1000, to = j + 1 < keys.length ? keys[j + 1] / 1000 : 1;
      return { from: from, to: to, secs: Math.max(1.4, pts[k]) };
    }).filter(function (seg) { return seg.to > seg.from; });
    /* Linger on the last frame of every chapter before moving on */
    var last = ch.pace[ch.pace.length - 1];
    if (last) last.secs += 1.2;
  });

  function rateAt(ch, p) {
    for (var j = 0; j < ch.pace.length; j++) {
      var seg = ch.pace[j];
      if (p < seg.to || j === ch.pace.length - 1) return (seg.to - seg.from) / seg.secs;
    }
    return 1 / 8;
  }

  function exactY(i, p) {
    var sec = sections[i];
    var start = sec.getBoundingClientRect().top + window.pageYOffset - topOffset();
    var span = Math.max(0, sec.offsetHeight - (window.innerHeight - topOffset()));
    return start + span * p + 2;
  }

  function paintPlay() {
    var on = playing && !holding;
    root.classList.toggle('is-playing', on);
    playBtns.forEach(function (b) {
      b.setAttribute('aria-pressed', playing ? 'true' : 'false');
      b.setAttribute('aria-label', playing ? 'Pause the story' : 'Play the story');
      b.title = playing ? 'Pause (Space)' : 'Play (Space)';
    });
  }

  function takeWheel() { userUntil = performance.now() + RESUME_MS; }

  var cur = null, lastY = -1, lastT = 0;
  function tick(t) {
    requestAnimationFrame(tick);
    var dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0;
    lastT = t;
    var y = window.pageYOffset;
    /* Someone moved the page that wasn't us: the reader is driving */
    if (lastY >= 0 && Math.abs(y - lastY) > 3) { takeWheel(); cur = null; }
    lastY = -1;
    if (!started || !playing || holding || warping || t < userUntil || dragging) return;
    if (gsap.isTweening(window)) return;
    if (!cur) {
      var i = Math.max(0, active);
      cur = { i: i, p: Math.min(1, Math.max(0, chapters[i].p)) };
    }
    var ch = chapters[cur.i];
    cur.p += rateAt(ch, cur.p) * dt;
    if (cur.p >= 1) {
      if (cur.i >= chapters.length - 1) {   /* the end: stop on the last frame */
        cur.p = 1; playing = false; paintPlay();
      } else { cur.i += 1; cur.p = 0; }
    }
    var ny = exactY(cur.i, cur.p);
    window.scrollTo({ top: ny, left: 0, behavior: 'instant' });
    lastY = window.pageYOffset;
  }

  function setPlaying(on) {
    playing = on;
    userUntil = 0; cur = null;
    if (on && active === chapters.length - 1 && chapters[active].p > .97) goTo(0, 0);
    paintPlay();
  }

  playBtns.forEach(function (b) {
    b.addEventListener('click', function (e) { e.stopPropagation(); setPlaying(!playing); });
  });

  ['wheel', 'touchstart', 'touchmove'].forEach(function (ev) {
    window.addEventListener(ev, function (e) {
      if (e.target.closest && e.target.closest('.play-btn')) return;
      takeWheel(); cur = null;
    }, { passive: true });
  });
  document.addEventListener('keydown', function (e) {
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === ' ' && root.classList.contains('is-live')) {
      e.preventDefault(); setPlaying(!playing); return;
    }
    if (/^(Arrow|Page|Home|End)/.test(e.key)) { takeWheel(); cur = null; }
  });
  root.addEventListener('click', function (e) {
    if (e.target.closest('[data-goto], [data-step], [data-goto-at], .journey__track')) { takeWheel(); cur = null; }
  }, true);

  /* Hold the frame to pause, like a story; let go to carry on */
  var holdTimer = null;
  root.addEventListener('pointerdown', function (e) {
    if (!e.target.closest('.frame') || e.target.closest('a, button')) return;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(function () { holding = true; paintPlay(); }, 180);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
    root.addEventListener(ev, function () {
      clearTimeout(holdTimer);
      if (holding) { holding = false; userUntil = 0; cur = null; paintPlay(); }
    });
  });

  paintPlay();
  requestAnimationFrame(tick);

  /* ── Start: honour a #chapter link, otherwise begin at the top ── */
  window.addEventListener('load', function () {
    ScrollTrigger.refresh();
    var id = location.hash.slice(1);
    var idx = chapters.findIndex(function (c) { return c.id === id; });
    if (idx > 0) jumpTo(chapterY(idx, 0));
    else openingTitles();
    /* Let the opening titles land before the story starts to roll */
    setTimeout(function () { started = true; cur = null; lastY = -1; }, idx > 0 ? 900 : 2600);
  });
})();
