// OpenFinShaper UI Redesign Consultation Prototype (CSP-safe: zero inline handlers)
(() => {
  const THEMES = {
    swissStudio: {
      id: 'swissStudio',
      name: '1. Swiss Studio',
      tag: 'Cool Charcoal + Bright Amber',
      layoutMode: 'contextual',
      summary:
        'Desaturated cool studio grays (#FAFAFB / #F1F2F4) anchored by crisp charcoal (#1E2126) with bright luminous amber (#F59E0B) reserved for active highlights, selected Bézier handles, and section cuts.',
      boxNote:
        'Single flat whitespace-grouped top strip with zero vertical dividers or outline boxes. Point editing controls (+, −, Smooth, Corner) float right beside the active Bézier knot so the toolbar stays calm.',
      bezierNote:
        'Cool charcoal spline (#1E2126) reads like precision technical ink on studio white (~15.8:1 contrast). Bright amber (#F59E0B) lights up the active knot & tangent handles with a crisp halo ring; muted moss (#2F6F4E) marks corner knots cleanly.',
      swatches: [
        { label: 'Studio', hex: '#FAFAFB' },
        { label: 'Chrome', hex: '#F1F2F4' },
        { label: 'Charcoal', hex: '#1E2126' },
        { label: 'Amber', hex: '#F59E0B' },
        { label: 'Corner', hex: '#2F6F4E' },
      ],
      c: {
        isLight: true,
        appBg: '#E6E8EC',
        chrome: '#F1F2F4',
        chromeSub: '#E4E6EA',
        canvas: '#FAFAFB',
        canvas3dTop: '#F5F6F8',
        canvas3dBot: '#E6E8ED',
        surface: '#FFFFFF',
        hover: 'rgba(24,26,30,0.055)',
        text: '#181A1E',
        muted: '#636871',
        divider: 'rgba(24,26,30,0.09)',
        accent: '#1E2126',
        accentSoft: 'rgba(30,33,38,0.045)',
        accentText: '#FFFFFF',
        highlight: '#F59E0B',
        highlightLink: '#C97A00',
        highlightSoft: 'rgba(245,158,11,0.16)',
        highlightText: '#181A1E',
        selected: '#F59E0B',
        corner: '#2F6F4E',
        knot: '#1E2126',
        knotRing: '#FAFAFB',
        tangent: '#6E747E',
        handleLine: 'rgba(30,33,38,0.34)',
        gridMinor: 'rgba(30,33,38,0.055)',
        gridAxis: 'rgba(30,33,38,0.20)',
        tabStroke: 'rgba(30,33,38,0.34)',
        tabFill: 'rgba(30,33,38,0.035)',
        sliceLine: '#E08E00',
        cantLine: '#B45309',
        finBase: [62, 68, 76],
        finSpec: [255, 255, 255],
        finRim: [192, 198, 210],
        tab3d: [108, 113, 122],
      },
    },

    shapingBay: {
      id: 'shapingBay',
      name: '2. Shaping Bay',
      tag: 'Warm Drafting Light',
      layoutMode: 'tonal',
      summary:
        'Sunlit foam-blank paper + cobalt resin blue + crimson marking pencil. Replaces rectangular button borders with tonal surface steps and inline scrubbable values.',
      boxNote:
        'Every pane uses subtle tonal step changes (#F6F4EF canvas vs #ECE8DF chrome) instead of 1px outline boxes. Buttons are borderless text/icon actions that reveal a soft wash on hover; numeric fields are clean inline scrubbers.',
      bezierNote:
        'Cobalt curve (#1D4ED8) on warm chalk (#F6F4EF) hits ~7.4:1 contrast. Selected knot & tangent handles flip to crisp crimson (#DC2626) with a white halo ring so overlapping tangent dots stay unmistakable.',
      swatches: [
        { label: 'Canvas', hex: '#F6F4EF' },
        { label: 'Chrome', hex: '#ECE8DF' },
        { label: 'Curve', hex: '#1D4ED8' },
        { label: 'Selected', hex: '#DC2626' },
        { label: 'Corner', hex: '#15803D' },
      ],
      c: {
        isLight: true,
        appBg: '#E6E1D6',
        chrome: '#EFECE4',
        chromeSub: '#E6E2D7',
        canvas: '#F7F5F0',
        canvas3dTop: '#F1EEE7',
        canvas3dBot: '#E4DFD4',
        surface: '#FFFFFF',
        hover: 'rgba(28,27,24,0.06)',
        text: '#1C1B18',
        muted: '#6E6A61',
        divider: 'rgba(28,27,24,0.09)',
        accent: '#1D4ED8',
        accentSoft: 'rgba(29,78,216,0.11)',
        accentText: '#FFFFFF',
        selected: '#DC2626',
        corner: '#15803D',
        knot: '#1C1B18',
        knotRing: '#F7F5F0',
        tangent: '#78736A',
        handleLine: 'rgba(28,27,24,0.34)',
        gridMinor: 'rgba(28,27,24,0.065)',
        gridAxis: 'rgba(28,27,24,0.22)',
        tabStroke: 'rgba(28,27,24,0.38)',
        tabFill: 'rgba(28,27,24,0.05)',
        sliceLine: '#7C3AED',
        cantLine: '#B45309',
        finBase: [45, 96, 205],
        finSpec: [255, 252, 245],
        finRim: [175, 200, 250],
        tab3d: [95, 92, 85],
      },
    },

    carbonLime: {
      id: 'carbonLime',
      name: '3. Carbon & Resin',
      tag: 'True-Neutral Dark + Floating HUD',
      layoutMode: 'hud',
      summary:
        'Zero-navy neutral carbon (#141414) with acid-lime curve and hot-magenta selection. Strips away boxed top toolbars into translucent floating canvas capsules.',
      boxNote:
        'No boxed pane headers or nested toolbars—controls float in compact frosted pills over an edge-to-edge canvas. Side viewports are borderless matte cards separated by 8px negative space rather than colliding borders.',
      bezierNote:
        'Acid lime (#C8F135) on pure charcoal (#141414) gives ultra-high contrast (~14:1) with zero blue eye-fatigue. Hot magenta (#FF3B6B) selected knots & handles pop cleanly off the lime spline.',
      swatches: [
        { label: 'Carbon', hex: '#141414' },
        { label: 'Panel', hex: '#1E1E1E' },
        { label: 'Curve', hex: '#C8F135' },
        { label: 'Selected', hex: '#FF3B6B' },
        { label: 'Corner', hex: '#F5B700' },
      ],
      c: {
        isLight: false,
        appBg: '#0D0D0D',
        chrome: '#181818',
        chromeSub: '#222222',
        canvas: '#141414',
        canvas3dTop: '#1A1A1A',
        canvas3dBot: '#101010',
        surface: 'rgba(30,30,30,0.86)',
        hover: 'rgba(255,255,255,0.08)',
        text: '#F0F0F0',
        muted: '#8A8A8A',
        divider: 'rgba(255,255,255,0.08)',
        accent: '#C8F135',
        accentSoft: 'rgba(200,241,53,0.14)',
        accentText: '#111111',
        selected: '#FF3B6B',
        corner: '#F5B700',
        knot: '#F2F2F2',
        knotRing: '#141414',
        tangent: '#9A9A9A',
        handleLine: 'rgba(255,255,255,0.34)',
        gridMinor: 'rgba(255,255,255,0.045)',
        gridAxis: 'rgba(255,255,255,0.18)',
        tabStroke: 'rgba(255,255,255,0.32)',
        tabFill: 'rgba(255,255,255,0.04)',
        sliceLine: '#A78BFA',
        cantLine: '#F5B700',
        finBase: [168, 206, 52],
        finSpec: [255, 255, 240],
        finRim: [218, 248, 120],
        tab3d: [95, 95, 95],
      },
    },

    basaltBrass: {
      id: 'basaltBrass',
      name: '4. Basalt & Brass',
      tag: 'Warm Dark + Borderless Rail',
      layoutMode: 'rail',
      summary:
        'Warm espresso basalt (#191816), chalk-ivory spline, burnished brass accents, and signal-rose handles. Moves all controls into a single borderless property rail.',
      boxNote:
        'Eliminates per-pane toolbars completely! The canvas spans edge-to-edge while all numeric parameters sit in a clean, borderless typographic key-value rail (like Blender/Figma), showing fields only on hover/focus.',
      bezierNote:
        'Chalk-ivory curve (#F5EFE6) feels like a real drafting chalk line on slate. Signal-rose (#F43F5E) selected knots and lavender (#A78BFA) corner knots separate curve geometry from brass UI controls.',
      swatches: [
        { label: 'Basalt', hex: '#191816' },
        { label: 'Rail', hex: '#23211E' },
        { label: 'Curve', hex: '#F5EFE6' },
        { label: 'Brass', hex: '#D4A853' },
        { label: 'Selected', hex: '#F43F5E' },
      ],
      c: {
        isLight: false,
        appBg: '#141311',
        chrome: '#211F1C',
        chromeSub: '#2A2723',
        canvas: '#191816',
        canvas3dTop: '#211F1C',
        canvas3dBot: '#141311',
        surface: '#2A2723',
        hover: 'rgba(245,239,230,0.07)',
        text: '#F3EDE2',
        muted: '#9B9284',
        divider: 'rgba(245,239,230,0.08)',
        accent: '#D4A853',
        accentSoft: 'rgba(212,168,83,0.16)',
        accentText: '#191816',
        selected: '#F43F5E',
        corner: '#A78BFA',
        knot: '#F5EFE6',
        knotRing: '#191816',
        tangent: '#B8AEA0',
        handleLine: 'rgba(245,239,230,0.34)',
        gridMinor: 'rgba(245,239,230,0.045)',
        gridAxis: 'rgba(245,239,230,0.18)',
        tabStroke: 'rgba(212,168,83,0.45)',
        tabFill: 'rgba(212,168,83,0.06)',
        sliceLine: '#D4A853',
        cantLine: '#A78BFA',
        finBase: [134, 208, 178],
        finSpec: [240, 255, 248],
        finRim: [198, 242, 224],
        tab3d: [168, 174, 170],
      },
    },

    baseline: {
      id: 'baseline',
      name: 'Current (Baseline)',
      tag: 'Navy / Teal / Orange (Boxed)',
      layoutMode: 'boxed',
      summary:
        'Current OpenFinShaper visual system for direct A/B comparison: deep ink-navy (#0A1424), electric cyan (#22D3EE), orange selection (#F97316), and bordered outline buttons inside bordered panes.',
      boxNote:
        'Baseline reference showing the current stacked 1px borders: bordered header, bordered panes, bordered sub-toolbars, and bordered outline buttons + bordered inputs.',
      bezierNote:
        'Cyan spline (#22D3EE) on navy (#0A1424) with orange (#F97316) selected knot and green (#22C55E) corner knots.',
      swatches: [
        { label: 'Navy', hex: '#0A1424' },
        { label: 'Card', hex: '#0F1C30' },
        { label: 'Cyan', hex: '#22D3EE' },
        { label: 'Orange', hex: '#F97316' },
        { label: 'Border', hex: '#1E3149' },
      ],
      c: {
        isLight: false,
        appBg: '#0A1424',
        chrome: '#0F1C30',
        chromeSub: '#14233A',
        canvas: '#0A1424',
        canvas3dTop: '#0E1B30',
        canvas3dBot: '#070F1C',
        surface: '#0F1C30',
        hover: 'rgba(34,211,238,0.12)',
        text: '#E6EDF5',
        muted: '#8A9BB3',
        divider: '#1E3149',
        accent: '#22D3EE',
        accentSoft: 'rgba(34,211,238,0.16)',
        accentText: '#061018',
        selected: '#F97316',
        corner: '#22C55E',
        knot: '#C7D2E0',
        knotRing: '#0A1424',
        tangent: '#8A9BB3',
        handleLine: 'rgba(138,155,179,0.55)',
        gridMinor: 'rgba(138,155,179,0.12)',
        gridAxis: 'rgba(138,155,179,0.40)',
        tabStroke: 'rgba(138,155,179,0.55)',
        tabFill: 'rgba(138,155,179,0.08)',
        sliceLine: '#2DD4BF',
        cantLine: '#F97316',
        finBase: [34, 195, 224],
        finSpec: [240, 252, 255],
        finRim: [110, 230, 245],
        tab3d: [70, 92, 118],
      },
    },
  };

  const FONT_MODES = {
    'noto-pair': {
      ui: "'Noto Sans', system-ui, sans-serif",
      mono: "'Noto Sans Mono', ui-monospace, monospace",
      canvasUi: "'Noto Sans', sans-serif",
      canvasMono: "'Noto Sans Mono', monospace",
    },
    'noto-all': {
      ui: "'Noto Sans', system-ui, sans-serif",
      mono: "'Noto Sans', system-ui, sans-serif",
      canvasUi: "'Noto Sans', sans-serif",
      canvasMono: "'Noto Sans', sans-serif",
    },
    instrument: {
      ui: "'Instrument Sans', system-ui, sans-serif",
      mono: "'Instrument Sans', system-ui, sans-serif",
      canvasUi: "'Instrument Sans', sans-serif",
      canvasMono: "'Instrument Sans', sans-serif",
    },
  };

  let activeThemeId = 'swissStudio';
  let activeScreen = 'profile';
  let activeFontMode = 'noto-pair';

  function defaultKnots() {
    return [
      { x: 0, y: 0, prevX: 0, prevY: 0, nextX: 10, nextY: 42, continuous: false, locked: true },
      {
        x: 42,
        y: 84,
        prevX: 20,
        prevY: 58,
        nextX: 66,
        nextY: 112,
        continuous: true,
        locked: false,
      },
      {
        x: 112,
        y: 132,
        prevX: 84,
        prevY: 130,
        nextX: 136,
        nextY: 134,
        continuous: true,
        locked: false,
      },
      {
        x: 118,
        y: 74,
        prevX: 138,
        prevY: 108,
        nextX: 104,
        nextY: 48,
        continuous: true,
        locked: false,
      },
      {
        x: 128,
        y: 0,
        prevX: 114,
        prevY: 22,
        nextX: 128,
        nextY: 0,
        continuous: false,
        locked: true,
      },
    ];
  }

  let knots = defaultKnots();
  let selectedIdx = 1;
  let selectedKind = 'end';
  let hoveredHit = null;
  let dragging = null;

  const state3d = {
    yaw: -0.48,
    pitch: 0.28,
    analysis: true,
    vertical: true,
    horizontal: false,
    zebra: false,
    sliceX: 0.44,
    viewMode: 'side',
    hand: 'left',
    cant: 6.0,
    toe: 1.5,
    finFinish: 'graphite',
    dragging3d: false,
    lastX: 0,
    lastY: 0,
  };

  function renderSelector() {
    const host = document.getElementById('theme-selector');
    host.innerHTML = Object.values(THEMES)
      .map((t) => {
        const active = t.id === activeThemeId;
        const dots = t.swatches
          .slice(0, 4)
          .map(
            (s) =>
              `<span class="theme-dot" style="background:${s.hex}" title="${s.label} ${s.hex}"></span>`,
          )
          .join('');
        return `
          <button type="button" class="theme-card ${active ? 'is-active' : ''}" data-act="theme" data-arg="${t.id}">
            <div class="theme-card-top">
              <span class="theme-card-name">${t.name}</span>
              <div class="theme-dots">${dots}</div>
            </div>
            <div class="theme-card-tag">${t.tag}</div>
          </button>`;
      })
      .join('');

    ['noto-pair', 'noto-all', 'instrument'].forEach((mode) => {
      const btn = document.getElementById('btn-font-' + mode);
      if (btn) btn.classList.toggle('is-active', activeFontMode === mode);
    });

    const profBtn = document.getElementById('btn-screen-profile');
    const d3Btn = document.getElementById('btn-screen-3d');
    if (profBtn) profBtn.classList.toggle('is-active', activeScreen === 'profile');
    if (d3Btn) d3Btn.classList.toggle('is-active', activeScreen === '3d');

    const t = THEMES[activeThemeId];
    document.getElementById('strat-title').textContent = t.name;
    document.getElementById('strat-badge').textContent = t.tag;
    document.getElementById('strat-desc').textContent = t.summary;
    document.getElementById('box-note').textContent = t.boxNote;
    document.getElementById('bezier-note').textContent = t.bezierNote;
    document.getElementById('strat-swatches').innerHTML = t.swatches
      .map(
        (s) => `
          <div class="swatch-item">
            <span class="swatch-chip" style="background:${s.hex}"></span>
            <span class="swatch-label">${s.label}</span>
            <span class="swatch-hex mono">${s.hex}</span>
          </div>`,
      )
      .join('');
  }

  function renderMockup() {
    const t = THEMES[activeThemeId];
    const c = t.c;
    const frame = document.getElementById('app-frame');
    const fm = FONT_MODES[activeFontMode];
    const hl = c.highlight || c.accent;
    const hlLink = c.highlightLink || hl;
    const hlText = c.highlightText || c.accentText;

    frame.style.setProperty('--m-font-ui', fm.ui);
    frame.style.setProperty('--m-font-mono', fm.mono);
    frame.style.setProperty('--m-accent', c.accent);
    frame.style.setProperty('--m-highlight', hl);
    frame.style.setProperty('--m-canvas', c.canvas);
    frame.style.setProperty('--m-track', c.divider);

    const isBoxed = t.layoutMode === 'boxed';
    const isHud = t.layoutMode === 'hud';
    const isRail = t.layoutMode === 'rail';
    const isContextual = t.layoutMode === 'contextual';
    const isTonal = t.layoutMode === 'tonal';

    const btnStyle = (active = false, disabled = false, useHighlight = false) => {
      const op = disabled ? 'opacity:0.38; pointer-events:none;' : 'cursor:pointer;';
      const activeBg = useHighlight ? hl : c.accent;
      const activeFg = useHighlight ? hlText : c.accentText;
      if (isBoxed) {
        return `${op} height:28px; padding:0 10px; border-radius:6px; font-size:12px; font-weight:500; border:1px solid ${active ? activeBg : c.divider}; background:${active ? c.accentSoft : c.chromeSub}; color:${active ? activeBg : c.text};`;
      }
      if (isHud) {
        return `${op} height:28px; padding:0 10px; border-radius:999px; font-size:12px; font-weight:500; border:none; background:${active ? activeBg : 'transparent'}; color:${active ? activeFg : c.text};`;
      }
      if (isRail) {
        return `${op} height:26px; padding:0 9px; border-radius:6px; font-size:12px; font-weight:500; border:none; background:${active ? c.accentSoft : 'transparent'}; color:${active ? activeBg : c.text};`;
      }
      return `${op} height:28px; padding:0 10px; border-radius:7px; font-size:12px; font-weight:500; border:none; background:${active ? activeBg : 'transparent'}; color:${active ? activeFg : c.text};`;
    };

    const segWrap = () => {
      if (isBoxed) return 'display:inline-flex; gap:4px;';
      return `display:inline-flex; gap:2px; padding:2px; border-radius:${isHud ? '999px' : '8px'}; background:${c.chromeSub};`;
    };

    const fieldMarkup = (label, val, unit = '') => {
      if (isBoxed) {
        return `
          <label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; color:${c.muted};">
            <span>${label}</span>
            <span class="mono" style="height:28px; display:inline-flex; align-items:center; padding:0 8px; border-radius:6px; border:1px solid ${c.divider}; background:${c.canvas}; color:${c.text}; font-size:12px;">${val}${unit}</span>
          </label>`;
      }
      if (isRail) {
        return `
          <div style="display:flex; align-items:center; justify-content:space-between; padding:5px 0; font-size:12px;">
            <span style="color:${c.muted};">${label}</span>
            <span class="mono" style="color:${c.text}; font-weight:500; padding:2px 6px; border-radius:4px; background:${c.hover};">${val}${unit}</span>
          </div>`;
      }
      return `
        <div style="display:inline-flex; align-items:center; gap:6px; padding:3px 9px; border-radius:${isHud ? '999px' : '7px'}; background:${c.chromeSub}; font-size:12px;">
          <span style="color:${c.muted};">${label}</span>
          <span class="mono" style="color:${c.text}; font-weight:600;">${val}${unit}</span>
        </div>`;
    };

    const headerHtml = `
      <header style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:${isHud ? '10px 16px' : '9px 14px'}; background:${c.chrome}; ${isBoxed || isTonal || isContextual ? `border-bottom:1px solid ${c.divider};` : ''}">
        <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="width:9px; height:9px; border-radius:50%; background:${hl}; display:inline-block;"></span>
            <span style="font-size:13px; font-weight:700; letter-spacing:-0.01em; color:${c.text};">OpenFinShaper</span>
            <span class="mono" style="font-size:11px; color:${c.muted};">Twin · Left</span>
          </div>
          <div style="display:flex; align-items:center; gap:4px; ${isBoxed ? `border-left:1px solid ${c.divider}; padding-left:12px;` : ''}">
            <button type="button" style="${btnStyle(false)}">New fin ▾</button>
            <button type="button" style="${btnStyle(false)}">Open</button>
            <button type="button" style="${btnStyle(false)}">Save</button>
            <button type="button" style="${btnStyle(false)}">Undo</button>
            <button type="button" style="${btnStyle(false)}">Redo</button>
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <button type="button" style="${btnStyle(false)}">Flex / Stiffness</button>
          <button type="button" style="${btnStyle(false)}">Panel Setup</button>
          <button type="button" style="${btnStyle(true)}">Export ▾</button>
          <button type="button" style="${btnStyle(false)}" title="Settings">⚙</button>
        </div>
      </header>`;

    const selKnot = knots[selectedIdx];
    const isInterior = selKnot && !selKnot.locked;

    let mainTopToolbar = '';
    let floatingCanvasOverlay = '';

    if (activeScreen === 'profile') {
      const pointBtns = `
        <div style="${segWrap()}">
          <button type="button" data-act="add-point" title="Add point" style="${btnStyle(false)}">＋</button>
          <button type="button" data-act="del-point" title="Delete point" style="${btnStyle(false, !isInterior)}">－</button>
          <button type="button" data-act="smooth" data-arg="1" style="${btnStyle(isInterior && selKnot.continuous, !isInterior)}">Smooth</button>
          <button type="button" data-act="smooth" data-arg="0" style="${btnStyle(isInterior && !selKnot.continuous, !isInterior)}">Corner</button>
        </div>`;

      if (isBoxed) {
        mainTopToolbar = `
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:7px 12px; background:${c.chrome}; border-bottom:1px solid ${c.divider};">
            <span style="font-size:13px; font-weight:600; color:${c.text}; border-right:1px solid ${c.divider}; padding-right:10px;">Profile</span>
            ${fieldMarkup('Depth', '132', ' mm')}
            ${pointBtns}
            <button type="button" style="${btnStyle(false)}">Add control section</button>
            <button type="button" style="${btnStyle(false)}">Add cant line</button>
            <button type="button" data-act="reset-curve" style="${btnStyle(false)}">Reset</button>
          </div>`;
      } else if (isTonal) {
        mainTopToolbar = `
          <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:8px 14px; background:${c.chrome};">
            <div style="display:flex; flex-wrap:wrap; align-items:center; gap:10px;">
              <span style="font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:${c.muted};">Profile</span>
              ${fieldMarkup('Depth', '132', ' mm')}
              ${pointBtns}
            </div>
            <div style="display:flex; align-items:center; gap:4px;">
              <button type="button" style="${btnStyle(false)}">+ Control section</button>
              <button type="button" style="${btnStyle(false)}">+ Cant line</button>
              <button type="button" data-act="reset-curve" style="${btnStyle(false)}">Reset</button>
            </div>
          </div>`;
      } else if (isHud) {
        floatingCanvasOverlay = `
          <div style="position:absolute; top:12px; left:12px; right:12px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; pointer-events:none; z-index:5;">
            <div style="pointer-events:auto; display:inline-flex; align-items:center; gap:8px; padding:4px 6px 4px 12px; border-radius:999px; background:${c.surface}; backdrop-filter:blur(10px); box-shadow:0 4px 18px rgba(0,0,0,0.35);">
              <span style="font-size:12px; font-weight:600; color:${c.text};">Profile</span>
              ${fieldMarkup('Depth', '132', 'mm')}
              ${pointBtns}
            </div>
            <div style="pointer-events:auto; display:inline-flex; align-items:center; gap:4px; padding:4px; border-radius:999px; background:${c.surface}; backdrop-filter:blur(10px); box-shadow:0 4px 18px rgba(0,0,0,0.35);">
              <button type="button" style="${btnStyle(false)}">+ Section</button>
              <button type="button" style="${btnStyle(false)}">+ Cant</button>
              <button type="button" data-act="reset-curve" style="${btnStyle(false)}">Reset</button>
            </div>
          </div>`;
      } else if (isRail) {
        floatingCanvasOverlay = `
          <div style="position:absolute; top:14px; left:16px; display:flex; align-items:center; gap:10px; pointer-events:none; z-index:5;">
            <span style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.09em; color:${c.muted};">Profile View</span>
            <span class="mono" style="font-size:11px; color:${c.accent};">Knot ${selectedIdx + 1} · ${selKnot.continuous ? 'Smooth' : 'Corner'}</span>
          </div>`;
      } else if (isContextual) {
        mainTopToolbar = `
          <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; padding:8px 16px; background:${c.canvas};">
            <div style="display:flex; align-items:center; gap:14px;">
              <span style="font-size:13px; font-weight:700; color:${c.text};">Profile</span>
              ${fieldMarkup('Depth', '132', ' mm')}
              <span style="font-size:12px; color:${c.muted};">Click any knot for contextual point tools</span>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              <button type="button" style="${btnStyle(false)}">+ Section</button>
              <button type="button" style="${btnStyle(false)}">+ Cant line</button>
              <button type="button" data-act="reset-curve" style="${btnStyle(false)}">Reset</button>
            </div>
          </div>`;
        floatingCanvasOverlay = `
          <div id="contextual-knot-bar" style="position:absolute; z-index:10; display:inline-flex; align-items:center; gap:2px; padding:3px; border-radius:10px; background:${c.surface}; box-shadow:0 6px 20px rgba(17,19,23,0.14), 0 0 0 1px ${c.divider};">
            <button type="button" data-act="add-point" title="Add point" style="${btnStyle(false)}">＋</button>
            <button type="button" data-act="del-point" title="Delete point" style="${btnStyle(false, !isInterior)}">－</button>
            <button type="button" data-act="smooth" data-arg="1" style="${btnStyle(isInterior && selKnot.continuous, !isInterior, true)}">Smooth</button>
            <button type="button" data-act="smooth" data-arg="0" style="${btnStyle(isInterior && !selKnot.continuous, !isInterior, true)}">Corner</button>
          </div>`;
      }
    } else {
      const viewSeg = `
        <div style="${segWrap()}">
          <button type="button" data-act="3d-view" data-arg="side" style="${btnStyle(state3d.viewMode === 'side')}">Side</button>
          <button type="button" data-act="3d-view" data-arg="above" style="${btnStyle(state3d.viewMode === 'above')}">Above</button>
          <button type="button" data-act="3d-view" data-arg="panel" style="${btnStyle(state3d.viewMode === 'panel')}">Panel fit</button>
        </div>`;
      const handSeg = `
        <div style="${segWrap()}">
          <button type="button" data-act="3d-hand" data-arg="left" style="${btnStyle(state3d.hand === 'left')}">Left</button>
          <button type="button" data-act="3d-hand" data-arg="right" style="${btnStyle(state3d.hand === 'right')}">Right</button>
        </div>`;

      if (isBoxed) {
        mainTopToolbar = `
          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:7px 12px; background:${c.chrome}; border-bottom:1px solid ${c.divider};">
            <span style="font-size:13px; font-weight:600; color:${c.text}; border-right:1px solid ${c.divider}; padding-right:10px;">3D</span>
            ${fieldMarkup('Tab', 'Futures')}
            ${handSeg}
            ${fieldMarkup('Cant', state3d.cant.toFixed(1), '°')}
            ${fieldMarkup('Toe', state3d.toe.toFixed(1), '°')}
            ${viewSeg}
          </div>`;
      } else if (isTonal || isContextual) {
        mainTopToolbar = `
          <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:8px 14px; background:${isContextual ? c.canvas : c.chrome};">
            <div style="display:flex; flex-wrap:wrap; align-items:center; gap:10px;">
              <span style="font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:${c.muted};">3D View</span>
              ${fieldMarkup('Tab', 'Futures')}
              ${handSeg}
              ${fieldMarkup('Cant', state3d.cant.toFixed(1), '°')}
              ${fieldMarkup('Toe', state3d.toe.toFixed(1), '°')}
            </div>
            ${viewSeg}
          </div>`;
      }

      const pillBg = isBoxed
        ? 'rgba(10,20,36,0.84)'
        : c.isLight
          ? 'rgba(255,255,255,0.88)'
          : 'rgba(24,24,24,0.82)';
      const pillShadow = isBoxed
        ? `border:1px solid ${c.divider};`
        : c.isLight
          ? 'box-shadow:0 4px 16px rgba(0,0,0,0.08);'
          : 'box-shadow:0 4px 18px rgba(0,0,0,0.4);';

      floatingCanvasOverlay = `
        <div style="position:absolute; top:12px; left:12px; z-index:6; display:flex; flex-wrap:wrap; align-items:center; gap:6px; ${isBoxed ? '' : `padding:4px; border-radius:${isHud ? '999px' : '10px'}; background:${pillBg}; backdrop-filter:blur(10px); ${pillShadow}`}">
          <button type="button" data-act="3d-toggle" data-arg="analysis" style="${btnStyle(state3d.analysis, false, true)}">Analysis</button>
          ${
            state3d.analysis
              ? `
            <button type="button" data-act="3d-toggle" data-arg="vertical" style="${btnStyle(state3d.vertical)}">Vertical</button>
            <button type="button" data-act="3d-toggle" data-arg="zebra" style="${btnStyle(state3d.zebra)}">Zebra</button>
            <button type="button" data-act="3d-reset" style="${btnStyle(false)}">Reset view</button>`
              : ''
          }
        </div>

        ${
          isContextual
            ? `
        <div style="position:absolute; top:54px; left:12px; z-index:6; display:inline-flex; align-items:center; gap:2px; padding:3px; border-radius:9px; background:${pillBg}; backdrop-filter:blur(10px); ${pillShadow}">
          <span style="font-size:11px; color:${c.muted}; padding:0 6px;">Fin finish</span>
          <button type="button" data-act="fin-finish" data-arg="graphite" style="${btnStyle(state3d.finFinish === 'graphite')}">Graphite</button>
          <button type="button" data-act="fin-finish" data-arg="amber" style="${btnStyle(state3d.finFinish === 'amber', false, true)}">Amber resin</button>
          <button type="button" data-act="fin-finish" data-arg="frost" style="${btnStyle(state3d.finFinish === 'frost')}">Frost</button>
        </div>`
            : ''
        }

        <div style="position:absolute; top:12px; right:12px; z-index:6; display:flex; flex-direction:column; align-items:flex-end; gap:6px;">
          <button type="button" title="Fit fins on a board"
            style="display:inline-flex; align-items:center; gap:6px; height:32px; padding:0 11px; border-radius:${isHud ? '999px' : '9px'}; border:${isBoxed ? `1px solid ${c.divider}` : 'none'}; background:${pillBg}; color:${c.text}; font-size:12px; font-weight:600; cursor:pointer; backdrop-filter:blur(10px); ${pillShadow}">
            <span style="width:14px; height:14px; border-radius:4px; background:${hl}; display:inline-flex; align-items:center; justify-content:center; color:${hlText}; font-size:10px; font-weight:800;">◈</span>
            Fit Fins
          </button>
          <div title="Core laminate schedule active"
            style="display:inline-flex; align-items:center; gap:6px; height:26px; padding:0 9px; border-radius:${isHud ? '999px' : '7px'}; border:${isBoxed ? `1px solid ${c.divider}` : 'none'}; background:${pillBg}; color:${c.muted}; font-size:11px; font-weight:500; backdrop-filter:blur(10px); ${pillShadow}">
            <span style="width:8px; height:8px; border-radius:2px; background:${c.corner};"></span>
            3D Core · 0.65 mm skin
          </div>
        </div>

        ${
          isHud
            ? `
        <div style="position:absolute; top:52px; left:12px; z-index:6; display:inline-flex; align-items:center; gap:6px; padding:4px 8px; border-radius:999px; background:${pillBg}; backdrop-filter:blur(10px); ${pillShadow}">
          ${handSeg}
          ${fieldMarkup('Cant', state3d.cant.toFixed(1), '°')}
          ${fieldMarkup('Toe', state3d.toe.toFixed(1), '°')}
          ${viewSeg}
        </div>`
            : ''
        }

        ${
          state3d.analysis && state3d.vertical
            ? `
        <div style="position:absolute; bottom:12px; left:14px; right:14px; z-index:6; display:flex; align-items:center; gap:14px; padding:7px 12px; border-radius:${isHud ? '999px' : '10px'}; background:${pillBg}; backdrop-filter:blur(10px); ${pillShadow}">
          <span style="font-size:11px; font-weight:600; color:${c.muted}; white-space:nowrap;">Section cut</span>
          <input id="slice-slider" type="range" class="mockup-range" min="8" max="92" value="${Math.round(state3d.sliceX * 100)}" style="flex:1;" />
          <span id="slice-readout" class="mono" style="font-size:11.5px; color:${c.text}; white-space:nowrap;"></span>
        </div>`
            : ''
        }`;
    }

    const miniViews =
      activeScreen === 'profile'
        ? [
            { id: '3d', title: '3D Preview', sub: 'Left · 6.0° cant', clickable: true },
            { id: 'foil', title: 'Foil Section', sub: 'Flat inside · 8.4 mm' },
            { id: 'taper', title: 'Thickness Taper', sub: '8.4 → 1.8 mm' },
          ]
        : [
            { id: 'profile', title: 'Profile', sub: '128 × 132 mm', clickable: true },
            { id: 'foil', title: 'Foil Section', sub: 'Flat inside · 8.4 mm' },
            { id: 'taper', title: 'Thickness Taper', sub: '8.4 → 1.8 mm' },
          ];

    let rightColumnHtml = '';
    if (isRail) {
      rightColumnHtml = `
        <aside class="mockup-aside" style="background:${c.chrome}; padding:14px 16px; display:flex; flex-direction:column; gap:16px;">
          <div>
            <div style="font-size:10.5px; font-weight:700; letter-spacing:0.09em; text-transform:uppercase; color:${c.muted}; margin-bottom:8px;">
              ${activeScreen === 'profile' ? 'Selected Knot & Profile' : 'Placement & Geometry'}
            </div>
            ${
              activeScreen === 'profile'
                ? `
              ${fieldMarkup('Depth', '132.0', ' mm')}
              ${fieldMarkup('Base', '128.0', ' mm')}
              ${fieldMarkup('Knot X', Math.round(selKnot.x), ' mm')}
              ${fieldMarkup('Knot Y', Math.round(selKnot.y), ' mm')}
              <div style="display:flex; align-items:center; justify-content:space-between; padding-top:8px;">
                <span style="font-size:12px; color:${c.muted};">Continuity</span>
                <div style="${segWrap()}">
                  <button type="button" data-act="smooth" data-arg="1" style="${btnStyle(isInterior && selKnot.continuous, !isInterior)}">Smooth</button>
                  <button type="button" data-act="smooth" data-arg="0" style="${btnStyle(isInterior && !selKnot.continuous, !isInterior)}">Corner</button>
                </div>
              </div>
              <div style="display:flex; gap:6px; padding-top:10px;">
                <button type="button" data-act="add-point" style="${btnStyle(false)} flex:1; background:${c.chromeSub};">+ Point</button>
                <button type="button" data-act="del-point" style="${btnStyle(false, !isInterior)} flex:1; background:${c.chromeSub};">Delete</button>
                <button type="button" data-act="reset-curve" style="${btnStyle(false)} background:${c.chromeSub};">Reset</button>
              </div>`
                : `
              ${fieldMarkup('Tab', 'Futures')}
              ${fieldMarkup('Side', state3d.hand === 'left' ? 'Left' : 'Right')}
              ${fieldMarkup('Cant', state3d.cant.toFixed(1), '°')}
              ${fieldMarkup('Toe', state3d.toe.toFixed(1), '°')}
              <div style="display:flex; align-items:center; justify-content:space-between; padding-top:8px;">
                <span style="font-size:12px; color:${c.muted};">Camera</span>
                <div style="${segWrap()}">
                  <button type="button" data-act="3d-view" data-arg="side" style="${btnStyle(state3d.viewMode === 'side')}">Side</button>
                  <button type="button" data-act="3d-view" data-arg="above" style="${btnStyle(state3d.viewMode === 'above')}">Top</button>
                </div>
              </div>`
            }
          </div>

          <div style="height:1px; background:${c.divider};"></div>

          <div style="display:flex; flex-direction:column; gap:10px; flex:1;">
            <div style="font-size:10.5px; font-weight:700; letter-spacing:0.09em; text-transform:uppercase; color:${c.muted};">Other Views</div>
            ${miniViews
              .map(
                (v) => `
              <div ${v.clickable ? `data-act="screen" data-arg="${v.id}"` : ''}
                style="flex:1; min-height:92px; border-radius:10px; background:${c.canvas}; padding:8px 10px; display:flex; flex-direction:column; justify-content:space-between; ${v.clickable ? 'cursor:pointer;' : ''}">
                <div style="display:flex; align-items:center; justify-content:space-between;">
                  <span style="font-size:11.5px; font-weight:600; color:${c.text};">${v.title}</span>
                  <span style="font-size:11px; color:${c.muted};">${v.clickable ? '↗ Swap' : v.sub}</span>
                </div>
                <canvas data-mini="${v.id}" width="220" height="62" style="width:100%; height:62px;"></canvas>
              </div>`,
              )
              .join('')}
          </div>
        </aside>`;
    } else {
      const paneGap = isBoxed ? '0px' : '8px';
      const paneRadius = isBoxed ? '0px' : '12px';
      const paneBorder = isBoxed
        ? `border-left:1px solid ${c.divider}; border-bottom:1px solid ${c.divider};`
        : 'border:none;';
      const rightPad = isBoxed ? '0px' : '8px';
      rightColumnHtml = `
        <aside class="mockup-aside" style="background:${c.appBg}; padding:${rightPad}; display:flex; flex-direction:column; gap:${paneGap};">
          ${miniViews
            .map(
              (v, idx) => `
            <div ${v.clickable ? `data-act="screen" data-arg="${v.id}"` : ''}
              style="flex:${idx === 0 ? 1.35 : 1}; min-height:118px; border-radius:${paneRadius}; overflow:hidden; background:${c.canvas}; ${paneBorder} display:flex; flex-direction:column; ${v.clickable ? 'cursor:pointer;' : ''}">
              <div style="display:flex; align-items:center; justify-content:space-between; padding:7px 11px; background:${isBoxed ? c.chrome : 'transparent'}; ${isBoxed ? `border-bottom:1px solid ${c.divider};` : ''}">
                <span style="font-size:11.5px; font-weight:600; color:${c.muted};">${v.title}</span>
                <span style="font-size:11px; color:${v.clickable ? hlLink : c.muted}; font-weight:${v.clickable ? 600 : 400};">${v.clickable ? '↗ Expand' : v.sub}</span>
              </div>
              <div style="flex:1; padding:4px 8px 8px; display:flex; align-items:center; justify-content:center;">
                <canvas data-mini="${v.id}" width="244" height="${idx === 0 ? 120 : 88}" style="width:100%; height:100%;"></canvas>
              </div>
            </div>`,
            )
            .join('')}
        </aside>`;
    }

    const areaCm2 = computeFinAreaCm2().toFixed(1);
    const maxDepthMm = Math.round(Math.max(...knots.map((k) => k.y)));
    const baseMm = Math.round(knots[knots.length - 1].x - knots[0].x);

    const statusHtml = `
      <footer style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; padding:8px 14px; background:${c.chrome}; ${isBoxed || isTonal || isContextual ? `border-top:1px solid ${c.divider};` : ''} font-size:12px;">
        <div style="display:flex; flex-wrap:wrap; align-items:center; gap:16px;">
          <span style="color:${c.muted};">Side fin · Futures (112 × 19 mm)</span>
          <span class="mono" style="color:${c.text};"><span style="color:${c.muted};">Base</span> ${baseMm} mm</span>
          <span class="mono" style="color:${c.text};"><span style="color:${c.muted};">Depth</span> ${maxDepthMm} mm</span>
          <span class="mono" style="color:${c.text};"><span style="color:${c.muted};">Area</span> ${areaCm2} cm²</span>
          <span class="mono" style="color:${c.text};"><span style="color:${c.muted};">Sweep</span> 34.2°</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="width:7px; height:7px; border-radius:50%; background:${c.corner};"></span>
          <span style="color:${c.muted};">Fits 22 mm panel · needs 18.4 mm</span>
        </div>
      </footer>`;

    const mainPad = isBoxed || isRail ? '0px' : '8px 0 8px 8px';
    const mainRadius = isBoxed || isRail ? '0px' : '12px';

    frame.innerHTML = `
      <div style="display:flex; flex-direction:column; min-height:640px; background:${c.appBg}; color:${c.text};">
        ${headerHtml}
        <div class="mockup-body">
          <div style="flex:1; min-width:0; padding:${mainPad}; display:flex; flex-direction:column;">
            <div style="flex:1; display:flex; flex-direction:column; border-radius:${mainRadius}; overflow:hidden; background:${c.canvas};">
              ${mainTopToolbar}
              <div id="viewport-host" style="position:relative; flex:1; min-height:460px; overflow:hidden;">
                <canvas id="main-canvas" style="width:100%; height:100%; display:block;"></canvas>
                ${floatingCanvasOverlay}
              </div>
            </div>
          </div>
          ${rightColumnHtml}
        </div>
        ${statusHtml}
      </div>`;

    const slider = document.getElementById('slice-slider');
    if (slider) {
      slider.addEventListener('input', () => {
        state3d.sliceX = Number(slider.value) / 100;
        draw3dCanvas();
      });
    }

    initMainCanvas();
    drawMiniCanvases();
  }

  // Geometry
  function sampleCubic(p0, c1, c2, p3, steps = 32) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      const x =
        mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p3.x;
      const y =
        mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p3.y;
      pts.push({ x, y });
    }
    return pts;
  }

  function sampleOutline(steps = 28) {
    const all = [];
    for (let i = 0; i < knots.length - 1; i++) {
      const a = knots[i];
      const b = knots[i + 1];
      const seg = sampleCubic(
        { x: a.x, y: a.y },
        { x: a.nextX, y: a.nextY },
        { x: b.prevX, y: b.prevY },
        { x: b.x, y: b.y },
        steps,
      );
      if (i > 0) seg.shift();
      all.push(...seg);
    }
    return all;
  }

  function computeFinAreaCm2() {
    const pts = sampleOutline(20);
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      area += p1.x * p2.y - p2.x * p1.y;
    }
    return (Math.abs(area) * 0.5) / 100;
  }

  // Profile Canvas
  let vp = { cx: 0, cy: 0, scale: 2.6 };
  function worldToScreen(x, y) {
    return { x: vp.cx + (x - 68) * vp.scale, y: vp.cy - (y - 54) * vp.scale };
  }
  function screenToWorld(sx, sy) {
    return { x: (sx - vp.cx) / vp.scale + 68, y: 54 - (sy - vp.cy) / vp.scale };
  }

  function initMainCanvas() {
    const canvas = document.getElementById('main-canvas');
    const host = document.getElementById('viewport-host');
    if (!canvas || !host) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = host.getBoundingClientRect();
    canvas.width = Math.max(320, Math.round(rect.width * dpr));
    canvas.height = Math.max(320, Math.round(rect.height * dpr));
    vp = {
      cx: rect.width * 0.5,
      cy: rect.height * 0.54,
      scale: Math.min(rect.width / 245, rect.height / 205),
    };
    if (activeScreen === 'profile') {
      bindProfileEvents(canvas);
      drawProfileCanvas();
    } else {
      bind3dEvents(canvas);
      draw3dCanvas();
    }
  }

  function hitTestProfile(sx, sy) {
    const order = [selectedIdx, ...knots.map((_, i) => i).filter((i) => i !== selectedIdx)];
    for (const i of order) {
      const k = knots[i];
      if (i > 0) {
        const p = worldToScreen(k.prevX, k.prevY);
        if (Math.hypot(sx - p.x, sy - p.y) <= 11) return { index: i, kind: 'prev' };
      }
      if (i < knots.length - 1) {
        const n = worldToScreen(k.nextX, k.nextY);
        if (Math.hypot(sx - n.x, sy - n.y) <= 11) return { index: i, kind: 'next' };
      }
      const e = worldToScreen(k.x, k.y);
      if (Math.hypot(sx - e.x, sy - e.y) <= 12) return { index: i, kind: 'end' };
    }
    return null;
  }

  function bindProfileEvents(canvas) {
    canvas.onpointerdown = (e) => {
      const r = canvas.getBoundingClientRect();
      const hit = hitTestProfile(e.clientX - r.left, e.clientY - r.top);
      if (hit) {
        selectedIdx = hit.index;
        selectedKind = hit.kind;
        dragging = hit;
        canvas.setPointerCapture(e.pointerId);
        renderMockup();
      }
    };
    canvas.onpointermove = (e) => {
      const r = canvas.getBoundingClientRect();
      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      if (dragging) {
        const wpt = screenToWorld(sx, sy);
        const k = knots[dragging.index];
        if (dragging.kind === 'end') {
          const dx = wpt.x - k.x;
          const dy = k.locked ? 0 : Math.max(4, wpt.y) - k.y;
          k.x += dx;
          k.y += dy;
          k.prevX += dx;
          k.prevY += dy;
          k.nextX += dx;
          k.nextY += dy;
        } else if (dragging.kind === 'prev') {
          k.prevX = wpt.x;
          k.prevY = wpt.y;
          if (k.continuous && !k.locked) {
            const vx = k.x - k.prevX;
            const vy = k.y - k.prevY;
            const len = Math.hypot(vx, vy) || 1;
            const nextLen = Math.hypot(k.nextX - k.x, k.nextY - k.y);
            k.nextX = k.x + (vx / len) * nextLen;
            k.nextY = k.y + (vy / len) * nextLen;
          }
        } else if (dragging.kind === 'next') {
          k.nextX = wpt.x;
          k.nextY = wpt.y;
          if (k.continuous && !k.locked) {
            const vx = k.x - k.nextX;
            const vy = k.y - k.nextY;
            const len = Math.hypot(vx, vy) || 1;
            const prevLen = Math.hypot(k.prevX - k.x, k.prevY - k.y);
            k.prevX = k.x + (vx / len) * prevLen;
            k.prevY = k.y + (vy / len) * prevLen;
          }
        }
        drawProfileCanvas();
        drawMiniCanvases();
        return;
      }
      const h = hitTestProfile(sx, sy);
      canvas.style.cursor = h ? 'grab' : 'default';
      if (JSON.stringify(h) !== JSON.stringify(hoveredHit)) {
        hoveredHit = h;
        drawProfileCanvas();
      }
    };
    canvas.onpointerup = () => {
      if (dragging) {
        dragging = null;
        renderMockup();
      }
    };
  }

  function drawProfileCanvas() {
    const canvas = document.getElementById('main-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    const c = THEMES[activeThemeId].c;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = c.canvas;
    ctx.fillRect(0, 0, w, h);

    const step = 10;
    const tl = screenToWorld(0, 0);
    const br = screenToWorld(w, h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.gridMinor;
    ctx.beginPath();
    for (let x = Math.floor(tl.x / step) * step; x <= br.x; x += step) {
      const sx = Math.round(worldToScreen(x, 0).x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    for (let y = Math.floor(br.y / step) * step; y <= tl.y; y += step) {
      const sy = Math.round(worldToScreen(0, y).y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();

    const origin = worldToScreen(0, 0);
    ctx.strokeStyle = c.gridAxis;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(origin.y) + 0.5);
    ctx.lineTo(w, Math.round(origin.y) + 0.5);
    ctx.moveTo(Math.round(origin.x) + 0.5, 0);
    ctx.lineTo(Math.round(origin.x) + 0.5, h);
    ctx.stroke();

    const tabL = worldToScreen(8, 0);
    const tabR = worldToScreen(120, -19);
    ctx.fillStyle = c.tabFill;
    ctx.strokeStyle = c.tabStroke;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(tabL.x, tabL.y, tabR.x - tabL.x, tabR.y - tabL.y, [0, 0, 5, 5]);
    ctx.fill();
    ctx.stroke();

    const slL = worldToScreen(24, 66);
    const slR = worldToScreen(122, 66);
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = c.sliceLine;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(slL.x, slL.y);
    ctx.lineTo(slR.x, slR.y);
    ctx.stroke();
    ctx.fillStyle = c.sliceLine;
    ctx.font = `600 10.5px ${FONT_MODES[activeFontMode].canvasUi}`;
    ctx.fillText('Section 1 · 66 mm', slR.x + 8, slR.y + 4);
    ctx.restore();

    ctx.beginPath();
    const p0 = worldToScreen(knots[0].x, knots[0].y);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 0; i < knots.length - 1; i++) {
      const a = knots[i];
      const b = knots[i + 1];
      const c1 = worldToScreen(a.nextX, a.nextY);
      const c2 = worldToScreen(b.prevX, b.prevY);
      const p3 = worldToScreen(b.x, b.y);
      ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p3.x, p3.y);
    }
    ctx.closePath();
    ctx.fillStyle = c.accentSoft;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    for (let i = 0; i < knots.length - 1; i++) {
      const a = knots[i];
      const b = knots[i + 1];
      const c1 = worldToScreen(a.nextX, a.nextY);
      const c2 = worldToScreen(b.prevX, b.prevY);
      const p3 = worldToScreen(b.x, b.y);
      ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p3.x, p3.y);
    }
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.stroke();

    knots.forEach((k, i) => {
      const end = worldToScreen(k.x, k.y);
      const prev = worldToScreen(k.prevX, k.prevY);
      const next = worldToScreen(k.nextX, k.nextY);
      const isSelKnot = i === selectedIdx;
      const isEndSel = isSelKnot && selectedKind === 'end';
      const isPrevSel = isSelKnot && selectedKind === 'prev';
      const isNextSel = isSelKnot && selectedKind === 'next';
      const isEndHov = hoveredHit && hoveredHit.index === i && hoveredHit.kind === 'end';
      const isPrevHov = hoveredHit && hoveredHit.index === i && hoveredHit.kind === 'prev';
      const isNextHov = hoveredHit && hoveredHit.index === i && hoveredHit.kind === 'next';

      ctx.strokeStyle = isSelKnot ? c.selected : c.handleLine;
      ctx.lineWidth = isSelKnot ? 1.4 : 1.0;
      ctx.globalAlpha = isSelKnot ? 0.85 : 0.72;
      ctx.beginPath();
      if (i > 0) {
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(end.x, end.y);
      }
      if (i < knots.length - 1) {
        ctx.moveTo(end.x, end.y);
        ctx.lineTo(next.x, next.y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;

      if (i > 0) {
        const r = isPrevSel || isPrevHov ? 5.2 : 3.8;
        ctx.beginPath();
        ctx.arc(prev.x, prev.y, r, 0, Math.PI * 2);
        ctx.fillStyle = isPrevSel || isSelKnot ? c.selected : c.tangent;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = c.knotRing;
        ctx.stroke();
      }
      if (i < knots.length - 1) {
        const r = isNextSel || isNextHov ? 5.2 : 3.8;
        ctx.beginPath();
        ctx.arc(next.x, next.y, r, 0, Math.PI * 2);
        ctx.fillStyle = isNextSel || isSelKnot ? c.selected : c.tangent;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = c.knotRing;
        ctx.stroke();
      }

      const fill = isEndSel ? c.selected : k.continuous ? c.knot : c.corner;
      const r = isEndSel || isEndHov ? 6.8 : 5.2;
      ctx.fillStyle = fill;
      ctx.strokeStyle = c.knotRing;
      ctx.lineWidth = 2;
      if (k.continuous) {
        ctx.beginPath();
        ctx.arc(end.x, end.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        const s = r * 0.92;
        ctx.beginPath();
        ctx.rect(end.x - s, end.y - s, s * 2, s * 2);
        ctx.fill();
        ctx.stroke();
      }
    });

    const depthY = Math.max(...knots.map((k) => k.y));
    const tipS = worldToScreen(112, depthY);
    ctx.fillStyle = c.muted;
    ctx.font = `500 11px ${FONT_MODES[activeFontMode].canvasMono}`;
    ctx.fillText(`Depth ${Math.round(depthY)} mm`, origin.x + 8, tipS.y - 8);
    ctx.fillText(
      `Base ${Math.round(knots[knots.length - 1].x - knots[0].x)} mm`,
      worldToScreen(46, -32).x,
      worldToScreen(46, -32).y,
    );

    const ctxBar = document.getElementById('contextual-knot-bar');
    if (ctxBar) {
      const sk = worldToScreen(knots[selectedIdx].x, knots[selectedIdx].y);
      const barW = ctxBar.offsetWidth || 190;
      const left = Math.max(12, Math.min(w - barW - 12, sk.x + 18));
      const top = Math.max(12, Math.min(h - 48, sk.y - 44));
      ctxBar.style.left = `${left}px`;
      ctxBar.style.top = `${top}px`;
    }

    ctx.restore();
  }

  // 3D Canvas
  function activeFinColors(c) {
    if (activeThemeId !== 'swissStudio') return { base: c.finBase, spec: c.finSpec, rim: c.finRim };
    if (state3d.finFinish === 'amber') {
      return { base: [236, 154, 14], spec: [255, 252, 240], rim: [255, 218, 128] };
    }
    if (state3d.finFinish === 'frost') {
      return { base: [212, 216, 222], spec: [255, 255, 255], rim: [236, 240, 246] };
    }
    return { base: c.finBase, spec: c.finSpec, rim: c.finRim };
  }

  function bind3dEvents(canvas) {
    canvas.style.cursor = 'grab';
    canvas.onpointerdown = (e) => {
      state3d.dragging3d = true;
      state3d.lastX = e.clientX;
      state3d.lastY = e.clientY;
      canvas.style.cursor = 'grabbing';
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove = (e) => {
      if (!state3d.dragging3d) return;
      const dx = e.clientX - state3d.lastX;
      const dy = e.clientY - state3d.lastY;
      state3d.lastX = e.clientX;
      state3d.lastY = e.clientY;
      state3d.yaw += dx * 0.01;
      state3d.pitch = Math.max(-1.2, Math.min(1.52, state3d.pitch + dy * 0.01));
      draw3dCanvas();
    };
    canvas.onpointerup = () => {
      state3d.dragging3d = false;
      canvas.style.cursor = 'grab';
    };
  }

  function project3d(x, y, z, w, h, scale) {
    const cy = Math.cos(state3d.yaw);
    const sy = Math.sin(state3d.yaw);
    const cp = Math.cos(state3d.pitch);
    const sp = Math.sin(state3d.pitch);
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    const y2 = y * cp - z1 * sp;
    const z2 = y * sp + z1 * cp;
    const persp = 540 / (540 + z2);
    return { sx: w * 0.5 + x1 * scale * persp, sy: h * 0.56 - y2 * scale * persp, z: z2 };
  }

  function finChordAt(yNorm, outlinePts, maxY) {
    const y = yNorm * maxY;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < outlinePts.length - 1; i++) {
      const a = outlinePts[i];
      const b = outlinePts[i + 1];
      if ((a.y <= y && b.y >= y) || (b.y <= y && a.y >= y)) {
        const t = Math.abs(b.y - a.y) < 1e-4 ? 0.5 : (y - a.y) / (b.y - a.y);
        const ix = a.x + t * (b.x - a.x);
        if (ix < minX) minX = ix;
        if (ix > maxX) maxX = ix;
      }
    }
    if (!Number.isFinite(minX)) return null;
    return { x0: minX, x1: maxX, y };
  }

  function foilHalfThick(u, maxT) {
    return maxT * (1.85 * Math.sqrt(Math.max(0, u)) - 0.85 * u - 1.0 * u * u);
  }

  function draw3dCanvas() {
    const canvas = document.getElementById('main-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    const c = THEMES[activeThemeId].c;

    ctx.save();
    ctx.scale(dpr, dpr);

    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, c.canvas3dTop);
    bg.addColorStop(1, c.canvas3dBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const scale = Math.min(w, h) / 215;

    ctx.strokeStyle = c.gridMinor;
    ctx.lineWidth = 1;
    for (let gx = -90; gx <= 90; gx += 18) {
      const a = project3d(gx, -56, -70, w, h, scale);
      const b = project3d(gx, -56, 70, w, h, scale);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    for (let gz = -70; gz <= 70; gz += 18) {
      const a = project3d(-90, -56, gz, w, h, scale);
      const b = project3d(90, -56, gz, w, h, scale);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }

    const outlinePts = sampleOutline(28);
    const maxY = Math.max(...outlinePts.map((p) => p.y));
    const rows = 20;
    const cols = 16;
    const cantRad = ((state3d.hand === 'left' ? 1 : -1) * state3d.cant * Math.PI) / 180;
    const quads = [];

    const tabVerts = [
      [-56, -56, -3.5],
      [56, -56, -3.5],
      [56, -74, -3.5],
      [-56, -74, -3.5],
      [-56, -56, 3.5],
      [56, -56, 3.5],
      [56, -74, 3.5],
      [-56, -74, 3.5],
    ];
    const tabFaces = [
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [2, 3, 7, 6],
      [1, 2, 6, 5],
      [0, 3, 7, 4],
    ];
    tabFaces.forEach((f, fi) => {
      const pts = f.map((idx) => {
        const v = tabVerts[idx];
        return project3d(v[0], v[1], v[2], w, h, scale);
      });
      const avgZ = pts.reduce((s, p) => s + p.z, 0) / 4;
      const shade = 0.65 + (fi % 3) * 0.14;
      quads.push({
        pts,
        z: avgZ,
        fill: `rgb(${Math.round(c.tab3d[0] * shade)},${Math.round(c.tab3d[1] * shade)},${Math.round(c.tab3d[2] * shade)})`,
        stroke: 'rgba(0,0,0,0.12)',
      });
    });

    const gridOuter = [];
    const gridInner = [];
    for (let r = 0; r <= rows; r++) {
      const yn = Math.min(0.992, (r / rows) * 0.992);
      const ch = finChordAt(yn, outlinePts, maxY);
      if (!ch) continue;
      const rowO = [];
      const rowI = [];
      const taper = 8.4 * (1 - 0.78 * Math.pow(yn, 1.15));
      for (let j = 0; j <= cols; j++) {
        const u = j / cols;
        const wx = ch.x0 + u * (ch.x1 - ch.x0) - 64;
        const wy = ch.y - 56;
        const zThick = foilHalfThick(u, taper);
        const cantShift = Math.sin(cantRad) * ch.y;
        rowO.push({ x: wx, y: wy, z: cantShift + zThick });
        rowI.push({ x: wx, y: wy, z: cantShift - zThick * 0.18 });
      }
      gridOuter.push(rowO);
      gridInner.push(rowI);
    }

    const lx = -0.45;
    const ly = 0.68;
    const lz = 0.58;
    const fc = activeFinColors(c);
    const addSurface = (grid, flipNormal) => {
      for (let r = 0; r < grid.length - 1; r++) {
        for (let j = 0; j < cols; j++) {
          const a = grid[r][j];
          const b = grid[r][j + 1];
          const d = grid[r + 1][j + 1];
          const e = grid[r + 1][j];
          const ux = b.x - a.x;
          const uy = b.y - a.y;
          const uz = b.z - a.z;
          const vx = e.x - a.x;
          const vy = e.y - a.y;
          const vz = e.z - a.z;
          let nx = uy * vz - uz * vy;
          let ny = uz * vx - ux * vz;
          let nz = ux * vy - uy * vx;
          if (flipNormal) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }
          const nlen = Math.hypot(nx, ny, nz) || 1;
          nx /= nlen;
          ny /= nlen;
          nz /= nlen;

          const diff = Math.max(0, nx * lx + ny * ly + nz * lz);
          const rim = Math.pow(1 - Math.abs(nz), 2.2) * 0.28;
          const spec = Math.pow(Math.max(0, nx * -0.25 + ny * 0.5 + nz * 0.83), 18) * 0.48;
          const pts = [a, b, d, e].map((v) => project3d(v.x, v.y, v.z, w, h, scale));
          const avgZ = pts.reduce((s, p) => s + p.z, 0) / 4;

          let fill;
          if (state3d.analysis && state3d.zebra) {
            const bright = Math.sin((ny * 9 + nz * 7 + nx * 3) * Math.PI) > 0 ? 236 : 30;
            fill = `rgb(${bright},${bright},${bright})`;
          } else {
            const amb = c.isLight ? 0.42 : 0.3;
            const k = amb + diff * 0.68;
            const R = Math.min(
              255,
              Math.round(fc.base[0] * k + fc.spec[0] * spec + fc.rim[0] * rim),
            );
            const G = Math.min(
              255,
              Math.round(fc.base[1] * k + fc.spec[1] * spec + fc.rim[1] * rim),
            );
            const B = Math.min(
              255,
              Math.round(fc.base[2] * k + fc.spec[2] * spec + fc.rim[2] * rim),
            );
            const alpha = state3d.analysis && state3d.vertical && !state3d.zebra ? 0.62 : 1;
            fill = `rgba(${R},${G},${B},${alpha})`;
          }
          quads.push({ pts, z: avgZ, fill });
        }
      }
    };
    addSurface(gridOuter, false);
    addSurface(gridInner, true);

    quads.sort((a, b) => b.z - a.z);
    for (const q of quads) {
      ctx.beginPath();
      ctx.moveTo(q.pts[0].sx, q.pts[0].sy);
      ctx.lineTo(q.pts[1].sx, q.pts[1].sy);
      ctx.lineTo(q.pts[2].sx, q.pts[2].sy);
      ctx.lineTo(q.pts[3].sx, q.pts[3].sy);
      ctx.closePath();
      ctx.fillStyle = q.fill;
      ctx.fill();
      if (q.stroke) {
        ctx.strokeStyle = q.stroke;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    }

    if (state3d.analysis && state3d.vertical) {
      const cutX = -56 + state3d.sliceX * 124;
      const planeCorners = [
        project3d(cutX, -62, -26, w, h, scale),
        project3d(cutX, 86, -26, w, h, scale),
        project3d(cutX, 86, 30, w, h, scale),
        project3d(cutX, -62, 30, w, h, scale),
      ];
      ctx.beginPath();
      ctx.moveTo(planeCorners[0].sx, planeCorners[0].sy);
      planeCorners.slice(1).forEach((p) => ctx.lineTo(p.sx, p.sy));
      ctx.closePath();
      ctx.fillStyle = c.highlightSoft || c.accentSoft;
      ctx.fill();
      ctx.strokeStyle = c.highlight || c.accent;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      const cutPtsO = [];
      const cutPtsI = [];
      let maxCutH = 0;
      let maxCutT = 0;
      for (let r = 0; r < gridOuter.length; r++) {
        const rowO = gridOuter[r];
        const rowI = gridInner[r];
        const x0 = rowO[0].x;
        const x1 = rowO[rowO.length - 1].x;
        if (cutX >= x0 && cutX <= x1) {
          const u = (cutX - x0) / Math.max(1, x1 - x0);
          const idx = Math.min(cols - 1, Math.floor(u * cols));
          const frac = u * cols - idx;
          const aO = rowO[idx];
          const bO = rowO[idx + 1];
          const aI = rowI[idx];
          const bI = rowI[idx + 1];
          const zO = aO.z + frac * (bO.z - aO.z);
          const zI = aI.z + frac * (bI.z - aI.z);
          maxCutH = Math.max(maxCutH, aO.y + 56);
          maxCutT = Math.max(maxCutT, Math.abs(zO - zI));
          cutPtsO.push(project3d(cutX, aO.y, zO, w, h, scale));
          cutPtsI.push(project3d(cutX, aI.y, zI, w, h, scale));
        }
      }
      if (cutPtsO.length > 1) {
        ctx.beginPath();
        ctx.moveTo(cutPtsO[0].sx, cutPtsO[0].sy);
        cutPtsO.forEach((p) => ctx.lineTo(p.sx, p.sy));
        for (let i = cutPtsI.length - 1; i >= 0; i--) ctx.lineTo(cutPtsI[i].sx, cutPtsI[i].sy);
        ctx.closePath();
        ctx.strokeStyle = c.selected;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      const ro = document.getElementById('slice-readout');
      if (ro) {
        const distMm = Math.round(cutX + 64);
        ro.textContent =
          maxCutH > 0
            ? `${distMm} mm back · ${Math.round(maxCutH)} mm high · ${maxCutT.toFixed(1)} mm thick`
            : `${distMm} mm back · clear of blade`;
      }
    }

    ctx.restore();
  }

  function drawMiniCanvases() {
    const c = THEMES[activeThemeId].c;
    document.querySelectorAll('canvas[data-mini]').forEach((cv) => {
      const kind = cv.getAttribute('data-mini');
      const ctx = cv.getContext('2d');
      const w = cv.width;
      const h = cv.height;
      ctx.clearRect(0, 0, w, h);

      if (kind === 'foil') {
        ctx.strokeStyle = c.gridAxis;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(14, h * 0.62);
        ctx.lineTo(w - 14, h * 0.62);
        ctx.stroke();
        ctx.beginPath();
        const x0 = 20;
        const x1 = w - 20;
        const baseY = h * 0.62;
        ctx.moveTo(x0, baseY);
        for (let i = 0; i <= 40; i++) {
          const u = i / 40;
          ctx.lineTo(x0 + u * (x1 - x0), baseY - foilHalfThick(u, h * 0.36));
        }
        ctx.lineTo(x1, baseY);
        ctx.closePath();
        ctx.fillStyle = c.accentSoft;
        ctx.fill();
        ctx.strokeStyle = c.accent;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (kind === 'taper') {
        ctx.strokeStyle = c.gridAxis;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(16, h - 14);
        ctx.lineTo(w - 16, h - 14);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(18, 16);
        ctx.bezierCurveTo(w * 0.42, 22, w * 0.72, h * 0.62, w - 18, h - 20);
        ctx.strokeStyle = c.accent;
        ctx.lineWidth = 2;
        ctx.stroke();
        [
          [18, 16],
          [w * 0.56, h * 0.44],
          [w - 18, h - 20],
        ].forEach(([x, y], idx) => {
          ctx.beginPath();
          ctx.arc(x, y, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = idx === 1 ? c.selected : c.knot;
          ctx.fill();
        });
      } else if (kind === 'profile') {
        const pts = sampleOutline(16);
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const sx = 32 + p.x * 1.15;
          const sy = h - 18 - p.y * 0.62;
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        ctx.fillStyle = c.accentSoft;
        ctx.fill();
        ctx.strokeStyle = c.accent;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else if (kind === '3d') {
        const fc = activeFinColors(c);
        const g = ctx.createLinearGradient(40, 10, w - 40, h - 10);
        g.addColorStop(0, `rgb(${fc.rim.join(',')})`);
        g.addColorStop(0.55, `rgb(${fc.base.join(',')})`);
        g.addColorStop(
          1,
          `rgb(${Math.round(fc.base[0] * 0.65)},${Math.round(fc.base[1] * 0.65)},${Math.round(fc.base[2] * 0.65)})`,
        );
        ctx.beginPath();
        ctx.moveTo(46, h - 24);
        ctx.bezierCurveTo(64, h * 0.35, 114, 14, 168, 14);
        ctx.bezierCurveTo(180, 42, 162, h * 0.66, 174, h - 24);
        ctx.closePath();
        ctx.fillStyle = g;
        ctx.fill();
        ctx.fillStyle = `rgb(${c.tab3d.join(',')})`;
        ctx.fillRect(58, h - 24, 104, 11);
      }
    });
  }

  // Event delegation for all buttons (100% CSP-safe)
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.getAttribute('data-act');
    const arg = el.getAttribute('data-arg');
    if (act === 'theme' && THEMES[arg]) {
      activeThemeId = arg;
      renderSelector();
      renderMockup();
    } else if (act === 'screen' && (arg === 'profile' || arg === '3d')) {
      activeScreen = arg;
      renderSelector();
      renderMockup();
    } else if (act === 'font' && FONT_MODES[arg]) {
      activeFontMode = arg;
      renderSelector();
      renderMockup();
    } else if (act === 'smooth') {
      const k = knots[selectedIdx];
      if (!k || k.locked) return;
      const smooth = arg === '1';
      k.continuous = smooth;
      if (smooth) {
        const vx = k.nextX - k.prevX;
        const vy = k.nextY - k.prevY;
        const len = Math.hypot(vx, vy) || 1;
        const pl = Math.hypot(k.prevX - k.x, k.prevY - k.y);
        const nl = Math.hypot(k.nextX - k.x, k.nextY - k.y);
        k.prevX = k.x - (vx / len) * pl;
        k.prevY = k.y - (vy / len) * pl;
        k.nextX = k.x + (vx / len) * nl;
        k.nextY = k.y + (vy / len) * nl;
      }
      renderMockup();
    } else if (act === 'add-point') {
      const i = Math.min(selectedIdx, knots.length - 2);
      const a = knots[i];
      const b = knots[i + 1];
      const mx = (a.x + b.x) / 2 + 4;
      const my = (a.y + b.y) / 2 + 6;
      const dx = (b.x - a.x) * 0.18;
      const dy = (b.y - a.y) * 0.18;
      knots.splice(i + 1, 0, {
        x: mx,
        y: my,
        prevX: mx - dx,
        prevY: my - dy,
        nextX: mx + dx,
        nextY: my + dy,
        continuous: true,
        locked: false,
      });
      selectedIdx = i + 1;
      selectedKind = 'end';
      renderMockup();
    } else if (act === 'del-point') {
      if (knots.length <= 3 || knots[selectedIdx].locked) return;
      knots.splice(selectedIdx, 1);
      selectedIdx = Math.max(1, selectedIdx - 1);
      renderMockup();
    } else if (act === 'reset-curve') {
      knots = defaultKnots();
      selectedIdx = 1;
      selectedKind = 'end';
      renderMockup();
    } else if (act === '3d-toggle') {
      state3d[arg] = !state3d[arg];
      renderMockup();
    } else if (act === '3d-view') {
      state3d.viewMode = arg;
      if (arg === 'side') {
        state3d.yaw = -0.42;
        state3d.pitch = 0.24;
      } else if (arg === 'above') {
        state3d.yaw = 0.0;
        state3d.pitch = 1.48;
      } else if (arg === 'panel') {
        state3d.yaw = 1.45;
        state3d.pitch = 0.1;
      }
      renderMockup();
    } else if (act === '3d-hand') {
      state3d.hand = arg;
      renderMockup();
    } else if (act === '3d-reset') {
      state3d.viewMode = 'side';
      state3d.yaw = -0.48;
      state3d.pitch = 0.28;
      draw3dCanvas();
    } else if (act === 'fin-finish') {
      state3d.finFinish = arg;
      renderMockup();
    }
  });

  window.addEventListener('resize', initMainCanvas);

  renderSelector();
  renderMockup();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (activeScreen === 'profile') drawProfileCanvas();
      else draw3dCanvas();
    });
  }
})();
