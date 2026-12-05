// ---------------------------------------------------------------
// Point-cloud flower engine.
//
// The geometry is a bag of points (PTS), eyebrow-like hairs (HAIR) and
// faint fibre strokes (CONN). All animation happens in the vertex shader:
// a slow flow-field breathes and ripples every surface, hairs sway on
// their own, and the camera drifts. Everything here just plants points.
// ---------------------------------------------------------------

export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const ZERO = [0, 0, 0];

export const LIGHT = norm([-0.35, 0.55, 0.78]);

// deterministic little LCG so every flower is reproducible
let _seed = 20261110;
export function seedRng(s) { _seed = (s >>> 0) || 1; }
export function rand() { _seed = (_seed * 1664525 + 1013904223) >>> 0; return _seed / 4294967296; }
export const rnd = (a, b) => a + rand() * (b - a);

export class PointBuf {
  constructor(points = 65536) {
    this.data = new Float32Array(points * 11);
    this.n = 0;
  }
  grow() {
    let cap = Math.max(1024, Math.ceil(this.data.length / 11));
    while (cap < this.n + 1) cap *= 2;
    const d = new Float32Array(cap * 11);
    d.set(this.data);
    this.data = d;
  }
}

export function makeGeo() {
  return {
    PTS: new PointBuf(120000), HAIR: new PointBuf(60000), CONN: new PointBuf(30000), surf: [],
    center: [0, 0, 0], halfY: 1, halfXZ: 1,
  };
}

// stride: pos3 col3 vec3 seed flag  (44 bytes)
export function put(buf, p, c, v, s, f) {
  if ((buf.n + 1) * 11 > buf.data.length) buf.grow();
  const a = buf.data, i = buf.n * 11;
  a[i] = p[0]; a[i + 1] = p[1]; a[i + 2] = p[2];
  a[i + 3] = c[0]; a[i + 4] = c[1]; a[i + 5] = c[2];
  a[i + 6] = v[0]; a[i + 7] = v[1]; a[i + 8] = v[2];
  a[i + 9] = s; a[i + 10] = f;
  buf.n++;
}

export function frame(center, axis) {
  const Z = norm(axis);
  let X = cross([0, 1, 0], Z);
  if (Math.hypot(X[0], X[1], X[2]) < 1e-3) X = [1, 0, 0];
  X = norm(X);
  const Y = cross(Z, X);
  return {
    X, Y, Z, center,
    pt: p => [
      center[0] + X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2],
      center[1] + X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2],
      center[2] + X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2],
    ],
    dir: p => [
      X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2],
      X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2],
      X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2],
    ],
  };
}

// A petal is a ribbon swept along a curved spine. phi is the angle of the
// spine off the local +Z axis; the spine integrates sin/cos(phi) to walk out
// and up. Width across the ribbon follows a bell profile, and `v` runs -1..1
// across it. Twisting, bending, cupping and ruffling all happen here.
export function petalSurface(o) {
  const N = o.N || 140;
  const R = new Float32Array(N + 1), Zt = new Float32Array(N + 1), PH = new Float32Array(N + 1);
  let r = 0.03 * o.L, z = 0;
  for (let i = 0; i <= N; i++) {
    const u = i / N, ph = o.phi0 + o.a1 * u + o.a2 * u * u * u;
    R[i] = r; Zt[i] = z; PH[i] = ph;
    r += Math.sin(ph) * o.L / N;
    z += Math.cos(ph) * o.L / N;
  }
  const ca = Math.cos(o.az), sa = Math.sin(o.az);
  const wA = o.wA ?? 0.78, wB = o.wB ?? 0.72;
  const groove = o.groove ?? 1;
  const width = u => o.W * Math.pow(Math.sin(Math.PI * Math.pow(clamp(u), wA)), wB);
  function pos(u, v) {
    const uc = clamp(u, 0, 1), f = uc * N, i = Math.min(N - 1, f | 0), t = f - i;
    const rr = R[i] + (R[i + 1] - R[i]) * t;
    const zz = Zt[i] + (Zt[i + 1] - Zt[i]) * t;
    const ph = PH[i] + (PH[i + 1] - PH[i]) * t;
    const w = width(uc);
    const nr = -Math.cos(ph), nz = Math.sin(ph);
    const tw = o.tw * uc, ct = Math.cos(tw), st = Math.sin(tw);
    const off = w * (
      -o.k * v * v
      + o.ruf * Math.sin(uc * o.fr + o.ph + v * 1.3) * v * v * smooth(0.15, 0.6, uc)
      + o.ruf * 0.5 * Math.sin(uc * o.fr * 2.3 + o.ph * 2 - v * 2.0) * Math.abs(v) * v * v * uc
      - 0.10 * groove * Math.exp(-(v * v) / 0.02)
    );
    const sv = v * w;
    const sideAmt = sv * ct - off * st, nAmt = sv * st + off * ct;
    const rad = rr + nr * nAmt, zloc = zz + nz * nAmt;
    const tang = sideAmt + o.bend * uc * uc * o.L;
    return [ca * rad - sa * tang, sa * rad + ca * tang, zloc];
  }
  function inner(u) {
    const i = Math.round(clamp(u) * N), ph = PH[i];
    return [-Math.cos(ph) * ca, -Math.cos(ph) * sa, Math.sin(ph)];
  }
  return { pos, width, inner };
}

