// Authentic 1990 Gold Box ECL Door Events, 1-Way Bulkhead Seals, Forced Pushbacks,
// Teleports, and Non-Destructive GEO Barrier Mutation Runtime.

import type { Direction, GeoCell, GeoMap } from './types';

export type DoorEventKind =
  | 'step_back_locked'
  | 'step_back_forced'
  | 'seal_door_one_way'
  | 'teleport';

export type DoorStatusAhead =
  | 'open'
  | 'open_door'
  | 'one_way_door'
  | 'locked_door'
  | 'sealed_door'
  | 'wall';

export interface EclDoorEventRule {
  eclKey: string;
  eventId: number;
  kind: DoorEventKind;
  onlyWhenFacing?: Direction[];
  targetX?: number;
  targetY?: number;
  targetFacing?: Direction;
  unlockMethod?: 'pick_or_bash' | 'combat_clear' | 'key_item';
  sealAfterCombat?: boolean;
  oneShotPush?: boolean;
  secondVisitLineIds?: string[];
  secondVisitTriggersCombat?: boolean;
  logMessage: string;
}

export interface DoorMutationRecord {
  eclKey: string;
  x: number;
  y: number;
  dir: Direction;
  barrier: number;
  bothSides: boolean;
}

export interface StaticDoorCatalogEntry {
  eclKey: string;
  dataSet: number;
  geoId: number;
  x: number;
  y: number;
  dir: Direction;
  wallType: number;
  barrier: number;
  oppositeWallType: number;
  oppositeBarrier: number;
  eventId: number;
}

export interface DoorEventsData {
  version: number;
  rules: Record<string, Record<string, EclDoorEventRule>>;
  staticOneWayCount: number;
  staticLockedCount?: number;
  staticOneWayDoors?: StaticDoorCatalogEntry[];
  staticLockedDoors?: StaticDoorCatalogEntry[];
}

const DX: readonly [number, number, number, number] = [0, 1, 0, -1];
const DY: readonly [number, number, number, number] = [-1, 0, 1, 0];

function isInBounds(geo: GeoMap, x: number, y: number): boolean {
  return x >= 0 && x < geo.width && y >= 0 && y < geo.height;
}

function oppositeDirection(dir: Direction): Direction {
  return ((dir + 2) % 4) as Direction;
}

/**
 * Deep-clones a `GeoMap` (including every cell's `walls` and `barriers` tuples)
 * so per-sector runtime door mutations never corrupt `bundle.maps`.
 */
export function cloneGeoMap(geo: GeoMap): GeoMap {
  const clonedGrid: GeoCell[][] = geo.grid.map((row) =>
    row.map((cell) => ({
      walls: [cell.walls[0], cell.walls[1], cell.walls[2], cell.walls[3]],
      barriers: [cell.barriers[0], cell.barriers[1], cell.barriers[2], cell.barriers[3]],
      event: cell.event,
      altBackdrop: cell.altBackdrop,
    }))
  );

  return {
    dataSet: geo.dataSet,
    geoId: geo.geoId,
    width: geo.width,
    height: geo.height,
    doorSides: geo.doorSides,
    uniqueEventIds: [...geo.uniqueEventIds],
    grid: clonedGrid,
  };
}

/**
 * Applies a single door barrier mutation to a cloned `GeoMap`.
 * Updates `(mut.x, mut.y).barriers[mut.dir] = mut.barrier`, and when `mut.bothSides`
 * is true also updates the adjacent neighbor's opposing wall barrier.
 */
export function applyDoorMutation(geo: GeoMap, mut: DoorMutationRecord): void {
  if (!isInBounds(geo, mut.x, mut.y)) return;
  const dir = mut.dir;
  if (dir < 0 || dir > 3) return;

  geo.grid[mut.y][mut.x].barriers[dir] = mut.barrier;

  if (mut.bothSides) {
    const nx = mut.x + DX[dir];
    const ny = mut.y + DY[dir];
    if (isInBounds(geo, nx, ny)) {
      const oppDir = oppositeDirection(dir);
      geo.grid[ny][nx].barriers[oppDir] = mut.barrier;
    }
  }
}

/**
 * Replays all persisted door barrier mutations belonging to `eclKey` onto a cloned `GeoMap`.
 */
export function applySectorDoorMutations(
  geo: GeoMap,
  eclKey: string,
  mutations: DoorMutationRecord[]
): void {
  for (const mut of mutations) {
    if (mut.eclKey === eclKey) {
      applyDoorMutation(geo, mut);
    }
  }
}

/**
 * Seals the doorway behind the party (`oppDir = (enteredFacing + 2) % 4`) on `(enteredX, enteredY)`
 * to `barrier = 3` (1-way sealed from inside), ONLY if:
 *   1. A wall exists on `oppDir` (and is not already sealed to `3`), AND
 *   2. The entered square still has at least one other in-bounds passable exit so it
 *      can never trap or softlock the player.
 *
 * Mutates `geo` in place (`bothSides: false`) and returns the `DoorMutationRecord` to persist,
 * or `null` if no valid door could be safely sealed.
 */
