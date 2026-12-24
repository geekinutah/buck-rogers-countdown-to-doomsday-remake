# Technical Specification: Buck Rogers Countdown to Doomsday Remake

## 1. Technical Stack
- Frontend: TypeScript, Vite, PixiJS v8 (WebGL/WebGPU 2D & Isometric), TailwindCSS (HUD & Menu UI).
- Audio Engine: Web Audio API / Tone.js procedural synth layer with OPL2 emulation fallback.
- Data Backend: Python / Node.js `.DAX` binary file extractor reading original game files.
- Automation: Playwright + Google Flow browser runner driving Veo 3.1 & Nano Banana 3.

## 2. Gameplay Modes & Hybrid Navigation
- Mode 1: First-Person 3D Corridor Grid with 150ms smooth lerp movement, 3D audio panning, and updated 1988 anime wall/door assets.
- Mode 2: Real-time 2D Top-Down Tactical Minimap (Tab-toggleable to full-screen view).
- Mode 3: Isometric 2D Turn-Based Ground & Zero-G Combat with cover, Rate of Fire (ROF) mechanics, range penalties, and line of sight.
- Mode 4: Tactical Space Combat with subsystem targeting (Control, Fuel, Engine, Sensors, Life, Hull), maneuvering, and boarding actions.

## 3. Web Audio Synthesis Engine
- Note/register stream extraction from `SOUND` data blocks.
- FM Synthesis emulation + Sub-bass synthesizer + Stereo spatializer + Convolution reverb.
- Dynamic audio processing for space/vacuum: muffled low-pass filters during zero-G/airless combat.
- Sidechain ducking of background music during cinematic cutscenes.

## 4. Playwright Google Flow Automation (`scripts/flow_worker.ts`)
- Script logs into `labs.google/fx/tools/flow` using a persistent Chrome profile (`.vault/chrome-flow-profile`).
- Iterates over `cutscenes/manifest.json`:
  - Uploads Wilma Deering (`contrib/Wilma-Deering.jpeg`), Buck Rogers, and spaceship design sheets as Ingredients.
  - Submits prompt for 16:9 start frame -> Nano Banana 3.
  - Checks aesthetic compliance with the 1988 Anime OVA style.
  - Submits to Veo 3.1 for 5–8 second high-quality video clip with native SFX.
  - Downloads `.mp4` directly into `public/hd_assets/cutscenes/`.

