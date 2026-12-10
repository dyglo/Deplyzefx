/**
 * Original Deplyze Drawing Tool Icon System
 *
 * Unified geometry grammar:
 * - Strict 24x24 viewBox (rendered at 19px on the rail, 18px in flyouts/favorites)
 * - Bold 2.1px–2.2px rounded strokes paired with solid geometric fills & evenodd cutouts
 * - Generous squircle radii and solid circular anchor dots (zero hollow rings)
 * - Strictly monochrome `currentColor`, zero gradients, zero glows, zero emoji
 */

export type RailIconKey =
  | 'cursor'
  | 'trend'
  | 'fib'
  | 'pattern'
  | 'proj'
  | 'brush'
  | 'text'
  | 'marker'
  | 'measure'
  | 'magnifier'
  | 'stay'
  | 'lock'
  | 'lock-closed'
  | 'eye'
  | 'eye-off'
  | 'trash';

const STROKE = 'stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" fill="none"';
const STROKE_BOLD = 'stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"';

function wrapSvg(body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

/** Primary left-rail icon set (inner SVG markup for 24x24 viewBox). */
export const RAIL_ICON_BODY: Record<RailIconKey, string> = {
  // Four thick rounded capsule ticks around a solid center anchor dot
  cursor: `
    <path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4" ${STROKE_BOLD}/>
    <circle cx="12" cy="12" r="2.2" fill="currentColor"/>
  `,

  // Diagonal trend stroke anchored by solid filled endpoint dots
  trend: `
    <path d="M6.4 17.6 17.6 6.4" ${STROKE_BOLD}/>
    <circle cx="5.8" cy="18.2" r="2.5" fill="currentColor"/>
    <circle cx="18.2" cy="5.8" r="2.5" fill="currentColor"/>
  `,

  // Three stacked bold horizontal capsule bars with offset solid anchor dots
  fib: `
    <path d="M4.5 6.5h9.5M4.5 12h15M10 17.5h9.5" ${STROKE_BOLD}/>
    <circle cx="18.2" cy="6.5" r="2.2" fill="currentColor"/>
    <circle cx="5.8" cy="17.5" r="2.2" fill="currentColor"/>
  `,

  // Bold harmonic/pattern geometry with solid vertex anchor dots
  pattern: `
    <path d="M4.5 16.8 9.2 8.2 14.6 14.8 19.5 6.5" ${STROKE}/>
    <circle cx="4.5" cy="16.8" r="2.1" fill="currentColor"/>
    <circle cx="9.2" cy="8.2" r="2.2" fill="currentColor"/>
    <circle cx="14.6" cy="14.8" r="2.2" fill="currentColor"/>
    <circle cx="19.5" cy="6.5" r="2.1" fill="currentColor"/>
  `,

  // Soft-cornered split risk/reward block: solid top target zone + outlined stop zone
  proj: `
    <rect x="4" y="4" width="16" height="7" rx="3" fill="currentColor"/>
    <rect x="4.9" y="13.2" width="14.2" height="6" rx="2.6" ${STROKE}/>
  `,

  // Chunky tilted solid stylus/marker nib with two short motion dashes
  brush: `
    <path d="M16.5 4.4a2.35 2.35 0 0 1 3.32 3.32l-8.4 8.4a1.6 1.6 0 0 1-.86.44l-3.15.52a.72.72 0 0 1-.83-.83l.52-3.15a1.6 1.6 0 0 1 .44-.86Z" fill="currentColor"/>
    <path d="M4.2 7.5h4.3M4.2 11.2h2.6" ${STROKE}/>
  `,

  // Bold geometric T with clean rounded terminals
  text: `
    <path d="M5.5 6.2h13M12 6.2v11.6M9 17.8h6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  `,

  // Geometric chart pin / marker with negative-space center cutout (replaces emoji)
  marker: `
    <path fill-rule="evenodd" clip-rule="evenodd" d="M12 3.5c-4.14 0-7.5 3.3-7.5 7.36 0 4.78 5.23 8.58 6.84 9.64a1.2 1.2 0 0 0 1.32 0c1.61-1.06 6.84-4.86 6.84-9.64C19.5 6.8 16.14 3.5 12 3.5Zm0 9.6a2.35 2.35 0 1 1 0-4.7 2.35 2.35 0 0 1 0 4.7Z" fill="currentColor"/>
  `,

  // Tilted solid rounded ruler pill with negative-space notch ticks cut out
  measure: `
    <path fill-rule="evenodd" clip-rule="evenodd" d="M14.8 3.9a2.4 2.4 0 0 1 3.4 0l1.9 1.9a2.4 2.4 0 0 1 0 3.4L9.2 20.1a2.4 2.4 0 0 1-3.4 0l-1.9-1.9a2.4 2.4 0 0 1 0-3.4L14.8 3.9Zm-1.1 3.9a.9.9 0 0 0-1.27 1.27l1.3 1.3a.9.9 0 0 0 1.27-1.27l-1.3-1.3Zm-2.8 2.8a.9.9 0 0 0-1.27 1.27l1.05 1.05a.9.9 0 0 0 1.27-1.27l-1.05-1.05Zm-2.8 2.8a.9.9 0 0 0-1.27 1.27l1.3 1.3a.9.9 0 0 0 1.27-1.27l-1.3-1.3Z" fill="currentColor"/>
  `,

  // Thick rounded lens with solid stubby handle and crisp + inside
  magnifier: `
    <circle cx="10.8" cy="10.8" r="6.3" ${STROKE_BOLD}/>
    <path d="M15.8 15.8 19.8 19.8" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" fill="none"/>
    <path d="M10.8 8.2v5.2M8.2 10.8h5.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>
  `,

  // Continuous drawing loop capsule with solid anchor dot (inspired by reference sheet loop)
  stay: `
    <path d="M9.5 7.5H8a4.5 4.5 0 0 0 0 9h8a4.5 4.5 0 0 0 0-9h-2.4" ${STROKE_BOLD}/>
    <circle cx="12.2" cy="7.5" r="2.4" fill="currentColor"/>
  `,

  // Solid rounded padlock body with keyhole cutout + open thick arched shackle
  lock: `
    <path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 6.75-1.3" ${STROKE_BOLD}/>
    <path fill-rule="evenodd" clip-rule="evenodd" d="M6.8 10.2h10.4a2.8 2.8 0 0 1 2.8 2.8v4.7a2.8 2.8 0 0 1-2.8 2.8H6.8A2.8 2.8 0 0 1 4 17.7V13a2.8 2.8 0 0 1 2.8-2.8Zm5.2 3.3a1.65 1.65 0 1 0 0 3.3 1.65 1.65 0 0 0 0-3.3Z" fill="currentColor"/>
  `,

  // Solid rounded padlock body with keyhole cutout + closed thick arched shackle
  'lock-closed': `
    <path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7" ${STROKE_BOLD}/>
    <path fill-rule="evenodd" clip-rule="evenodd" d="M6.8 10.2h10.4a2.8 2.8 0 0 1 2.8 2.8v4.7a2.8 2.8 0 0 1-2.8 2.8H6.8A2.8 2.8 0 0 1 4 17.7V13a2.8 2.8 0 0 1 2.8-2.8Zm5.2 3.3a1.65 1.65 0 1 0 0 3.3 1.65 1.65 0 0 0 0-3.3Z" fill="currentColor"/>
  `,

  // Bold geometric eye contour with solid center pupil
  eye: `
    <path d="M3.5 12c2.1-3.8 5.1-5.8 8.5-5.8s6.4 2 8.5 5.8c-2.1 3.8-5.1 5.8-8.5 5.8s-6.4-2-8.5-5.8Z" ${STROKE_BOLD}/>
    <circle cx="12" cy="12" r="2.8" fill="currentColor"/>
  `,

  // Hidden eye with bold slash
  'eye-off': `
    <path d="M5.2 8.4C4.5 9.4 3.9 10.6 3.5 12c2.1 3.8 5.1 5.8 8.5 5.8 1.5 0 2.9-.4 4.2-1.1M9.2 6.5c.9-.2 1.8-.3 2.8-.3 3.4 0 6.4 2 8.5 5.8-.5 1-1.2 1.9-1.9 2.7" ${STROKE_BOLD}/>
    <path d="M4.5 4.5 19.5 19.5" ${STROKE_BOLD}/>
  `,

  // Compact solid rounded bin with bold top rim and crisp negative-space X cutout
  trash: `
    <path d="M5.5 7h13M9.5 4.5h5" ${STROKE_BOLD}/>
    <path fill-rule="evenodd" clip-rule="evenodd" d="M6.8 9.2h10.4l-.85 8.5a2.8 2.8 0 0 1-2.78 2.5h-3.14a2.8 2.8 0 0 1-2.78-2.5L6.8 9.2Zm3.1 2.9a.9.9 0 0 0 0 1.28l.82.82-.82.82a.9.9 0 0 0 1.28 1.28l.82-.82.82.82a.9.9 0 0 0 1.28-1.28l-.82-.82.82-.82a.9.9 0 0 0-1.28-1.28l-.82.82-.82-.82a.9.9 0 0 0-1.28 0Z" fill="currentColor"/>
  `,
};

export function railIconSvg(key: RailIconKey): string {
  return wrapSvg(RAIL_ICON_BODY[key]);
}

/**
 * Cohesive Deplyze-style flyout & favorites sub-tool SVGs keyed by normalized label.
 * Every sub-tool shares the exact same 24x24 solid+stroke hybrid visual grammar.
 */
const SUBTOOL_BODY: Record<string, string> = {
  // --- Lines ---
  trendline: RAIL_ICON_BODY.trend,
  ray: `
    <path d="M5.8 18.2 19 5" ${STROKE_BOLD}/>
    <path d="M13.5 5H19v5.5" ${STROKE_BOLD}/>
    <circle cx="5.8" cy="18.2" r="2.4" fill="currentColor"/>
  `,
  infoline: `
    <path d="M5.8 17.8 18.2 7.8" ${STROKE_BOLD}/>
    <circle cx="5.8" cy="17.8" r="2.3" fill="currentColor"/>
    <circle cx="18.2" cy="7.8" r="2.3" fill="currentColor"/>
    <rect x="9.5" y="14.5" width="9" height="4.5" rx="2" fill="currentColor"/>
  `,
  extendedline: `
    <path d="M4 20 20 4" ${STROKE_BOLD}/>
    <circle cx="9.2" cy="14.8" r="2.2" fill="currentColor"/>
    <circle cx="14.8" cy="9.2" r="2.2" fill="currentColor"/>
  `,
  trendangle: `
    <path d="M5.5 18H19.5M5.5 18 17.5 6.5" ${STROKE_BOLD}/>
    <path d="M11.8 18a6.3 6.3 0 0 0-1.8-4.4" ${STROKE}/>
    <circle cx="5.5" cy="18" r="2.2" fill="currentColor"/>
  `,
  horizontalline: `
    <path d="M4 12h16" ${STROKE_BOLD}/>
    <circle cx="12" cy="12" r="2.6" fill="currentColor"/>
  `,
  horizontalray: `
    <path d="M6.5 12H20" ${STROKE_BOLD}/>
    <circle cx="6.2" cy="12" r="2.6" fill="currentColor"/>
  `,
  verticalline: `
    <path d="M12 4v16" ${STROKE_BOLD}/>
    <circle cx="12" cy="12" r="2.6" fill="currentColor"/>
  `,
  crossline: `
    <path d="M4 12h16M12 4v16" ${STROKE_BOLD}/>
    <circle cx="12" cy="12" r="2.5" fill="currentColor"/>
  `,

  // --- Channels ---
  parallelchannel: `
    <path d="M4.5 14.5 16.5 5.5M7.5 18.5 19.5 9.5" ${STROKE_BOLD}/>
    <circle cx="4.5" cy="14.5" r="2" fill="currentColor"/>
    <circle cx="16.5" cy="5.5" r="2" fill="currentColor"/>
    <circle cx="13.5" cy="14" r="2" fill="currentColor"/>
  `,
  regressiontrend: `
    <path d="M5 16.5 19 7.5" ${STROKE_BOLD}/>
    <path d="M5 12.2 19 4.5M5 19.8 19 11.8" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.5 2.5" stroke-linecap="round" fill="none"/>
    <circle cx="5" cy="16.5" r="2.1" fill="currentColor"/>
    <circle cx="19" cy="7.5" r="2.1" fill="currentColor"/>
  `,
  flattopbottom: `
    <path d="M4.5 7h15M4.5 17.5 19.5 12.5" ${STROKE_BOLD}/>
    <circle cx="4.5" cy="7" r="2" fill="currentColor"/>
    <circle cx="19.5" cy="12.5" r="2" fill="currentColor"/>
  `,
  disjointchannel: `
    <path d="M4.5 9 19.5 6M4.5 15 19.5 18" ${STROKE_BOLD}/>
    <circle cx="4.5" cy="9" r="2" fill="currentColor"/>
    <circle cx="19.5" cy="18" r="2" fill="currentColor"/>
  `,

  // --- Pitchforks ---
  pitchfork: `
    <path d="M5 19 19 5M6.5 10.5 14.5 4.5M13.5 17.5 19.5 9.5" ${STROKE}/>
    <circle cx="5" cy="19" r="2.2" fill="currentColor"/>
    <circle cx="10.5" cy="7.5" r="1.9" fill="currentColor"/>
    <circle cx="16.5" cy="13.5" r="1.9" fill="currentColor"/>
  `,
  schiffpitchfork: `
    <path d="M5 14 19 5M7 9.5 15 4.5M12.5 18 19.5 11" ${STROKE}/>
    <circle cx="5" cy="14" r="2.2" fill="currentColor"/>
    <circle cx="12.5" cy="18" r="2" fill="currentColor"/>
  `,
  modifiedschiffpitchfork: `
    <path d="M5.5 17 19 6M8 10 16 4.5M11.5 18.5 19.5 11.5" ${STROKE}/>
    <circle cx="5.5" cy="17" r="2.2" fill="currentColor"/>
    <circle cx="12" cy="12" r="2" fill="currentColor"/>
  `,
  insidepitchfork: `
    <path d="M5 18.5 19 5.5M9 18 19 11M6 12.5 14 5" ${STROKE}/>
    <circle cx="5" cy="18.5" r="2.1" fill="currentColor"/>
    <circle cx="12" cy="12" r="2.1" fill="currentColor"/>
  `,

  // --- Fibonacci & Gann ---
  fibretracement: RAIL_ICON_BODY.fib,
  trendbasedfibextension: `
    <path d="M4.5 16 9.5 9 13.5 13.5" ${STROKE}/>
    <path d="M12.5 6.5h7M14.5 11h5M13.5 16.5h6" ${STROKE}/>
    <circle cx="9.5" cy="9" r="2.1" fill="currentColor"/>
  `,
  fibchannel: `
    <path d="M4.5 15.5 15.5 4.5M7 18.5 18.5 7M11.5 19.5 19.5 11.5" ${STROKE}/>
    <circle cx="4.5" cy="15.5" r="2" fill="currentColor"/>
  `,
  fibtimezone: `
    <path d="M5.5 5v14M9.5 5v14M14 5v14M19.5 5v14" ${STROKE}/>
    <circle cx="5.5" cy="17.5" r="2" fill="currentColor"/>
    <circle cx="14" cy="7.5" r="2" fill="currentColor"/>
  `,
  fibspeedresistancefan: `
    <path d="M5 19 19 5M5 19 19 11M5 19 13 5" ${STROKE}/>
    <circle cx="5" cy="19" r="2.3" fill="currentColor"/>
  `,
  trendbasedfibtime: `
    <path d="M5 18V6M11 18V6M18.5 18V6" ${STROKE}/>
    <circle cx="5" cy="15" r="2" fill="currentColor"/>
    <circle cx="11" cy="9" r="2" fill="currentColor"/>
    <circle cx="18.5" cy="13" r="2" fill="currentColor"/>
  `,
  fibcircles: `
    <circle cx="12" cy="12" r="7.5" ${STROKE}/>
    <circle cx="12" cy="12" r="3.6" ${STROKE}/>
    <circle cx="12" cy="12" r="1.5" fill="currentColor"/>
  `,
  fibspiral: `
    <path d="M12 12a2 2 0 1 1 2 2 4.2 4.2 0 0 1-4.2-4.2A6.5 6.5 0 0 1 16.3 4.5 8 8 0 0 1 19 16" ${STROKE}/>
    <circle cx="12" cy="12" r="2" fill="currentColor"/>
  `,
  fibspeedresistancearcs: `
    <path d="M5 18a14 14 0 0 1 14-14M5 18a9 9 0 0 1 9-9" ${STROKE}/>
    <circle cx="5" cy="18" r="2.3" fill="currentColor"/>
  `,
  fibwedge: `
    <path d="M5 19 19 11M5 19 13 5M11.5 15.3a7.5 7.5 0 0 0-3-5.2" ${STROKE}/>
    <circle cx="5" cy="19" r="2.2" fill="currentColor"/>
  `,
  pitchfan: `
    <path d="M5 19 19 5M5 19 19 12.5M5 19 11.5 5M5 19h14" ${STROKE}/>
    <circle cx="5" cy="19" r="2.2" fill="currentColor"/>
  `,
  gannbox: `
    <rect x="4.5" y="4.5" width="15" height="15" rx="3.5" ${STROKE}/>
    <path d="M5.5 18.5 18.5 5.5M5.5 12h13M12 5.5v13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/>
  `,
  gannsquarefixed: `
    <rect x="4.5" y="4.5" width="15" height="15" rx="3.5" ${STROKE}/>
    <path d="M5.5 18.5 18.5 5.5M5.5 5.5 18.5 18.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/>
    <circle cx="12" cy="12" r="2.2" fill="currentColor"/>
  `,
  gannsquare: `
    <rect x="4.5" y="4.5" width="15" height="15" rx="3.5" ${STROKE}/>
    <path d="M5.5 18.5 18.5 5.5M5.5 18.5 13 5.5M5.5 18.5 18.5 11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/>
  `,
  gannfan: `
    <path d="M5 19 19 5M5 19 19 10.5M5 19 19 16M5 19 10.5 5" ${STROKE}/>
    <circle cx="5" cy="19" r="2.4" fill="currentColor"/>
  `,

  // --- Patterns, Elliott Waves & Cycles ---
  xabcdpattern: RAIL_ICON_BODY.pattern,
  cypherpattern: `
    <path d="M4.5 16.5 8.5 7 13 13 17 5.5 19.5 17.5" ${STROKE}/>
    <circle cx="8.5" cy="7" r="2" fill="currentColor"/>
    <circle cx="17" cy="5.5" r="2.2" fill="currentColor"/>
  `,
  headandshoulders: `
    <path d="M3.5 16.5 7 11.5 9.5 15 12 6.5 14.5 15 17 11.5 20.5 16.5" ${STROKE}/>
    <circle cx="12" cy="6.5" r="2.2" fill="currentColor"/>
  `,
  abcdpattern: `
    <path d="M4.5 16 9.5 8.5 14 14.5 19.5 7" ${STROKE_BOLD}/>
    <circle cx="4.5" cy="16" r="2.1" fill="currentColor"/>
    <circle cx="19.5" cy="7" r="2.1" fill="currentColor"/>
  `,
  trianglepattern: `
    <path d="M5 17.5 12 6 19 17.5Z" ${STROKE_BOLD}/>
    <circle cx="12" cy="6" r="2.2" fill="currentColor"/>
  `,
  threedrivespattern: `
    <path d="M3.5 17 7.2 12 9.5 15 13 9 15.5 12.5 19.5 6.5" ${STROKE}/>
    <circle cx="7.2" cy="12" r="1.9" fill="currentColor"/>
    <circle cx="13" cy="9" r="1.9" fill="currentColor"/>
    <circle cx="19.5" cy="6.5" r="2" fill="currentColor"/>
  `,
  elliottimpulsewave12345: `
    <path d="M4 17 7.5 11 10 14 14 7 16.5 11.5 20 5.5" ${STROKE}/>
    <circle cx="14" cy="7" r="2.1" fill="currentColor"/>
    <circle cx="20" cy="5.5" r="2" fill="currentColor"/>
  `,
  elliottcorrectionwaveabc: `
    <path d="M5 7.5 10.5 15.5 14.5 10.5 19.5 17.5" ${STROKE_BOLD}/>
    <circle cx="10.5" cy="15.5" r="2.1" fill="currentColor"/>
    <circle cx="19.5" cy="17.5" r="2.1" fill="currentColor"/>
  `,
  elliotttrianglewaveabcde: `
    <path d="M4.5 8 19.5 12 4.5 16M7 9.5 10 14.5 13.5 10.5 16.5 13" ${STROKE}/>
    <circle cx="19.5" cy="12" r="2" fill="currentColor"/>
  `,
  elliottdoublecombowavewxy: `
    <path d="M4 9 8.5 16 12.5 10.5 16.5 16 20 8.5" ${STROKE}/>
    <circle cx="12.5" cy="10.5" r="2.1" fill="currentColor"/>
  `,
  elliotttriplecombowavewxyxz: `
    <path d="M3.5 10 7 15.5 10.5 9.5 13.5 15.5 17 9.5 20.5 15.5" ${STROKE}/>
    <circle cx="10.5" cy="9.5" r="1.9" fill="currentColor"/>
    <circle cx="17" cy="9.5" r="1.9" fill="currentColor"/>
  `,
  cycliclines: `
    <path d="M6 5v14M12 5v14M18 5v14" ${STROKE_BOLD}/>
    <circle cx="6" cy="12" r="2" fill="currentColor"/>
    <circle cx="18" cy="12" r="2" fill="currentColor"/>
  `,
  timecycles: `
    <path d="M4 17a4 4 0 0 1 8 0M12 17a4 4 0 0 1 8 0" ${STROKE_BOLD}/>
    <circle cx="12" cy="17" r="2.2" fill="currentColor"/>
  `,
  sineline: `
    <path d="M3.5 12c2.2-6 5.8-6 8.5 0s6.3 6 8.5 0" ${STROKE_BOLD}/>
    <circle cx="12" cy="12" r="2.1" fill="currentColor"/>
  `,

  // --- Forecasting, Volume & Measurers ---
  longposition: RAIL_ICON_BODY.proj,
  shortposition: `
    <rect x="4.9" y="4.8" width="14.2" height="6" rx="2.6" ${STROKE}/>
    <rect x="4" y="13" width="16" height="7" rx="3" fill="currentColor"/>
  `,
  positionforecast: `
    <path d="M5 16 11 10l3.5 3.5L19 7" ${STROKE_BOLD}/>
    <circle cx="19" cy="7" r="2.5" fill="currentColor"/>
  `,
  barspattern: `
    <rect x="5" y="10" width="3.2" height="8" rx="1.4" fill="currentColor"/>
    <rect x="10.4" y="6" width="3.2" height="12" rx="1.4" fill="currentColor"/>
    <rect x="15.8" y="8.5" width="3.2" height="9.5" rx="1.4" stroke="currentColor" stroke-width="1.9" fill="none"/>
  `,
  ghostfeed: `
    <path d="M6 16v-5M10 14V8M14 15V9M18 13V7" ${STROKE_BOLD}/>
    <circle cx="18" cy="7" r="2.1" fill="currentColor"/>
  `,
  sector: `
    <path d="M12 12V4.5a7.5 7.5 0 0 1 7.5 7.5H12Z" fill="currentColor"/>
    <circle cx="12" cy="12" r="7.5" ${STROKE}/>
  `,
  anchoredvwap: `
    <path d="M5 16.5c3.5-1 6-6.5 14.5-8.5" ${STROKE_BOLD}/>
    <circle cx="5" cy="16.5" r="2.5" fill="currentColor"/>
  `,
  fixedrangevolumeprofile: `
    <path d="M5 5v14" ${STROKE_BOLD}/>
    <rect x="8" y="6" width="8.5" height="2.8" rx="1.4" fill="currentColor"/>
    <rect x="8" y="10.6" width="11.5" height="2.8" rx="1.4" fill="currentColor"/>
    <rect x="8" y="15.2" width="6.5" height="2.8" rx="1.4" fill="currentColor"/>
  `,
  anchoredvolumeprofile: `
    <path d="M5.5 5v14" ${STROKE_BOLD}/>
    <rect x="8.5" y="7" width="10" height="2.8" rx="1.4" fill="currentColor"/>
    <rect x="8.5" y="11.5" width="7" height="2.8" rx="1.4" fill="currentColor"/>
    <circle cx="5.5" cy="17.5" r="2.2" fill="currentColor"/>
  `,
  pricerange: `
    <path d="M6 5h12M6 19h12M12 7.5v9M9.2 10.2 12 7.5l2.8 2.7" ${STROKE}/>
  `,
  daterange: `
    <path d="M5 6v12M19 6v12M7.5 12h9M13.8 9.2 16.5 12l-2.7 2.8" ${STROKE}/>
  `,
  dateandpricerange: `
    <rect x="4.8" y="4.8" width="14.4" height="14.4" rx="3.5" ${STROKE}/>
    <path d="M9 15 15 9M11 9h4v4" ${STROKE}/>
  `,

  // --- Brushes, Arrows & Shapes ---
  brush: RAIL_ICON_BODY.brush,
  highlighter: `
    <path d="M14.5 4.8a2.3 2.3 0 0 1 3.25 0l1.45 1.45a2.3 2.3 0 0 1 0 3.25l-6.8 6.8a1.5 1.5 0 0 1-.8.42l-4.2.7a.7.7 0 0 1-.8-.8l.7-4.2a1.5 1.5 0 0 1 .42-.8Z" fill="currentColor"/>
    <path d="M4.5 19.5h15" ${STROKE_BOLD}/>
  `,
  arrowmarker: `
    <path d="M5 17 17.5 6.5M12 6.5h5.5V12" ${STROKE_BOLD}/>
    <circle cx="5" cy="17" r="2.2" fill="currentColor"/>
  `,
  arrow: `
    <path d="M5.5 18.5 18.5 5.5M11.5 5.5h7v7" ${STROKE_BOLD}/>
  `,
  arrowmarkup: `
    <path d="M12 5.2 18.5 12.2h-4V19a1.2 1.2 0 0 1-1.2 1.2h-2.6A1.2 1.2 0 0 1 9.5 19v-6.8h-4Z" fill="currentColor"/>
  `,
  arrowmarkdown: `
    <path d="M12 18.8 5.5 11.8h4V5a1.2 1.2 0 0 1 1.2-1.2h2.6A1.2 1.2 0 0 1 14.5 5v6.8h4Z" fill="currentColor"/>
  `,
  rectangle: `
    <rect x="4.5" y="5.5" width="15" height="13" rx="3.8" ${STROKE_BOLD}/>
    <circle cx="19" cy="6" r="2.2" fill="currentColor"/>
  `,
  rotatedrectangle: `
    <path d="M12 4.5 19.5 12 12 19.5 4.5 12Z" ${STROKE_BOLD}/>
    <circle cx="12" cy="4.5" r="2.1" fill="currentColor"/>
  `,
  path: `
    <path d="M4.5 16.5 9.5 9 14.5 14 19.5 6.5" ${STROKE_BOLD}/>
    <path d="M15.8 6.5h3.7v3.7" ${STROKE_BOLD}/>
    <circle cx="4.5" cy="16.5" r="2.1" fill="currentColor"/>
  `,
  circle: `
    <circle cx="12" cy="12" r="7.2" ${STROKE_BOLD}/>
    <circle cx="12" cy="12" r="2.2" fill="currentColor"/>
  `,
  ellipse: `
    <ellipse cx="12" cy="12" rx="8" ry="5.2" ${STROKE_BOLD}/>
    <circle cx="12" cy="12" r="2" fill="currentColor"/>
  `,
  polyline: `
    <path d="M5.5 16.5 8 7.5 16.5 6.5 18.5 16.5 11 18.5Z" ${STROKE}/>
    <circle cx="8" cy="7.5" r="2" fill="currentColor"/>
  `,
  triangle: `
    <path d="M12 5.2 19.2 18H4.8Z" ${STROKE_BOLD}/>
    <circle cx="12" cy="5.2" r="2.1" fill="currentColor"/>
  `,
  arc: `
    <path d="M4.8 16.5a8.5 8.5 0 0 1 14.4 0" ${STROKE_BOLD}/>
    <circle cx="4.8" cy="16.5" r="2.1" fill="currentColor"/>
    <circle cx="19.2" cy="16.5" r="2.1" fill="currentColor"/>
  `,
  curve: `
    <path d="M5 17C7 7 17 7 19 17" ${STROKE_BOLD}/>
    <circle cx="12" cy="9.5" r="2.2" fill="currentColor"/>
  `,
  doublecurve: `
    <path d="M4.5 16c2.5-8 5.5-8 7.5 0s5 8 7.5 0" ${STROKE_BOLD}/>
    <circle cx="12" cy="16" r="2.1" fill="currentColor"/>
  `,

  // --- Text & Annotations ---
  text: RAIL_ICON_BODY.text,
  anchoredtext: `
    <path d="M6.5 6.5h11M12 6.5v10" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" fill="none"/>
    <circle cx="12" cy="18.2" r="2.2" fill="currentColor"/>
  `,
  note: `
    <rect x="4.8" y="4.8" width="14.4" height="14.4" rx="4" ${STROKE}/>
    <path d="M8.5 9.8h7M8.5 13.8h4.8" ${STROKE}/>
  `,
  pricenote: `
    <rect x="4.5" y="5" width="15" height="9.5" rx="3.2" fill="currentColor"/>
    <path d="M9 18.5 12 14.5l3 4" ${STROKE}/>
  `,
  pin: RAIL_ICON_BODY.marker,
  table: `
    <rect x="4.5" y="5" width="15" height="14" rx="3.5" ${STROKE}/>
    <path d="M5.5 10h13M10 10v8" ${STROKE}/>
  `,
  callout: `
    <path d="M7.5 5h9A3.5 3.5 0 0 1 20 8.5v5a3.5 3.5 0 0 1-3.5 3.5h-5.2L7 19.5V17h-.5A3.5 3.5 0 0 1 3 13.5v-5A3.5 3.5 0 0 1 6.5 5Z" ${STROKE}/>
    <circle cx="9.2" cy="11" r="1.4" fill="currentColor"/>
    <circle cx="14.8" cy="11" r="1.4" fill="currentColor"/>
  `,
  comment: `
    <path fill-rule="evenodd" clip-rule="evenodd" d="M7.5 4.8h9A3.7 3.7 0 0 1 20.2 8.5v5a3.7 3.7 0 0 1-3.7 3.7h-5.1L7 19.8a.8.8 0 0 1-1.2-.68V17a3.7 3.7 0 0 1-2-3.3V8.5a3.7 3.7 0 0 1 3.7-3.7Zm1.2 4.9a1 1 0 1 0 0 2h6.6a1 1 0 1 0 0-2H8.7Zm0 3.4a1 1 0 1 0 0 2h4.2a1 1 0 1 0 0-2H8.7Z" fill="currentColor"/>
  `,
  pricelabel: `
    <path fill-rule="evenodd" clip-rule="evenodd" d="M8.8 6.5h8.7A2.5 2.5 0 0 1 20 9v6a2.5 2.5 0 0 1-2.5 2.5H8.8a2 2 0 0 1-1.5-.68L4.2 13.2a1.8 1.8 0 0 1 0-2.4l3.1-3.62A2 2 0 0 1 8.8 6.5Zm1.7 4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z" fill="currentColor"/>
  `,
  signpost: `
    <path d="M12 4.5v15" ${STROKE_BOLD}/>
    <rect x="5" y="6.5" width="14" height="5.5" rx="2.5" fill="currentColor"/>
  `,
  flagmark: `
    <path d="M6.5 4.5v15" ${STROKE_BOLD}/>
    <path d="M7.5 5.5h10.2a1 1 0 0 1 .8 1.6l-1.9 2.4 1.9 2.4a1 1 0 0 1-.8 1.6H7.5Z" fill="currentColor"/>
  `,
  image: `
    <rect x="4.5" y="5" width="15" height="14" rx="3.8" ${STROKE}/>
    <circle cx="9.2" cy="9.5" r="1.6" fill="currentColor"/>
    <path d="M6.5 16.5 10.5 12.5 13.5 15 16 12.5 18 15" ${STROKE}/>
  `,
  post: `
    <rect x="4.8" y="4.8" width="14.4" height="14.4" rx="4" ${STROKE}/>
    <path d="M8.5 9.5h7M8.5 13h7M8.5 16.2h4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/>
  `,
  idea: `
    <path d="M12 4.5a5.5 5.5 0 0 0-3.2 10c.5.4.8 1 .8 1.6v.4h4.8v-.4c0-.6.3-1.2.8-1.6a5.5 5.5 0 0 0-3.2-10Z" ${STROKE}/>
    <path d="M9.5 19.5h5" ${STROKE_BOLD}/>
  `,
};

export function getDrawingToolIcon(normalizedLabelKey: string, fallbackRailKey: RailIconKey = 'trend'): string {
  const body = SUBTOOL_BODY[normalizedLabelKey] ?? RAIL_ICON_BODY[fallbackRailKey];
  return wrapSvg(body);
}
