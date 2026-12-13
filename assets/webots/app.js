// Author: Xin Xia, Date: 12/13/2026
// Demos of the project page, drawn with the components of the DispatchPPO paper page (grid with UAV icons, movement arrows,
// destination dots, chart with threshold and alarm star). Replay: recorded Webots episodes (episodes.js).
// Threshold, Kalman filter and controller: illustrations that run in the browser (sim.js).
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', BLUE = '#4d96da', GRID = '#adb0b6', ABN = '#e59490', LINE = '#4b92c3', ICON = 'images/demo/drone.svg';
  var RM = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var q = function (id) { return document.getElementById(id); };
  function mk(t, a, p) { var e = document.createElementNS(NS, t); for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function clear(g) { while (g.firstChild) g.removeChild(g.firstChild); }
  function place(g, p, C) { g.style.transform = 'translate(' + p[1] * C + 'px,' + p[0] * C + 'px)'; }
  // grid of GX x GY locations with cell size C; layers from bottom to top: cells, tail, under, icons, over
  function gridSvg(svg, GX, GY, C) {
    var W = GX * C, H = GY * C, i;
    svg.setAttribute('viewBox', '-2 -2 ' + (W + 4) + ' ' + (H + 4));
    mk('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff' }, svg);
    var cells = mk('g', {}, svg), lines = mk('g', { stroke: GRID, 'stroke-width': 2 }, svg);
    for (i = 0; i <= GY; i++) mk('line', { x1: 0, y1: i * C, x2: W, y2: i * C }, lines);
    for (i = 0; i <= GX; i++) mk('line', { x1: i * C, y1: 0, x2: i * C, y2: H }, lines);
    var defs = mk('defs', {}, svg);
    [['b', BLUE], ['g', '#7d7d7d']].forEach(function (m) {
      var mm = mk('marker', { id: svg.id + '-' + m[0], viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 5.2, markerHeight: 5.2, orient: 'auto' }, defs);
      mk('path', { d: 'M1 1L9 5L1 9', fill: 'none', stroke: m[1], 'stroke-width': 1.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, mm);
    });
    return { defs: defs, cells: cells, tail: mk('g', {}, svg), under: mk('g', {}, svg), icons: mk('g', {}, svg), over: mk('g', {}, svg) };
  }
  function icon(L, svg, C, k) {                    // UAV icon, k = its diameter as a fraction of the cell
    k = k || 0.84;
    var id = svg.id + '-c' + L.icons.childNodes.length, cp = mk('clipPath', { id: id }, L.defs);
    mk('circle', { cx: C / 2, cy: C / 2, r: C * k / 2 }, cp);
    var g = mk('g', { 'class': 'pf-u' }, L.icons);
    mk('image', { href: ICON, x: C * (0.5 - k / 2), y: C * (0.5 - k / 2), width: C * k, height: C * k, 'clip-path': 'url(#' + id + ')' }, g);
    return g;
  }
  function arrow(L, svg, C, a, b, s, still) {      // from location a to location b (row, column), s = gap at the start
    var ax = a[1] * C + C / 2, ay = a[0] * C + C / 2, bx = b[1] * C + C / 2, by = b[0] * C + C / 2, dx = bx - ax, dy = by - ay, n = Math.sqrt(dx * dx + dy * dy), e = C * 0.2;
    if (n < s + e + 2) return null;
    var l = mk('line', { x1: ax + dx / n * s, y1: ay + dy / n * s, x2: bx - dx / n * e, y2: by - dy / n * e, stroke: BLUE, 'stroke-width': C * 0.05, 'stroke-linecap': 'round',
      'class': 'pf-ar' + (still ? ' still' : ''), 'marker-end': 'url(#' + svg.id + '-b)' }, L.under);
    l.style.transformOrigin = ax + 'px ' + ay + 'px';
    return l;
  }
  function dot(L, C, p, still) { return mk('circle', { cx: p[1] * C + C / 2, cy: p[0] * C + C / 2, r: C * 0.15, fill: BLUE, 'class': 'pf-dot' + (still ? ' still' : '') }, L.over); }
  function starPath(x, y) { var s = '', k, a, r; for (k = 0; k < 10; k++) { a = -Math.PI / 2 + k * Math.PI / 5; r = k % 2 ? 5 : 12; s += (k ? 'L' : 'M') + (x + r * Math.cos(a)).toFixed(1) + ' ' + (y + r * Math.sin(a)).toFixed(1); } return s + 'Z'; }
  function seg(root, key, val, cb) {
    var bs = [].slice.call(root.querySelectorAll('.pc-seg[data-k="' + key + '"] button'));
    function set(v) { bs.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-v') == String(v) ? 'true' : 'false'); }); }
    bs.forEach(function (b) { b.addEventListener('click', function () { if (!b.disabled) { set(b.getAttribute('data-v')); cb(b.getAttribute('data-v')); } }); });
    set(val);
    return { set: set, buttons: bs };
  }
  [].forEach.call(document.querySelectorAll('.jump a'), function (a) {
    a.addEventListener('click', function (ev) { var t = q(a.getAttribute('href').slice(1)); if (t) { ev.preventDefault(); t.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' }); } });
  });

  /* ---- replay of the recorded Webots episodes ---- */
  (function () {
    var el = q('rp'); if (!el) return;
    var G = 10, C = 50, K = G * G, TAIL = 7, STEP = 560, HOLD = 150, START = [0, 22, 44, 66, 99];
    var NAME = { ours: 'Ours', greedy: 'Greedy', random: 'Random', patrol: 'Patrolling', oracle: 'Oracle' };
    var COND = { nominal: '', gpskf: ' with GPS noise of 1 m and the Kalman filter', gpsraw: ' with GPS noise of 1 m and no Kalman filter', slow: ' with the slow PID gains and a decision every 2 s' };
    var svg = q('rp-grid'), ch = q('rp-chart'), range = q('rp-range'), play = q('rp-play');
    var st = { pol: 'ours', set: 'random', cond: 'nominal', ep: 0 }, D = null, V = null, timer = null, mv = null, now = 0;
    function rc(k) { return [Math.floor(k / G), k % G]; }
    /* build the figure for one episode D = {N, nu, threshold, alarm, T, anom[], pos[t][n] = location, seen[t][n], stat[t]} */
    function build() {
      clear(svg); clear(ch);
      var L = gridSvg(svg, G, G, C), N = D.N, T = D.T, i, uavs = [];
      var abn = D.anom.map(function (k) { return mk('rect', { x: (k % G) * C, y: Math.floor(k / G) * C, width: C, height: C, fill: ABN, opacity: 0, 'class': 'pf-ab' }, L.cells); });
      for (i = 0; i < N; i++) uavs.push(icon(L, svg, C));
      var x0 = 80, x1 = 540, y0 = 20, y1 = 344, top = Math.min(Math.max(D.threshold * 1.15, Math.max.apply(null, D.stat)), D.threshold * 2.5), ys = top > 42 ? 10 : 5, ymax = Math.ceil(top / ys) * ys + ys * 0.2, xs = T > 100 ? 20 : 10, xm = Math.max(xs, Math.ceil(T / xs) * xs);
      var X = function (t) { return x0 + t / xm * (x1 - x0); }, Y = function (v) { return y1 - Math.min(v, ymax) / ymax * (y1 - y0); };
      mk('rect', { x: 0, y: 0, width: 560, height: 410, fill: '#fff' }, ch);
      for (i = 0; i <= xm; i += xs) { mk('line', { x1: X(i), y1: y0, x2: X(i), y2: y1, stroke: '#e6e6e6' }, ch); mk('line', { x1: X(i), y1: y1, x2: X(i), y2: y1 + 6, stroke: '#000' }, ch); mk('text', { x: X(i), y: y1 + 24, 'text-anchor': 'middle', 'class': 'tk' }, ch).textContent = i; }
      for (i = 0; i < ymax; i += ys) { mk('line', { x1: x0, y1: Y(i), x2: x1, y2: Y(i), stroke: '#e6e6e6' }, ch); mk('line', { x1: x0 - 6, y1: Y(i), x2: x0, y2: Y(i), stroke: '#000' }, ch); mk('text', { x: x0 - 11, y: Y(i) + 5, 'text-anchor': 'end', 'class': 'tk' }, ch).textContent = i; }
      if (D.nu <= xm) mk('line', { x1: X(D.nu), y1: y0, x2: X(D.nu), y2: y1, stroke: '#6e6e6e', 'stroke-dasharray': '5 4', 'stroke-width': 1.4 }, ch);
      mk('line', { x1: x0, y1: Y(D.threshold), x2: x1, y2: Y(D.threshold), stroke: '#4d4d4d', 'stroke-width': 1.6 }, ch);
      var line = mk('path', { fill: 'none', stroke: LINE, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }, ch), dd = mk('g', { 'class': 'pf-dd', opacity: 0 }, ch);
      if (D.alarm && D.alarm > D.nu) {
        var by = y1 - 22, bx0 = X(D.nu), bx1 = X(D.alarm);
        mk('path', { d: 'M' + bx0 + ' ' + (by - 7) + 'V' + by + 'H' + bx1 + 'V' + (by - 7), fill: 'none', stroke: '#d62728', 'stroke-width': 1.8 }, dd);
        mk('text', { x: Math.max(x0 + 70, Math.min(x1 - 70, (bx0 + bx1) / 2)), y: by - 9, 'text-anchor': 'middle', 'class': 'dl' }, dd).textContent = 'detection delay';
      }
      var cur = mk('circle', { r: 4.5, fill: LINE }, ch), starG = mk('g', {}, ch), star = mk('path', { fill: '#ffa500', 'class': 'pf-star', d: starPath(0, 0) }, starG);
      if (D.alarm) starG.setAttribute('transform', 'translate(' + X(D.alarm) + ',' + Y(D.stat[D.alarm]) + ')');
      mk('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: 'none', stroke: '#000', 'stroke-width': 1.3 }, ch);
      var lg = mk('g', {}, ch);
      mk('rect', { x: x0 + 10, y: y0 + 10, width: 226, height: 56, fill: '#fff', stroke: '#cfcfcf', rx: 3 }, lg);
      mk('line', { x1: x0 + 20, y1: y0 + 27, x2: x0 + 56, y2: y0 + 27, stroke: '#6e6e6e', 'stroke-dasharray': '5 4', 'stroke-width': 1.4 }, lg); mk('text', { x: x0 + 66, y: y0 + 32, 'class': 'lg' }, lg).textContent = 'Change Point';
      mk('line', { x1: x0 + 20, y1: y0 + 49, x2: x0 + 56, y2: y0 + 49, stroke: '#4d4d4d', 'stroke-width': 1.6 }, lg); mk('text', { x: x0 + 66, y: y0 + 54, 'class': 'lg' }, lg).textContent = 'Detection Threshold';
      mk('text', { x: (x0 + x1) / 2, y: 400, 'text-anchor': 'middle', 'class': 'al' }, ch).textContent = 'Time step';
      mk('text', { x: 20, y: (y0 + y1) / 2, 'text-anchor': 'middle', 'class': 'al', transform: 'rotate(-90 20 ' + (y0 + y1) / 2 + ')' }, ch).textContent = 'Detection Statistic';
      var hit = mk('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: 'transparent', 'class': 'pf-hit' }, ch), drag = false;
      var fromX = function (e) { var r = hit.getBoundingClientRect(); return Math.round((e.clientX - r.left) / r.width * xm); };
      hit.addEventListener('pointerdown', function (e) { drag = true; try { hit.setPointerCapture(e.pointerId); } catch (_) { } scrub(fromX(e)); e.preventDefault(); });
      hit.addEventListener('pointermove', function (e) { if (drag) scrub(fromX(e)); });
      ['pointerup', 'pointercancel'].forEach(function (n) { hit.addEventListener(n, function () { drag = false; unscrub(); }); });
      function steps(n) { var d = 'M' + X(0).toFixed(1) + ' ' + Y(D.stat[0]).toFixed(1); for (var t = 1; t <= n; t++) d += 'H' + X(t).toFixed(1) + 'V' + Y(D.stat[t]).toFixed(1); return d; }
      V = { L: L, uavs: uavs, draw: function (t) {
        abn.forEach(function (r) { r.setAttribute('opacity', t >= D.nu ? 1 : 0); }); clear(L.under); clear(L.over); clear(L.tail);
        for (var n = 0; n < N; n++) {
          var p = rc(D.pos[t][n]); place(uavs[n], p, C);
          for (var k = Math.max(1, t - TAIL + 1); k <= t; k++) {
            var a = rc(D.pos[k - 1][n]), b = rc(D.pos[k][n]); if (a[0] == b[0] && a[1] == b[1]) continue;
            mk('line', { x1: a[1] * C + C / 2, y1: a[0] * C + C / 2, x2: b[1] * C + C / 2, y2: b[0] * C + C / 2, stroke: BLUE, 'stroke-width': 3, 'stroke-linecap': 'round', opacity: (0.08 + 0.3 * (k - (t - TAIL)) / TAIL).toFixed(2) }, L.tail);
          }
          if (t > 0 && D.seen[t][n] != D.pos[t][n]) mk('circle', { cx: p[1] * C + C / 2, cy: p[0] * C + C / 2, r: C * 0.45, 'class': 'dm-hit' }, L.over);
          if (t < T) { arrow(L, svg, C, p, rc(D.pos[t + 1][n]), C * 0.44); dot(L, C, rc(D.pos[t + 1][n])); }
        }
        line.setAttribute('d', steps(t)); cur.setAttribute('cx', X(t)); cur.setAttribute('cy', Y(D.stat[t]));
        var al = D.alarm && t >= D.alarm; star.classList.toggle('on', !!al); dd.setAttribute('opacity', al ? 1 : 0);
      } };
    }
    function status(t) {
      var s;
      if (D.alarm && t >= D.alarm) s = D.alarm < D.nu ? 'False alarm at time step ' + D.alarm + ': the threshold was exceeded before any anomaly occurred.' : 'Alarm triggered at time step ' + D.alarm + '. The detection delay is ' + (D.alarm - D.nu + 1) + ' time step' + (D.alarm == D.nu ? '' : 's') + '.';
      else if (t >= D.T) s = 'No alarm within ' + D.T + ' time steps.';
      else if (t < D.nu) s = 'No anomaly yet. The fleet keeps covering the region.';
      else s = 'Anomalies have been present at 5 locations for ' + (t - D.nu + 1) + ' time step' + (t == D.nu ? '' : 's') + '. The detection statistic increases as UAVs revisit them.';
      if (q('rp-status').textContent !== s) q('rp-status').textContent = s;
    }
    function draw(t) {
      t = Math.max(0, Math.min(D.T, t)); now = t; range.max = D.T; range.value = t; q('rp-t').textContent = t; V.draw(t); status(t); q('rp-step').textContent = t + ' / ' + D.T;
      q('rp-m').textContent = t < D.nu ? 'Locations visited so far: ' + D.vis[t] + ' of ' + K : 'UAVs on anomalies: ' + D.on[t] + ' of ' + D.N;
      q('rp-rt').textContent = st.cond == 'nominal' ? '' : 'Measurements at a wrong location in this time step: ' + D.wrong[t] + ' of ' + D.N;
    }
    function glide() { if (now >= D.T || RM) return; for (var n = 0; n < D.N; n++) place(V.uavs[n], rc(D.pos[now + 1][n]), C); }
    function stop() { if (timer) { clearInterval(timer); timer = null; } if (mv) { clearTimeout(mv); mv = null; } el.classList.remove('playing'); play.textContent = now >= D.T ? 'Replay' : 'Play'; draw(now); }
    function tick() { if (now >= D.T) { stop(); return; } draw(now + 1); if (now >= D.T) { stop(); return; } mv = setTimeout(glide, HOLD); }
    function start() {
      if (now >= D.T) draw(0);
      STEP = Math.max(200, Math.min(560, Math.round(42000 / Math.max(1, D.T)))); HOLD = Math.round(STEP * 0.26);
      el.style.setProperty('--gl', Math.round(STEP * 0.62) + 'ms'); el.classList.add('playing'); play.textContent = 'Pause'; mv = setTimeout(glide, HOLD); timer = setInterval(tick, STEP);
    }
    function scrub(t) { if (timer) stop(); el.classList.add('scrub'); draw(t); play.textContent = now >= D.T ? 'Replay' : 'Play'; }
    function unscrub() { el.classList.remove('scrub'); }
    play.addEventListener('click', function () { timer ? stop() : start(); });
    range.addEventListener('input', function () { scrub(+range.value); }); range.addEventListener('change', unscrub); range.addEventListener('pointerup', unscrub);
    /* one recorded episode: positions, observed locations and the statistic at every time step */
    function show() {
      if (timer) stop();
      var full = st.pol == 'ours' && st.set == 'random'; if (!full) st.cond = 'nominal';
      condSeg.set(st.cond); condSeg.buttons.forEach(function (b) { b.disabled = !full && b.getAttribute('data-v') != 'nominal'; });
      var e = window.EP[st.pol + '_' + st.set + '_' + st.cond][st.ep], T = e.stat.length, t, n, sn = {}, vc = 0;
      D = { N: 5, nu: e.nu, anom: e.anom, threshold: e.H, alarm: e.alarm, T: T, pos: [START], seen: [START], stat: [0].concat(e.stat), vis: [], on: [], wrong: [] };
      for (t = 0; t < T; t++) { D.pos.push(e.c.slice(t * 5, t * 5 + 5)); D.seen.push(e.s.slice(t * 5, t * 5 + 5)); }
      for (t = 0; t <= T; t++) { var c = 0, w = 0; for (n = 0; n < 5; n++) { var k = D.pos[t][n]; if (!sn[k]) { sn[k] = 1; vc++; } if (e.anom.indexOf(k) >= 0) c++; if (D.seen[t][n] != k) w++; } D.vis.push(vc); D.on.push(c); D.wrong.push(w); }
      q('rp-lw').hidden = st.cond == 'nominal';
      q('rp-ep').textContent = 'Episode ' + (st.ep + 1) + ' of 20';
      q('rp-note').textContent = 'Recorded Webots episode of ' + NAME[st.pol] + COND[st.cond] + '. Detection threshold ' + e.H.toFixed(2) + ', calibrated for this dispatch policy to the same false-alarm level as the other policies.';
      build(); draw(D.T); play.textContent = 'Replay';
    }
    seg(el, 'pol', st.pol, function (v) { st.pol = v; show(); });
    seg(el, 'set', st.set, function (v) { st.set = v; show(); });
    var condSeg = seg(el, 'cond', st.cond, function (v) { st.cond = v; show(); });
    q('rp-prev').addEventListener('click', function () { st.ep = (st.ep + 19) % 20; show(); });
    q('rp-next').addEventListener('click', function () { st.ep = (st.ep + 1) % 20; show(); });
    show();
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { es.forEach(function (e) { if (!e.isIntersecting && timer) stop(); }); }, { threshold: 0.35 }).observe(el.querySelector('.pf-panel'));
  })();

  /* ---- illustrations: a grid with its UAV and a chart beside it; they play while they are in view and start again ---- */
  function illustration(id, cfg) {
    var el = q(id); if (!el) return null;
    var timer = null, wait = null, S;
    function build() { S = cfg.init(); cfg.draw(S); }
    function tick() { cfg.step(S); cfg.draw(S); if (cfg.done(S)) { clearInterval(timer); timer = null; wait = setTimeout(function () { wait = null; build(); go(); }, 3200); } }
    function go() { if (RM) return; if (!timer && !wait) timer = setInterval(tick, cfg.ms); }
    function halt() { if (timer) { clearInterval(timer); timer = null; } if (wait) { clearTimeout(wait); wait = null; build(); } }
    function finish() { var n = 0; while (!cfg.done(S) && n++ < 5000) cfg.step(S); cfg.draw(S); }
    var seen = false;
    build(); if (RM) finish();
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { es.forEach(function (e) { seen = e.isIntersecting; if (seen) go(); else halt(); }); }, { threshold: 0.3 }).observe(el.querySelector('.pf-panel'));
    else { seen = true; go(); }
    document.addEventListener('visibilitychange', function () { if (document.hidden) halt(); else if (seen) go(); });
    return { restart: function () { if (timer) { clearInterval(timer); timer = null; } if (wait) { clearTimeout(wait); wait = null; } build(); if (RM) finish(); else if (seen) go(); } };
  }
  /* quantity against time; marks = horizontal lines, lines = curves ([x, y] points) with an optional alarm star */
  function thchart(ch, o) {
    var x0 = 64, x1 = 540, y0 = 14, y1 = 236, X = function (t) { return x0 + t / o.xmax * (x1 - x0); }, Y = function (v) { return y1 - Math.min(v, o.ymax) / o.ymax * (y1 - y0); }, i;
    clear(ch); mk('rect', { x: 0, y: 0, width: 560, height: 300, fill: '#fff' }, ch);
    for (i = 0; i <= o.xmax; i += o.xs) { mk('line', { x1: X(i), y1: y0, x2: X(i), y2: y1, stroke: '#e6e6e6' }, ch); mk('text', { x: X(i), y: y1 + 24, 'text-anchor': 'middle', 'class': 'tk' }, ch).textContent = i; }
    for (i = 0; i <= o.ymax + 1e-9; i += o.ys) { mk('line', { x1: x0, y1: Y(i), x2: x1, y2: Y(i), stroke: '#e6e6e6' }, ch); mk('text', { x: x0 - 10, y: Y(i) + 6, 'text-anchor': 'end', 'class': 'tk' }, ch).textContent = i; }
    if (o.change != null) { mk('line', { x1: X(o.change), y1: y0, x2: X(o.change), y2: y1, stroke: '#6e6e6e', 'stroke-dasharray': '5 4', 'stroke-width': 1.4 }, ch); mk('text', { x: X(o.change) - 6, y: y0 + 20, 'text-anchor': 'end', 'class': 'lg' }, ch).textContent = 'Change Point'; }
    o.marks.forEach(function (m) {
      var a = { x1: x0, y1: Y(m.y), x2: x1, y2: Y(m.y), stroke: '#4d4d4d', 'stroke-width': 1.6 }; if (m.dash) a['stroke-dasharray'] = '6 4';
      mk('line', a, ch); mk('text', { x: m.left ? x0 + 8 : x1 - 6, y: Y(m.y) + (m.below ? 20 : -8), 'text-anchor': m.left ? 'start' : 'end', 'class': 'lg' }, ch).textContent = m.label;
    });
    o.lines.forEach(function (l) {
      var d = '';
      l.pts.forEach(function (p) { d += (d ? (o.stairs ? 'H' + X(p[0]).toFixed(1) + 'V' : 'L' + X(p[0]).toFixed(1) + ' ') : 'M' + X(p[0]).toFixed(1) + ' ') + Y(p[1]).toFixed(1); });
      if (d) mk('path', { d: d, fill: 'none', stroke: LINE, 'stroke-width': 2.4, 'stroke-linejoin': 'round' }, ch);
      if (l.at != null) { mk('path', { d: starPath(X(l.at), Y(o.star)), fill: '#ffa500' }, ch); if (l.label) mk('text', { x: Math.max(x0 + 60, Math.min(X(l.at), x1 - 60)), y: Y(o.star) + 30, 'text-anchor': 'middle', 'class': 'lg' }, ch).textContent = l.label; }
    });
    mk('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: 'none', stroke: '#000', 'stroke-width': 1.3 }, ch);
    mk('text', { x: (x0 + x1) / 2, y: 292, 'text-anchor': 'middle', 'class': 'al' }, ch).textContent = o.xlab || 'Time step';
    mk('text', { x: 18, y: (y0 + y1) / 2, 'text-anchor': 'middle', 'class': 'al', transform: 'rotate(-90 18 ' + (y0 + y1) / 2 + ')' }, ch).textContent = o.ylab;
  }

  /* ---- threshold: one UAV measures the same location at every time step; the anomaly occurs at time step 40 ---- */
  (function () {
    if (!q('th')) return;
    var HS = [], v, NU = 40, T = 100, seed = 4, svg = q('th-grid'), stat = q('th-status');
    for (v = 1; v <= 7.001; v += 0.5) HS.push(v);
    function runLengths(shift, s) {                 // mean first time step at which the statistic reaches each threshold, 600 runs
      var r = Sim.rng(s), sum = HS.map(function () { return 0; });
      for (var rep = 0; rep < 600; rep++) {
        var sp = 0, sm = 0, t = 0, i = 0;
        while (i < HS.length && t < 200000) { t++; var x = r.normal() + shift; sp = Math.max(0, sp + x - 0.5); sm = Math.max(0, sm - x - 0.5); var w = Math.max(sp, sm); while (i < HS.length && w >= HS[i]) { sum[i] += t; i++; } }
      }
      return sum.map(function (a) { return a / 600; });
    }
    var arl0 = runLengths(0, 7), arl1 = null, lastShift = null;
    var L = gridSvg(svg, 3, 3, 50), abn = mk('rect', { x: 50, y: 50, width: 50, height: 50, fill: ABN, opacity: 0, 'class': 'pf-ab' }, L.cells);
    place(icon(L, svg, 50), [1, 1], 50);
    var demo = illustration('th', { ms: 70,
      init: function () {
        var H = +q('th-h').value, shift = +q('th-s').value, r = Sim.rng(seed++), sp = 0, sm = 0, h = [[0, 0]], al = null, t;
        if (shift !== lastShift) { arl1 = runLengths(shift, 11); lastShift = shift; }
        for (t = 1; t <= T && al === null; t++) { var x = r.normal() + (t >= NU ? shift : 0); sp = Math.max(0, sp + x - 0.5); sm = Math.max(0, sm - x - 0.5); h.push([t, Math.max(sp, sm)]); if (Math.max(sp, sm) >= H) al = t; }
        q('th-hv').textContent = H.toFixed(1);
        return { H: H, h: h, al: al, t: 0, i: HS.indexOf(H) };
      },
      step: function (S) { S.t++; },
      done: function (S) { return S.t >= S.h.length - 1; },
      draw: function (S) {
        var end = S.al !== null && S.t >= S.al, s;
        abn.setAttribute('opacity', S.t >= NU ? 1 : 0);
        thchart(q('th-chart'), { xmax: T, xs: 20, ymax: 12, ys: 3, ylab: 'Local Statistic', star: S.H, stairs: true, change: NU, marks: [{ y: S.H, label: 'Detection Threshold', left: true }],
          lines: [{ pts: S.h.slice(0, S.t + 1), at: end ? S.al : null, label: end ? (S.al < NU ? 'false alarm' : 'delay ' + (S.al - NU + 1)) : '' }] });
        if (end && S.al < NU) s = 'False alarm at time step ' + S.al + ': the threshold was exceeded before the anomaly occurred.';
        else if (end) s = 'Alarm triggered at time step ' + S.al + '. The detection delay is ' + (S.al - NU + 1) + ' time step' + (S.al == NU ? '' : 's') + '.';
        else if (S.t < NU) s = 'No anomaly yet. The local statistic remains near 0.';
        else s = 'The anomaly has been present for ' + (S.t - NU + 1) + ' time step' + (S.t == NU ? '' : 's') + '. The local statistic increases with each measurement.';
        s += ' Under this threshold, a false alarm occurs every ' + Math.round(arl0[S.i]).toLocaleString('en-US') + ' time steps on average, and the detection delay is ' + arl1[S.i].toFixed(1) + ' time steps on average.';
        stat.classList.toggle('hit', end && S.al < NU);
        if (stat.textContent !== s) stat.textContent = s;
      } });
    q('th-h').addEventListener('input', function () { demo.restart(); });
    q('th-s').addEventListener('input', function () { demo.restart(); });
  })();

  /* ---- flight illustrations: one UAV over 5 x 4 locations of 4 m, flown by the model of sim.js ---- */
  var ROUTE = [[4, 0], [8, 0], [12, 4], [16, 4], [16, 8], [12, 12], [8, 12], [8, 12], [4, 8], [0, 8], [0, 12], [4, 12]], CF = 100;
  var WALK = (function (n, s) {                    // random moves between adjacent locations of the 10 x 10 field (metres)
    var u = Sim.rng(s), c = [5, 5], out = [];
    for (var i = 0; i < n; i++) { var dx, dy; do { dx = Math.floor(u() * 3) - 1; dy = Math.floor(u() * 3) - 1; } while (c[0] + dx < 0 || c[0] + dx > 9 || c[1] + dy < 0 || c[1] + dy > 9); c = [c[0] + dx, c[1] + dy]; out.push([c[0] * 4, c[1] * 4]); }
    return out;
  })(300, 3);
  function mean(a, fn) { var s = 0; a.forEach(function (x) { s += fn(x); }); return s / a.length; }
  function rcm(p) { return [p[1] / 4, p[0] / 4]; }  // metres (x, y) -> (row, column)
  /* cfg: opts() = settings of Sim.fly, value(row, target) = quantity of the chart, chart = its axes, fixes = draw the GPS fixes and the estimate */
  function flight(id, cfg) {
    var svg = q(id + '-grid'), L = gridSvg(svg, 5, 4, CF), uav = icon(L, svg, CF, 0.4), stat = q(id + '-status'), summary = '';
    var trail = mk('path', { fill: 'none', stroke: BLUE, 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', opacity: 0.38 }, L.tail);
    function px(m) { return m / 4 * CF + CF / 2; }
    var demo = illustration(id, { ms: 50,
      init: function () {
        var o = cfg.opts(); o.start = [0, 0]; o.trace = true;
        var res = Sim.fly(ROUTE, o), rows = res.trace, tend = rows[rows.length - 1][0], xs = tend <= 60 ? 10 : (tend <= 160 ? 20 : 40);
        return { rows: rows, reads: res.reads, i: 0, adv: Math.max(2, Math.ceil(rows.length / 260)), xmax: Math.ceil(tend / xs) * xs, xs: xs,
          pts: rows.map(function (r) { return [r[0], cfg.value(r, ROUTE[r[7]])]; }) };
      },
      step: function (S) { S.i = Math.min(S.i + S.adv, S.rows.length - 1); },
      done: function (S) { return S.i >= S.rows.length - 1; },
      draw: function (S) {
        var r = S.rows[S.i], t = r[0], tg = ROUTE[r[7]], d = 'M' + px(0) + ' ' + px(0), k;
        for (k = 0; k <= S.i; k++) d += 'L' + px(S.rows[k][1]).toFixed(1) + ' ' + px(S.rows[k][2]).toFixed(1);
        trail.setAttribute('d', d); clear(L.under); clear(L.over);
        place(uav, rcm([r[1], r[2]]), CF);
        arrow(L, svg, CF, rcm([r[1], r[2]]), rcm(tg), CF * 0.22, true); dot(L, CF, rcm(tg), true).setAttribute('r', CF * 0.07);
        if (cfg.fixes) {
          for (k = Math.max(0, S.i - 60); k <= S.i; k++) mk('circle', { cx: px(S.rows[k][5]).toFixed(1), cy: px(S.rows[k][6]).toFixed(1), r: 3, fill: '#7d7d7d', opacity: (0.15 + 0.6 * (k - (S.i - 60)) / 60).toFixed(2) }, L.under);
          mk('circle', { cx: px(r[3]), cy: px(r[4]), r: 7, fill: 'none', stroke: BLUE, 'stroke-width': 2.5 }, L.over);
        }
        S.reads.forEach(function (m) { if (m.t <= t + 1e-9) mk('circle', { cx: px(m.seen[0]).toFixed(1), cy: px(m.seen[1]).toFixed(1), r: 9, 'class': m.wrong ? 'dm-hit' : 'dm-ring' }, L.over); });
        q(id + '-t').textContent = t.toFixed(1);
        var c = cfg.chart; thchart(q(id + '-chart'), { xmax: S.xmax, xs: S.xs, ymax: c.ymax, ys: c.ys, ylab: c.ylab, xlab: 'Time (s)', marks: c.marks, lines: [{ pts: S.pts.slice(0, S.i + 1) }] });
      } });
    return { refresh: function () {
      var o = cfg.opts(); o.start = [20, 20]; o.trace = false;
      var R = Sim.fly(WALK, o).reads, wrong = 100 * mean(R, function (m) { return +m.wrong; });
      summary = cfg.summary(R, wrong); stat.textContent = summary; stat.classList.toggle('hit', wrong > 0);
      demo.restart();
    } };
  }
  /* Kalman filter on noisy GPS */
  (function () {
    if (!q('kf')) return;
    var st = { kf: true, seed: 2 };
    var f = flight('kf', { fixes: true,
      opts: function () { return { gains: 'fast', sigma: +q('kf-s').value, kf: st.kf, period: null, seed: st.seed++ }; },
      value: function (r) { return Math.hypot(r[1] - r[3], r[2] - r[4]); },
      chart: { ymax: 4, ys: 1, ylab: 'Position Error (m)', marks: [{ y: 2, label: 'Wrong Location beyond 2 m', dash: true }] },
      summary: function (R, wrong) {
        var sigma = +q('kf-s').value;
        return 'Under GPS noise of ' + sigma.toFixed(1) + ' m ' + (st.kf ? 'with' : 'without') + ' the Kalman filter, the position error at a measurement is ' + mean(R, function (m) { return m.posErr; }).toFixed(2) + ' m on average, ' +
          wrong.toFixed(1) + '% of the measurements are taken at a wrong location, and a move takes ' + mean(R, function (m) { return m.travel; }).toFixed(1) + ' s on average.';
      } });
    function upd() { q('kf-sv').textContent = (+q('kf-s').value).toFixed(1) + ' m'; f.refresh(); }
    seg(q('kf'), 'kf', 1, function (v) { st.kf = v == '1'; upd(); });
    q('kf-s').addEventListener('input', upd);
    upd();
  })();
  /* controller under a fixed decision period */
  (function () {
    if (!q('ct')) return;
    var st = { g: 'fast' }, NAMES = { fast: 'the fast PID gains', slow: 'the slow PID gains', ponly: 'the P-only controller' };
    var f = flight('ct', { fixes: false,
      opts: function () { return { gains: st.g, sigma: 0, kf: true, period: +q('ct-p').value, seed: 1 }; },
      value: function (r, tg) { return Math.hypot(r[1] - tg[0], r[2] - tg[1]); },
      chart: { ymax: 8, ys: 2, ylab: 'Distance to Destination (m)', marks: [{ y: Sim.FOOT + 2, label: 'Wrong Location beyond 4.9 m', dash: true }] },
      summary: function (R, wrong) {
        return 'With ' + NAMES[st.g] + ' and a decision every ' + (+q('ct-p').value).toFixed(1) + ' s, the UAV is ' + mean(R, function (m) { return m.dist; }).toFixed(1) + ' m from the center at a measurement on average, and ' +
          wrong.toFixed(1) + '% of the measurements are taken at a wrong location.';
      } });
    function upd() { q('ct-tv').textContent = (+q('ct-p').value).toFixed(1) + ' s'; f.refresh(); }
    seg(q('ct'), 'g', st.g, function (v) { st.g = v; upd(); });
    q('ct-p').addEventListener('input', upd);
    upd();
  })();
})();