function shade(st, u, v, av, front) {
  const p = st.pal;
  if (st.mode === 'leaf') {
    let c = mix(p.leaf0, p.leaf1, 0.25 + 0.55 * rand() * u);
    if (av < 0.06) c = mix(c, p.leaf1, 0.6);
    return c;
  }
  const base = front ? p.base : (p.back || p.base);
  const mid = front ? p.mid : (p.backMid || p.back || p.mid);
  const edge = front ? p.edge : (p.backEdge || p.edge);
  let c = mix(base, mid, smooth(0.22, 0.82, av));
  c = mix(c, edge, Math.max(smooth(0.78, 1.0, av) * (st.rim ?? 0.8), smooth(0.84, 1.0, u) * (st.tip ?? 0.5)));
  if (st.vein) c = mix(c, p.deep, st.vein * (1 - smooth(0, 0.16, av)) * smooth(0.1, 0.5, u));
  if (st.throat) c = mix(c, p.throat, st.throat * (1 - smooth(0.06, 0.44, u)) * (1 - smooth(0.2, 0.7, av)));
  if (st.grad) c = mix(c, p.grad || p.edge, st.grad * smooth(0.35, 1, u));
  if (st.beard) c = mix(c, p.beard || p.deep, st.beard * (1 - smooth(0.04, 0.18, av)) * smooth(0.28, 0.5, u) * (1 - smooth(0.78, 0.95, u)));
  if (st.spots) {
    for (let s = 0; s < st.spots.length; s++) {
      const sp = st.spots[s], du = u - sp[0], dv = v - sp[1];
      if (du * du * 0.5 + dv * dv < sp[2] * sp[2]) { c = mix(c, p.spot, st.mode === 'leaf' ? 0.2 : 0.75); break; }
    }
  }
  return c;
}

// scatter points + hairs across a petal surface
export function samplePetal(g, fr, S, o, st) {
  const n = Math.max(0, st.n | 0), nH = Math.max(0, st.nHair | 0);
  const spots = st.spots;
  const hairBase = st.hairBase || [0.97, 0.8, 0.86];
  const hairTip = st.hairTip || [1, 0.95, 0.96];
  for (let i = 0; i < n; i++) {
    const u = Math.pow(rand(), st.uPow ?? 0.85), v = rnd(-1, 1), av = Math.abs(v);
    const P = S.pos(u, v), e = 0.004;
    const Pu = S.pos(u + e, v), Pv = S.pos(u, v + e);
    let nl = norm(cross(sub(Pu, P), sub(Pv, P)));
    const ni = S.inner(u);
    if (dot(nl, ni) < 0) nl = [-nl[0], -nl[1], -nl[2]];
    let n = fr.dir(nl);
    const W = fr.pt(P);
    let front = n[2] > 0;
    if (!front) n = [-n[0], -n[1], -n[2]];
    let c = shade(st, u, v, av, front);
    const diff = Math.max(0, dot(n, LIGHT));
    let sh = (0.36 + 0.8 * diff) * (0.55 + 0.45 * smooth(0, 0.3, u)) * (0.84 + 0.3 * rand());
    if (rand() < (st.sparkle ?? 0.04)) sh *= 1.5;
    c = [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)];
    put(g.PTS, W, c, ZERO, rand(), 0);
    if (i % 14 === 0) g.surf.push(W);
  }
  for (let i = 0; i < nH; i++) {
    const u = (st.hairU0 ?? 0.06) + (st.hairU1 ?? 0.94) * Math.pow(rand(), 0.8);
    const v = rand() < 0.5 ? -1 : 1;
    const P = S.pos(u, v), Q = S.pos(Math.min(1.02, u + 0.03 * rnd(-1, 2)), v * (st.hairV ?? 1.3));
    let d = norm(sub(Q, P));
    d = norm([d[0] + rnd(-0.45, 0.45), d[1] + rnd(-0.45, 0.45), d[2] + rnd(-0.45, 0.45)]);
    const len = o.L * (st.hairLen ?? 0.05) * rnd(0.7, 1.3) * (rand() < 0.08 ? 2.2 : 1) * (st.mode === 'leaf' ? 0.6 : 1);
    const W = fr.pt(P), V = fr.dir(d).map(x => x * len);
    const seed = rand();
    put(g.HAIR, W, i % 5 === 0 ? hairTip : hairBase, V, seed, 0);
    put(g.HAIR, W, hairTip, V, seed, 1);
  }
}

