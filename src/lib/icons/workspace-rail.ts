/**
 * Original Deplyze Right-Rail Workspace Icon System
 *
 * Matches the left-rail drawing tool grammar:
 * - Strict 24x24 viewBox (rendered at 19px inside squircle rail tiles)
 * - 2.1px–2.2px rounded strokes paired with solid geometric fills & evenodd cutouts
 * - Generous squircle radii and solid circular anchor dots
 * - Strictly monochrome `currentColor`, zero gradients, zero glows
 */

export type WorkspaceRailIconKey =
  | 'watchlist'
  | 'alerts'
  | 'objectTree'
  | 'hotlists'
  | 'screeners'
  | 'pineEditor'
  | 'calendar'
  | 'streams'
  | 'notifications'
  | 'chats'
  | 'apps'
  | 'help';

const STROKE = 'stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" fill="none"';
const STROKE_BOLD = 'stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"';

export const WORKSPACE_RAIL_ICON_BODY: Record<WorkspaceRailIconKey, string> = {
  // Three solid leading dots + three bold rounded capsule bars (watchlist rows)
  watchlist: `
    <circle cx="5.6" cy="6.8" r="1.9" fill="currentColor"/>
    <circle cx="5.6" cy="12" r="1.9" fill="currentColor"/>
    <circle cx="5.6" cy="17.2" r="1.9" fill="currentColor"/>
    <path d="M10.2 6.8h8.8M10.2 12h8.8M10.2 17.2h6.2" ${STROKE_BOLD}/>
  `,

  // Bold rounded clock dial with solid accent trigger dot at top-right
  alerts: `
    <path d="M18.8 11.2A7 7 0 1 1 12.8 5.1" ${STROKE_BOLD}/>
    <path d="M12 8.4V12l2.6 1.6" ${STROKE_BOLD}/>
    <circle cx="17.8" cy="6.2" r="2.6" fill="currentColor"/>
  `,

  // Solid rounded top layer plate above bold outlined lower layer chevron
  objectTree: `
    <path d="M11.15 4.45a1.8 1.8 0 0 1 1.7 0l6.4 3.5a1.1 1.1 0 0 1 0 1.94l-6.4 3.5a1.8 1.8 0 0 1-1.7 0l-6.4-3.5a1.1 1.1 0 0 1 0-1.94Z" fill="currentColor"/>
    <path d="m4.8 15.2 6.4 3.5a1.7 1.7 0 0 0 1.6 0l6.4-3.5" ${STROKE_BOLD}/>
  `,

  // Crisp solid 4-point geometric star with solid secondary accent dot
  hotlists: `
    <path d="M11 4.2c.35 3.6 2.2 5.45 5.8 5.8-3.6.35-5.45 2.2-5.8 5.8-.35-3.6-2.2-5.45-5.8-5.8 3.6-.35 5.45-2.2 5.8-5.8Z" fill="currentColor"/>
    <circle cx="17.6" cy="16.8" r="2.3" fill="currentColor"/>
  `,

  // Rounded squircle radar/screener frame with solid center dot and cardinal ticks
  screeners: `
    <rect x="4.5" y="4.5" width="15" height="15" rx="4.6" ${STROKE}/>
    <circle cx="12" cy="12" r="2.4" fill="currentColor"/>
    <path d="M12 4.5v2.2M12 17.3v2.2M4.5 12h2.2M17.3 12h2.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>
  `,

  // Soft squircle code terminal: bold > chevron + solid pill cursor bar
  pineEditor: `
    <rect x="4" y="4.5" width="16" height="15" rx="4.6" ${STROKE}/>
    <path d="m8.4 9.5 2.7 2.5-2.7 2.5" ${STROKE_BOLD}/>
    <rect x="12.5" y="13.1" width="4.2" height="2.2" rx="1.1" fill="currentColor"/>
  `,

  // Squircle calendar with solid top bar and clean solid day dots
  calendar: `
    <rect x="4.5" y="5" width="15" height="14.5" rx="4.4" ${STROKE}/>
    <path d="M5.2 9.5h13.6V8.4A3.4 3.4 0 0 0 15.4 5H8.6a3.4 3.4 0 0 0-3.4 3.4Z" fill="currentColor"/>
    <circle cx="9.2" cy="13.2" r="1.4" fill="currentColor"/>
    <circle cx="12.8" cy="13.2" r="1.4" fill="currentColor"/>
    <circle cx="16.1" cy="13.2" r="1.4" fill="currentColor"/>
    <circle cx="9.2" cy="16.2" r="1.4" fill="currentColor"/>
  `,

  // Solid center broadcast dot flanked by bold symmetric signal arcs
  streams: `
    <circle cx="12" cy="12" r="2.6" fill="currentColor"/>
    <path d="M8.1 8.4a5.2 5.2 0 0 0 0 7.2M15.9 8.4a5.2 5.2 0 0 1 0 7.2" ${STROKE_BOLD}/>
    <path d="M5.2 5.8a9 9 0 0 0 0 12.4M18.8 5.8a9 9 0 0 1 0 12.4" ${STROKE}/>
  `,

  // Compact solid rounded bell body with chunky clapper pill
  notifications: `
    <path d="M12 4.2a5.5 5.5 0 0 0-5.5 5.5v2.9c0 .8-.3 1.58-.84 2.18l-.66.74a1.1 1.1 0 0 0 .82 1.83h12.36a1.1 1.1 0 0 0 .82-1.83l-.66-.74a3.25 3.25 0 0 1-.84-2.18V9.7A5.5 5.5 0 0 0 12 4.2Z" fill="currentColor"/>
    <rect x="9.6" y="18.6" width="4.8" height="2.2" rx="1.1" fill="currentColor"/>
  `,

  // Solid rounded speech squircle with negative-space message lines cutout
  chats: `
    <path fill-rule="evenodd" clip-rule="evenodd" d="M8 4.6h8a4.2 4.2 0 0 1 4.2 4.2v4.8a4.2 4.2 0 0 1-4.2 4.2h-4.7l-3.6 2.6a.85.85 0 0 1-1.35-.69v-2.1A4.2 4.2 0 0 1 3.8 13.6V8.8A4.2 4.2 0 0 1 8 4.6Zm.7 4.7a1 1 0 1 0 0 2h6.6a1 1 0 1 0 0-2H8.7Zm0 3.4a1 1 0 1 0 0 2h4.1a1 1 0 1 0 0-2H8.7Z" fill="currentColor"/>
  `,

  // 2x2 tactile squircle grid: 3 solid + 1 outlined top-right accent
  apps: `
    <rect x="4.5" y="4.5" width="6.2" height="6.2" rx="2.1" fill="currentColor"/>
    <rect x="13.5" y="4.8" width="5.7" height="5.7" rx="2" ${STROKE}/>
    <rect x="4.5" y="13.3" width="6.2" height="6.2" rx="2.1" fill="currentColor"/>
    <rect x="13.3" y="13.3" width="6.2" height="6.2" rx="2.1" fill="currentColor"/>
  `,

  // Soft squircle frame with bold rounded ? and solid center dot
  help: `
    <rect x="4.3" y="4.3" width="15.4" height="15.4" rx="4.8" ${STROKE}/>
    <path d="M9.7 9.6a2.35 2.35 0 0 1 4.6.6c0 1.4-1.5 1.85-2.05 2.3-.22.18-.25.42-.25.8" ${STROKE}/>
    <circle cx="12" cy="16.4" r="1.25" fill="currentColor"/>
  `,
};
