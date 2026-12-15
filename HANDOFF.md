# CHRIST IS ASCii — Technical Handoff

## 1. Workspaces & Live Deployment
- **Live Production URL**: `https://christ-is-ascii.pages.dev/`
- **Cloudflare Pages Project**: `christ-is-ascii` (production branch: `main`, maintainer: `ovco`)
- **Active Local Dev Repo**: `C:\Users\oomun\.gemini\antigravity\scratch\christ-is-ascii`
- **Google Drive Clean Mirror**: `g:\My Drive\CHRIST IS ASCii` (clean source, `public/`, `scripts/`, `dist/`, `HANDOFF.md` — **never** place `node_modules` or `.git` in Google Drive, as Drive's virtual mount breaks `npm` file locks and Vite HMR)

### Local Dev & Production Build
```powershell
Set-Location 'C:\Users\oomun\.gemini\antigravity\scratch\christ-is-ascii'
npm run dev       # Vite dev server (http://localhost:5173)
npm run build     # Type-check & production bundle (tsc && vite build -> dist/)
npm run preview   # Serve dist/ locally
```

### Cloudflare Pages Deployment Workflow
One-time project creation (already provisioned):
```powershell
cf pages create --name christ-is-ascii --production-branch main
```
Standard rebuild & live deploy:
```powershell
powershell -ExecutionPolicy Bypass -File 'C:\Users\oomun\.gemini\antigravity\scratch\christ-is-ascii\scripts\deploy-web.ps1'
```
Or directly:
```powershell
Set-Location 'C:\Users\oomun\.gemini\antigravity\scratch\christ-is-ascii'
npm run build
npx --yes wrangler pages deploy dist --project-name=christ-is-ascii --branch=main --commit-dirty=true
```

### Sync Clean Mirror to Google Drive
```powershell
robocopy 'C:\Users\oomun\.gemini\antigravity\scratch\christ-is-ascii' 'g:\My Drive\CHRIST IS ASCii' /E /MIR /XD node_modules .git .wrangler
# Note: robocopy exit codes 0-7 indicate success; >= 8 indicates an error.
```

---

## 2. Graphics Architecture (WebGPU WGSL + WebGL2 Fallback)
Stack: **React 18 + TypeScript 5.9 + Vite 7 + custom CSS tokens** (`src/index.css`, zero Tailwind runtime bloat, Marathon Graphic Realism dual Dark/Light surface architecture with Dark Reader lock).

- **Hardware Capability Dispatch (`src/engine/createEngine.ts`)**:
  - Probes `navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })` -> `requestDevice()` -> initializes `WebGpuAsciiEngine` (`[WEBGPU // WGSL]`).
  - Automatically falls back to `WebGl2AsciiEngine` (`[WEBGL2]`) with full shader & Navier-Stokes/FLIP FBO parity if WebGPU is unavailable or shader/device initialization fails.
- **Calibrated Startup & Reset Defaults (`src/config/defaults.ts`)**:
  - **Hero Specimen**: `DEFAULT_PRESET_ID = 'sinai-christ-pantocrator'` (`CIA-009` *Christ Pantocrator*, 6th-century Mount Sinai icon; startup Page 1).
  - **High-Clarity Micrography**: `cellSize: 6px` (`CONFIG_RANGES.cellSize: 4–22px`, ~`19,162` live cells on the `1440×900` Dual-Rail stage and `27,000+` in Zen / collapsed-rail views), `ditherMode: 'bayer8'` (`D-01`), `glyphSet: 'micro-ascii'` (`G-01`), `paletteId: 'tau-ceti'` (`TAU CETI // LIME`), `themeMode: 'dark'`, `sourceChroma: 0.72` (`72%`), `edgeStrength: 0.12` (`DETAIL 12%`), `contrast: 1.08`, `brightness: +0.08` (`TONE 50%`), `invert: false`, `nearestFilter: false`.
  - **Calibrated Shockwave, Parametric Cross & Fluid Field**: `forceMode: 'shockwave'` (`W-15` **Shockwave**), `brushShape: 'cross'` (`S-02` **Cross**, `crossProportion: 0.72` [`72% CHR`], `crossThickness: 0.10` [`10%`]), `forceRadius: 0.14` (`SIZE 14%`), `brushHardness: 0.30` (`HARDNESS 30%`), `forceStrength: 0.10`, `displacement: 0.20` (`INTENSITY 20%`), `turbulence: 0.30` (`TURBULENCE 30%`, `damping: 0.72`, `waveSpeed: 1.00`), `shimmerIntensity: 0.35`, `chromaSplit: 0.38` (`OPTICS 38%`), `ambientMotion: false` (`AMBIENT` off).
  - **Consolidated Intuitive Macro Dials (`src/config/defaults.ts`)**: Stateless macro helpers couple low-level shader physics into human-readable studio dials while keeping every raw parameter preserved in `AsciiConfig` (`Reset` and slider-label double-click pull directly from `DEFAULT_CONFIG`):
    - **`Tone`** (`getToneMacro`/`applyToneMacro`): coupled balanced exposure (`brightness: -0.14..+0.30`, `contrast: 0.86..1.30`; `50%` = `+0.08` / `1.08`).
    - **`Intensity`** (`getIntensityMacro`/`applyIntensityMacro`): coupled wave force (`forceStrength: 0.05..2.60`, `20%` = `0.10`) & fluid displacement (`displacement: 0..1`, `20%` = `0.20`).
    - **`Turbulence`** (`getTurbulenceMacro`/`applyTurbulenceMacro`): coupled curl turbulence (`0..1`), fluidity (`damping: 0.64..0.91`), and wave speed (`waveSpeed: 0.85..1.35`).
    - **`Optics`** (`getOpticsMacro`/`applyOpticsMacro`): coupled chromatic prism sheen (`chromaSplit: 0..1`) & crest shimmer (`shimmerIntensity = t * 0.92`).
- **8 Glyph Atlases (`4 × 2` Grid — 5 Pure-Character ASCII + 3 Vector, `src/engine/glyphAtlas.ts`)**:
  All 5 pure-character sets render 16 pure character density levels (zero solid blocks) into `64×64` slots with `TextMetrics` bounding-box optical centering, firm stroke reinforcement for crisp `4–8px` micrographic legibility, monotonic luminance progression, and matching typographic directional edges (`| - / \`):
  - **5 Pure-Character ASCII Atlases**: `G-01` **Micro ASCII** (`MICRO` · ` .,:;-=+*xX%&$#@`), `G-02` **Serif Roman** (`SERIF` · classical Renaissance serif ramp), `G-03` **Code Mono** (`CODE` · architectural monospace syntax punctuation), `G-04` **Latin Caps** (`LATIN` · carved Roman epigraphic capitals), `G-05` **Dense ASCII** (`DENSE` · fine 16-step classic ASCII ramp with zero solid blocks).
  - **3 Procedural Vector Atlases**: `G-06` **Marathon Tech** (`TECH` · precision micro-dots, crosshairs & telemetry bars), `G-07` **Swiss Block** (`SWISS` · architectural hairlines & geometric shade screens), `G-08` **Sacred Micro** (`SACRED` · liturgical crosses, Chi-Rho marks, stars & diamonds).
- **WebGPU 4-Pass Compute & Render Pipeline (`src/engine/WebGpuAsciiEngine.ts`, mirrored 1:1 in `src/engine/WebGl2AsciiEngine.ts` + `src/engine/WebGlFluidSolver.ts`)**:
  1. **Source Analysis & Monocular Depth Relief (`src/engine/shaders/analyze.wgsl`, `src/engine/engineMath.ts`, `src/engine/depthEstimator.ts`)**:
     - **Adaptive Per-Image Luminance Auto-Levels (`computeSourceToneBounds`)**: Fast 64-bin luminance histogram on a `64×64` downsample (`< 0.3ms` on `setSourceImage`) anchoring dark museum-scan canvas plateaus cleanly to pure obsidian void while expanding dark Baroque highlights across the full tonal ramp.
     - **Automatic `< 2ms` 5-Cue Monocular Depth Relief Estimator (`estimateImageDepth` in `src/engine/depthEstimator.ts`)**: Runs automatically on every loaded specimen or user upload at `128×128`, blending chiaroscuro luminance (`0.42`), foreground mask elevation (`0.24`), warm/cool aerial perspective (`0.14`), local 3×3 Sobel sharpness (`0.10`), and center/lower-ground curvature prior (`0.10`), smoothed via two O(1)-per-pixel separable box blurs (`r = 3, 5`) and packed into the top 8 bits of `CellBase.packedRgb` (`32B` cell footprint unchanged).
     - **Shadow Recovery, Filmic Shoulder & 5-Mode Dither Matrices**: Applies `blackGate` + `pow(normLuma, 0.64)` shadow recovery with C¹ filmic shoulder on dark colorways and positive-polarity archival lithograph polarity on light colorways, 4-tap box supersampling + 3×3 Sobel contour detection, and 5 high-impact dither matrices (`D-01` **Bayer 8×8**, `D-02` **Bayer 4×4**, `D-03` **Blue Noise** upgraded with 4-scale Golden-Angle phase-decorrelated IGN [`evalBlueNoiseMultiScale`, 37°/113°/197°/263° across 31/12.7/5.3/2.9-cell wavelengths, preserving exact Uniform `[0, 1)` distribution & zero wrap seams while eliminating IGN's diagonal lattice], `D-04` **Halftone 45°**, `D-05` **Quantized**).
  2. **Real 7-Stage `128×96` 2D Incompressible Navier-Stokes + Bridson Hybrid PIC/FLIP Fluid Solver (`src/engine/shaders/fluid.wgsl` + `src/engine/WebGlFluidSolver.ts`)**:
     - **WebGPU Compute (`fluid.wgsl`)**: Runs a genuine 7-stage `128×96` WGSL compute fluid pipeline every frame on solver-backed modes: `cs_advect` (RK2 semi-Lagrangian advection + zero-atomic FLIP P2G gather -> `velPrev`), `cs_splat` (exact brush SDF + Hardness falloff, shockwave impulses, thermal/incense buoyancy, and multi-scale aperiodic `fluidDrift` + 3-scale curl forcing replacing all periodic `sin`/`cos` drivers), `cs_curl`, `cs_vorticity` (vorticity confinement + strictly activity-gated 3-scale Golden-Angle divergence-free curl micro-forcing cascade: Macro `0.45x @ 37°`, Meso `1.15x @ 113°`, Micro `2.95x @ 197°` with zero idle leak), `cs_divergence`, **12× `cs_pressure` Jacobi pressure-projection iterations**, and `cs_gradient_subtract` -> packed `fluidField` sampled directly by `physics.wgsl`.
     - **WebGL2 FBO Parity (`WebGlFluidSolver.ts`)**: Dedicated offscreen GLSL ES 300 FBO ping-pong solver (`RGBA16F`/`RGBA32F` MRT FBOs via `EXT_color_buffer_float`/`EXT_color_buffer_half_float` with automatic RGBA8 pack readback & CPU safety fallback) running all 7 GLSL ES 300 stages + 12 Jacobi pressure iterations + FLIP P2G texture upload with 1:1 multi-scale curl forcing parity.
     - **Bridson Hybrid PIC/FLIP (`FLIP`, `W-12`, `flipRatio = 0.86`)**: True particle-in-cell / fluid-implicit-particle G2P transfer (`v_particle = mix(v_grid_new, v_particle + (v_grid_new - v_grid_old), 0.86)`) augmented with strictly speed-gated sub-grid Kolmogorov curl turbulence (`Micro 2.63x + Hyper-Fine 6.19x` below the `128×96` Eulerian grid), Lagrangian glyph advection, vorticity micro-tilt, restorative sacred-mosaic tether, and `< 0.35s` calm reset on `R`.
     - **5 Solver-Coupled Fluid Modes**: Directly powers **`NAVIER`** (`W-08`), **`FLIP`** (`W-12`), **`WAKE`** (`W-03`), **`INCENSE`** (`W-07`), and **`BLOOM`** (`W-11`).
  3. **Unified Wave, 4-Scale Recursive Cascading Curl & Kinetic Physics (`src/engine/shaders/physics.wgsl` + `src/engine/WebGl2AsciiEngine.ts` + `src/engine/engineMath.ts`)**:
     - **4-Scale Recursively Cross-Warped Golden-Angle Noise & Kolmogorov Curl Stack (`MultiNoise` / `evalMultiNoise`, >17× Spatial Bandwidth)**: Evaluates 4 incommensurate Golden-Angle tiers in just 4 analytic `gnoiseGrad2D` calls — **Tier 0 Macro** (`0.36×`, `37°`, tectonic drift `0.17×`), **Tier 1 Meso** (`1.00×`, `113°`, drift `0.43×`, domain-warped by Macro gradient), **Tier 2 Micro** (`2.63×`, `197°`, counter-drift `0.89×`, domain-warped by Macro + Meso), and **Tier 3 Hyper-Fine** (`6.19×`, `263°`, shimmer drift `1.57×`, domain-warped by Meso + Micro) — returning unified stacked scalar `val`, individual `scales`, Kolmogorov-damped `grad`, strictly divergence-free 4-scale `curl` + sub-grid `subCurl`, and 4-tier `vort`. Coupled with deterministic per-cell inertia (`cellMass = 0.72 + 0.56 * hash11(idx)`), 3-scale aperiodic `driftNoise` ambient trajectories, and `< 0.35s` exponential `Calm` (`R`) snap to glass-still rest (100% zero resting drift).
     - **True Center-to-Radius `Hardness` Falloff (`0%–100%`)**: Upgraded `brushDist` (with exterior Cross feathering `sd / mix(0.68, 0.04, hardness)`), universal `brushMask(d, hardness)` transitioning smoothly from a velvety center-to-radius Gaussian (`0%`) to a 90% flat-top crisp architectural stamp (`100%`), and uniform `ringSignedDistPx` with `ringWidth = mix(0.28, 0.045, hardness)` + multi-scale contour & wavefront deformation (macro silhouette bend, meso scalloping, micro + fine boundary fray) + radius-tied radial decay envelope on Shockwave/Tide rings.
     - **16 Multi-Scale Fluid & Kinetic Modes (`FORCE_MODES`, `W-01`..`W-16`, `4 × 4` zero-scroll grid)**:
       - `W-01` **Water Ripple** (`WATER`) — 2D shallow-water wave-equation droplet trails, multi-scale phase warp, annular 4-scale curl swirl & stacked ocean ambient swell
       - `W-02` **Radial Tide** (`TIDE`) — expanding concentric shaped light rings with 4-scale macro arc bend, meso/micro wave dispersion & hardness-coupled wavefronts
       - `W-03` **Silk Wake** (`WAKE`) — Navier-Stokes laminar fluid trails with multi-scale curl eddies & sub-grid luminous silk curl sheen
       - `W-04` **Light Sweep** (`SWEEP`) — cathedral diffraction-slit light shaft with macro/meso atmospheric haze & micro/fine dust-mote shimmer across Sobel contours
       - `W-05` **Harmonic** (`HARMONIC`) — golden-ratio dual-source cymatic nodal filaments with distinct multi-scale channel warps (`dA`/`dB`) & fine nodal shimmer
       - `W-06` **Caustic Drift** (`CAUSTIC`) — 4 recursively cross-warped refractive zero-crossing ridge tiers (macro cathedral beams + meso web + micro intersections + fine sparkle glints)
       - `W-07` **Incense Plume** (`INCENSE`) — Navier-Stokes buoyant rising smoke with aperiodic curl meander & 4-scale rising smoke cascade (billow + whorls + micro wisps + fine grain)
       - `W-08` **Navier** (`NAVIER`) — real 7-stage `128×96` 2D incompressible Navier-Stokes fluid with vorticity confinement, 3-scale curl micro-forcing & sub-grid Kolmogorov detail
       - `W-09` **Aurora Veil** (`AURORA`) — 4 anisotropic cross-warped curtain scales (macro sweeping sheet + meso folding ribbons + micro vertical ion striations + fine luminous shimmer)
       - `W-10` **Rain Drops** (`RAIN`) — 4 Golden-Angle rotated irrational-scale droplet layers (`1.39× @ 167°`, `1.00× @ 23°`, `0.69× @ 109°`, `0.43× @ 241°` fine drizzle) with wind-shear & capillary surface distortion + 3-tier polyrhythmic pointer patter
       - `W-11` **Ink Bloom** (`BLOOM`) — Navier-Stokes coupled 4-scale capillary diffusion (macro blotch + meso tendrils + micro capillary fingers + fine paper-tooth granulation)
       - `W-12` **FLIP Fluid** (`FLIP`) — Bridson Hybrid PIC/FLIP (`flipRatio = 0.86`) incompressible particle-grid glyph flow with speed-gated sub-grid Kolmogorov curl turbulence
       - `W-13` **Magnetic** (`MAGNETIC`) — classic radial repel on glide or gravity-well attract on press, sculpted by 4-scale ferrofluid ridges & Rosensweig micro-spikes + multi-scale curl deflection
       - `W-14` **Vortex** (`VORTEX`) — 4 differentially sheared marbling scales (`1.00× / 1.18× / 1.38× / 1.62×` orbital shear rates: macro spiral fold + meso ribbons + micro hair filaments + fine ink grain)
       - `W-15` **Shockwave** (`SHOCK`, *default*) — optical-dispersion expanding shaped blast waves with 4-scale wavefront deformation, scalloped secondary harmonic & turbulent micro-wake
       - `W-16` **Crumble** (`CRUMBLE`) — gravity-release crumble (`840 px/s²`) with multi-scale geological fracture edge (macro fault lines + meso crack clusters + micro grit + per-cell mass), 4-scale curl air drag/spin, floor bounce, and graceful auto-reform
     - **4 GPU SDF Brush Shapes & Parametric Cross (`S-01`..`S-04`)**: `S-01` **Circle**, `S-02` **Cross** *(default)*, `S-03` **Diamond**, and `S-04` **Wave Bar**. Selecting `Cross` exposes parametric **`Cross Form`** (`0%` Equilateral `+` ↔ `100%` Christian Latin Cross, default `72% CHR`) and **`Thickness`** (`8%–55%`, default `10%`), evaluated via exact union box SDF `sdBox2D` across WebGPU, WebGL2, and the live 2D Brush Pad.
  4. **Always-On Telephoto 3D Depth Relief & Chiaroscuro-Preserving Crest Optics (`src/engine/shaders/render.wgsl`, `WebGl2AsciiEngine.ts`, `engineMath.ts`)**:
     - **Chiaroscuro-Preserving Crest Optics (Zero Flat Neon Flooding)**: Replaces flat neon washes with optical `crest` + `tonalWeight = 0.34 + 0.66 * t` shading (`eAcc <= 0.54`, `eHot <= 0.68` on peak filaments, `0.055` prism dispersion), preserving full Renaissance shadow/highlight relief even under vigorous Navier-Stokes, FLIP, or Shockwave surges. Includes slot-isolated `fwidth` 2×2 micrographic AA (`!nearestFilter` when physical cell `< 20px`) and museum pigment recovery (`sourceChroma`).
     - **Always-On Telephoto 3D Bas-Relief (`baseCamDist = 9.5`, Zero Enter/Exit Pop)**: 3D monocular depth-mapped projection runs continuously even at `(0, 0, 0)` across both `render.wgsl` (`RenderUniforms`: `128B`, `tilt.w = zoomScale`) and WebGL2 `VERTEX_SHADER_SRC` (`location=3` `aRelief`), eliminating any 2D-to-3D snap. Telephoto lens math (`baseCamDist = 9.5`, `focalScale = 9.5`, `effCamDist = 9.5 / max(zoomScale, 0.5)`, `z = (depth - 0.50) * 0.42 + clamp(visHeight, -0.5, 0.8) * 0.09`) adds subtle sculptural depth sheen while staying zoom-exposure neutral.
     - **Unified Magnetic Camera Rig (Hover + Click-Drag Pivot + Instant `WASD`)**: Near-critical restoring spring (`k = 36`, `c = 10.8`) integrates passive hover parallax (`±2.4°` yaw, `±1.8°` pitch, suppressed under `prefers-reduced-motion: reduce`), bolder click-drag magnetic pivot (`±7.7°` yaw, `±6.0°` pitch + drag-anchor offset + velocity lean), and additive **`WASD`** tilt (`W` `-8.0°` / `S` `+8.0°` pitch, `A` `-10.0°` / `D` `+10.0°` yaw, coupled roll up to `±2.4°`), always returning magnetically to `(0, 0, 0)` on release/leave/Calm. Capture-phase `keydown`/`keyup` with narrow `isEditableTarget` allow-listing guarantees **`WASD` works immediately on load and even while range sliders or buttons are focused**. The top-left `3D` badge (`StageCanvas.tsx`) stays hidden during passive hover and reveals only on active pivot/WASD tilt.
     - **Subtle Scroll-Wheel Telephoto Dolly (`0.76×..1.34×`)**: Non-passive wheel listener on `.stage-root` smoothly dollys in/out with exponential damping (`1 - exp(-11 * dt)`), inverse-projects pointer & shockwave coords (`0.5 + (nx - 0.5) / zoomScale`) for 1:1 cursor accuracy at any zoom, isolates scroll events inside UI panels & the Brush Pad, displays a clickable top-left `ZOOM 1.XX×` pill when away from `1.00×`, and smoothly resets to `1.00×` via `0`, clicking the zoom pill, or `Reset` (`Calm (R)` leaves zoom untouched).
- **Zero-Scroll Dual-Rail Instrument Console & Floating Controls**:
  - **Left Subject Rail (`src/components/SubjectRail.tsx`, `--left-dock-w: 224px`)**: Zero-scroll **2×6 (`12`-card) Paged & Searchable Archival Contact Sheet** indexing all **160 curated sacred artworks & sculpted liturgical emblems** (`14` sheets total, `CIA-001`..`CIA-160`, `856/856px` with exact `0px` vertical overflow at `1440×900`):
    - `01 SUBJECT` header (`27px`, pixel-aligned with Right Console `.rc-header`) displaying live specimen index (`9/160`) + active specimen code pill (`CIA-009`).
    - Category tabs (`24px`): `ALL (160)`, `PAINT (52)`, `ENGR (36)`, `ICON (38)`, `SYMB (34)`, plus `USR` on upload, each with count tooltips & ARIA labels.
    - Compact instant search (`31px` wrap, `<input type="search">` with NFD diacritic folding so `"durer"`, `"velazquez"`, `"zurbaran"`, `"pieta"` match seamlessly, `×` clear button, `Escape` clear/blur, and full `isEditableTarget` isolation so typing never triggers `WASD`, `X`, `T`, `R`, `H`, or `[`/`]`).
    - Full-width dashed **`UPLOAD IMAGE`** bar (`29px` wrap) + drag-and-drop zone; custom uploads prepend to index `0` (Page 1, slot 1) immediately.
    - `2×6` contact sheet (`715px` at `1440×900` -> `~114px × 104.5px` cards with `loading="lazy"` + `decoding="async"`, zero eager procedural thumbnail generation, throttled `140ms` mouse-wheel sheet flipping isolated from stage zoom, auto-page-sync on `[`/`]`/`Shift+X`, and crisp empty-search `NO MATCHING WORKS` + `CLEAR FILTER` state).
    - Bottom Marathon pager bar (`30px`): wrap-around `‹` Prev, `01 / 14 · 160` readout, filtered `RND` randomizer button, and wrap-around `›` Next. Mobile drawer (`<= 1024px`) keeps header/search/pager pinned while scrolling the 12-card sheet cleanly in 4/3/2 columns.
  - **Fixed Custom Artwork Upload Flow (`src/App.tsx`, `SubjectRail.tsx`, `TopBar.tsx`)**: React 18 batching-safe `handleUserFile` prepends custom uploads (`USR-01`, `USR-02`, ...) directly to index `0` of `allPresets` (Page 1, slot 1), activates on GPU immediately, updates the placard, clears search / switches out of incompatible category tabs, and resets `fileInputRef.current.value = ''` before & after file selection so re-uploading the exact same file always succeeds (`loadUserImageFile`, EXIF-oriented `createImageBitmap`, capped at `2048px`, zero CORS taint). Works via Left Rail **`UPLOAD IMAGE`**, TopBar **`UPLOAD`**, or stage/rail drag-and-drop.
  - **Right Instrument Console (`src/components/InspectorDock.tsx`, `--right-dock-w: 356px`)**: Three independently collapsible sections maintaining **`0px` vertical scroll at `1440×900`** even with `Cross` expanded (`752px <= 856px`, `104px` breathing room):
    - **`02 DITHER`**: 5-col Dither Matrix, **`4 × 2` 8-Atlas Glyph grid** (`MICRO`, `SERIF`, `CODE`, `LATIN` / `DENSE`, `TECH`, `SWISS`, `SACRED`), 3 balanced sliders (`Cell Size`, `Tone`, `Detail`), and `Pixel Crisp` / `Invert` switches.
    - **`03 RIPPLES`**: **`4 × 4` 16-mode grid** (with `NAVIER` at `W-08`, `FLIP` at `W-12`, and `SHOCK` active by default) + live 1-line description, 4-col Brush Shapes + conditional `Cross Form` (`72% CHR`) & `Thickness` (`10%`) row, and spacious `2 × 3` macro control grid (`Size 14%`, `Hardness 30%`, `Intensity 20%`, `Turbulence 30%`, `Optics 38%`, `Ambient` off).
    - **`04 PALETTE`**: `DARK | LIGHT` switch, 3×2 swatch grid for all 6 families (12 colorways), `Source Color` (`72%`) + `Reset`.
  - **Interactive Right-Click `BRUSH // FIELD` HUD & `RMB Drag` Intensity Scrub (`src/components/StageCanvas.tsx`, `src/components/BrushContextMenu.tsx`)**: Cross-platform `pointerdown -> pointermove -> pointerup` disambiguation suppresses the native browser context menu on the stage while cleanly separating stationary right-click (`<= 4px`) from right-click-and-drag (`> 4px`). **Right-click & drag** right/up increases (and left/down decreases) **`Intensity`** (`applyIntensityMacro` updating `displacement` + `forceStrength` in lockstep with `03 RIPPLES`) with a stage-clamped Marathon cursor micro-HUD badge (`INTENSITY XX%` + razor-thin accent bar) while keeping `BRUSH // FIELD` closed. **Stationary right-click** opens/repositions the viewport-clamped `308px` `BRUSH // FIELD` popover (`z-index: 85`) with a 60fps HiDPI Canvas2D calibration pad (`.brush-preview-stage`) matching GPU center-to-radius `Hardness` falloff (`evalBrushDist` + `evalBrushMask`), live `Navier` dipole streamlines & `FLIP` swirling micro-particle previews, inline clickable **`‹` / `›`** shape-cycle controls (`CRS` -> `DMD` -> `BAR` -> `CIR`), **double-click** shape cycling, **`Shift + Drag`** on Cross to morph `Cross Form` (`↔`) & `Thickness` (`↕`), normal drag (`↔` Size / `↕` Hardness), isolated wheel Size / `Shift+Wheel` Hardness (zero stage zoom leak), click test pulses, keyboard (`Arrows` / `Space`), and synced **`Intensity`** & **`Turbulence`** macro sliders.
  - **Taste-Calibrated Randomizer (`src/App.tsx`, `TopBar.tsx`)**: `X` / `Random` rolls anti-repeat looks across all 8 glyph atlases (~75% pure-character ASCII), all 16 fluid/kinetic modes, and all 12 dark/light colorways (`Shift+X` / `Shift+Click` also shuffles the sacred subject).
- **12 Marathon Graphic Realism Colorways — 6 Palette Families × Dual Dark & Light States (`src/config/palettes.ts`)**:
  Resolved via `PALETTE_FAMILIES` & `getPalette(paletteId, themeMode)`, computing WCAG linear-luminance `--accent-fg`, surface/ink/border CSS tokens, `<meta name="theme-color">`, and `color-scheme` (`T`, TopBar `Moon`/`Sun`, or `04 PALETTE`):
  - **`TAU CETI // LIME`** *(default)* — Dark (`#090A0C` + `#C0FE04` + `#00E5FF`) · Light (`#F3F2EC` + `#5A9400` + `#007C99`)
  - **`TRAXUS // VERMILION`** — Dark (`#0D0E10` + `#FF3B1D` + `#C0FE04`) · Light (`#F5F2EC` + `#D92B0F` + `#4C8200`)
  - **`SEKIGUCHI // COBALT`** — Dark (`#0A0C12` + `#3B6BFF` + `#FF4D2E`) · Light (`#F2F1EC` + `#1E4BFF` + `#E63216`)
  - **`UESC // CYAN`** — Dark (`#070B14` + `#00E5FF` + `#3B82FF`) · Light (`#EEF3F7` + `#007A99` + `#1A52CC`)
  - **`SANCTUM // VIOLET`** — Dark (`#0A0810` + `#A855F7` + `#C0FE04`) · Light (`#F4F1F8` + `#7C2AE8` + `#4B8500`)
  - **`ICON // AUREATE`** — Dark (`#0B0A08` + `#E6B83C` + `#E04324`) · Light (`#F6F2E7` + `#A87608` + `#B82912`)

---

## 3. Curated Sacred Specimens (160 Presets & Attribution · `CIA-001` – `CIA-160`)
Defined in `src/assets/presets.ts`; 126 raster assets (`252` JPEGs) live in `public/assets/presets/` and `public/assets/thumbs/`; 34 procedural 1024px sculpted chiaroscuro sacred vectors render lazily on demand via `src/assets/symbolRenderer.ts` (zero eager thumbnail rendering at module load).

- **Category Breakdown (`160` total — exact `10×` expansion):**
  - **`PAINT` (`52`):** 6 founding Baroque/Mannerist canvases (`CIA-001`..`CIA-006`) + 46 interleaved CC0 paintings (`p-001`..`p-046` from National Gallery of Art Washington `24`, Cleveland Museum of Art `16`, The Met `6`).
  - **`ENGR` (`36`):** 2 founding prints (`CIA-007`..`CIA-008`) + 34 interleaved CC0 Cleveland Museum of Art master prints (`e-001`..`e-034`: Dürer, Rembrandt, Schongauer, Blake, Mantegna, Lucas van Leyden, Cranach, Goltzius, Duvet, Callot, Baldung Grien, Holbein, Saenredam, Castiglione, Redon).
  - **`ICON` (`38`):** 2 founding works (`CIA-009`..`CIA-010`) + 36 interleaved CC0 Cleveland Museum of Art icons, mosaics, illuminated manuscripts, stained/gilded glass, enamels/ivories, and Gothic/Romanesque/Renaissance sculptures (`i-001`..`i-036`).
  - **`SYMB` (`34`):** 6 founding procedural emblems (`CIA-011`..`CIA-016`) + 28 interleaved CC0 procedural 1024px sculpted liturgical emblems (`alpha-omega`..`luther-rose`).

### Founding Canon (`CIA-001` – `CIA-016`)

| Code | Title | Artist / Source | Year | Category | Attribution & License |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CIA-001` | **Christ Crucified** | Diego Velázquez | c. 1632 | Painting | Museo del Prado, Madrid · Public Domain (PD-Art) |
| `CIA-002` | **The Calling of Saint Matthew** | Caravaggio | 1599–1600 | Painting | San Luigi dei Francesi, Rome · CC0 / Public Domain |
| `CIA-003` | **The Incredulity of Saint Thomas** | Caravaggio | c. 1601–1602 | Painting | Bildergalerie Sanssouci, Potsdam · Public Domain (PD-Art) |
| `CIA-004` | **The Storm on the Sea of Galilee** | Rembrandt van Rijn | 1633 | Painting | Isabella Stewart Gardner Museum · Public Domain (PD-Art) |
| `CIA-005` | **The Return of the Prodigal Son** | Rembrandt van Rijn | c. 1668–1669 | Painting | State Hermitage Museum · Public Domain (PD-Art) |
| `CIA-006` | **Christ Carrying the Cross** | El Greco | c. 1577–1587 | Painting | The Metropolitan Museum of Art (Acc. 1975.1.145) · CC0 |
| `CIA-007` | **The Creation of Light** *(Gen 1:3)* | Gustave Doré | 1866 | Engraving | La Grande Bible de Tours · Public Domain (PD-old-100) |
| `CIA-008` | **The Three Crosses** *(State IV)* | Rembrandt van Rijn | c. 1660 | Engraving | The Metropolitan Museum of Art (ID 359757) · CC0 |
| `CIA-009` | **Christ Pantocrator** *(Mt. Sinai · Hero Default)* | Byzantine Master | 6th Century | Icon | St. Catherine's Monastery, Mount Sinai · Public Domain (PD-old-100) |
| `CIA-010` | **Pietà** *(Carrara Marble)* | Michelangelo Buonarroti | 1498–1499 | Sculpture | St. Peter's Basilica · Sculpture PD · Photo: Stanislav Traykov (CC BY 2.5) |
| `CIA-011` | **Chi-Rho Labarum** | Procedural Sacred Vector | 4th Century Motif | Symbol | Procedural Vector Canvas · 1024px (CC0) |
| `CIA-012` | **Jerusalem Cross** | Procedural Sacred Vector | 11th Century Motif | Symbol | Procedural Vector Canvas · 1024px (CC0) |
| `CIA-013` | **Sacred Heart** | Procedural Sacred Vector | Devotional Emblem | Symbol | Procedural Vector Canvas · 1024px (CC0) |
| `CIA-014` | **Cathedral Rose Window** | Procedural Sacred Vector | 13th Century Motif | Symbol | Procedural Vector Canvas · 1024px (CC0) |
| `CIA-015` | **Ichthys** | Procedural Sacred Vector | 2nd Century Motif | Symbol | Procedural Vector Canvas · 1024px (CC0) |
| `CIA-016` | **Orthodox Three-Bar Cross** | Procedural Sacred Vector | Byzantine Motif | Symbol | Procedural Vector Canvas · 1024px (CC0) |

*(Full 160-work metadata & per-work museum accession attributions live in `src/assets/presets.ts`, `CIA-001`..`CIA-160`.)*

---

## 4. Photo & Video Capture Studio Specs
- **Photo PNG (`src/export/photoExporter.ts`)**:
  - Uses offscreen GPU `engine.renderSnapshot(width, height)` (immune to WebGPU swapchain buffer clearing, preserving active telephoto 3D relief & zoom framing).
  - **Resolutions**: `1× HD` (`1440px` long edge), `2× Retina` (`2400px` long edge, default), `4K Master` (`3840px` long edge); enforces even dimensions.
  - **Aspect Ratios**: `Native`, `1:1 Square`, `4:5 Portrait`, `16:9 Wide`, `9:16 Vertical`.
  - **Framing Toggle**: `Clean Canvas` vs. `Stamped HUD` (`src/export/overlayStamp.ts` pure Canvas2D vector overlay tinted dynamically from active `bgHex`/`inkHex`, stamping `DARK`/`LIGHT` colorway telemetry, corner registration marks, wordmark + backend pill, palette/dither/fluid telemetry, specimen placard + museum attribution, and deterministic Code-128 style vector barcode).
  - **Filename Format**: `christ-is-ascii_<preset>_<palette>-<themeMode>_<dither>_<res>_<YYYYMMDD-HHMMSS>.png` (e.g. `tau-ceti-light`).
- **Video Export (`src/export/videoExporter.ts`)**:
  - **Encoder**: `MediaRecorder` at **60 fps · 20 Mbps** (`video/mp4;codecs="avc1.640028"` -> `avc1.42E01E` -> `video/mp4` -> `video/webm;codecs="vp9"` -> `vp8` -> `video/webm`), capped at `<= 1920×1080` pixel budget (`~2.1M px`, AVC Level 4.0 safe).
  - **Frame Sync**: Registers synchronous post-GPU-submit `engine.setFrameHook()` so WebGPU never captures blank swapchain frames.
  - **Modes**: `Record Live` (freehand interactive capture with live `REC MM:SS.d` broadcast stamp when HUD enabled) and `5s Kinetic Loop` (choreographed fluid motion: opening centered droplet, raised-sine figure-eight silk glide, midpoint harmonic ring, and smooth calm release).

---

## 5. Pointer Controls & Keyboard Shortcuts
| Input / Key | Action |
| :--- | :--- |
| `Hover / Glide` *(Stage)* | Subtle passive telephoto 3D parallax (`±2.4°` yaw, `±1.8°` pitch) + real-time fluid / Navier-Stokes / FLIP / wave wakes |
| `Click / Drag` *(LMB)* | Drop shaped pulse (`Cross`, `Circle`, `Diamond`, `Wave Bar`) or click-and-drag for bolder magnetic 3D pivot (`±7.7°` yaw, `±6.0°` pitch, springs back on release) |
| `Wheel` *(Stage)* | Smooth telephoto camera dolly (`0.76×..1.34×`, reveals top-left `ZOOM` pill; isolated from panels & Brush Pad) |
| `0` *(or `ZOOM` pill click)* | Smoothly reset telephoto dolly zoom back to `1.00×` |
| `RMB Click` *(Stage, `<= 4px`)* | Open / reposition the floating **`BRUSH // FIELD`** HUD with interactive 2D calibration pad (`Intensity` & `Turbulence` macros, 16 modes, 4 shapes) |
| `RMB Drag` *(Stage, `> 4px`)* | **Live Intensity Scrub** — drag right/up to increase (left/down to decrease) `Intensity` (`displacement` + `forceStrength` in lockstep with `03 RIPPLES`) with a stage-clamped Marathon cursor micro-HUD badge; suppresses `BRUSH // FIELD` on release |
| `Pad Controls` *(Brush HUD)* | Inside `.brush-preview-stage`: drag `↔` Size / `↕` Hardness, **`Shift+Drag`** on Cross to morph `Cross Form` & `Thickness`, click **`‹` / `›`** or **double-click** to cycle brush shapes, scroll Size / `Shift+Wheel` Hardness, click for live shaped pulse, or `Arrows` / `Space` |
| `W` / `A` / `S` / `D` *(Hold)* | **Instant Magnetic 3D Depth Tilt** — additive telephoto 3D bas-relief tilt (`W` `-8.0°` / `S` `+8.0°` pitch, `A` `-10.0°` / `D` `+10.0°` yaw, coupled roll; works immediately on load and even while sliders/buttons are focused) springing back to `(0, 0, 0)` on release |
| `Space` | Drop centered concentric shaped fluid pulse |
| `R` | **Calm** — smoothly still all Navier-Stokes/FLIP currents, surface ripples, crumbled cells, and camera tilt back to rest (`< 0.35s`; preserves zoom) |
| `T` | **Theme** — toggle active palette between **Dark** (obsidian chiaroscuro) and **Light** (archival paper lithograph) across all 6 families (12 colorways) |
| `X` / `Shift+X` | **Randomizer** — roll a taste-calibrated fresh look across all 8 glyph atlases, 16 fluid/kinetic modes, and 12 colorways; hold `Shift` (`Shift+X` or `Shift+Click`) to also shuffle the sacred specimen |
| `P` | Export Photo PNG using current Capture Studio settings |
| `V` | Start / stop Live Interactive Video recording (20 Mbps) |
| `H` | Toggle Zen Mode (hide TopBar, both rails, and HUD chrome for unobstructed canvas) |
| `[` / `]` | Cycle previous / next sacred specimen |
| `Esc` | Dismiss `BRUSH // FIELD` HUD, Capture popover, or exit Zen Mode |

---

## 6. Key Files & Metadata
- `index.html`: Pre-paint obsidian surface (`#090A0C`), Dark Reader lock (`<meta name="darkreader-lock" />`), Open Graph + Twitter Card metadata (`https://christ-is-ascii.pages.dev/og-card.png`, `2400×1260`), inline SVG cross favicon, and `@graph` JSON-LD (`WebApplication`/`SoftwareApplication`, `WebSite`, `FAQPage`) highlighting **160 curated sacred artworks & sculpted liturgical emblems, Navier-Stokes & FLIP fluid dynamics, 8 ASCII character atlases, and always-on telephoto 3D depth relief** for `wallstreetcoder.pages.dev` Hub discovery.
- `public/og-card.png`: `2400×1260` Marathon Graphic Realism Open Graph card showcasing a fresh live `6PX MICRO-ASCII` / `72% CHROMA` / `BAYER 8×8` WebGPU WGSL render of default hero `CIA-009` *Christ Pantocrator* (6th Century, St. Catherine's Monastery, Mount Sinai) with `NAVIER-STOKES · FLIP · 3D DEPTH` header.
- `src/engine/shaders/fluid.wgsl` & `src/engine/WebGlFluidSolver.ts`: 7-stage `128×96` 2D incompressible Navier-Stokes + Bridson Hybrid PIC/FLIP fluid simulation across WebGPU WGSL compute and WebGL2 GLSL ES 300 FBOs.
- `src/engine/depthEstimator.ts`: Automatic `< 2ms` `128×128` 5-cue monocular sculptural bas-relief depth estimator feeding the always-on telephoto 3D perspective renderer on both WebGPU and WebGL2.
- `public/_headers`: Security headers (`nosniff`, `SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, `COOP`) + immutable cache rules for `/assets/*` and revalidation for `/` and `/index.html`.
- `public/robots.txt` & `public/sitemap.xml`: Crawl metadata targeting `https://christ-is-ascii.pages.dev/`.
- `scripts/deploy-web.ps1`: End-to-end PowerShell 5.1 production build & Cloudflare Pages deployment script.