export function addStem(g, a, ctrl, b, rad, col, n = 2800) {
  for (let i = 0; i < n; i++) {
    const t = rand(), m = 1 - t, th = rnd(0, TAU);
    const c = [0, 1, 2].map(q => m * m * a[q] + 2 * m * t * ctrl[q] + t * t * b[q]);
    const taper = 1 - 0.30 * t;
    const n = [Math.cos(th) * taper, 0, Math.sin(th) * taper];
    const p = [c[0] + n[0] * rad, c[1], c[2] + n[2] * rad];
    const sh = (0.25 + 0.75 * Math.max(0, n[0] * LIGHT[0] + Math.abs(n[2]) * LIGHT[2])) * rnd(0.8, 1.15);
    put(g.PTS, p, [col[0] * sh, col[1] * sh, col[2] * sh], ZERO, rand(), 0);
    if (i % 40 === 0) g.surf.push(p);
  }
}

// a short, cheap pedicel / twig between a stem and a small flower
export function addStalk(g, a, b, rad, col, n = 110) {
  for (let i = 0; i < n; i++) {
    const t = rand(), th = rnd(0, TAU);
    const p = [
      a[0] + (b[0] - a[0]) * t + Math.cos(th) * rad * (1 - 0.5 * t),
      a[1] + (b[1] - a[1]) * t + Math.sin(th) * rad * 0.4,
      a[2] + (b[2] - a[2]) * t + Math.sin(th) * rad * 0.7,
    ];
    const sh = 0.45 + 0.55 * rand();
    put(g.PTS, p, [col[0] * sh, col[1] * sh, col[2] * sh], ZERO, rand(), 0);
  }
}

export function addLeaf(g, origin, axis, az, L, W, pal, o = {}) {
  const fr = frame(origin, axis);
  const s = petalSurface({
    L, W: W * L, az,
    phi0: o.phi0 ?? rnd(0.75, 1.25), a1: rnd(0.15, 0.5), a2: rnd(0, 0.55),
    tw: rnd(-0.5, 0.5), bend: rnd(-0.12, 0.12), k: 0.42, ruf: 0.06, fr: 9, ph: rnd(0, TAU),
    wA: o.wA ?? 0.72, wB: o.wB ?? 0.55,
  });
  const st = {
    mode: 'leaf', pal, n: Math.round((o.n ?? 5600) * (W / 0.135)),
    nHair: o.hair ?? 130, uPow: 0.8, hairLen: 0.07,
    hairBase: [0.45, 0.6, 0.3], hairTip: [0.7, 0.8, 0.55],
  };
  samplePetal(g, fr, s, s, st);
}

