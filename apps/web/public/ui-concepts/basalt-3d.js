// OpenFinShaper — Basalt & Brass 3D Fin Inspection Modes (WebGL, CSP-safe)
(() => {
  const MODE_INFO = {
    g10: {
      heading: 'G10 Layers',
      explainer:
        '<strong>G10 fiberglass lamination rings:</strong> Planar epoxy/E-glass plies slice the foil at constant thickness intervals. Even, smoothly nested rings confirm fair foil flow; any flat spot or asymmetry bends the contour lines immediately.',
    },
    translucent: {
      heading: 'Translucency',
      explainer:
        '<strong>Backlit thickness reading:</strong> Optical Beer-Lambert absorption makes thick core regions deep and opaque while thin trailing edges and tips glow bright — just like holding a glassed fin up to the sky or a light table.',
    },
    shadows: {
      heading: 'Shadows & Highlights',
      explainer:
        '<strong>Light-grey matte clay:</strong> Neutral matte surface under directional studio raking light. Rotate the lamp angle to sweep soft highlights and shadow terminators across the foil curvature.',
    },
  };

  const state = {
    mode: 'g10', // 'g10' | 'translucent' | 'shadows'
    tint: 'g10', // 'g10' | 'red' | 'amber'
    plyPitch: 0.3, // mm per G10 ply layer
    plyContrast: 0.35, // natural G10 lamination contrast (subtle by default)
    weave: 0.4, // subtle fiberglass cloth weave strength
    opacityDensity: 0.38, // Beer-Lambert absorption coefficient
    backlight: 0.78, // studio lightbox intensity in translucent mode
    lightAngle: 38, // degrees around fin in shadows mode
    lightRaking: true, // raking vs soft studio light
    lightFollow: true, // true = studio light follows camera (illuminates both sides), false = fixed world light
    shape: 'raked', // 'raked' | 'elliptical'
    foil: 'flat', // 'flat' | '8020' | 'double'
    cant: 6.0, // degrees
    camPreset: 'threeQuarter',
    yaw: -0.46,
    pitch: 0.2,
    zoom: 1.0,
    slice: false,
    sliceV: true,
    sliceH: false,
    sliceFrac: 0.44,
    sliceHFrac: 0.42,
    cutLinePt: 2, // 1 | 2 | 3 | 4 pt section cut outline width
    zebra: false,
    dragging: false,
    lastX: 0,
    lastY: 0,
  };

  const CAM_PRESETS = {
    threeQuarter: { yaw: -0.46, pitch: 0.2, zoom: 1.0 },
    inside: { yaw: Math.PI - 0.46, pitch: 0.2, zoom: 1.0 },
    edge: { yaw: -1.32, pitch: 0.14, zoom: 1.08 },
    top: { yaw: -0.1, pitch: 1.38, zoom: 1.05 },
  };

  // --- Parametric Fin Geometry ---
  function sampleCubic(p0, c1, c2, p3, steps) {
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      out.push({
        x: mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p3.x,
        y: mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p3.y,
      });
    }
    return out;
  }

  function outlineKnots(shape) {
    if (shape === 'elliptical') {
      return [
        { x: 0, y: 0, nX: 16, nY: 48, pX: 0, pY: 0 },
        { x: 68, y: 128, pX: 30, pY: 128, nX: 102, nY: 128 },
        { x: 122, y: 0, pX: 120, pY: 44, nX: 122, nY: 0 },
      ];
    }
    // Classic raked surf fin matching SOAR proportions
    return [
      { x: 0, y: 0, pX: 0, pY: 0, nX: 14, nY: 44 },
      { x: 48, y: 92, pX: 24, pY: 64, nX: 74, nY: 120 },
      { x: 112, y: 134, pX: 88, pY: 134, nX: 130, nY: 132 },
      { x: 114, y: 74, pX: 131, pY: 108, nX: 98, nY: 44 },
      { x: 126, y: 0, pX: 110, pY: 22, nX: 126, nY: 0 },
    ];
  }

  function sampleOutline(shape) {
    const ks = outlineKnots(shape);
    const pts = [];
    for (let i = 0; i < ks.length - 1; i++) {
      const a = ks[i];
      const b = ks[i + 1];
      const seg = sampleCubic(
        { x: a.x, y: a.y },
        { x: a.nX, y: a.nY },
        { x: b.pX, y: b.pY },
        { x: b.x, y: b.y },
        40,
      );
      if (i > 0) seg.shift();
      pts.push(...seg);
    }
    return pts;
  }

  function chordAt(y, pts) {
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if ((a.y <= y && b.y >= y) || (b.y <= y && a.y >= y)) {
        const t = Math.abs(b.y - a.y) < 1e-5 ? 0.5 : (y - a.y) / (b.y - a.y);
        const ix = a.x + t * (b.x - a.x);
        if (ix < minX) minX = ix;
        if (ix > maxX) maxX = ix;
      }
    }
    if (!Number.isFinite(minX)) return null;
    return { x0: minX, x1: maxX };
  }

  // Smooth NACA-like foil distribution normalized to max 1.0 at u ~ 0.30
  function foilProfile(u) {
    const c = Math.max(0, Math.min(1, u));
    const v =
      2.969 * Math.sqrt(c) - 1.26 * c - 3.516 * c * c + 2.843 * c * c * c - 1.015 * c * c * c * c;
    return Math.max(0, v / 1.0);
  }

  function taperAt(yn) {
    const minT = 0.75; // mm minimum edge/tip thickness
    const rootT = 8.6;
    const t = Math.max(0, Math.min(1, yn));
    // Smooth dome closure toward tip
    const body = Math.pow(1 - Math.pow(t, 1.55), 0.72);
    return minT + (rootT - minT) * body;
  }

  function buildFinMesh() {
    const pts = sampleOutline(state.shape);
    const maxY = Math.max(...pts.map((p) => p.y));
    const baseMin = pts[0].x;
    const baseMax = pts[pts.length - 1].x;
    const cx = (baseMin + baseMax) * 0.5;
    const cy = maxY * 0.44;
    const cantRad = (state.cant * Math.PI) / 180;
    const tanCant = Math.tan(cantRad);
    const minEdge = 0.75;
    const outShare = state.foil === 'double' ? 0.5 : state.foil === '8020' ? 0.8 : 1.0;

    const rows = 68;
    const cols = 42;

    // Cosine spacing along chord (concentrated at LE/TE) and tip-refined spacing along span
    const us = Array.from(
      { length: cols + 1 },
      (_, j) => (1 - Math.cos((Math.PI * j) / cols)) * 0.5,
    );
    const ys = Array.from({ length: rows + 1 }, (_, r) => {
      const f = r / rows;
      return Math.sin(Math.PI * 0.5 * f) * 0.996;
    });

    const outerGrid = [];
    const innerGrid = [];

    for (let r = 0; r <= rows; r++) {
      const yn = ys[r];
      const y = yn * maxY;
      const ch = chordAt(y, pts);
      if (!ch) continue;
      const chordLen = Math.max(1.2, ch.x1 - ch.x0);
      // Cap thickness by chord aspect near very tip so tip stays rounded & smooth
      const rawT = taperAt(yn);
      const maxT = Math.min(rawT, minEdge + chordLen * 0.16);
      const foilT = Math.max(0, maxT - minEdge);

      const rowO = [];
      const rowI = [];
      for (let j = 0; j <= cols; j++) {
        const u = us[j];
        const x = ch.x0 + u * chordLen;
        const f = foilProfile(u);
        const localT = minEdge + foilT * f;
        // Blade-local z (before cant) for G10 planar ply slicing
        const zOutLocal = localT * outShare;
        const zInLocal = -localT * (1 - outShare);
        const shift = y * tanCant;
        rowO.push({
          x: x - cx,
          y: y - cy,
          z: shift + zOutLocal,
          thick: localT,
          bladeZ: zOutLocal,
          uvx: x,
          uvy: y,
        });
        rowI.push({
          x: x - cx,
          y: y - cy,
          z: shift + zInLocal,
          thick: localT,
          bladeZ: zInLocal,
          uvx: x,
          uvy: y,
        });
      }
      outerGrid.push(rowO);
      innerGrid.push(rowI);
    }

    const nRows = outerGrid.length;
    const verts = []; // stride 11: pos(3), norm(3), thick(1), bladeZ(1), uv(2), part(1)
    const indices = [];

    function pushVert(p, nx, ny, nz, part) {
      const idx = verts.length / 11;
      verts.push(p.x, p.y, p.z, nx, ny, nz, p.thick, p.bladeZ, p.uvx, p.uvy, part);
      return idx;
    }

    function addGridSurface(grid, flip) {
      const baseIdx = verts.length / 11;
      for (let r = 0; r < nRows; r++) {
        for (let j = 0; j <= cols; j++) {
          const p = grid[r][j];
          const pL = grid[r][Math.max(0, j - 1)];
          const pR = grid[r][Math.min(cols, j + 1)];
          const pD = grid[Math.max(0, r - 1)][j];
          const pU = grid[Math.min(nRows - 1, r + 1)][j];
          const ux = pR.x - pL.x;
          const uy = pR.y - pL.y;
          const uz = pR.z - pL.z;
          const vx = pU.x - pD.x;
          const vy = pU.y - pD.y;
          const vz = pU.z - pD.z;
          let nx = uy * vz - uz * vy;
          let ny = uz * vx - ux * vz;
          let nz = ux * vy - uy * vx;
          if (flip) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }
          const len = Math.hypot(nx, ny, nz) || 1;
          pushVert(p, nx / len, ny / len, nz / len, 0);
        }
      }
      const stride = cols + 1;
      for (let r = 0; r < nRows - 1; r++) {
        for (let j = 0; j < cols; j++) {
          const a = baseIdx + r * stride + j;
          const b = a + 1;
          const c = a + stride + 1;
          const d = a + stride;
          if (!flip) {
            indices.push(a, b, c, a, c, d);
          } else {
            indices.push(a, c, b, a, d, c);
          }
        }
      }
    }

    // Outside (+Z) and inside (-Z) faces
    addGridSurface(outerGrid, false);
    addGridSurface(innerGrid, true);

    // Perimeter blunt edge strips (LE, TE, tip, root) so fin is 100% solid from every orbit angle
    function addEdgeStrip(seqA, seqB, flip) {
      const baseIdx = verts.length / 11;
      for (let i = 0; i < seqA.length; i++) {
        const a = seqA[i];
        const b = seqB[i];
        const prevA = seqA[Math.max(0, i - 1)];
        const nextA = seqA[Math.min(seqA.length - 1, i + 1)];
        const tx = nextA.x - prevA.x;
        const ty = nextA.y - prevA.y;
        const tz = nextA.z - prevA.z;
        const sx = b.x - a.x;
        const sy = b.y - a.y;
        const sz = b.z - a.z;
        let nx = ty * sz - tz * sy;
        let ny = tz * sx - tx * sz;
        let nz = tx * sy - ty * sx;
        if (flip) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        const len = Math.hypot(nx, ny, nz) || 1;
        pushVert(a, nx / len, ny / len, nz / len, 0);
        pushVert(b, nx / len, ny / len, nz / len, 0);
      }
      for (let i = 0; i < seqA.length - 1; i++) {
        const i0 = baseIdx + i * 2;
        const i1 = i0 + 1;
        const i2 = i0 + 3;
        const i3 = i0 + 2;
        if (!flip) indices.push(i0, i1, i2, i0, i2, i3);
        else indices.push(i0, i2, i1, i0, i3, i2);
      }
    }

    // Leading edge (j=0)
    addEdgeStrip(
      outerGrid.map((r) => r[0]),
      innerGrid.map((r) => r[0]),
      true,
    );
    // Trailing edge (j=cols)
    addEdgeStrip(
      outerGrid.map((r) => r[cols]),
      innerGrid.map((r) => r[cols]),
      false,
    );
    // Tip cap (r=nRows-1)
    addEdgeStrip(outerGrid[nRows - 1], innerGrid[nRows - 1], false);
    // Root cap (r=0)
    addEdgeStrip(outerGrid[0], innerGrid[0], true);

    // Futures-style base tab (112 mm × 18.5 mm × 6.85 mm)
    const tabX0 = baseMin + 8 - cx;
    const tabX1 = Math.min(baseMax - 4, baseMin + 120) - cx;
    const tabY0 = -18.5 - cy;
    const tabY1 = 0.2 - cy;
    const tabZCenter = state.foil === 'double' ? 0 : state.foil === '8020' ? 2.5 : 4.2;
    const tabHalfZ = 3.42;
    const z0 = tabZCenter - tabHalfZ;
    const z1 = tabZCenter + tabHalfZ;

    function addQuad(p0, p1, p2, p3, nx, ny, nz) {
      const bIdx = verts.length / 11;
      for (const p of [p0, p1, p2, p3]) {
        pushVert(
          {
            x: p[0],
            y: p[1],
            z: p[2],
            thick: 7.0,
            bladeZ: p[2] - z0,
            uvx: (p[0] - tabX0) / Math.max(1, tabX1 - tabX0),
            uvy: (p[1] - tabY0) / Math.max(1, tabY1 - tabY0),
          },
          nx,
          ny,
          nz,
          1,
        );
      }
      indices.push(bIdx, bIdx + 1, bIdx + 2, bIdx, bIdx + 2, bIdx + 3);
    }

    addQuad(
      [tabX0, tabY0, z1],
      [tabX1, tabY0, z1],
      [tabX1, tabY1, z1],
      [tabX0, tabY1, z1],
      0,
      0,
      1,
    );
    addQuad(
      [tabX1, tabY0, z0],
      [tabX0, tabY0, z0],
      [tabX0, tabY1, z0],
      [tabX1, tabY1, z0],
      0,
      0,
      -1,
    );
    addQuad(
      [tabX0, tabY0, z0],
      [tabX1, tabY0, z0],
      [tabX1, tabY0, z1],
      [tabX0, tabY0, z1],
      0,
      -1,
      0,
    );
    addQuad(
      [tabX0, tabY1, z1],
      [tabX1, tabY1, z1],
      [tabX1, tabY1, z0],
      [tabX0, tabY1, z0],
      0,
      1,
      0,
    );
    addQuad(
      [tabX0, tabY0, z0],
      [tabX0, tabY0, z1],
      [tabX0, tabY1, z1],
      [tabX0, tabY1, z0],
      -1,
      0,
      0,
    );
    addQuad(
      [tabX1, tabY0, z1],
      [tabX1, tabY0, z0],
      [tabX1, tabY1, z0],
      [tabX1, tabY1, z1],
      1,
      0,
      0,
    );

    let bladeMinX = Infinity;
    let bladeMaxX = -Infinity;
    let bladeMinY = Infinity;
    let bladeMaxY = -Infinity;
    for (const row of outerGrid) {
      for (const p of row) {
        if (p.x < bladeMinX) bladeMinX = p.x;
        if (p.x > bladeMaxX) bladeMaxX = p.x;
        if (p.y < bladeMinY) bladeMinY = p.y;
        if (p.y > bladeMaxY) bladeMaxY = p.y;
      }
    }

    return {
      verts: new Float32Array(verts),
      indices: new Uint16Array(indices),
      outerGrid,
      innerGrid,
      cx,
      cy,
      maxY,
      baseMin,
      baseMax,
      bladeMinX,
      bladeMaxX,
      bladeMinY,
      bladeMaxY,
    };
  }

  // Exact triangle-plane intersection returning 3D line segments + blade cross-section metrics
  function sliceFinMesh(mesh, axis, planeVal) {
    const verts = mesh.verts;
    const indices = mesh.indices;
    const stride = 11;
    const segs = [];
    let minSpan = Infinity;
    let maxSpan = -Infinity;
    let minBz = Infinity;
    let maxBz = -Infinity;
    const spanAxis = axis === 0 ? 1 : 0;

    for (let t = 0; t < indices.length; t += 3) {
      const o0 = indices[t] * stride;
      const o1 = indices[t + 1] * stride;
      const o2 = indices[t + 2] * stride;

      const d0 = verts[o0 + axis] - planeVal;
      const d1 = verts[o1 + axis] - planeVal;
      const d2 = verts[o2 + axis] - planeVal;

      const s0 = d0 >= 0 ? 1 : 0;
      const s1 = d1 >= 0 ? 1 : 0;
      const s2 = d2 >= 0 ? 1 : 0;
      if (s0 === s1 && s1 === s2) continue;

      const isBlade = verts[o0 + 10] < 0.5;
      const hits = [];
      const edges = [
        [o0, d0, s0, o1, d1, s1],
        [o1, d1, s1, o2, d2, s2],
        [o2, d2, s2, o0, d0, s0],
      ];
      for (let e = 0; e < 3; e++) {
        const [oa, da, sa, ob, db, sb] = edges[e];
        if (sa === sb) continue;
        const f = da / (da - db);
        const px = verts[oa] + f * (verts[ob] - verts[oa]);
        const py = verts[oa + 1] + f * (verts[ob + 1] - verts[oa + 1]);
        const pz = verts[oa + 2] + f * (verts[ob + 2] - verts[oa + 2]);
        hits.push(px, py, pz);
        if (isBlade) {
          const sv = spanAxis === 1 ? py : px;
          const bz = verts[oa + 7] + f * (verts[ob + 7] - verts[oa + 7]);
          if (sv < minSpan) minSpan = sv;
          if (sv > maxSpan) maxSpan = sv;
          if (bz < minBz) minBz = bz;
          if (bz > maxBz) maxBz = bz;
        }
      }
      if (hits.length === 6) {
        segs.push(hits[0], hits[1], hits[2], hits[3], hits[4], hits[5]);
      }
    }

    const measure =
      Number.isFinite(minSpan) && Number.isFinite(minBz)
        ? { length: maxSpan - minSpan, thickness: maxBz - minBz }
        : null;
    return { positions: new Float32Array(segs), measure };
  }

  // High-contrast thin section-cut outline color tailored to the active display mode & tint
  function cutColorForView() {
    if (state.zebra) {
      return { hex: '#FF3B6B', rgb: [1.0, 0.23, 0.42] };
    }
    if (state.mode === 'g10') {
      return { hex: '#FF5E42', rgb: [1.0, 0.37, 0.26] };
    }
    if (state.mode === 'translucent') {
      if (state.tint === 'red') return { hex: '#00C8E8', rgb: [0.0, 0.78, 0.91] };
      if (state.tint === 'amber') return { hex: '#2563EB', rgb: [0.15, 0.39, 0.92] };
      return { hex: '#E03A2E', rgb: [0.88, 0.23, 0.18] };
    }
    // Shadows & Highlights (light-grey matte clay on dark basalt)
    return { hex: '#22D3EE', rgb: [0.13, 0.83, 0.93] };
  }

  // --- Minimal 4x4 Matrix Math ---
  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1 / Math.tan(fovRad * 0.5);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect,
      0,
      0,
      0,
      0,
      f,
      0,
      0,
      0,
      0,
      (far + near) * nf,
      -1,
      0,
      0,
      2 * far * near * nf,
      0,
    ]);
  }

  function mat4Mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        o[c * 4 + r] =
          a[r] * b[c * 4] +
          a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] +
          a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }

  function mat4LookAt(eye, target, up) {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len;
    zy /= len;
    zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len;
    xy /= len;
    xz /= len;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    return new Float32Array([
      xx,
      yx,
      zx,
      0,
      xy,
      yy,
      zy,
      0,
      xz,
      yz,
      zz,
      0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ]);
  }

  // --- WebGL Shaders ---
  const BG_VS = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.999, 1.0);
    }
  `;

  const BG_FS = `
    precision mediump float;
    varying vec2 vUv;
    uniform int uMode;
    uniform float uBacklight;
    uniform float uAspect;
    void main() {
      // Basalt studio gradient (#22201D top -> #131210 bottom)
      vec3 topC = vec3(0.133, 0.125, 0.114);
      vec3 botC = vec3(0.075, 0.071, 0.064);
      vec3 col = mix(botC, topC, smoothstep(0.0, 1.0, vUv.y));

      vec2 p = (vUv - vec2(0.5, 0.52)) * vec2(uAspect, 1.0);
      float r = length(p);

      if (uMode == 1) {
        // Translucent mode: soft frosted backlit lightbox behind the fin on Basalt canvas
        float halo = exp(-r * r * 2.4) * uBacklight;
        float coreGlow = exp(-r * r * 6.5) * uBacklight * 0.55;
        vec3 scrim = vec3(0.82, 0.85, 0.84);
        col = mix(col, scrim, clamp(halo * 0.62 + coreGlow * 0.32, 0.0, 0.78));
      } else {
        // Subtle warm studio key-pool behind fin
        float pool = exp(-r * r * 2.2) * 0.045;
        col += vec3(0.95, 0.91, 0.84) * pool;
      }
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const FIN_VS = `
    attribute vec3 aPos;
    attribute vec3 aNorm;
    attribute float aThick;
    attribute float aBladeZ;
    attribute vec2 aUv;
    attribute float aPart;

    uniform mat4 uViewProj;

    varying vec3 vPos;
    varying vec3 vNorm;
    varying float vThick;
    varying float vBladeZ;
    varying vec2 vUv;
    varying float vPart;

    void main() {
      vPos = aPos;
      vNorm = aNorm;
      vThick = aThick;
      vBladeZ = aBladeZ;
      vUv = aUv;
      vPart = aPart;
      gl_Position = uViewProj * vec4(aPos, 1.0);
    }
  `;

  function buildFinFragmentShader(hasDeriv) {
    const ext = hasDeriv ? '#extension GL_OES_standard_derivatives : enable\n' : '';
    const fwExpr = hasDeriv ? 'max(fwidth(ply), 0.02)' : '0.06';
    return `${ext}
    precision highp float;

    varying vec3 vPos;
    varying vec3 vNorm;
    varying float vThick;
    varying float vBladeZ;
    varying vec2 vUv;
    varying float vPart;

    uniform vec3 uCamPos;
    uniform int uMode;       // 0 = G10 layers, 1 = Translucency, 2 = Shadows
    uniform int uTint;       // 0 = G10 jade, 1 = Red resin, 2 = Amber volan
    uniform float uPlyPitch; // mm per ply
    uniform float uPlyContrast;
    uniform float uWeave;
    uniform float uDensity;
    uniform float uBacklight;
    uniform vec3 uKeyDir;
    uniform vec3 uFillDir;
    uniform vec3 uStudioKey;
    uniform vec3 uStudioFill;
    uniform float uRaking;
    uniform float uZebra;
    uniform float uAlpha;

    // Subtle 45-degree E-glass fiberglass cloth weave in physical mm
    float glassWeave(vec2 mm) {
      vec2 r = vec2(mm.x + mm.y, mm.x - mm.y) * 2.75;
      float w1 = sin(r.x) * sin(r.y);
      float w2 = sin(r.x * 2.0 + 0.7) * sin(r.y * 2.0);
      return 0.5 + 0.35 * w1 + 0.15 * w2;
    }

    // Oval hole SDF on tab side faces (4 SOAR-style weight-saving ovals)
    float tabHoleMask(vec2 uv) {
      float mask = 1.0;
      for (int i = 0; i < 4; i++) {
        float cx = 0.17 + float(i) * 0.22;
        vec2 d = (uv - vec2(cx, 0.48)) / vec2(0.072, 0.27);
        float dist = length(d) - 1.0;
        mask = min(mask, smoothstep(-0.08, 0.08, dist));
      }
      return mask;
    }

    void main() {
      vec3 N = normalize(vNorm);
      if (!gl_FrontFacing) N = -N;
      vec3 V = normalize(uCamPos - vPos);
      float ndv = max(0.0, dot(N, V));
      float fresnel = pow(1.0 - ndv, 3.2);

      // Zebra reflection overlay works on top of any mode
      if (uZebra > 0.5 && vPart < 0.5) {
        vec3 R = reflect(-V, N);
        float stripes = sin((R.y * 10.5 + R.z * 6.5 + R.x * 3.0) * 3.14159);
        float band = smoothstep(-0.08, 0.08, stripes);
        vec3 zCol = mix(vec3(0.09, 0.09, 0.085), vec3(0.95, 0.93, 0.89), band);
        float zAlpha = uAlpha < 0.99 ? clamp(uAlpha + fresnel * 0.16, 0.0, 0.8) : 1.0;
        gl_FragColor = vec4(zCol, zAlpha);
        return;
      }

      // Tab rendering (matches each inspection material)
      if (vPart > 0.5) {
        vec3 L = normalize(uStudioKey);
        float diff = max(0.0, dot(N, L));
        float fill = max(0.0, dot(N, normalize(uStudioFill))) * 0.35;
        vec3 baseTab =
          uMode == 0 ? vec3(0.76, 0.80, 0.78) :
          uMode == 1 ? vec3(0.86, 0.85, 0.82) :
                       vec3(0.75, 0.74, 0.72);
        // Subtle brushed horizontal grain on G10 tab
        float brush = sin(vUv.y * 190.0) * 0.025;
        vec3 col = (baseTab + brush) * (0.38 + diff * 0.62 + fill);
        // 4 dark recessed oval holes on the two broad tab faces
        if (abs(N.z) > 0.65) {
          float hole = tabHoleMask(vUv);
          col = mix(vec3(0.09, 0.085, 0.08), col, hole);
        }
        float tAlpha = uAlpha < 0.99 ? clamp(uAlpha * 1.08, 0.0, 0.75) : 1.0;
        gl_FragColor = vec4(col, tAlpha);
        return;
      }

      vec3 col = vec3(0.5);

      if (uMode == 0) {
        // === 1. G10 LAYERS (Natural jade-mint fiberglass + soft planar lamination ply rings) ===
        float ply = vBladeZ / max(0.08, uPlyPitch);
        float fw = ${fwExpr};
        float phase = fract(ply);
        // Smooth optical transition between milky woven E-glass and translucent epoxy resin
        float wave = 0.5 - 0.5 * cos(phase * 6.2831853);
        float plateau = smoothstep(0.12, 0.40, phase) * (1.0 - smoothstep(0.60, 0.88, phase));
        float softBand = mix(wave, plateau, 0.32);
        // Gently fade high-frequency plies on steep slopes to avoid harsh aliasing
        float aaFade = clamp(1.0 - fw * 1.25, 0.0, 1.0);
        float band = mix(0.5, softBand, aaFade);
        // Subtle interface shadow where each ply emerges through the milled foil
        float seam = (1.0 - smoothstep(0.0, max(0.14, fw * 2.2), min(phase, 1.0 - phase))) * aaFade;

        // Natural G10 mint-jade body (milky pale mint at thin tip/edges, fresh jade-mint in thicker core)
        float thickNorm = clamp((vThick - 0.75) / 7.8, 0.0, 1.0);
        vec3 baseMint = mix(vec3(0.78, 0.95, 0.86), vec3(0.56, 0.86, 0.72), pow(thickNorm, 0.82));

        float c = uPlyContrast;
        vec3 glassTint = vec3(0.095, 0.07, 0.08) * c;
        vec3 resinTint = vec3(-0.11, -0.07, -0.085) * c;
        vec3 albedo = baseMint + mix(resinTint, glassTint, band);
        albedo -= vec3(0.055, 0.038, 0.045) * seam * c;

        // Delicate E-glass cloth weave texture
        float wv = (glassWeave(vUv) - 0.5) * 0.055 * uWeave;
        albedo += vec3(wv * 0.75, wv, wv * 0.85);

        // Soft studio lighting: satin-epoxy sheen + luminous G10 subsurface feel
        vec3 L1 = normalize(uStudioKey);
        vec3 L2 = normalize(uStudioFill);
        float diff1 = max(0.0, dot(N, L1));
        float diff2 = max(0.0, dot(N, L2)) * 0.28;
        vec3 H1 = normalize(L1 + V);
        float spec = pow(max(0.0, dot(N, H1)), 32.0) * 0.30;
        // Natural G10 thin-edge luminosity
        float edgeGlow = exp(-vThick * 0.44) * 0.14;
        col = albedo * (0.48 + diff1 * 0.48 + diff2) + vec3(0.92, 1.0, 0.95) * (spec + fresnel * 0.18 + edgeGlow);
      } else if (uMode == 1) {
        // === 2. TRANSLUCENCY (Beer-Lambert optical thickness absorption) ===
        float pathLen = vThick / max(0.42, ndv);
        float trans = exp(-uDensity * pathLen);
        float glow = clamp(trans * (0.55 + uBacklight * 0.85), 0.0, 1.0);

        vec3 deepCol;
        vec3 brightCol;
        vec3 edgeTint;
        if (uTint == 0) {
          // Translucent G10 Jade
          deepCol   = vec3(0.07, 0.27, 0.21);
          brightCol = vec3(0.68, 0.97, 0.86);
          edgeTint  = vec3(0.84, 1.0, 0.94);
        } else if (uTint == 1) {
          // Translucent Red Resin
          deepCol   = vec3(0.28, 0.03, 0.04);
          brightCol = vec3(0.98, 0.34, 0.22);
          edgeTint  = vec3(1.0, 0.56, 0.40);
        } else {
          // Translucent Amber Volan (like Photo 1)
          deepCol   = vec3(0.44, 0.18, 0.02);
          brightCol = vec3(0.97, 0.78, 0.36);
          edgeTint  = vec3(1.0, 0.88, 0.58);
        }

        // Woven fiberglass cloth becomes visible where light passes through thinner resin
        float weaveTex = (glassWeave(vUv) - 0.5) * (0.04 + 0.13 * trans) * uWeave;

        vec3 L1 = normalize(uStudioKey);
        float wrapDiff = max(0.0, (dot(N, L1) + 0.35) / 1.35);
        vec3 H1 = normalize(L1 + V);
        float spec = pow(max(0.0, dot(N, H1)), 52.0) * 0.45;

        // Thick areas are deep & opaque; thin areas transmit the backlit scrim brightly
        vec3 body = mix(deepCol * (0.52 + wrapDiff * 0.58), brightCol, pow(glow, 0.88));
        // Extra thin-edge transmission bloom at trailing edge & tip
        body += edgeTint * pow(trans, 2.2) * uBacklight * 0.32;
        body += vec3(weaveTex);

        // Dark crisp glass edge outline (Fresnel darkening at grazing edges like real glassed fin)
        float grazingEdge = pow(1.0 - ndv, 4.5);
        body = mix(body, deepCol * 0.45, grazingEdge * 0.55);
        col = body + vec3(1.0, 0.98, 0.95) * (spec + fresnel * 0.18);
      } else {
        // === 3. SHADOWS & HIGHLIGHTS (Light-grey matte studio clay) ===
        vec3 L = normalize(uKeyDir);
        vec3 Lfill = normalize(uFillDir);
        float ndl = dot(N, L);
        // Smooth terminator so subtle foil curvature pops clearly
        float diff = max(0.0, ndl);
        float softWrap = max(0.0, (ndl + 0.15) / 1.15);
        float keyTerm = mix(softWrap, diff, uRaking);

        float fill = max(0.0, dot(N, Lfill)) * mix(0.28, 0.12, uRaking);
        float hemi = (N.y * 0.5 + 0.5) * mix(0.24, 0.14, uRaking);

        // Broad satin-matte highlight (clay / primed matte grey, zero harsh plastic glare)
        vec3 H = normalize(L + V);
        float matteSpec = pow(max(0.0, dot(N, H)), mix(14.0, 22.0, uRaking)) * mix(0.14, 0.24, uRaking);

        vec3 clay = vec3(0.84, 0.83, 0.81);
        float amb = mix(0.24, 0.15, uRaking);
        col = clay * (amb + keyTerm * mix(0.68, 0.84, uRaking) + fill + hemi)
            + vec3(0.98, 0.97, 0.95) * (matteSpec + fresnel * 0.10);
      }

      float outAlpha = uAlpha < 0.99 ? clamp(uAlpha + fresnel * 0.22, 0.0, 0.78) : 1.0;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), outAlpha);
    }
  `;
  }

  // Screen-space extruded anti-aliased stroke shader (WebGL gl.lineWidth is clamped to 1px on macOS/ANGLE)
  const CUT_VS = `
    attribute vec3 aPosA;
    attribute vec3 aPosB;
    attribute float aEnd;
    attribute float aSide;
    uniform mat4 uViewProj;
    uniform vec2 uViewport;
    uniform float uWidthPx;
    varying float vDistPx;
    void main() {
      vec4 clipA = uViewProj * vec4(aPosA, 1.0);
      vec4 clipB = uViewProj * vec4(aPosB, 1.0);
      vec2 ndcA = clipA.xy / max(0.0001, clipA.w);
      vec2 ndcB = clipB.xy / max(0.0001, clipB.w);
      vec2 screenA = ndcA * uViewport * 0.5;
      vec2 screenB = ndcB * uViewport * 0.5;
      vec2 dir = screenB - screenA;
      float len = length(dir);
      vec2 t = len > 1e-4 ? dir / len : vec2(1.0, 0.0);
      vec2 n = vec2(-t.y, t.x);

      vec4 clip = mix(clipA, clipB, aEnd);
      float capSign = aEnd * 2.0 - 1.0;
      float halfW = uWidthPx * 0.5 + 0.75;
      vec2 offsetPx = n * (aSide * halfW) + t * (capSign * uWidthPx * 0.35);
      clip.xy += (offsetPx * 2.0 / uViewport) * clip.w;
      vDistPx = aSide * halfW;
      gl_Position = clip;
    }
  `;

  const CUT_FS = `
    precision mediump float;
    uniform vec3 uColor;
    uniform float uHalfW;
    varying float vDistPx;
    void main() {
      float d = abs(vDistPx);
      float cov = 1.0 - smoothstep(max(0.0, uHalfW - 0.65), uHalfW + 0.65, d);
      if (cov <= 0.01) discard;
      gl_FragColor = vec4(uColor, cov);
    }
  `;

  function buildCutLineQuads(segPositions) {
    const segCount = Math.floor(segPositions.length / 6);
    // 6 vertices (2 triangles) per segment, 8 floats per vertex: posA(3), posB(3), end(1), side(1)
    const out = new Float32Array(segCount * 6 * 8);
    let o = 0;
    for (let i = 0; i < segCount; i++) {
      const s = i * 6;
      const ax = segPositions[s];
      const ay = segPositions[s + 1];
      const az = segPositions[s + 2];
      const bx = segPositions[s + 3];
      const by = segPositions[s + 4];
      const bz = segPositions[s + 5];
      const corners = [
        [0, -1],
        [1, -1],
        [1, 1],
        [0, -1],
        [1, 1],
        [0, 1],
      ];
      for (let c = 0; c < 6; c++) {
        out[o++] = ax;
        out[o++] = ay;
        out[o++] = az;
        out[o++] = bx;
        out[o++] = by;
        out[o++] = bz;
        out[o++] = corners[c][0];
        out[o++] = corners[c][1];
      }
    }
    return out;
  }

  // --- WebGL Setup ---
  const canvas = document.getElementById('fin-canvas');
  const gl =
    canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: false }) ||
    canvas.getContext('experimental-webgl');

  let bgProg = null;
  let finProg = null;
  let cutProg = null;
  let bgBuf = null;
  let finVbo = null;
  let finIbo = null;
  let cutVbo = null;
  let finMesh = null;

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function createProgram(vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(p));
    }
    return p;
  }

  function initWebGL() {
    if (!gl) {
      document.getElementById('hud-renderer-label').textContent = 'WebGL unavailable';
      return;
    }
    const hasDeriv = Boolean(gl.getExtension('OES_standard_derivatives'));
    bgProg = createProgram(BG_VS, BG_FS);
    finProg = createProgram(FIN_VS, buildFinFragmentShader(hasDeriv));
    cutProg = createProgram(CUT_VS, CUT_FS);

    bgBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bgBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    finVbo = gl.createBuffer();
    finIbo = gl.createBuffer();
    cutVbo = gl.createBuffer();
    uploadFinMesh();
  }

  function uploadFinMesh() {
    finMesh = buildFinMesh();
    if (!gl) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, finVbo);
    gl.bufferData(gl.ARRAY_BUFFER, finMesh.verts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, finIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, finMesh.indices, gl.STATIC_DRAW);
  }

  function resizeCanvas() {
    const host = document.getElementById('viewport-host');
    const rect = host.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(320, Math.round(rect.width * dpr));
    canvas.height = Math.max(320, Math.round(rect.height * dpr));
    render();
  }

  function render() {
    if (!gl || !finMesh) return;
    const w = canvas.width;
    const h = canvas.height;
    const aspect = w / h;

    gl.viewport(0, 0, w, h);
    gl.clearColor(0.09, 0.088, 0.08, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Background quad
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(bgProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, bgBuf);
    const bgPos = gl.getAttribLocation(bgProg, 'aPos');
    gl.enableVertexAttribArray(bgPos);
    gl.vertexAttribPointer(bgPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1i(
      gl.getUniformLocation(bgProg, 'uMode'),
      state.mode === 'g10' ? 0 : state.mode === 'translucent' ? 1 : 2,
    );
    gl.uniform1f(gl.getUniformLocation(bgProg, 'uBacklight'), state.backlight);
    gl.uniform1f(gl.getUniformLocation(bgProg, 'uAspect'), aspect);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(bgPos);

    // 2. 3D Fin mesh
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(finProg);

    const dist = 290 / state.zoom;
    const cp = Math.cos(state.pitch);
    const sp = Math.sin(state.pitch);
    const cy = Math.cos(state.yaw);
    const sy = Math.sin(state.yaw);
    const camPos = [dist * cp * sy, dist * sp + 6, dist * cp * cy];
    const view = mat4LookAt(camPos, [0, 4, 2], [0, 1, 0]);
    const proj = mat4Perspective((34 * Math.PI) / 180, aspect, 10, 1400);
    const viewProj = mat4Mul(proj, view);

    gl.uniformMatrix4fv(gl.getUniformLocation(finProg, 'uViewProj'), false, viewProj);
    gl.uniform3fv(gl.getUniformLocation(finProg, 'uCamPos'), camPos);
    gl.uniform1i(
      gl.getUniformLocation(finProg, 'uMode'),
      state.mode === 'g10' ? 0 : state.mode === 'translucent' ? 1 : 2,
    );
    gl.uniform1i(
      gl.getUniformLocation(finProg, 'uTint'),
      state.tint === 'g10' ? 0 : state.tint === 'red' ? 1 : 2,
    );
    gl.uniform1f(gl.getUniformLocation(finProg, 'uPlyPitch'), state.plyPitch);
    gl.uniform1f(gl.getUniformLocation(finProg, 'uPlyContrast'), state.plyContrast);
    gl.uniform1f(gl.getUniformLocation(finProg, 'uWeave'), state.weave);
    gl.uniform1f(gl.getUniformLocation(finProg, 'uDensity'), state.opacityDensity);
    gl.uniform1f(gl.getUniformLocation(finProg, 'uBacklight'), state.backlight);

    // Transform a view-local light direction into world space when Light: Follow is active,
    // so orbiting to the inside face illuminates both sides of 80/20 and flat-inside fins.
    const toLightWorld = (lx, ly, lz) => {
      if (!state.lightFollow) return [lx, ly, lz];
      const rx = view[0],
        ry = view[4],
        rz = view[8];
      const ux = view[1],
        uy = view[5],
        uz = view[9];
      const ox = view[2],
        oy = view[6],
        oz = view[10];
      return [
        lx * rx + ly * ux + lz * ox,
        lx * ry + ly * uy + lz * oy,
        lx * rz + ly * uz + lz * oz,
      ];
    };

    const la = (state.lightAngle * Math.PI) / 180;
    const elev = state.lightRaking ? 0.32 : 0.68;
    const ce = Math.cos(elev);
    const keyLocalX = Math.sin(la) * ce;
    const keyLocalY = Math.sin(elev) + 0.15;
    const keyLocalZ = Math.cos(la) * ce;
    gl.uniform3fv(
      gl.getUniformLocation(finProg, 'uKeyDir'),
      toLightWorld(keyLocalX, keyLocalY, keyLocalZ),
    );
    gl.uniform3fv(
      gl.getUniformLocation(finProg, 'uFillDir'),
      toLightWorld(-keyLocalX * 0.7, -0.35, 0.45),
    );
    gl.uniform3fv(gl.getUniformLocation(finProg, 'uStudioKey'), toLightWorld(-0.42, 0.68, 0.62));
    gl.uniform3fv(gl.getUniformLocation(finProg, 'uStudioFill'), toLightWorld(0.58, -0.18, 0.45));
    gl.uniform1f(gl.getUniformLocation(finProg, 'uRaking'), state.lightRaking ? 1.0 : 0.25);
    gl.uniform1f(gl.getUniformLocation(finProg, 'uZebra'), state.zebra ? 1.0 : 0.0);

    gl.bindBuffer(gl.ARRAY_BUFFER, finVbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, finIbo);
    const stride = 11 * 4;
    const finAttrNames = ['aPos', 'aNorm', 'aThick', 'aBladeZ', 'aUv', 'aPart'];
    const finAttrSpecs = [
      [3, 0],
      [3, 3],
      [1, 6],
      [1, 7],
      [2, 8],
      [1, 10],
    ];
    const finAttrLocs = [];
    for (let i = 0; i < finAttrNames.length; i++) {
      const loc = gl.getAttribLocation(finProg, finAttrNames[i]);
      if (loc < 0) continue;
      finAttrLocs.push(loc);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(
        loc,
        finAttrSpecs[i][0],
        gl.FLOAT,
        false,
        stride,
        finAttrSpecs[i][1] * 4,
      );
    }

    const alphaLoc = gl.getUniformLocation(finProg, 'uAlpha');
    if (state.slice) {
      // Analysis / section cut mode: ghosted see-through blade (no section cut plane quad)
      const baseAlpha = state.zebra ? 0.45 : state.mode === 'translucent' ? 0.34 : 0.3;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.enable(gl.CULL_FACE);

      // Two-pass back-then-front draw for clean transparent silhouette without self-overlap
      gl.cullFace(gl.FRONT);
      gl.uniform1f(alphaLoc, baseAlpha * 0.72);
      gl.drawElements(gl.TRIANGLES, finMesh.indices.length, gl.UNSIGNED_SHORT, 0);

      gl.cullFace(gl.BACK);
      gl.uniform1f(alphaLoc, baseAlpha);
      gl.drawElements(gl.TRIANGLES, finMesh.indices.length, gl.UNSIGNED_SHORT, 0);

      gl.disable(gl.CULL_FACE);
      gl.depthMask(true);
    } else {
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(true);
      gl.uniform1f(alphaLoc, 1.0);
      gl.drawElements(gl.TRIANGLES, finMesh.indices.length, gl.UNSIGNED_SHORT, 0);
    }

    for (const loc of finAttrLocs) {
      gl.disableVertexAttribArray(loc);
    }

    // 3. Thin high-contrast 3D section cut outline(s) drawn directly over the translucent fin
    if (state.slice) {
      const inset = 0.35;
      const sliceX =
        finMesh.bladeMinX +
        inset +
        state.sliceFrac * (finMesh.bladeMaxX - finMesh.bladeMinX - inset * 2);
      const sliceY =
        finMesh.bladeMinY +
        inset +
        state.sliceHFrac * (finMesh.bladeMaxY - finMesh.bladeMinY - inset * 2);

      const vCut = state.sliceV ? sliceFinMesh(finMesh, 0, sliceX) : null;
      const hCut = state.sliceH ? sliceFinMesh(finMesh, 1, sliceY) : null;
      const cutColor = cutColorForView();

      const dpr = canvas.width / Math.max(1, canvas.clientWidth);
      const widthPx = state.cutLinePt * (4 / 3) * dpr;

      const drawCutLines = (positions) => {
        if (!positions || positions.length === 0) return;
        const quadVerts = buildCutLineQuads(positions);
        if (quadVerts.length === 0) return;
        gl.useProgram(cutProg);
        gl.uniformMatrix4fv(gl.getUniformLocation(cutProg, 'uViewProj'), false, viewProj);
        gl.uniform2f(gl.getUniformLocation(cutProg, 'uViewport'), w, h);
        gl.uniform1f(gl.getUniformLocation(cutProg, 'uWidthPx'), widthPx);
        gl.uniform1f(gl.getUniformLocation(cutProg, 'uHalfW'), widthPx * 0.5);
        gl.uniform3fv(gl.getUniformLocation(cutProg, 'uColor'), cutColor.rgb);

        gl.bindBuffer(gl.ARRAY_BUFFER, cutVbo);
        gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.DYNAMIC_DRAW);
        const cutStride = 8 * 4;
        const cutSpecs = [
          ['aPosA', 3, 0],
          ['aPosB', 3, 3],
          ['aEnd', 1, 6],
          ['aSide', 1, 7],
        ];
        const cutLocs = [];
        for (let i = 0; i < cutSpecs.length; i++) {
          const loc = gl.getAttribLocation(cutProg, cutSpecs[i][0]);
          if (loc < 0) continue;
          cutLocs.push(loc);
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(
            loc,
            cutSpecs[i][1],
            gl.FLOAT,
            false,
            cutStride,
            cutSpecs[i][2] * 4,
          );
        }
        gl.disable(gl.DEPTH_TEST);
        gl.drawArrays(gl.TRIANGLES, 0, quadVerts.length / 8);
        for (const loc of cutLocs) {
          gl.disableVertexAttribArray(loc);
        }
        gl.enable(gl.DEPTH_TEST);
      };

      if (vCut) drawCutLines(vCut.positions);
      if (hCut) drawCutLines(hCut.positions);
      gl.disable(gl.BLEND);

      updateSliceReadout(sliceX, vCut, sliceY, hCut, cutColor);
    }
  }

  function updateSliceReadout(sliceX, vCut, sliceY, hCut, cutColor) {
    if (!state.slice || !finMesh) return;
    const swatch = document.getElementById('cut-swatch');
    if (swatch) swatch.style.background = cutColor.hex;

    const vRo = document.getElementById('slice-readout');
    if (vRo) {
      if (state.sliceV && vCut) {
        vRo.style.display = 'inline';
        const distMm = Math.round(sliceX + finMesh.cx - finMesh.baseMin);
        vRo.textContent = vCut.measure
          ? `V: ${distMm} mm back · ${Math.round(vCut.measure.length)} mm high · ${vCut.measure.thickness.toFixed(1)} mm thick`
          : `V: ${distMm} mm back · clear of blade`;
      } else {
        vRo.style.display = 'none';
      }
    }

    const hRo = document.getElementById('hslice-readout');
    if (hRo) {
      if (state.sliceH && hCut) {
        hRo.style.display = 'inline';
        const upMm = Math.round(sliceY + finMesh.cy);
        hRo.textContent = hCut.measure
          ? `H: ${upMm} mm up · chord ${Math.round(hCut.measure.length)} mm · ${hCut.measure.thickness.toFixed(1)} mm thick`
          : `H: ${upMm} mm up · above tip`;
      } else {
        hRo.style.display = 'none';
      }
    }
  }

  // --- Mini 2D Linked Views ---
  function drawMiniViews() {
    const foilCv = document.getElementById('mini-foil');
    if (foilCv) {
      const ctx = foilCv.getContext('2d');
      const w = foilCv.width;
      const h = foilCv.height;
      ctx.clearRect(0, 0, w, h);
      const outFrac = state.foil === 'double' ? 0.5 : state.foil === '8020' ? 0.8 : 1.0;
      const inFrac = 1 - outFrac;
      const baseY = state.foil === 'double' ? h * 0.5 : state.foil === '8020' ? h * 0.64 : h * 0.72;
      ctx.strokeStyle = 'rgba(245,239,230,0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(12, baseY);
      ctx.lineTo(w - 12, baseY);
      ctx.stroke();

      const x0 = 16;
      const x1 = w - 16;
      const totalAmp = h * 0.56;
      ctx.beginPath();
      ctx.moveTo(x0, baseY);
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        ctx.lineTo(x0 + u * (x1 - x0), baseY - foilProfile(u) * totalAmp * outFrac);
      }
      if (inFrac > 0) {
        for (let i = 48; i >= 0; i--) {
          const u = i / 48;
          ctx.lineTo(x0 + u * (x1 - x0), baseY + foilProfile(u) * totalAmp * inFrac);
        }
      } else {
        ctx.lineTo(x1, baseY);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(212,168,83,0.16)';
      ctx.fill();
      ctx.strokeStyle = '#F5EFE6';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    const taperCv = document.getElementById('mini-taper');
    if (taperCv) {
      const ctx = taperCv.getContext('2d');
      const w = taperCv.width;
      const h = taperCv.height;
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(245,239,230,0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(12, h - 10);
      ctx.lineTo(w - 12, h - 10);
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const x = 16 + t * (w - 32);
        const y = h - 10 - (taperAt(t) / 9.2) * (h - 20);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#D4A853';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    const sub = document.getElementById('mini-foil-sub');
    const foilName =
      state.foil === 'double' ? '50 / 50' : state.foil === '8020' ? '80 / 20' : 'Flat inside';
    if (sub) sub.textContent = `${foilName} · 8.6 mm`;
  }

  // --- UI Controls Sync ---
  function renderModeControls() {
    const host = document.getElementById('mode-controls');
    const heading = document.getElementById('rail-mode-heading');
    const explainer = document.getElementById('mode-explainer');
    const hudLabel = document.getElementById('hud-mode-label');
    const tintPill = document.getElementById('tint-pill');

    heading.textContent = MODE_INFO[state.mode].heading;
    explainer.innerHTML = MODE_INFO[state.mode].explainer;
    tintPill.style.display = state.mode === 'translucent' ? 'inline-flex' : 'none';

    if (state.mode === 'g10') {
      hudLabel.textContent = `G10 · ${state.plyPitch.toFixed(2)} mm plies`;
      host.innerHTML = `
        <div class="kv-row">
          <span class="kv-label">Ply pitch</span>
          <div class="seg-bar">
            <button type="button" class="rail-btn ${state.plyPitch === 0.22 ? 'is-active' : ''}" data-ply="0.22">0.22</button>
            <button type="button" class="rail-btn ${state.plyPitch === 0.3 ? 'is-active' : ''}" data-ply="0.3">0.30</button>
            <button type="button" class="rail-btn ${state.plyPitch === 0.5 ? 'is-active' : ''}" data-ply="0.5">0.50</button>
            <button type="button" class="rail-btn ${state.plyPitch === 0.8 ? 'is-active' : ''}" data-ply="0.8">0.80</button>
          </div>
        </div>
        <div class="slider-row">
          <div class="slider-head">
            <span class="kv-label">Layer contrast</span>
            <span class="mono kv-val" id="contrast-val">${Math.round(state.plyContrast * 100)}%</span>
          </div>
          <input type="range" class="basalt-range" id="contrast-slider" min="10" max="100" value="${Math.round(state.plyContrast * 100)}" />
        </div>
        <div class="slider-row">
          <div class="slider-head">
            <span class="kv-label">Glass cloth weave</span>
            <span class="mono kv-val" id="weave-val">${Math.round(state.weave * 100)}%</span>
          </div>
          <input type="range" class="basalt-range" id="weave-slider" min="0" max="100" value="${Math.round(state.weave * 100)}" />
        </div>`;
      const cs = document.getElementById('contrast-slider');
      cs.addEventListener('input', () => {
        state.plyContrast = Number(cs.value) / 100;
        document.getElementById('contrast-val').textContent = `${cs.value}%`;
        render();
      });
      const ws = document.getElementById('weave-slider');
      ws.addEventListener('input', () => {
        state.weave = Number(ws.value) / 100;
        document.getElementById('weave-val').textContent = `${ws.value}%`;
        render();
      });
    } else if (state.mode === 'translucent') {
      const tintNames = { g10: 'G10 Jade', red: 'Red Resin', amber: 'Amber Volan' };
      hudLabel.textContent = `Translucent · ${tintNames[state.tint]}`;
      host.innerHTML = `
        <div class="kv-row">
          <span class="kv-label">Resin tint</span>
          <div class="seg-bar">
            <button type="button" class="rail-btn ${state.tint === 'g10' ? 'is-active' : ''}" data-tint="g10">G10</button>
            <button type="button" class="rail-btn ${state.tint === 'red' ? 'is-active' : ''}" data-tint="red">Red</button>
            <button type="button" class="rail-btn ${state.tint === 'amber' ? 'is-active' : ''}" data-tint="amber">Amber</button>
          </div>
        </div>
        <div class="slider-row">
          <div class="slider-head">
            <span class="kv-label">Optical density</span>
            <span class="mono kv-val" id="dens-val">${Math.round(state.opacityDensity * 100)}%</span>
          </div>
          <input type="range" class="basalt-range" id="dens-slider" min="15" max="75" value="${Math.round(state.opacityDensity * 100)}" />
        </div>
        <div class="slider-row">
          <div class="slider-head">
            <span class="kv-label">Backlight scrim</span>
            <span class="mono kv-val" id="back-val">${Math.round(state.backlight * 100)}%</span>
          </div>
          <input type="range" class="basalt-range" id="back-slider" min="15" max="100" value="${Math.round(state.backlight * 100)}" />
        </div>`;
      const ds = document.getElementById('dens-slider');
      ds.addEventListener('input', () => {
        state.opacityDensity = Number(ds.value) / 100;
        document.getElementById('dens-val').textContent = `${ds.value}%`;
        render();
      });
      const bs = document.getElementById('back-slider');
      bs.addEventListener('input', () => {
        state.backlight = Number(bs.value) / 100;
        document.getElementById('back-val').textContent = `${bs.value}%`;
        render();
      });
    } else {
      hudLabel.textContent = `Matte Clay · ${state.lightRaking ? 'Raking' : 'Soft'} ${state.lightAngle}°`;
      host.innerHTML = `
        <div class="kv-row">
          <span class="kv-label">Studio lamp</span>
          <div class="seg-bar">
            <button type="button" class="rail-btn ${state.lightRaking ? 'is-active' : ''}" data-raking="1">Raking</button>
            <button type="button" class="rail-btn ${!state.lightRaking ? 'is-active' : ''}" data-raking="0">Soft</button>
          </div>
        </div>
        <div class="slider-row">
          <div class="slider-head">
            <span class="kv-label">Light angle</span>
            <span class="mono kv-val" id="light-val">${state.lightAngle}°</span>
          </div>
          <input type="range" class="basalt-range" id="light-slider" min="-180" max="180" value="${state.lightAngle}" />
        </div>`;
      const ls = document.getElementById('light-slider');
      ls.addEventListener('input', () => {
        state.lightAngle = Number(ls.value);
        document.getElementById('light-val').textContent = `${state.lightAngle}°`;
        hudLabel.textContent = `Matte Clay · ${state.lightRaking ? 'Raking' : 'Soft'} ${state.lightAngle}°`;
        render();
      });
    }

    // Sync active buttons across page
    document.querySelectorAll('[data-mode]').forEach((el) => {
      el.classList.toggle('is-active', el.getAttribute('data-mode') === state.mode);
    });
    document.querySelectorAll('[data-tint]').forEach((el) => {
      el.classList.toggle('is-active', el.getAttribute('data-tint') === state.tint);
    });
    document.querySelectorAll('[data-shape]').forEach((el) => {
      el.classList.toggle('is-active', el.getAttribute('data-shape') === state.shape);
    });
    document.querySelectorAll('[data-foil]').forEach((el) => {
      el.classList.toggle('is-active', el.getAttribute('data-foil') === state.foil);
    });
    document.querySelectorAll('[data-cam]').forEach((el) => {
      el.classList.toggle('is-active', el.getAttribute('data-cam') === state.camPreset);
    });
    document.querySelectorAll('[data-light-follow]').forEach((el) => {
      el.classList.toggle(
        'is-active',
        (el.getAttribute('data-light-follow') === '1') === state.lightFollow,
      );
    });
    const lightBtn = document.getElementById('btn-light-follow');
    if (lightBtn) {
      lightBtn.classList.toggle('is-active', state.lightFollow);
      lightBtn.textContent = state.lightFollow ? 'Light: Follow' : 'Light: Fixed';
    }
    document.getElementById('btn-slice').classList.toggle('is-active', state.slice);
    document.getElementById('btn-zebra').classList.toggle('is-active', state.zebra);
    const axesEl = document.getElementById('analysis-axes');
    if (axesEl) axesEl.style.display = state.slice ? 'inline-flex' : 'none';
    const btnV = document.getElementById('btn-slice-v');
    if (btnV) btnV.classList.toggle('is-active', state.sliceV);
    const btnH = document.getElementById('btn-slice-h');
    if (btnH) btnH.classList.toggle('is-active', state.sliceH);
    const hasCut = state.slice && (state.sliceV || state.sliceH);
    document.getElementById('slice-bar').style.display = hasCut ? 'flex' : 'none';
    const vRow = document.getElementById('vslice-row');
    if (vRow) vRow.style.display = state.slice && state.sliceV ? 'flex' : 'none';
    const hRail = document.getElementById('hslice-rail');
    if (hRail) hRail.style.display = state.slice && state.sliceH ? 'flex' : 'none';
    document.getElementById('orbit-hint').style.display = hasCut ? 'none' : 'block';
    const swatch = document.getElementById('cut-swatch');
    if (swatch) {
      swatch.style.background = cutColorForView().hex;
      swatch.style.height = `${Math.max(1, Math.round(state.cutLinePt * 1.25))}px`;
    }
    document.querySelectorAll('[data-cut-pt]').forEach((el) => {
      el.classList.toggle('is-active', Number(el.getAttribute('data-cut-pt')) === state.cutLinePt);
    });
  }

  // --- Event Listeners (CSP-safe delegation) ---
  document.addEventListener('click', (e) => {
    const modeBtn = e.target.closest('[data-mode]');
    if (modeBtn) {
      state.mode = modeBtn.getAttribute('data-mode');
      renderModeControls();
      render();
      return;
    }
    const tintBtn = e.target.closest('[data-tint]');
    if (tintBtn) {
      state.tint = tintBtn.getAttribute('data-tint');
      renderModeControls();
      render();
      return;
    }
    const plyBtn = e.target.closest('[data-ply]');
    if (plyBtn) {
      state.plyPitch = Number(plyBtn.getAttribute('data-ply'));
      renderModeControls();
      render();
      return;
    }
    const rakeBtn = e.target.closest('[data-raking]');
    if (rakeBtn) {
      state.lightRaking = rakeBtn.getAttribute('data-raking') === '1';
      renderModeControls();
      render();
      return;
    }
    const shapeBtn = e.target.closest('[data-shape]');
    if (shapeBtn) {
      state.shape = shapeBtn.getAttribute('data-shape');
      uploadFinMesh();
      renderModeControls();
      render();
      return;
    }
    const foilBtn = e.target.closest('[data-foil]');
    if (foilBtn) {
      state.foil = foilBtn.getAttribute('data-foil');
      uploadFinMesh();
      drawMiniViews();
      renderModeControls();
      render();
      return;
    }
    const camBtn = e.target.closest('[data-cam]');
    if (camBtn) {
      const key = camBtn.getAttribute('data-cam');
      if (CAM_PRESETS[key]) {
        state.camPreset = key;
        state.yaw = CAM_PRESETS[key].yaw;
        state.pitch = CAM_PRESETS[key].pitch;
        state.zoom = CAM_PRESETS[key].zoom;
        renderModeControls();
        render();
      }
      return;
    }
    const lfBtn = e.target.closest('[data-light-follow]');
    if (lfBtn) {
      state.lightFollow = lfBtn.getAttribute('data-light-follow') === '1';
      renderModeControls();
      render();
      return;
    }
    const cutPtBtn = e.target.closest('[data-cut-pt]');
    if (cutPtBtn) {
      state.cutLinePt = Number(cutPtBtn.getAttribute('data-cut-pt'));
      renderModeControls();
      render();
      return;
    }
    const togBtn = e.target.closest('[data-toggle]');
    if (togBtn) {
      const key = togBtn.getAttribute('data-toggle');
      state[key] = !state[key];
      if (key === 'slice' && state.slice && !state.sliceV && !state.sliceH) {
        state.sliceV = true;
      }
      renderModeControls();
      render();
      return;
    }
    const actBtn = e.target.closest('[data-act]');
    if (actBtn && actBtn.getAttribute('data-act') === 'reset-cam') {
      state.camPreset = 'threeQuarter';
      state.yaw = CAM_PRESETS.threeQuarter.yaw;
      state.pitch = CAM_PRESETS.threeQuarter.pitch;
      state.zoom = CAM_PRESETS.threeQuarter.zoom;
      renderModeControls();
      render();
    }
  });

  document.getElementById('cant-slider').addEventListener('input', (e) => {
    state.cant = Number(e.target.value);
    document.getElementById('cant-val').textContent = `${state.cant.toFixed(1)}°`;
    uploadFinMesh();
    render();
  });

  document.getElementById('slice-slider').addEventListener('input', (e) => {
    state.sliceFrac = Number(e.target.value) / 100;
    render();
  });

  document.getElementById('hslice-slider').addEventListener('input', (e) => {
    state.sliceHFrac = Number(e.target.value) / 100;
    render();
  });

  canvas.addEventListener('pointerdown', (e) => {
    state.dragging = true;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    canvas.classList.add('is-dragging');
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!state.dragging) return;
    const dx = e.clientX - state.lastX;
    const dy = e.clientY - state.lastY;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    state.yaw -= dx * 0.009;
    state.pitch = Math.max(-1.45, Math.min(1.45, state.pitch + dy * 0.009));
    state.camPreset = '';
    document.querySelectorAll('[data-cam]').forEach((el) => el.classList.remove('is-active'));
    render();
  });

  canvas.addEventListener('pointerup', () => {
    state.dragging = false;
    canvas.classList.remove('is-dragging');
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.92 : 1.08;
      state.zoom = Math.max(0.55, Math.min(2.6, state.zoom * factor));
      render();
    },
    { passive: false },
  );

  window.addEventListener('resize', resizeCanvas);

  initWebGL();
  renderModeControls();
  drawMiniViews();
  resizeCanvas();
})();
