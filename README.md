<div align="center">

# CHRIST IS ASCii

**Free Real-Time WebGPU & WebGL2 ASCII Art & Fluid Physics Studio**

*Sacred chiaroscuro masterworks, liturgical vector geometry, and your own photos transcoded into living micrographic typography with hardware-accelerated 2D Navier-Stokes, Hybrid PIC/FLIP fluid dynamics, 4-scale cascading multiscale noise, and telephoto 3D depth relief.*

[![Launch Live Studio](https://img.shields.io/badge/LAUNCH_LIVE_STUDIO-christ--is--ascii.pages.dev-C0FE04?style=for-the-badge&labelColor=090A0C)](https://christ-is-ascii.pages.dev/)
[![WebGPU WGSL](https://img.shields.io/badge/WebGPU-WGSL_Compute-00E5FF?style=for-the-badge&labelColor=090A0C)](https://christ-is-ascii.pages.dev/)
[![WebGL2 Parity](https://img.shields.io/badge/WebGL2-1:1_Fallback-EBEAE4?style=for-the-badge&labelColor=090A0C)](https://christ-is-ascii.pages.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-3B6BFF?style=for-the-badge&labelColor=090A0C)](./LICENSE)
[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to)

<br />

<a href="https://christ-is-ascii.pages.dev/">
  <img src="./public/og-card.png" alt="CHRIST IS ASCii — WebGPU Micrographic ASCII Art & Fluid Physics Studio" width="100%" />
</a>

**[Launch Live Studio → https://christ-is-ascii.pages.dev/](https://christ-is-ascii.pages.dev/)** &nbsp;·&nbsp; **[Creator Hub → wallstreetcoder.pages.dev](https://wallstreetcoder.pages.dev/)** &nbsp;·&nbsp; **[LLM Reference → llms.txt](https://christ-is-ascii.pages.dev/llms.txt)**

</div>

---

## Overview

**CHRIST IS ASCii** is a zero-login, 100% client-side GPU typography and fluid-physics studio built with **TypeScript, React 18, Vite, WebGPU (WGSL compute + render pipelines)**, and a **1:1 WebGL2 fallback**.

Every artwork—whether one of the **160 curated sacred artworks & sculpted liturgical emblems** (`52` Old Master paintings, `36` engravings & woodcuts, `38` icons, mosaics, illuminated manuscripts, stained glass & sculptures, and `34` procedural sacred symbols) or any **PNG, JPG, WebP, AVIF, GIF, BMP, or SVG** you drop onto the canvas—is analyzed on the GPU with adaptive auto-levels, 3×3 Sobel directional contours, spatially-locked dithering, and a sub-2 ms monocular bas-relief depth pass, then driven at **60–120 FPS** across up to **80,000 live glyph cells**.

---

## Feature Matrix

| Subsystem | Capabilities |
| :--- | :--- |
| **Dual GPU Engine** | Native **WebGPU (`WGSL`)** compute & instanced render pipeline (up to 80,000 cells) with automatic **1:1 WebGL2** fallback parity (`WebGl2AsciiEngine` + `WebGlFluidSolver`). |
| **Navier-Stokes + PIC/FLIP Fluid** | Hardware-accelerated **128×96 2D Incompressible Navier-Stokes** solver (7 WGSL compute stages: semi-Lagrangian advection, SDF brush splat, curl, vorticity confinement, divergence, 12× Jacobi pressure projection, gradient subtraction) coupled with **Bridson Hybrid PIC/FLIP** particle-grid momentum transfer. |
| **4-Scale Cascading Multiscale Noise** | Recursive stacked multiscale turbulence paired with **Golden-Angle rotated (`37°`, `113°`, `197°`)** domain-warped fBm and divergence-free curl fields—zero lattice periodicity across fine and macro scales. |
| **16 Interactive Effects (`W-01`–`W-16`)** | `Water Ripple` · `Radial Tide` · `Silk Wake` · `Light Sweep` · `Harmonic` · `Caustic Drift` · `Incense Plume` · `Navier` · `Aurora Veil` · `Rain Drops` · `Ink Bloom` · `FLIP Fluid` · `Magnetic` · `Vortex` · `Shockwave` · `Crumble` |
| **8 Glyph Atlases (`G-01`–`G-08`)** | **5 Pure Character Ramps:** `Micro ASCII`, `Serif Roman`, `Code Mono`, `Latin Caps`, `Dense ASCII` · **3 Procedural Vector Atlases:** `Marathon Tech`, `Swiss Block`, `Sacred Micro` — each 24-slot 64×64px (1536×64px) with 3×3 Sobel directional contour strokes (`\| - / \`). |
| **5 Spatial Dither Matrices (`D-01`–`D-05`)** | `Bayer 8×8` (64-level crosshatch) · `Bayer 4×4` (16-level graphic) · `Blue Noise` (Interleaved Gradient Noise stipple) · `Halftone 45°` (4.4-cell rosette lithograph screen) · `Quantized` (5-band Swiss poster contours). |
| **Telephoto 3D Depth Relief** | Always-on `<2 ms` 128×128 monocular 5-cue sculptural bas-relief depth estimator driving magnetic 3D perspective tilt (`W`/`A`/`S`/`D` & pointer drag) + smooth telephoto dolly zoom (`0.76×–1.34×`) with spring-back to flat rest. |
| **4 Parametric SDF Brushes (`S-01`–`S-04`)** | `Circle`, `Cross` (tunable **Greek `+` to Latin Cross** proportion & arm thickness), `Diamond`, and `Wave Bar`, with continuous center-to-edge Hardness control. |
| **12 Marathon Colorways** | 6 curated families (`Tau Ceti // Lime`, `Traxus // Vermilion`, `Sekiguchi // Cobalt`, `UESC // Cyan`, `Sanctum // Violet`, `Icon // Aureate`) in both **Dark Obsidian Chiaroscuro** and **Light Archival Paper Lithograph** themes. |
| **160 Specimens + Local Upload** | Zero-scroll `2×6` paged & instant-searchable archival contact sheet (`CIA-001`–`CIA-160`) spanning **52 Old Master paintings**, **36 engravings & woodcuts**, **38 icons, mosaics, manuscripts, stained glass & sculptures**, and **34 procedural 1024px sacred symbols**, plus instant **drag-and-drop upload** prepended to Page 1 and processed 100% locally on your GPU (images never leave your device). |
| **4K PNG & 20 Mbps Video Export** | Dedicated offscreen GPU readback PNG stills (`1× HD 1440px`, `2× Retina 2400px`, `4K Master 3840px`), live **20 Mbps 60 FPS H.264 MP4 / VP9 WebM** recording, and one-click **5s Kinetic Loop** capture in `Native`, `1:1`, `4:5`, `16:9`, or `9:16` with Clean or Stamped Vector HUD framing. |

---

## Interactive Controls & Keyboard Shortcuts

| Input | Action |
| :--- | :--- |
| **Hover / Pointer Glide** | Drives live fluid currents, optical ripples, and subtle 3D parallax |
| **Left-Click** | Fires a brush-shaped ripple / shockwave impulse at the cursor |
| **Left-Click & Drag** | Active fluid sculpting + magnetic 3D telephoto perspective pivot |
| **Right-Click (Stationary)** | Opens the floating **`BRUSH // FIELD`** context menu (shape, Latin/Greek cross proportion & thickness, radius, hardness, ambient motion) |
| **Right-Click & Drag** | Scrubs live **Intensity** (`0%–100%`) with an inline floating micro-HUD |
| **Scroll Wheel** | Smooth telephoto camera dolly zoom (`0.76×–1.34×`) |
| **`W` `A` `S` `D`** | Magnetic 3D depth-relief telephoto tilt (smoothly springs back to `0°` on release) |
| **`0`** | Smoothly resets telephoto camera zoom to `1.00×` |
| **`X` / `Shift + X`** | **Randomizer** — shuffles dither, glyph atlas, colorway, brush & force mode (`Shift + X` also shuffles subject) |
| **`T`** | Toggles **Dark Obsidian** / **Light Archival Paper** colorway theme |
| **`P`** | Exports crisp high-DPI **PNG** snapshot (uses active Capture Studio resolution & framing) |
| **`V`** | Starts / stops live **20 Mbps MP4/WebM** video recording |
| **`H`** | Toggles **Zen Mode** (full-bleed UI-free canvas) |
| **`Space`** | Fires centered ripple / shockwave pulse |
| **`R`** | Calms / reforms the fluid & kinetic glyph matrix |
| **`[` / `]`** | Cycles to previous / next specimen artwork (auto-syncs contact sheet page) |
| **Contact Sheet Search & Wheel** | Instant accent-insensitive search across all 160 works, category tabs (`ALL`/`PAINT`/`ENGR`/`ICON`/`SYMB`), mouse-wheel sheet flipping, and filtered `RND` button |
| **`Esc`** | Closes context menu / Capture Studio / exits Zen Mode |
| **Drag & Drop Image** | Drops any local `PNG`, `JPG`, `WebP`, `AVIF`, `GIF`, `BMP`, or `SVG` onto the canvas for immediate GPU transcoding |

---

## Architecture

```text
src/
├── assets/
│   ├── presets.ts               # 160 curated specimens (CIA-001..CIA-160) & local EXIF-safe image decoder
│   └── symbolRenderer.ts        # 34 procedural 1024px sculpted chiaroscuro sacred vectors (lazy on-demand)
├── config/
│   ├── defaults.ts              # 16 force modes, 8 glyph sets, 5 dither modes, 4 brushes, macro curves
│   └── palettes.ts              # 6 colorway families × Dark/Light variants (12 total themes)
├── engine/
│   ├── createEngine.ts          # Automatic WebGPU -> WebGL2 backend factory
│   ├── depthEstimator.ts        # <2 ms 128×128 5-cue monocular bas-relief depth estimator
│   ├── engineMath.ts            # Grid layout, adaptive auto-levels, spring tilt & dolly zoom math
│   ├── glyphAtlas.ts            # Procedural 1536×64 (24-slot × 64px) typography & vector atlas builder
│   ├── WebGpuAsciiEngine.ts     # Native WebGPU compute + render pipeline + offscreen 4K snapshot readback
│   ├── WebGl2AsciiEngine.ts     # 1:1 WebGL2 feature-parity renderer
│   ├── WebGlFluidSolver.ts      # WebGL2 Navier-Stokes + Hybrid PIC/FLIP fluid solver
│   └── shaders/
│       ├── analyze.wgsl         # 4-tap supersample, auto-levels tone curve, 3×3 Sobel, 5 dither modes
│       ├── fluid.wgsl           # 128×96 7-stage incompressible Navier-Stokes + PIC/FLIP solver
│       ├── physics.wgsl         # CFL shallow-water PDE + 4-scale cascading multiscale curl + 16 modes
│       └── render.wgsl          # Instanced glyph renderer with 3D depth relief, shimmer & RGB prism sheen
├── export/
│   ├── photoExporter.ts         # Offscreen GPU PNG exporter (1× HD, 2× Retina, 4K Master)
│   ├── videoExporter.ts         # 20 Mbps H.264 MP4 / VP9 WebM live recorder & 5s kinetic loop director
│   └── overlayStamp.ts          # Marathon Graphic Realism vector HUD framing stamp
└── components/                  # TopBar, StageCanvas, SubjectRail, InspectorDock, BrushContextMenu, CapturePopover
```

---

## Local Development

### Prerequisites
- **Node.js** 20+ and **npm**
- A modern browser with **WebGPU** (Chrome, Edge, Safari, Firefox Nightly) or **WebGL2**

### Run Locally

```bash
git clone https://github.com/ovco/christ-is-ascii.git
cd christ-is-ascii
npm install
npm run dev
```

Open the local Vite URL printed in your terminal (default `http://localhost:5173`).

### Production Build & Preview

```bash
npm run build
npm run preview
```

---

## Deploying to Cloudflare Pages

This repository deploys cleanly as a static Vite bundle on Cloudflare Pages (including `public/_headers`, `public/robots.txt`, `public/sitemap.xml`, `public/manifest.webmanifest`, `public/llms.txt`, and `public/llms-full.txt`).

### Option 1: Included PowerShell Script (Windows)

```powershell
.\scripts\deploy-web.ps1
```

### Option 2: Direct Wrangler CLI

```bash
npm run build
npx wrangler pages deploy dist --project-name=christ-is-ascii --branch=main
```

---

## Curated Artwork Attributions & Licenses (160 Specimens · `CIA-001` – `CIA-160`)

All source code in this repository is licensed under the **MIT License**. All **160 curated artwork specimens** (`52` Old Master paintings, `36` engravings & woodcuts, `38` icons, mosaics, illuminated manuscripts, stained glass & sculptures, and `34` procedural sacred symbols) use verified Public Domain, CC0 museum Open Access, procedural CC0 vectors, or properly attributed Creative Commons media:

### Founding Canon (`CIA-001` – `CIA-016`)

| Code | Artwork | Artist / Origin | Date | Museum / Source & License |
| :--- | :--- | :--- | :--- | :--- |
| `CIA-001` | *Christ Crucified* (*Cristo crucificado*) | Diego Velázquez | c. 1632 | Museo del Prado, Madrid · **Public Domain (PD-Art)** |
| `CIA-002` | *The Calling of Saint Matthew* | Caravaggio | 1599–1600 | San Luigi dei Francesi, Rome · **CC0 / Public Domain** |
| `CIA-003` | *The Incredulity of Saint Thomas* | Caravaggio | c. 1601–1602 | Bildergalerie Sanssouci, Potsdam · **Public Domain (PD-Art)** |
| `CIA-004` | *The Storm on the Sea of Galilee* | Rembrandt van Rijn | 1633 | Isabella Stewart Gardner Museum · **Public Domain (PD-Art)** |
| `CIA-005` | *The Return of the Prodigal Son* | Rembrandt van Rijn | c. 1668–1669 | State Hermitage Museum · **Public Domain (PD-Art)** |
| `CIA-006` | *Christ Carrying the Cross* | El Greco | c. 1577–1587 | The Metropolitan Museum of Art (Acc. 1975.1.145) · **CC0 (Met Open Access)** |
| `CIA-007` | *The Creation of Light* (Genesis 1:3) | Gustave Doré | 1866 | *La Grande Bible de Tours* · **Public Domain (PD-old-100)** |
| `CIA-008` | *The Three Crosses* (State IV Drypoint) | Rembrandt van Rijn | c. 1660 | The Metropolitan Museum of Art (ID 359757) · **CC0 (Met Open Access)** |
| `CIA-009` | *Christ Pantocrator* (Mount Sinai · Default) | Byzantine Master | 6th Century | St. Catherine's Monastery, Mount Sinai · **Public Domain (PD-old-100)** |
| `CIA-010` | *Pietà* (Carrara Marble) | Michelangelo Buonarroti | 1498–1499 | St. Peter's Basilica · Sculpture Public Domain · **Photo: [Stanislav Traykov](https://commons.wikimedia.org/wiki/User:Stanislav_Traykov) ([CC BY 2.5](https://creativecommons.org/licenses/by/2.5/))** |
| `CIA-011` | *Chi-Rho Labarum* (`☧` · Alpha & Omega) | Procedural Sacred Vector | 4th C. Motif | Procedural 1024px Vector Canvas · **CC0** |
| `CIA-012` | *Jerusalem Cross* | Procedural Sacred Vector | 11th C. Motif | Procedural 1024px Vector Canvas · **CC0** |
| `CIA-013` | *Sacred Heart* | Procedural Sacred Vector | Devotional Emblem | Procedural 1024px Vector Canvas · **CC0** |
| `CIA-014` | *Cathedral Rose Window* (12-Fold Tracery) | Procedural Sacred Vector | 13th C. Motif | Procedural 1024px Vector Canvas · **CC0** |
| `CIA-015` | *Ichthys* (`ΙΧΘΥΣ` · Vesica Arc) | Procedural Sacred Vector | 2nd C. Motif | Procedural 1024px Vector Canvas · **CC0** |
| `CIA-016` | *Orthodox Three-Bar Cross* | Procedural Sacred Vector | Byzantine Motif | Procedural 1024px Vector Canvas · **CC0** |

### Expanded Archival Collection (`CIA-017` – `CIA-160` · 144 Interleaved CC0 Works)

- **46 Old Master Paintings (`CC0 Open Access`):** National Gallery of Art, Washington (`24`), Cleveland Museum of Art (`16`), and The Metropolitan Museum of Art (`6`) — Caravaggio, Rubens, El Greco, Zurbarán, Georges de La Tour, Ribera, Tintoretto, Veronese, Memling, Lotto, Botticelli, Bosch, Tiepolo, Guercino, Gentileschi, Correggio, Andrea del Sarto, Poussin, Murillo, Perugino, Raphael, Morales, Moretto, Piazzetta, Strozzi, and more.
- **34 Engravings & Woodcuts (`CC0 Open Access`):** Cleveland Museum of Art (`34`) — Albrecht Dürer (`7`), Rembrandt (`6`), Martin Schongauer (`3`), William Blake (`3`), Andrea Mantegna (`2`), Lucas van Leyden (`2`), Lucas Cranach the Elder (`2`), Hendrick Goltzius (`2`), Jean Duvet, Jacques Callot, Hans Baldung Grien, Hans Holbein the Younger, Jan Saenredam, Giovanni Benedetto Castiglione, and Odilon Redon.
- **36 Icons, Mosaics, Manuscripts, Stained Glass & Sculptures (`CC0 Open Access`):** Cleveland Museum of Art (`36`) — Byzantine, Russian & Ethiopian Orthodox icons (`8`), early Byzantine mosaics (`2`), illuminated Books of Hours, missals & psalters (`9`), Gothic & Renaissance stained/gilded glass (`5`), Limoges/Carolingian/Ottonian enamels, crosses & carved ivories (`6`), and Gothic, Romanesque & Renaissance sculptures including Donatello (`6`).
- **28 Sculpted Procedural Liturgical Emblems (`CC0 Procedural Geometry`):** Rendered lazily on demand at 1024px (`src/assets/symbolRenderer.ts`) — Alpha & Omega, IHS Christogram, Titulus Crucis (INRI), Celtic High Cross, Maltese Cross, Cross Pattée, Cross Fleury, Tau Cross, Anchor Cross, Patriarchal Cross, Papal Cross, Canterbury Cross, St. Brigid's Cross, St. Andrew's Saltire, Triquetra, Scutum Fidei, Crown of Thorns, Chalice & Radiant Host, Descending Dove, Keys of Saint Peter, Agnus Dei Banner, Burning Bush, Seven-Branched Lampstand, Star of Bethlehem, Chartres Labyrinth, Sacred Mandorla, Gothic Triforium Arch, and Luther Rose.

Every individual work's exact artist, title, date, museum, accession number, and license is preserved in [`src/assets/presets.ts`](./src/assets/presets.ts) and displayed live on the in-app Specimen Placard and stamped Capture Studio exports.

---

## License

Code is released under the [MIT License](./LICENSE).