// stamens: filaments with anthers, occasional central pistil
export function addStamens(g, fr, L, pal, o = {}) {
  const count = o.count ?? 6;
  const base = rnd(0, TAU);
  const spread = o.spread ?? 0.3;
  const fil = o.fil ?? 1;
  for (let i = 0; i < count; i++) {
    const pist = i === count - 1 && o.pistil;
    const a = pist ? rnd(0, TAU) : base + i * TAU / Math.max(1, count - (o.pistil ? 1 : 0)) + rnd(-0.25, 0.25);
    const len = L * (pist ? (o.pistilLen ?? 0.72) : (o.len ?? rnd(0.5, 0.62))) * rnd(0.93, 1.06);
    const ca = Math.cos(a), sa = Math.sin(a);
    const sp = pist ? 0.06 : spread;
    const at = t => { const r = sp * len * t * t, z = len * t * (1 - 0.12 * t); return [ca * r, sa * r, z]; };
    const nFil = Math.round((o.n ?? 320) * fil);
    const col = pist ? pal.pistil || pal.stamen : pal.stamen;
    for (let k = 0; k < nFil; k++) {
      const t = rand(), p = at(t), j = 0.006 * L;
      put(g.PTS, fr.pt([p[0] + rnd(-j, j), p[1] + rnd(-j, j), p[2] + rnd(-j, j)]), col, ZERO, rand(), 0);
    }
    const tip = at(1), t0 = at(0.96);
    const ax = norm(sub(tip, t0));
    const side = norm(cross(ax, [ca, sa, 0.3]));
    const nAnt = Math.round((pist ? (o.stigmaN ?? 140) : (o.antherN ?? 300)) * fil);
    for (let k = 0; k < nAnt; k++) {
      const s = rnd(-1, 1), th = rnd(0, TAU);
      const rr = (pist ? 0.02 : (o.anther ?? 0.05)) * L * Math.sqrt(1 - s * s);
      const along = pist ? ax : side, o2 = cross(along, pist ? side : ax);
      const hl = (pist ? 0.02 : 0.07) * L;
      const p = [0, 1, 2].map(q => tip[q] + along[q] * s * hl + (o2[q] * Math.cos(th) + (pist ? side[q] : ax[q]) * Math.sin(th)) * rr);
      const cc = pist ? (pal.stigma || [0.6, 0.65, 0.3]) : (o.antherCol || pal.pollen);
      put(g.PTS, fr.pt(p), cc, ZERO, rand(), 0);
    }
  }
}

// composite disc / cone head
export function addDisc(g, fr, R, pal, o = {}) {
  const n = o.n ?? 13000;
  const H = o.h ?? R * 0.22;
  const dome = o.dome ?? 0.85;
  const pat = o.pattern || 'disc';
  const c0 = pal[o.c0 || 'disc0'], c1 = pal[o.c1 || 'disc1'], c2 = pal[o.c2 || 'disc2'];
  for (let i = 0; i < n; i++) {
    const rho = R * Math.sqrt(rand()), th = rnd(0, TAU), t = rho / R;
    const bump = 0.004 * R * Math.sin(th * (pat === 'sunflower' ? 34 : 12) + rho / R * 14);
    const p = [rho * Math.cos(th), rho * Math.sin(th), H * Math.pow(1 - t * t, dome) + bump];
    let c;
    if (pat === 'sunflower') {
      c = mix(c1, c0, smooth(0.55, 0.98, t));
      c = mix(c, c2, (1 - smooth(0.15, 0.7, t)) * 0.55);
      const seedDot = Math.sin(th * 40 + rho * 90) * 0.5 + 0.5;
      c = mix(c, [0.16, 0.08, 0.03], (1 - smooth(0.2, 0.9, t)) * (seedDot > 0.7 ? 0.55 : 0.1));
      if (pat === 'sunflower' && t > 0.86) c = mix(c, pal.pollen, smooth(0.86, 1, t) * 0.7);
    } else if (pat === 'cone') {
      c = mix(c1, c2, Math.pow(1 - t, 1.5) * 0.75);
      c = mix(c, c0, smooth(0.3, 1, t) * 0.3);
    } else if (pat === 'dark') {
      c = mix(c2, c1, smooth(0.3, 0.8, t) * 0.8);
      c = mix(c, c0, smooth(0.8, 1, t) * 0.5);
    } else {
      c = mix(c0, c1, smooth(0.25, 0.85, t));
      c = mix(c, c2, (1 - smooth(0.1, 0.45, t)) * 0.5);
      c = mix(c, pal.disc3 || c2, (Math.sin(th * 18 + rho * 70) > 0.55 ? 0.22 : 0));
    }
    const nv = norm([Math.cos(th) * t * 1.3, Math.sin(th) * t * 1.3, 1]);
    const sh = (0.4 + 0.78 * Math.max(0, dot(nv, LIGHT))) * rnd(0.85, 1.15);
    c = [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)];
    put(g.PTS, fr.pt(p), c, ZERO, rand(), 0);
    if (i % 18 === 0) g.surf.push(fr.pt(p));
  }
  if (pat === 'cone' || o.spikes) {
    for (let i = 0; i < Math.round(n * 0.08); i++) {
      const rho = R * Math.sqrt(rand()), th = rnd(0, TAU), t = rho / R;
      const z = H * Math.pow(1 - t * t, dome);
      const p = fr.pt([rho * Math.cos(th), rho * Math.sin(th), z]);
      const d = fr.dir(norm([Math.cos(th), Math.sin(th), rnd(0.5, 1.4)]));
      const len = R * rnd(0.03, 0.09);
      const V = d.map(x => x * len);
      const seed = rand();
      put(g.HAIR, p, c1, V, seed, 0);
      put(g.HAIR, p, c0, V, seed, 1);
    }
  }
}

