# Pixel Office

## The 3D office: Track House

The main view is Track House, a sneaker company's glass pavilion inside a running track, with a crew of 18 people driven by the live HQ/Jarvis/LacedupBot feed. Everything it needs is in `office3d/`; no licensed files are used. The original eight-room Synty campus is the stand-in: it loads if the house files are missing, or with `/?campus=1`. `/?demo=1` shows a sample day.

- `track-layout.mjs`: rooms, seats, walls and routes. Seat IDs match the campus, so the feed works with both.
- `house.mjs`: loads the building, applies its baked light, and runs the screens, pool, sky and quality levels.
- `people.mjs`: loads one GLB per person and shares one set of animations between them.
- `office.css`: the interface. It is styled as a shoebox label; people wear race-bib name tags only when they need you, are selected, or are under the pointer.

Bounced light is baked for day and night and blended, so **Real time** follows the clock smoothly. The sun and its shadows are live. **High detail** adds contact shadows, bloom, smoothing and the pool's mirror; phones start without it.

To change the building, people or light, see `office3d/bake/track/README.md`, then bump `VERSION` in `house.mjs` or `people.mjs` so browsers fetch the new files.

### Original campus

The detailed interior adds workstation lamps and stationery, library books, lounge seating, reception accessories, a kitchenette, archive shelves and a cart. Room signs follow the 3D camera. Use **Overview** for the complete floor, **Desks** for the build workstations, or **Lounge** for the four agent desks. Selection follows and zooms in on a worker. Daylight is the default; the existing Night and quality controls remain available.

The lounge includes custom rounded leather seating, textile cushions, wood-grain desks, wall shelves, a notes board and floor lamps. Reception has a curved wood counter. Workstation screens show original editor graphics, and the security monitors render views of the actual office. High quality adds softened shadows, ambient occlusion, anti-aliasing and warm area lighting; low quality disables the extra camera renders and lighting for mobile performance. Open `/?demo=1&night=0&view=lounge` for the local lounge review with sample workers.

The left wing holds the Boardroom, Executive office, Studio, and Server & Arcade room; the right wing holds the Kitchen, Reception, Game Lounge (with a glass Security & Ops nook) and Workfloor. All agent seat IDs are unchanged. Floor furniture is registered with pathfinding. Baked lighting made for an earlier floorplan is ignored until `office3d/bake/` is run again.

Synty assets stay in the ignored `private-assets/synty/{fbx,characters,textures}` directories, or the directory configured with `SYNTY_DIR`. They are licensed to the owner and must not be committed. The classic 2D office and its layout editor remain accessible at `/classic/`.

Run `npm test` for the plan, model, people and feed checks. For the browser checks, start the app and run `npm run test:office`. Name scenarios to run only those: `node tests/office3d-browser.cjs live phone`. Set `OFFICE_TEST_URL` if the app is not at `http://localhost:7012`, `OFFICE_TEST_BROWSER` to choose a Playwright browser channel (default: `msedge`), and `OFFICE_SCREENSHOT_DIR` to keep screenshots. They use fixtures and never create real agent jobs. The campus scenario is skipped without the Synty files.

Pixel Office is a standalone web app that visualizes OpenClaw agents as animated pixel-art coworkers in a virtual office.

Open the app in a browser at `http://localhost:3456`.

## What It Does
adding some text here
Pixel Office now includes:

- `server/` watches `~/.openclaw/agents/*/sessions/*.jsonl`
- state changes are broadcast to browsers over WebSockets
- `webview-ui/` renders a live office canvas with animated agents, room status, and editing tools
- a layout editor with paint, fill, select, move, copy, and seat assignment workflows
- saved rooms, active-room defaults, and project-backed persistence
- conflict-aware sync for shared project layouts and room slots
- runtime diagnostics for OpenClaw discovery, frontend build readiness, and startup warnings
- `SKILL.md` lets OpenClaw clone, build, and launch the app automatically

## Features

- live OpenClaw agent feed over WebSockets
- office simulation with movement, pathing, routines, and status-driven behaviors
- pixel-art office rendering with generated tiles and stylized character sprites
- room editing with undo/redo, drag paint, fill, marquee selection, move, and copy-drag
- room slot management with names, descriptions, tags, thumbnails, active-room support, and project persistence
- project sync diagnostics, readiness checks, recommendations, highlights, and narrative summaries

## Moving Around the 3D Office

- Drag with the mouse or one finger to move around the floor.
- Scroll or pinch to zoom toward the pointer; use the **+ / −** buttons for stepped zoom.
- Use the direction buttons, or click the scene and hold **WASD / arrow keys**, to move the view.
- Turn on the rotate button to rotate by dragging, or use right-drag with the mouse.
- Choose **Building** or press **Home** while the scene is focused to reset the camera.
- Click a person, in the scene or in the People list, to follow them. **Need you** jumps to whoever is waiting. Moving or zooming manually releases following while keeping that agent selected.

## Using With OpenClaw

Pixel Office looks for OpenClaw data under:

```text
~/.openclaw/
```

It reads agent session files from:

```text
~/.openclaw/agents/<agent-id>/sessions/*.jsonl
```

If `~/.openclaw/openclaw.json` exists, Pixel Office will use it for agent discovery first and fall back to directory discovery if parsing fails or no configured agents are found.

## Development

```bash
npm run install:all
npm start
```

`npm start` builds the server and frontend first, then launches the standalone app. It is the safest default command for everyday local use.

For active development:

```bash
npm run dev
```

On Windows PowerShell you can also run:

```powershell
.\scripts\start.ps1
```

## Persistence

Project-backed room state is stored in:

```text
data/layout.json
data/layout-slots.json
data/layout-slots-meta.json
```

- `layout.json` stores the current project room
- `layout-slots.json` stores named room slots
- `layout-slots-meta.json` stores metadata such as the active room

The browser also keeps a local draft and local UI preferences so the app can recover gracefully if the project save is unavailable.

## Runtime Checks

- `GET /api/health` returns a small health snapshot for smoke tests
- `GET /api/runtime-status` reports startup warnings such as missing OpenClaw directories or missing frontend builds
- if the frontend bundle is missing, the server now returns a helpful browser page instead of a blank failure

The browser UI also exposes a `Runtime Diagnostics` panel so startup issues are visible without opening server logs.

## Troubleshooting

- If no agents appear, check whether `~/.openclaw` exists and contains `agents/<agent-id>/sessions/*.jsonl`.
- If the app starts but the browser shows warnings, open the `Runtime Diagnostics` panel first.
- If the frontend bundle is missing, run `npm start` or `npm run build` from the project root.
- If project saves conflict, use the in-app conflict handling to reload the project copy or keep your local copy intentionally.

## Project Structure

```text
server/              Express + WebSocket server
webview-ui/          React browser client
data/                project-backed saved layouts and room slots
scripts/             local helper scripts
SKILL.md             OpenClaw setup skill
```
