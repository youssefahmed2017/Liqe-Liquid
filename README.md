# UMake Design

UMake Design is a public design system for studying how layout, motion, and materials work together in interfaces. The design site contains the Floura (v1) draft, the roadmap for Flicker (v2) and FliBli (v3), and a live preview of the Liqe-Liquid material planned for FliBli.

![UMake Design site: the UMake wordmark on blueprint paper, with the section nav and the motion switch.](docs/images/design-site.png)

## Explore

[Open the live site](https://youssefahmed2017.github.io/UMake-Design/)

- [UMake Design](umake-design.html) contains the design principles, component examples, roadmap, and live material preview.
- [Liqe-Liquid Lab](liqeliquid-lab.html) lets you compare refraction profiles, change the backdrop, test reduced transparency and calm motion, and try the switch, slider, checkbox, and radio controls.
- [Liqe-Liquid reference](liqe-liquid/README.md) describes the material, markup, API, and browser fallbacks.

Open either HTML page directly in a browser. The demos use a checked-in browser bundle. Chromium supports SVG backdrop refraction. On browsers without that capability, the material falls back to blur and tint.

![Liqe-Liquid Lab. A glass sample sits on high-contrast stripes, the readout says refraction is active, and the controls below include a switch, sliders, tick marks, a checkbox, and radios.](docs/images/liqe-lab.png)

## Floura

Floura brings Material-inspired adaptive layout and Apple HIG-inspired hierarchy and feedback into a browser-native design system. The [Field notes demo](umake-design.html#floura) switches between a compact single pane and a wide list/detail view. Note selection and archive state survive the switch. Grove and Signal show how type, accent, and shape tokens give the same workflow two product identities. The demo source lives in `floura/`.

![Field notes in the wide Grove layout. Library entrance is selected and archived, with the list beside the detail and an undo for the archive.](docs/images/floura-wide.png)

![The same archived note after switching the preview to compact: one pane, and a way back to the list.](docs/images/floura-compact.png)

![The same archived note in the wide Signal theme. The accent, type, and corners change, and the selection and archive state remain.](docs/images/floura-signal.png)

## Liqe-Liquid

Liqe-Liquid is a preview material for interface chrome such as toolbars, floating controls, and sheets. **Meniscus** bends the backdrop near the edge. **Guard** adjusts tint using backdrop samples to preserve legibility. **Viscosity** gives press and drag interactions a spring response. The lab shows the sampled contrast and whether refraction is active.

![Glass button on the design site's poster. The rim bends the letters behind the label.](docs/images/liqe-button.png)

![The same button on the grid scene, with the grid lines bending through the glass.](docs/images/liqe-refraction.png)

![A toolbar, a tab bar, and an add button in the same glass, over the poster.](docs/images/liqe-toolbar.png)

![Controls on the design site: switches, sliders, tick marks, vertical sliders, checkbox, radio, segmented control, push buttons, and a progress bar.](docs/images/liqe-controls.png)

[Liqe FM](liqe-app/index.html) is a radio demo in this repo. The toolbar, play control, mini player, and dock are Liqe-Liquid glass over station art the page draws in the browser.

![Liqe FM open on Night Bus 41, with glass chrome over the generated art.](docs/images/liqe-fm.png)

| Path | Purpose |
| --- | --- |
| `liqe-liquid/source/js/main.js` | Browser entry point and public `Liqe` API |
| `liqe-liquid/source/js/` | Profiles, refraction, geometry, Guard, motion, surface lifecycle, and control modules |
| `liqe-liquid/source/liqe.css` | Material and control styles |
| `liqe-liquid/dist/liqe.js` | Generated script used by the demos and measurement fixtures |
| `liqe-liquid/test/` | Tests for optics, contrast, and motion calculations |
| `liqe-liquid/measure/` | Browser fixtures and scripts used to study visual and motion behavior |

## Work on the project

Install the build tools with Node.js and npm, then build and test from the repository root.

```sh
npm --prefix liqe-liquid ci
npm --prefix liqe-liquid run build
npm --prefix liqe-liquid test
```

Edit the modules in `liqe-liquid/source/js/` and rebuild the browser bundle after JavaScript changes. Both demos load the stylesheet directly, so CSS changes are visible on reload. For design or API changes, update the relevant demo and the Liqe-Liquid reference alongside the source.

### Screenshots

The pictures above, and the ones in the [Liqe-Liquid reference](liqe-liquid/README.md), are captures of these pages from headless Chrome. Regenerate them from the repository root:

```sh
bash scripts/update_screenshots.sh
```

The script needs Node.js, npm, and Google Chrome or Chromium. It serves this repo on localhost and writes `docs/images/`. When `pngquant` is installed, it recompresses the PNGs. The design-site poster keeps moving while motion is on, so before the poster and grid shots the script turns on reduced motion. The page already treats that as calm mode and paints the poster at its still frame.