// a trumpet / corona / spathe: a surface of revolution with lobed rim
export function addFunnel(g, fr, L, pal, o = {}) {
  const n = o.n ?? 16000;
  const rBase = o.rBase ?? 0.10;
  const rRim = o.rRim ?? 0.45;
  const flare = o.flare ?? 2.6;
  const lobes = o.lobes ?? 5;
  const lobeAmp = o.lobeAmp ?? 0.05;
  const span = o.span ?? TAU;
  const z0 = o.z0 ?? 0;
  const twist = o.twist ?? 0;
  const inner = o.inner ?? false;
  for (let i = 0; i < n; i++) {
    const t = Math.pow(rand(), o.uPow ?? 0.75);
    const th = -span / 2 + span * rand() + (o.rotate ?? 0);
    const r = (rBase + (rRim - rBase) * Math.pow(t, flare)) * L;
    const lobe = 1 + lobeAmp * Math.cos(lobes * th + twist * t + (o.phase ?? 0)) * smooth(0.25, 1, t);
    const rr = r * lobe;
    const p = [Math.cos(th) * rr, Math.sin(th) * rr, L * (t * (o.lengthScale ?? 1)) + z0];
    // color: throat deep at the base, rim bright; five radial nectar veins
    let c = mix(pal.throat || pal.deep, pal.base, smooth(0.05, 0.55, t));
    c = mix(c, pal.mid, smooth(0.5, 0.95, t));
    c = mix(c, pal.edge, smooth(0.9, 1.05, t) * 0.8);
    const lobeDist = Math.abs(Math.sin(lobes * th / 2 + twist * t / 2));
    c = mix(c, pal.edge, (1 - smooth(0.0, 0.18, lobeDist)) * 0.22 * t);
    if (o.spots) for (let s = 0; s < 26; s++) {
      const su = (o.phase ?? 0) * 0 + 0.1 + 0.6 * ((s * 37) % 100) / 100;
      const st = (s * 71) % 628 / 100;
      if (Math.abs(t - su) < 0.035 && Math.abs(Math.atan2(Math.sin(th - st), Math.cos(th - st))) < 0.08) {
        c = mix(c, pal.spot, 0.65);
      }
    }
    const nv = norm([Math.cos(th), Math.sin(th), inner ? 0.7 : -0.55]);
    const diff = Math.max(0, Math.abs(dot(nv, LIGHT)));
    const sh = (0.42 + 0.72 * diff) * (0.7 + 0.4 * smooth(0, 0.25, t)) * rnd(0.86, 1.12);
    c = [Math.min(1, c[0] * sh), Math.min(1, c[1] * sh), Math.min(1, c[2] * sh)];
    put(g.PTS, fr.pt(p), c, ZERO, rand(), 0);
    if (i % 16 === 0) g.surf.push(fr.pt(p));
  }
  // rim fibres
  if (o.rimHairs) {
    for (let i = 0; i < o.rimHairs; i++) {
      const th = rnd(0, TAU), t = rnd(0.85, 1);
      const r = (rBase + (rRim - rBase) * Math.pow(t, flare)) * L;
      const p = fr.pt([Math.cos(th) * r, Math.sin(th) * r, L * t]);
      const d = fr.dir(norm([Math.cos(th), Math.sin(th), rnd(-0.2, 0.5)]));
      const len = L * rnd(0.02, 0.06);
      const V = d.map(x => x * len);
      const seed = rand();
      put(g.HAIR, p, pal.edge, V, seed, 0);
      put(g.HAIR, p, pal.mid, V, seed, 1);
    }
  }
}

export function addSpadix(g, fr, L, rad, pal, o = {}) {
  for (let i = 0; i < (o.n ?? 5000); i++) {
    const t = rand(), th = rnd(0, TAU);
    const rr = rad * L * (0.65 + 0.35 * Math.sin(t * 9)) * rnd(0.75, 1.15);
    const p = [Math.cos(th) * rr, Math.sin(th) * rr, L * t];
    const c = mix(pal.spadix || [0.85, 0.78, 0.25], pal.spadix2 || [0.98, 0.9, 0.45], smooth(0.2, 0.9, t));
    const sh = rnd(0.8, 1.2);
    put(g.PTS, fr.pt(p), c.map(x => Math.min(1, x * sh)), ZERO, rand(), 0);
  }
}

