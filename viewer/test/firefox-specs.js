'use strict';

// Whole spec files that run in Firefox in addition to Chromium.
// Keep this list strictly to specs whose core purpose is cross-engine rendering, drawing,
// pixels, touch/pinch gestures, zoom geometry, or scroll anchoring. For functional specs that
// have 1-2 scroll/layout/geometry tests, tag those individual tests with { tag: '@firefox' }
// instead of adding the entire file here.
module.exports = [
  'browser.spec.js', // Graph rendering and geometry.
  'touch.spec.js', // Touch gestures.
  'background-rendering.spec.js', // Pixel sampling.
  'background-editor.spec.js', // Background drawing and images.
  'background-settings-surfaces.spec.js', // Surface rendering and scroll containment.
  'theme-rendering.spec.js', // Theme contrast, pixel rendering and PNG export.
  'app-mockup-png.spec.js', // Mockup image drawing.
  'app-screenshot-view.spec.js', // Screenshot images and zoom.
  'app-spot-comment.spec.js', // Drawing and positioning comments.
  'app-picture-download.spec.js', // PNG pixels.
  'app-voice.spec.js', // Phone mic geometry.
  'app-picture-zoom.spec.js', // Zoom, pan and touch gestures on the picture page.
  'app-pictures.spec.js', // Artifact graph drawing.
  'app-settings-hold.spec.js', // Settings scroll anchoring.
];
