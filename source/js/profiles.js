var NS = 'http://www.w3.org/2000/svg';
var LEVELS = { none: 0, clear: 0.06, tint: 0.34, frost: 0.62, solid: 0.94 };
// Material presets (data-meniscus). Every value can be overridden with a --liqe-* custom property.
// shape: 0 = squircle rim (bending hugs the edge), 1 = lens (a rounded profile across the whole
// half-height, so lines bend in S-curves through the control while its centre line stays put).
// reach: how much of the half-height the curved rim may cover (1 = all of it).
var PROFILES = {
  off: null,
  soft: { thickness: 18, ior: 1.5, bezel: 16, reach: 0.6, shape: 0, frost: 3, dispersion: 0.04, specular: 0.55, sat: 1.7 },
  deep: { thickness: 34, ior: 1.65, bezel: 26, reach: 0.6, shape: 0, frost: 2, dispersion: 0.1, specular: 0.75, sat: 1.8 },
  // liquid ("clear"): controls floating over content. Tuned to Apple's own Liquid Glass preview
  // recorded on macOS 27.2: light frost, a milky slightly desaturated wash, and a full-height lens.
  // depth: lens thickness as a fraction of the curve's width, so the lens scales with the control
  // (a fixed px thickness makes big controls look flat). 1.0 ≈ a quarter-height shift near the rim.
  liquid: { thickness: 22, depth: 1, ior: 1.5, bezel: 999, reach: 1, shape: 1, frost: 1.6, dispersion: 0.03, specular: 0.75, sat: 1.15 },
  // panel: sheets, menus and sidebars. Heavy frost that keeps colour rich, lensing at the rim.
  panel: { thickness: 28, ior: 1.6, bezel: 24, reach: 0.6, shape: 0, frost: 9, dispersion: 0.04, specular: 0.8, sat: 2 },
  // native / native-clear: measured from Apple's own glass (macOS 27.2) by rendering it over
  // position-coded backdrops and decoding where every pixel sampled from. Warp comes from the
  // measured lookup tables below; blur and veil come from the same measurement.
  native: { native: 1, frost: 6, dispersion: 0, specular: 0, sat: 1, thickness: 0, ior: 1, bezel: 999, reach: 1, shape: 0 },
  // thick: Control Center tiles (macOS 27.2), measured with phase-shifted sine backdrops under the
  // real panel. A fixed 14px bezel that bends light hard (63px inward at the rim), 3px blur, a flat
  // linear tone with 1.08x colour, a bright top/bottom rim and a dark hairline outside the sides.
  // pressed switch / slider knob: clear lens that shrinks what is under it (measured, see KNOB_LENS)
  knob: { native: 4, inset: 0, strength: 1, frost: 0, dispersion: 0.05, specular: 0, sat: 1, thickness: 0, ior: 1, bezel: 999, reach: 1, shape: 0 },
  thick: { native: 3, frost: 3, dispersion: 0, specular: 0, sat: 1, thickness: 0, ior: 1, bezel: 999, reach: 1, shape: 0 },
  'native-clear': { native: 2, frost: 13, dispersion: 0, specular: 0, sat: 1.32, thickness: 0, ior: 1, bezel: 999, reach: 1, shape: 0 }
};

// SVG filters as backdrop-filter only render in Chromium today.
var refractSupported = (function () {
  var b = navigator.userAgentData && navigator.userAgentData.brands;
  if (b && b.length) return b.some(function (x) { return /Chromium/i.test(x.brand); });
  return /Chrome\/\d+/.test(navigator.userAgent) && !/Firefox|FxiOS|CriOS|EdgiOS/.test(navigator.userAgent);
})();

export { LEVELS, NS, PROFILES, refractSupported };