export function addBud(g, center, axis, L, pal, o = {}) {
  const fr = frame(center, axis);
  const n = o.n ?? 8000;
  for (let i = 0; i < n; i++) {
    const s = rand(), th = rnd(0, TAU), rib = Math.cos((o.lobes ?? 3) * th);
    const rad = 0.17 * L * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.72)), 0.8) * (1 + 0.1 * rib);
    const p = fr.pt([rad * Math.cos(th), rad * Math.sin(th), s * L]);
    let nn = fr.dir(norm([Math.cos(th), Math.sin(th), 0.25 - s * 0.5]));
    if (nn[2] < 0) nn = nn.map(x => -x);
    let c = mix(pal.bud0 || pal.leaf0, pal.bud1 || pal.leaf1, smooth(0.05, 0.6, s));
    c = mix(c, pal.bud2 || pal.edge, smooth(0.55, 0.95, s) * 0.85);
    if (rib < -0.75) c = mix(c, pal.leaf0, 0.6);
    const sh = (0.3 + 0.8 * Math.max(0, dot(nn, LIGHT))) * rnd(0.85, 1.15);
    put(g.PTS, p, c.map(x => Math.min(1, x * sh)), ZERO, rand(), 0);
    if (i % 14 === 0) g.surf.push(p);
    if (i % 22 === 0) {
      const d = fr.dir(norm([Math.cos(th) + rnd(-0.4, 0.4), Math.sin(th) + rnd(-0.4, 0.4), rnd(-0.3, 0.5)])).map(x => x * L * rnd(0.02, 0.05));
      const seed = rand();
      put(g.HAIR, p, pal.hair0 || [0.8, 0.8, 0.4], d, seed, 0);
      put(g.HAIR, p, pal.hair1 || [0.95, 0.95, 0.7], d, seed, 1);
    }
  }
}

export function addLeafCluster(g, origin, axis, n, pal, o = {}) {
  const base = rnd(0, TAU);
  for (let i = 0; i < n; i++) {
    const az = base + i * TAU / n + rnd(-0.2, 0.2);
    const a = norm([Math.cos(az) * 0.7, Math.sin(az) * 0.4 + 1, 0.3]);
    addLeaf(g, origin, a, az, o.L ?? rnd(0.6, 0.9), o.W ?? 0.14, pal, o);
  }
}

// fibre haze: strokes between surface samples in neighbouring rows
export function finishGeo(g, o = {}) {
  const bh = 0.022;
  const bins = new Map();
  g.surf.forEach((p, i) => {
    if (!isFinite(p[1])) return;
    const k = Math.floor(p[1] / bh);
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(i);
  });
  const want = o.strokes ?? 2400;
  let made = 0, guard = 0;
  while (made < want && guard++ < 400000) {
    if (!g.surf.length) break;
    const a = g.surf[rand() * g.surf.length | 0];
    if (!a) continue;
    const row = bins.get(Math.floor(a[1] / bh) + (rand() * 3 | 0) - 1);
    if (!row) continue;
    const b = g.surf[row[rand() * row.length | 0]];
    // keep every stroke a short local thread: samples from different organs
    // (leaf / stem / petal) can share a row, and a long chord between them
    // drew straight strands floating in empty space
    const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < 0.0004 || d2 > 0.0036) continue;
    const z = Math.min(a[2], b[2]), gr = rnd(0.3, 0.9);
    const col = [gr, gr * 0.95, gr * 0.93];
    put(g.CONN, [a[0], a[1], z], col, ZERO, rand(), 0);
    put(g.CONN, [b[0], b[1], z], col, ZERO, rand(), 0);
    made++;
  }

  const pts = g.PTS.data, pn = g.PTS.n * 11;
  let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9, minz = 1e9, maxz = -1e9;
  for (let i = 0; i < pn; i += 11) {
    const x = pts[i], y = pts[i + 1], z = pts[i + 2];
    if (x < minx) minx = x; if (x > maxx) maxx = x;
    if (y < miny) miny = y; if (y > maxy) maxy = y;
    if (z < minz) minz = z; if (z > maxz) maxz = z;
  }
  const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, cz = (minz + maxz) / 2;
  let rxz = 0;
  for (let i = 0; i < pn; i += 11) {
    const dx = pts[i] - cx, dz = pts[i + 2] - cz;
    const r = Math.hypot(dx, dz);
    if (r > rxz) rxz = r;
  }
  g.center = [cx, cy, cz];
  g.halfY = Math.max(0.2, (maxy - miny) / 2);
  g.halfXZ = Math.max(0.2, rxz);
}

