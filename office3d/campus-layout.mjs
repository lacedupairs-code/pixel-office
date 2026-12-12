import { loungeSeatFor } from './office-features.mjs';

// A front-to-back spine hallway (x 10..11) with four rooms on each side; the front is high z.
export const W = 26, D = 24;
export const LAYOUT = "campus-8"; // baked lighting made for another floorplan is ignored
export const HALL = { x: 10, w: 2 };
export const ROOMS = [
  { id: "war", name: "BOARDROOM", x: 0, z: 18, w: 10, d: 6, floor: "herring", wall: "#e2d6be" },
  { id: "exec", name: "EXECUTIVE", x: 0, z: 12, w: 10, d: 6, floor: "library", wall: "#7a5238" },
  { id: "studio", name: "STUDIO", x: 0, z: 6, w: 10, d: 6, floor: "studio", wall: "#f3e8ef" },
  { id: "server", name: "SERVER & ARCADE", x: 0, z: 0, w: 10, d: 6, floor: "server", wall: "#4a3a66" },
  { id: "break", name: "KITCHEN", x: 12, z: 18, w: 6, d: 6, floor: "tile", wall: "#f2e6cf" },
  { id: "lobby", name: "RECEPTION", x: 18, z: 18, w: 8, d: 6, floor: "herring", wall: "#f5efe4" },
  { id: "lounge", name: "GAME LOUNGE", x: 12, z: 10, w: 14, d: 8, floor: "wood", wall: "#d9c8b4" },
  { id: "bullpen", name: "WORKFLOOR", x: 12, z: 0, w: 14, d: 10, floor: "office", wall: "#e0d2ba" },
];
export const zone = Array.from({ length: D }, () => Array(W).fill("hall"));
for (const r of ROOMS) for (let z = r.z; z < r.z + r.d; z++) for (let x = r.x; x < r.x + r.w; x++) zone[z][x] = r.id;
// doors: [x, z, nx, nz], the open edge between two neighbouring cells
export const DOORS = [
  [9, 3, 10, 3], [9, 8, 10, 8], [9, 15, 10, 15], [9, 20, 10, 20], // left wing to the hall
  [11, 4, 12, 4], [11, 13, 12, 13], [11, 14, 12, 14], [11, 20, 12, 20], // right wing to the hall
  [18, 9, 18, 10], // workfloor to lounge
  [19, 17, 19, 18], [20, 17, 20, 18], [17, 20, 18, 20], // reception to lounge and kitchen
  [20, 13, 21, 13], [20, 14, 21, 14], // security & ops nook
];
export const edgeKey = (x, z, nx, nz) => (x < nx || z < nz ? `${x},${z},${nx},${nz}` : `${nx},${nz},${x},${z}`);
const doorSet = new Set(DOORS.map((d) => edgeKey(...d)));
// the glass wall inside the lounge that closes off the security & ops nook
export const NOOK = { x: 21, z: 10, d: 8 };
export const partitions = new Set(Array.from({ length: NOOK.d }, (_, i) => edgeKey(NOOK.x - 1, NOOK.z + i, NOOK.x, NOOK.z + i)));
export const ENTRANCE = { x: 25, z: 20 }, OUTSIDE = { x: 28, z: 20 };
export const blocked = Array.from({ length: D }, () => Array(W).fill(false));
// a wall between (x,z) and its neighbour?
export function wallBetween(x, z, nx, nz) {
  if (nx < 0 || nz < 0 || nx >= W || nz >= D) return !(x === ENTRANCE.x && z === ENTRANCE.z && nx === W);
  const key = edgeKey(x, z, nx, nz);
  if (doorSet.has(key)) return false;
  return partitions.has(key) || zone[z][x] !== zone[nz][nx];
}
export const canStep = (x, z, nx, nz) => nx >= 0 && nz >= 0 && nx < W && nz < D && !blocked[nz][nx] && !wallBetween(x, z, nx, nz);

// Furniture footprints in metre cells, independent of the visual environment.
// Each row lists occupied x coordinates. Workstations and room corner plants follow below.
const furniture = [
  [0, 0, 1, 3, 4, 5, 6, 7, 9], // server & arcade
  [3, 2, 25],
  [4, 5, 7, 8], [5, 7, 8, 25], // dispatch
  [6, 2, 3, 4, 6, 7, 8], [7, 2, 3, 4], // studio
  [8, 1, 5, 25], [9, 0, 3, 7],
  [10, 0, 16], [11, 1, 8, 13, 14, 15, 22, 23, 24], // sofa table and security
  [12, 0, 1, 7, 8, 9, 12], [13, 25],
  [14, 2, 3, 14, 15, 16, 18, 22, 23, 24, 25], // executive, pool and vault
  [15, 0, 6, 7, 14, 15, 16, 19, 25], [16, 0, 6, 7, 12, 18, 21],
  [17, 25],
  [18, 0, 1, 7, 9, 12, 13, 14, 15, 16, 24], // boardroom, kitchen and reception
  [20, 3, 4, 5, 20, 21, 22], [21, 3, 4, 5, 14, 15],
  [22, 18, 19, 20, 23], [23, 9, 19, 20, 25],
];
for (const [z, ...xs] of furniture) for (const x of xs) blocked[z][x] = true;
for (const r of ROOMS) blocked[r.z + r.d - 1][r.x] = true;

export const SEATS = {};
function seat(id, x, z, face, kind = "chair") {
  SEATS[id] = { x: x + 0.5, z: z + 0.5, face, cell: [x, z], kind };
}
for (let i = 0; loungeSeatFor(i); i++) SEATS[`lounge${i}`] = loungeSeatFor(i);
export const READING = [["lib1", 2, 15, "up"], ["lib2", 3, 15, "up"], ["lib3", 2, 13, "down"]];
export const CONFERENCE = [["war0", 2, 20, "right"], ["war1", 6, 21, "left"], ["war2", 3, 19, "down"], ["war3", 5, 19, "down"], ["war4", 3, 22, "up"], ["war5", 5, 22, "up"]];
export const STOOLS = [["brk1", 13, 21, "right"], ["brk2", 16, 21, "left"], ["brk3", 14, 22, "up"], ["brk4", 15, 22, "up"]];
for (const spot of [...READING, ...CONFERENCE, ...STOOLS]) seat(...spot);
seat("ollama", 2, 4, "up");
seat("arcade", 6, 1, "up", "stand");
seat("ship", 5, 5, "up");
seat("photo", 3, 10, "up", "stand");
seat("jarvis", 21, 19, "down", "stand");
seat("counter", 21, 21, "up", "stand");
seat("coffee", 12, 19, "up", "stand");
seat("guard", 23, 12, "up");
seat("vault", 23, 16, "up", "stand");

export const WORKSTATIONS = [];
for (const [z, ids] of [
  [1, ["b1_8", "b4_8", "b7_8", "b10_8", "bot1"]],
  [4, ["b1_11", "b4_11", "b7_11", "b10_11", "bot4"]],
  [7, ["pod10", "pod12", "pod14", "pod16", "bot7"]],
]) {
  ids.forEach((id, i) => {
    const x = 14 + i * 2;
    WORKSTATIONS.push([x, z, id]);
    blocked[z][x] = true;
    seat(id, x, z + 1, "up");
    SEATS[id].z -= .16;
  });
}
for (const [x, z, nx, nz] of DOORS) blocked[z][x] = blocked[nz][nx] = false;
