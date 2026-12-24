import type { ExplorationState } from '../engine/eclRunner';
import { SECTOR_OBJECTIVES } from '../engine/campaignState';

// Mode 2: Real-Time 2D Top-Down Tactical Minimap (renders onto HUD canvas & Tab-toggleable fullscreen canvas)
export function renderTacticalMinimap(
  canvas: HTMLCanvasElement,
  state: ExplorationState,
  fullScreen = false,
  objectiveCleared = false
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Deep NEO tactical radar backdrop
  ctx.fillStyle = '#060c18';
  ctx.fillRect(0, 0, w, h);

  const pad = fullScreen ? 28 : 8;
  const cellSize = Math.floor(Math.min((w - pad * 2) / 16, (h - pad * 2) / 16));
  const ox = Math.floor((w - cellSize * 16) / 2);
  const oy = Math.floor((h - cellSize * 16) / 2);

  // Subtle radar grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 16; i++) {
    ctx.beginPath();
    ctx.moveTo(ox + i * cellSize, oy);
    ctx.lineTo(ox + i * cellSize, oy + 16 * cellSize);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ox, oy + i * cellSize);
    ctx.lineTo(ox + 16 * cellSize, oy + i * cellSize);
    ctx.stroke();
  }

  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const explored = fullScreen || state.explored.has(`${x},${y}`);
      const cx = ox + x * cellSize;
      const cy = oy + y * cellSize;
      const cell = state.geo.grid[y][x];

      if (!explored) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.fillRect(cx + 1, cy + 1, cellSize - 2, cellSize - 2);
        continue;
      }

      // Explored floor
      ctx.fillStyle = state.explored.has(`${x},${y}`)
        ? 'rgba(30, 58, 138, 0.42)'
        : 'rgba(15, 23, 42, 0.35)';
      ctx.fillRect(cx + 1, cy + 1, cellSize - 2, cellSize - 2);

      // Event zone marker
      if (cell.event > 0) {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.beginPath();
        ctx.arc(cx + cellSize / 2, cy + cellSize / 2, Math.max(2, cellSize * 0.14), 0, Math.PI * 2);
        ctx.fill();
      }

      // Walls & Doors (N, E, S, W) — distinguish Open 2-way (cyan), 1-Way (amber), Locked/Sealed (crimson)
      const sides: Array<[number, number, number, number, number, number, number]> = [
        [0, 0, -1, cx, cy, cx + cellSize, cy], // N
        [1, 1, 0, cx + cellSize, cy, cx + cellSize, cy + cellSize], // E
        [2, 0, 1, cx, cy + cellSize, cx + cellSize, cy + cellSize], // S
        [3, -1, 0, cx, cy, cx, cy + cellSize], // W
      ];
      for (const [d, dx, dy, x1, y1, x2, y2] of sides) {
        if (cell.walls[d] === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        const neighbor =
          nx >= 0 && nx < state.geo.width && ny >= 0 && ny < state.geo.height
            ? state.geo.grid[ny]?.[nx]
            : undefined;
        const b = cell.barriers[d] ?? 0;
        const oppB = neighbor ? (neighbor.barriers[(d + 2) % 4] ?? 0) : 0;

        let strokeColor = '#e2e8f0';
        let isDoor = false;
        if (b === 1 && oppB === 1) {
          strokeColor = '#38bdf8'; // Open 2-way door (cyan)
          isDoor = true;
        } else if ((b === 1 && oppB !== 1) || (b !== 1 && oppB === 1)) {
          strokeColor = '#f59e0b'; // 1-way door / bulkhead (amber/orange)
          isDoor = true;
        } else if (b >= 2 || oppB >= 2) {
          strokeColor = '#f43f5e'; // Locked / battle-sealed door (crimson red)
          isDoor = true;
        }

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = isDoor ? (fullScreen ? 3.5 : 2) : fullScreen ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
  }

  // Draw sector objective / exit beacon (always visible on radar so players never get lost!)
  const obj = SECTOR_OBJECTIVES[state.sector.eclKey];
  if (obj && !objectiveCleared) {
    const bx = ox + (obj.x + 0.5) * cellSize;
    const by = oy + (obj.y + 0.5) * cellSize;
    const br = Math.max(3, cellSize * 0.3);
    ctx.save();
    ctx.fillStyle = 'rgba(52, 211, 153, 0.35)';
    ctx.beginPath();
    ctx.arc(bx, by, br * 1.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#34d399';
    ctx.strokeStyle = '#ecfdf5';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(bx, by - br);
    ctx.lineTo(bx + br, by);
    ctx.lineTo(bx, by + br);
    ctx.lineTo(bx - br, by);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Draw party directional chevron
  const px = ox + (state.x + 0.5) * cellSize;
  const py = oy + (state.y + 0.5) * cellSize;
  const angle = (state.facing - 1) * (Math.PI / 2); // 0=N -> -pi/2
  const r = Math.max(4, cellSize * 0.36);

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);
  ctx.fillStyle = '#fde047';
  ctx.strokeStyle = '#090d16';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(-r * 0.8, -r * 0.72);
  ctx.lineTo(-r * 0.35, 0);
  ctx.lineTo(-r * 0.8, r * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Fullscreen map door legend inside bottom margin
  if (fullScreen && h >= 200) {
    const legendItems: Array<{ color: string; label: string }> = [
      { color: '#38bdf8', label: 'OPEN DOOR' },
      { color: '#f59e0b', label: '1-WAY' },
      { color: '#f43f5e', label: 'LOCKED/SEALED' },
    ];
    ctx.save();
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    const ly = h - 13;
    const itemWidths = legendItems.map((it) => 16 + ctx.measureText(it.label).width);
    const gap = 14;
    const totalW = itemWidths.reduce((s, width) => s + width, 0) + gap * (legendItems.length - 1);
    let lx = Math.max(8, Math.floor((w - totalW) / 2));
    for (let i = 0; i < legendItems.length; i++) {
      const it = legendItems[i];
      ctx.strokeStyle = it.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 11, ly);
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(it.label, lx + 16, ly);
      lx += itemWidths[i] + gap;
    }
    ctx.restore();
  }
}