// --------------------------------------------------------------- renderer

const VS = `
attribute vec3 aPos, aCol, aVec; attribute vec2 aSF;
uniform mat3 uR; uniform vec3 uCenter;
uniform float uT, uF, uAsp, uPs, uAlpha, uBias, uHair, uGrow, uBase, uSpan, uPull, uCam;
varying vec4 vC;
vec3 flow(vec3 p, float t){
  return vec3(
    sin(p.y*1.9 + t*0.55) + 0.6*sin(p.z*3.1 + p.x*1.3 + t*0.37),
    sin(p.x*2.2 + t*0.47 + 1.7) + 0.6*sin(p.z*2.7 - t*0.41 + p.y*0.9),
    sin(p.x*2.9 + p.y*1.1 + t*0.43) + 0.6*sin(p.y*2.5 - t*0.52));
}
void main(){
  float s = aSF.x, tip = aSF.y;
  vec3 p = aPos;
  float h = clamp((p.y - uBase) / uSpan, 0.0, 1.0);
  float local = clamp((uGrow - h * 0.70 - s * 0.06) / 0.26, 0.0, 1.0);
  local = local * local * (3.0 - 2.0 * local);
  p.y -= (1.0 - local) * uSpan * 0.06;
  p.xz = mix(uCenter.xz, p.xz, uPull + (1.0 - uPull) * local);
  p += 0.045 * flow(p, uT);
  p += 0.012 * flow(p*3.7 + 4.0, uT*1.9);
  p += 0.0035 * vec3(sin(uT*2.3 + s*90.0), cos(uT*2.9 + s*70.0), sin(uT*1.7 + s*50.0));
  vec3 hv = aVec * uHair * (0.7 + 0.5*sin(uT*1.4 + s*40.0));
  hv += length(aVec) * 0.4 * vec3(sin(uT*2.1 + s*61.0), cos(uT*1.7 + s*47.0), sin(uT*1.3 + s*29.0));
  p += tip * hv;
  vec3 q = uR * (p - uCenter);
  float w = uCam - q.z;
  gl_Position = vec4(q.x*uF/uAsp, q.y*uF, (-q.z*0.15 - uBias)*w, w);
  gl_PointSize = uPs * uCam / w;
  vC = vec4(aCol, uAlpha * (1.0 - 0.45*tip) * local);
}`;

const FS = `precision mediump float; varying vec4 vC; void main(){ if (vC.a < 0.01) discard; gl_FragColor = vC; }`;

function shader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

export class Renderer {
  constructor(canvas, { fixed = false, antialias = true } = {}) {
    this.canvas = canvas;
    this.fixed = fixed;
    const gl = canvas.getContext('webgl', { antialias, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL is not available');
    this.gl = gl;
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, shader(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.prog = prog;
    this.loc = {};
    for (const n of ['aPos', 'aCol', 'aVec', 'aSF']) this.loc[n] = gl.getAttribLocation(prog, n);
    this.U = {};
    for (const n of ['uR', 'uT', 'uF', 'uAsp', 'uPs', 'uAlpha', 'uBias', 'uHair', 'uCenter', 'uGrow', 'uBase', 'uSpan', 'uPull', 'uCam']) {
      this.U[n] = gl.getUniformLocation(prog, n);
    }
    this.buf = { pts: null, hair: null, conn: null };
    this.geo = null;
    this.resize();
  }

  resize() {
    const c = this.canvas, gl = this.gl;
    if (this.fixed) {
      this.dpr = 1;
      this.w = c.width; this.h = c.height;
    } else {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = c.clientWidth || window.innerWidth;
      this.h = c.clientHeight || window.innerHeight;
      const W = Math.round(this.w * this.dpr), H = Math.round(this.h * this.dpr);
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    }
    gl.viewport(0, 0, c.width, c.height);
  }

  makeBuffer(buf) {
    const gl = this.gl;
    if (!buf || !buf.n) return null;
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, buf.data.subarray(0, buf.n * 11), gl.STATIC_DRAW);
    return { b, n: buf.n };
  }

  upload(geo) {
    const gl = this.gl;
    for (const k of ['pts', 'hair', 'conn']) {
      if (this.buf[k]) { gl.deleteBuffer(this.buf[k].b); this.buf[k] = null; }
    }
    this.geo = geo;
    this.buf.pts = this.makeBuffer(geo.PTS);
    this.buf.hair = this.makeBuffer(geo.HAIR);
    this.buf.conn = this.makeBuffer(geo.CONN);
  }

  bind(o) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, o.b);
    const S = 44;
    gl.enableVertexAttribArray(this.loc.aPos); gl.vertexAttribPointer(this.loc.aPos, 3, gl.FLOAT, false, S, 0);
    gl.enableVertexAttribArray(this.loc.aCol); gl.vertexAttribPointer(this.loc.aCol, 3, gl.FLOAT, false, S, 12);
    gl.enableVertexAttribArray(this.loc.aVec); gl.vertexAttribPointer(this.loc.aVec, 3, gl.FLOAT, false, S, 24);
    gl.enableVertexAttribArray(this.loc.aSF); gl.vertexAttribPointer(this.loc.aSF, 2, gl.FLOAT, false, S, 36);
  }

