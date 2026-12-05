# UMake Design: notes for coding agents

Small repo: search and read files directly. No code graph is kept for it.

## Map
- `umake-design.html` is the design site (`index.html` redirects to it). `liqeliquid-lab.html` is the Liqe-Liquid lab.
- `floura/` holds the Floura (v1) demo: `workspace.js`, `workspace.css`.
- `liqe-app/` holds the Liqe FM demo (`index.html`) and the lens compare page.
- `liqe-liquid/source/js/` holds the engine as ES modules. `main.js` is the entry point and public `Liqe` API; controls are in `control-*.js`.
- `liqe-liquid/source/liqe.css` holds the material and control styles.
- `liqe-liquid/measure/` holds macOS probes, fixtures, scripts and reference frames.
- `liqe-liquid/test/` holds the optics, contrast and motion tests.

## Rules
- Never read or edit `liqe-liquid/dist/liqe.js`. It is generated. Edit `source/js/`, then run:
  `npm --prefix liqe-liquid run build` and `npm --prefix liqe-liquid test`.
- Text on glass must pass 4.5:1 (3:1 for large text and icons) against the worst backdrop patch (Guard).
  Exception (user's call, 2026-12-05): the Prominent glass button keeps macOS's own blue, white label ~3.9:1.
- One glass layer only: no glass on glass.
- Motion and look are measured from real macOS 27 (60 fps recordings, frame by frame). Don't invent
  values: measure, and say in a comment what each number was measured from.
- Measured tables and fit constants are calibration. Keep them and their source comments when simplifying.
- Glass lighting is static unless measured: hover or pointer-following light only where real macOS 27 does it
  and it was measured (glass push buttons do). Never invent it.
- Clicking never shows a focus ring. Rings are for keyboard focus only.
- Respect calm motion (`state.calm`) and reduced transparency.
- Light and dark follow the page: system preference, or `<html data-theme="light|dark">`.
- Floura is a long-term project. Don't expand it unless asked.