export function sealDoorOneWay(
  geo: GeoMap,
  eclKey: string,
  enteredX: number,
  enteredY: number,
  enteredFacing: Direction
): DoorMutationRecord | null {
  if (!isInBounds(geo, enteredX, enteredY)) return null;

  const oppDir = oppositeDirection(enteredFacing);
  const cell = geo.grid[enteredY][enteredX];

  // Prefer the doorway just stepped through (`oppDir`); if the player entered a corner room
  // from an open corridor side, seal the cell's actual passable doorway (`barriers[d] === 1`).
  let targetDir: Direction | null = null;
  if (cell.walls[oppDir] !== 0 && cell.barriers[oppDir] === 1) {
    targetDir = oppDir;
  } else {
    for (let d = 0; d < 4; d++) {
      if (cell.walls[d] !== 0 && cell.barriers[d] === 1) {
        targetDir = d as Direction;
        break;
      }
    }
  }
  if (targetDir === null) {
    return null;
  }

  // Anti-softlock guard: ensure the entered cell still has at least 1 other passable exit
  let hasOtherPassableExit = false;
  for (let d = 0; d < 4; d++) {
    if (d === targetDir) continue;
    const nx = enteredX + DX[d];
    const ny = enteredY + DY[d];
    if (!isInBounds(geo, nx, ny)) continue;
    if (cell.walls[d] === 0 || cell.barriers[d] === 1) {
      hasOtherPassableExit = true;
      break;
    }
  }

  if (!hasOtherPassableExit) {
    return null;
  }

  const record: DoorMutationRecord = {
    eclKey,
    x: enteredX,
    y: enteredY,
    dir: targetDir,
    barrier: 3,
    bothSides: false,
  };
  applyDoorMutation(geo, record);
  return record;
}

/**
 * Inspects BOTH sides of the shared wall between `(x, y)` facing `dir` and the neighbor
 * across `dir` (`oppDir = (dir + 2) % 4`) to classify passage state for 3D rendering,
 * automap icons, and movement feedback:
 *   - `'open'`: no wall (`walls[dir] === 0`) and neighbor is in bounds
 *   - `'open_door'`: passable 2-way doorway (`barriers[dir] === 1` and return side is passable)
 *   - `'one_way_door'`: passable 1-way doorway (`barriers[dir] === 1`, neighbor's opposing wall blocks return)
 *   - `'locked_door'`: locked bulkhead (`barriers[dir] === 2`)
 *   - `'sealed_door'`: sealed/fused bulkhead (`barriers[dir] === 3`)
 *   - `'wall'`: solid bulkhead (`barriers[dir] === 0`) or map boundary
 */
export function getDoorStatusAhead(
  geo: GeoMap,
  x: number,
  y: number,
  dir: Direction
): DoorStatusAhead {
  if (!isInBounds(geo, x, y)) return 'wall';

  const cell = geo.grid[y][x];
  const wallType = cell.walls[dir];
  const barrier = cell.barriers[dir];

  const nx = x + DX[dir];
  const ny = y + DY[dir];
  const neighborInBounds = isInBounds(geo, nx, ny);

  if (!neighborInBounds) {
    if (wallType !== 0) {
      if (barrier === 3) return 'sealed_door';
      if (barrier === 2) return 'locked_door';
    }
    return 'wall';
  }

  if (wallType === 0) {
    return 'open';
  }

  if (barrier === 3) {
    return 'sealed_door';
  }
  if (barrier === 2) {
    return 'locked_door';
  }
  if (barrier === 1) {
    const oppDir = oppositeDirection(dir);
    const neighbor = geo.grid[ny][nx];
    const oppWall = neighbor.walls[oppDir];
    const oppBarrier = neighbor.barriers[oppDir];
    if (oppWall !== 0 && oppBarrier !== 1) {
      return 'one_way_door';
    }
    return 'open_door';
  }

  return 'wall';
}

/**
 * Looks up the extracted ECL door-event rule for `(eclKey, eventId)` given the party's
 * current `facing`. Returns `null` if no rule exists or `onlyWhenFacing` does not match.
 */
export function getEclDoorRule(
  data: DoorEventsData | null | undefined,
  eclKey: string,
  eventId: number,
  facing: Direction
): EclDoorEventRule | null {
  if (!data || !data.rules || eventId <= 0) return null;
  const sectorRules = data.rules[eclKey];
  if (!sectorRules) return null;
  const rule = sectorRules[String(eventId)];
  if (!rule) return null;
  if (
    rule.onlyWhenFacing &&
    rule.onlyWhenFacing.length > 0 &&
    !rule.onlyWhenFacing.includes(facing)
  ) {
    return null;
  }
  return rule;
}