  render(t, mx = 0, my = 0, spin = 0, tilt = 0, grow = 1, idle = 1) {
    const gl = this.gl, geo = this.geo;
    if (!geo) return;
    const c = this.canvas;
    if (!this.fixed) this.resize();

    // idle is 0 for the garden: no slow drift, the bed just sits there
    const ay = (Math.sin(t * 0.23) * 0.10 + mx * 0.28) * idle + spin;
    const ax = (Math.sin(t * 0.17 + 1) * 0.04 + my * 0.16) * idle + tilt;
    const cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(ax), sx = Math.sin(ax);
    const R = [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy];
    const asp = c.width / c.height;
    const fit = geo.fit ?? 0.80;
    const cam = geo.cam ?? 6;
    const fitY = (geo.fitY ?? geo.halfY) * 1.02;
    const fitXZ = (geo.fitXZ ?? geo.halfXZ) * 1.02;
    const fitZ = (geo.fitZ ?? geo.fitXZ ?? geo.halfXZ) * 1.02;
    const extY = fitY * Math.cos(ax) + fitZ * Math.abs(Math.sin(ax));
    const uF = Math.min(fit * asp * cam / fitXZ, fit * cam / Math.max(fitY, extY));

    gl.depthMask(true);
    gl.clearColor(0.002, 0.002, 0.003, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.uniformMatrix3fv(this.U.uR, false, R);
    gl.uniform3fv(this.U.uCenter, geo.center);
    gl.uniform1f(this.U.uT, t);
    gl.uniform1f(this.U.uAsp, asp);
    gl.uniform1f(this.U.uF, uF);
    gl.uniform1f(this.U.uCam, cam);
    gl.uniform1f(this.U.uPs, Math.max(1.25, Math.min(c.height, c.width * 1.2) / 900 * 2.5));
    gl.uniform1f(this.U.uHair, 1.0 + 0.45 * Math.sin(t * 0.55));
    gl.uniform1f(this.U.uGrow, grow);
    gl.uniform1f(this.U.uBase, geo.baseY ?? geo.center[1] - geo.halfY);
    gl.uniform1f(this.U.uSpan, geo.spanY ?? geo.halfY * 2);
    gl.uniform1f(this.U.uPull, geo.pull ?? 0.86);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (this.buf.pts) {
      gl.depthMask(true);
      gl.uniform1f(this.U.uAlpha, 1); gl.uniform1f(this.U.uBias, 0);
      this.bind(this.buf.pts);
      gl.drawArrays(gl.POINTS, 0, this.buf.pts.n);
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    if (this.buf.conn) {
      gl.uniform1f(this.U.uAlpha, 0.16);
      gl.uniform1f(this.U.uBias, 0.5);
      this.bind(this.buf.conn);
      gl.drawArrays(gl.LINES, 0, this.buf.conn.n);
    }
    if (this.buf.hair) {
      gl.uniform1f(this.U.uAlpha, 0.7);
      gl.uniform1f(this.U.uBias, 0.004);
      this.bind(this.buf.hair);
      gl.drawArrays(gl.LINES, 0, this.buf.hair.n);
    }
  }

  dispose() {
    const gl = this.gl;
    for (const k of ['pts', 'hair', 'conn']) if (this.buf[k]) gl.deleteBuffer(this.buf[k].b);
    gl.deleteProgram(this.prog);
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
  }
}
