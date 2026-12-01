export interface WorldPoint {
  x: number;
  z: number;
}

export interface CryptRoom {
  id: number;
  col: number;
  row: number;
  width: number;
  height: number;
  centerCol: number;
  centerRow: number;
}

export interface DungeonLayout {
  seed: number;
  width: number;
  height: number;
  tileSize: number;
  originX: number;
  originZ: number;
  walkable: Uint8Array;
  rooms: CryptRoom[];
  playerSpawn: WorldPoint;
  exitPortal: WorldPoint;
  treasurePoint: WorldPoint;
  enemySpawns: WorldPoint[];
  torchSpawns: WorldPoint[];
}

export const DUNGEON_GRID_SIZE = 48;
export const DUNGEON_TILE_SIZE = 1.5;

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function tileToWorld(col: number, row: number, originX: number, originZ: number, tileSize: number): WorldPoint {
  return {
    x: originX + (col + 0.5) * tileSize,
    z: originZ + (row + 0.5) * tileSize,
  };
}

function roomsOverlap(a: CryptRoom, b: CryptRoom, padding: number): boolean {
  return (
    a.col - padding < b.col + b.width &&
    a.col + a.width + padding > b.col &&
    a.row - padding < b.row + b.height &&
    a.row + a.height + padding > b.row
  );
}

function carveRect(walkable: Uint8Array, gridW: number, gridH: number, c0: number, r0: number, w: number, h: number): void {
  const minC = Math.max(1, c0);
  const maxC = Math.min(gridW - 2, c0 + w - 1);
  const minR = Math.max(1, r0);
  const maxR = Math.min(gridH - 2, r0 + h - 1);
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      walkable[r * gridW + c] = 1;
    }
  }
}

function carveWideCorridor(walkable: Uint8Array, gridW: number, gridH: number, a: CryptRoom, b: CryptRoom): void {
  const cStep = a.centerCol <= b.centerCol ? 1 : -1;
  for (let c = a.centerCol; c !== b.centerCol + cStep; c += cStep) {
    carveRect(walkable, gridW, gridH, c - 1, a.centerRow - 1, 3, 3);
  }
  const rStep = a.centerRow <= b.centerRow ? 1 : -1;
  for (let r = a.centerRow; r !== b.centerRow + rStep; r += rStep) {
    carveRect(walkable, gridW, gridH, b.centerCol - 1, r - 1, 3, 3);
  }
}

export function generateShatteredCrypt(seed: number): DungeonLayout {
  const normalizedSeed = seed >>> 0;
  const rng = createMulberry32(normalizedSeed);
  const width = DUNGEON_GRID_SIZE;
  const height = DUNGEON_GRID_SIZE;
  const tileSize = DUNGEON_TILE_SIZE;
  const originX = -(width * tileSize) / 2;
  const originZ = -(height * tileSize) / 2;
  const walkable = new Uint8Array(width * height);

  const targetRooms = randInt(rng, 5, 7);
  const rooms: CryptRoom[] = [];

  for (let attempt = 0; attempt < 160 && rooms.length < targetRooms; attempt++) {
    const rw = randInt(rng, 6, 9);
    const rh = randInt(rng, 6, 9);
    const col = randInt(rng, 2, width - rw - 3);
    const row = randInt(rng, 2, height - rh - 3);
    const candidate: CryptRoom = {
      id: rooms.length,
      col,
      row,
      width: rw,
      height: rh,
      centerCol: col + Math.floor(rw / 2),
      centerRow: row + Math.floor(rh / 2),
    };
    if (!rooms.some((existing) => roomsOverlap(existing, candidate, 2))) {
      rooms.push(candidate);
    }
  }

  // Fallback guarantees at least 5 non-overlapping rooms for any seed.
  const fallbackAnchors: ReadonlyArray<readonly [number, number]> = [
    [4, 4], [20, 4], [36, 4], [4, 20], [20, 20], [36, 20], [20, 36],
  ];
  for (let i = 0; i < fallbackAnchors.length && rooms.length < 5; i++) {
    const anchor = fallbackAnchors[i];
    if (anchor === undefined) continue;
    const [col, row] = anchor;
    const candidate: CryptRoom = {
      id: rooms.length, col, row, width: 7, height: 7, centerCol: col + 3, centerRow: row + 3,
    };
    if (!rooms.some((existing) => roomsOverlap(existing, candidate, 1))) {
      rooms.push(candidate);
    }
  }

  for (const room of rooms) {
    carveRect(walkable, width, height, room.col, room.row, room.width, room.height);
  }
  for (let i = 1; i < rooms.length; i++) {
    const prev = rooms[i - 1];
    const curr = rooms[i];
    if (prev !== undefined && curr !== undefined) {
      carveWideCorridor(walkable, width, height, prev, curr);
    }
  }

  const startRoom = rooms[0];
  if (startRoom === undefined) {
    throw new Error('Dungeon generator failed to allocate starting room.');
  }
  let farthestRoom = startRoom;
  let maxDistSq = -1;
  for (let i = 1; i < rooms.length; i++) {
    const room = rooms[i];
    if (room === undefined) continue;
    const dc = room.centerCol - startRoom.centerCol;
    const dr = room.centerRow - startRoom.centerRow;
    const distSq = dc * dc + dr * dr;
    if (distSq > maxDistSq) {
      maxDistSq = distSq;
      farthestRoom = room;
    }
  }

  const startCenter = tileToWorld(startRoom.centerCol, startRoom.centerRow, originX, originZ, tileSize);
  const playerSpawn: WorldPoint = { x: startCenter.x, z: startCenter.z + 1.5 };
  const exitPortal: WorldPoint = { x: startCenter.x, z: startCenter.z - 1.5 };
  const treasurePoint = tileToWorld(farthestRoom.centerCol, farthestRoom.centerRow, originX, originZ, tileSize);

  const enemySpawns: WorldPoint[] = [];
  const torchSpawns: WorldPoint[] = [];

  for (const room of rooms) {
    const cornerA = tileToWorld(room.col + 1, room.row + 1, originX, originZ, tileSize);
    const cornerB = tileToWorld(room.col + room.width - 2, room.row + room.height - 2, originX, originZ, tileSize);
    torchSpawns.push(cornerA);
    if (room.width >= 7 || room.id === startRoom.id) {
      torchSpawns.push(cornerB);
    }

    if (room.id === startRoom.id) continue;
    const count = room.id === farthestRoom.id ? 3 : 2;
    for (let k = 0; k < count; k++) {
      const sc = randInt(rng, room.col + 1, room.col + room.width - 2);
      const sr = randInt(rng, room.row + 1, room.row + room.height - 2);
      if (sc === room.centerCol && sr === room.centerRow) continue;
      enemySpawns.push(tileToWorld(sc, sr, originX, originZ, tileSize));
    }
  }

  return {
    seed: normalizedSeed,
    width,
    height,
    tileSize,
    originX,
    originZ,
    walkable,
    rooms,
    playerSpawn,
    exitPortal,
    treasurePoint,
    enemySpawns,
    torchSpawns,
  };
}
