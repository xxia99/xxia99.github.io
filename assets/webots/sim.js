// Author: Xin Xia, Date: 12/13/2026
// Point-mass model of one UAV with the position controller and the Kalman filter of the Webots controller
// (controllers/mavic_tile/mavic_tile.py). The attitude loop of the Mavic is replaced by a first-order lag.
(function (root) {
  var G_ACC = 9.81, DT = 0.008, DRAG = 0.69, TILT_RATE = 0.4, GPS_PERIOD = 0.1, TAU_ATT = 0.15;
  var GAINS = { fast: [1.0, 1.5, 2.5, 0.12], slow: [0.5, 1.0, 1.2, 0.06] }, PONLY_KPA = 1.5;
  var ARRIVE_R = 0.35, ARRIVE_V = 0.35, ARRIVE_HOLD = 0.25, GOTO_TIMEOUT = 12.0;
  var FOOT = 6.0 * Math.tan(0.45);                 // half width of the camera image on the ground at 6 m

  function rng(seed) {                             // mulberry32 and a normal sample
    var a = seed >>> 0;
    function u() { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
    u.normal = function () { var r = Math.sqrt(-2 * Math.log(1 - u())); return r * Math.cos(2 * Math.PI * u()); };
    return u;
  }
  function clamp(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }

  // Kalman filter, state [p, v] per axis (the two axes are independent in this model)
  function KF(p0, sigma) {
    this.x = [p0[0], p0[1], 0, 0];
    var s2 = sigma * sigma + 0.01;
    this.P = [[s2, 0, 1], [s2, 0, 1]];             // per axis: [Ppp, Ppv, Pvv]
    this.Q = Math.pow(Math.max(sigma, 0.02), 2);
  }
  KF.prototype.predict = function (u, dt) {
    var f = 1 - DRAG * dt, q = 0.25;               // unmodelled acceleration, sigma 0.5 m/s^2
    for (var i = 0; i < 2; i++) {
      var p = this.x[i], v = this.x[2 + i];
      this.x[i] = p + dt * v + 0.5 * dt * dt * u[i];
      this.x[2 + i] = f * v + dt * u[i];
      var P = this.P[i], a = P[0], b = P[1], c = P[2];
      var a2 = a + 2 * dt * b + dt * dt * c, b2 = f * (b + dt * c), c2 = f * f * c;
      this.P[i] = [a2 + q * 0.25 * Math.pow(dt, 4), b2 + q * 0.5 * Math.pow(dt, 3), c2 + q * dt * dt];
    }
  };
  KF.prototype.correct = function (z) {
    for (var i = 0; i < 2; i++) {
      var P = this.P[i], S = P[0] + this.Q, k0 = P[0] / S, k1 = P[1] / S, r = z[i] - this.x[i];
      this.x[i] += k0 * r; this.x[2 + i] += k1 * r;
      this.P[i] = [(1 - k0) * P[0], (1 - k0) * P[1], P[2] - k1 * P[1]];
    }
  };

  // Fly a list of targets. o: {gains:'fast'|'slow'|'ponly', sigma, kf, period (s) or null = wait for arrival, seed, start, trace}
  // Returns {reads:[{t, target, pos, est, seen, dist, posErr, wrong, travel, overshoot}], trace:[[t, px, py, ex, ey, gx, gy]]}
  function fly(targets, o) {
    var r = rng(o.seed || 1), p = o.start.slice(), v = [0, 0], tilt = [0, 0], cmdPrev = [0, 0];
    var ponly = o.gains === 'ponly', g = GAINS[ponly ? 'fast' : o.gains];
    var kf = null, raw = p.slice(), rawV = [0, 0], fixes = [], nextFix = 0, t = 0;
    var reads = [], trace = [], lastFix = null;
    for (var n = 0; n < targets.length; n++) {
      var tg = targets[n], t0 = t, tInside = null, start = p.slice(), over = 0, done = false;
      var leg = [tg[0] - start[0], tg[1] - start[1]], legLen = Math.hypot(leg[0], leg[1]);
      while (!done) {
        t += DT;
        var newFix = t >= nextFix;
        if (newFix) {
          nextFix = t + GPS_PERIOD;
          raw = [p[0] + o.sigma * r.normal(), p[1] + o.sigma * r.normal()];
          fixes.push(raw); lastFix = raw;
          if (fixes.length > 3) { var old = fixes.shift(); rawV = [(raw[0] - old[0]) / 0.3, (raw[1] - old[1]) / 0.3]; }
        }
        var est, ev;
        if (o.kf) {
          if (!kf) kf = new KF(raw, o.sigma);
          kf.predict([G_ACC * Math.tan(tilt[0]), G_ACC * Math.tan(tilt[1])], DT);
          if (newFix) kf.correct(raw);
          est = [kf.x[0], kf.x[1]]; ev = [kf.x[2], kf.x[3]];
        } else { est = raw; ev = rawV; }
        var e = [tg[0] - est[0], tg[1] - est[1]], d = Math.hypot(e[0], e[1]);
        var sp = d > 1e-6 ? Math.min(g[2], g[0] * d) / d : 0;
        var acmd = ponly ? [PONLY_KPA * e[0], PONLY_KPA * e[1]] : [g[1] * (e[0] * sp - ev[0]), g[1] * (e[1] * sp - ev[1])];
        var tmax = ponly ? 0.12 : g[3], stepMax = TILT_RATE * DT;
        for (var i = 0; i < 2; i++) {
          var c = clamp(acmd[i] / G_ACC, -tmax, tmax);
          c = clamp(c, cmdPrev[i] - stepMax, cmdPrev[i] + stepMax); cmdPrev[i] = c;
          tilt[i] += (c - tilt[i]) * DT / TAU_ATT;
          v[i] += (G_ACC * Math.tan(tilt[i]) - DRAG * v[i]) * DT;
          p[i] += v[i] * DT;
        }
        if (legLen > 0.5) over = Math.max(over, ((p[0] - tg[0]) * leg[0] + (p[1] - tg[1]) * leg[1]) / legLen);
        var inside = d < ARRIVE_R && Math.hypot(ev[0], ev[1]) < ARRIVE_V;
        tInside = inside ? (tInside === null ? t : tInside) : null;
        var arrived = tInside !== null && t - tInside >= ARRIVE_HOLD;
        done = o.period ? t - t0 >= o.period - 1e-9 : (arrived || t - t0 > GOTO_TIMEOUT);
        if (o.trace && (newFix || done)) trace.push([t, p[0], p[1], est[0], est[1], lastFix[0], lastFix[1], n]);
        if (done) {
          var seen = [p[0] + clamp(tg[0] - est[0], -FOOT, FOOT), p[1] + clamp(tg[1] - est[1], -FOOT, FOOT)];
          reads.push({ t: t, target: tg, pos: p.slice(), est: est.slice(), seen: seen, travel: t - t0, overshoot: over, arrived: arrived,
            dist: Math.hypot(p[0] - tg[0], p[1] - tg[1]), posErr: Math.hypot(p[0] - est[0], p[1] - est[1]),
            wrong: Math.abs(seen[0] - tg[0]) > 2 || Math.abs(seen[1] - tg[1]) > 2 });
        }
      }
    }
    return { reads: reads, trace: trace };
  }

  // Response of one straight move of `dist` metres: [[t, distance to the target]] every 0.04 s for `dur` seconds
  function stepResponse(gains, dist, dur) {
    var out = [], res = fly([[dist, 0]], { gains: gains, sigma: 0, kf: true, period: dur, seed: 1, start: [0, 0], trace: true });
    res.trace.forEach(function (q) { out.push([q[0], dist - q[1]]); });
    return out;
  }
  root.Sim = { fly: fly, stepResponse: stepResponse, rng: rng, FOOT: FOOT };
})(typeof window !== 'undefined' ? window : globalThis);
