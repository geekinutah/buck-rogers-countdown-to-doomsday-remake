import type { ExplorationState } from '../engine/eclRunner';
import { SECTOR_OBJECTIVES } from '../engine/campaignState';

// Mode 2: Real-Time 2D Top-Down Tactical Minimap (renders onto HUD canvas & Tab-toggleable fullscreen canvas)
export function renderTacticalMinimap(
  canvas: HTMLCanvasElement,
  state: ExplorationState,
  fullScreen = false,
  objectiveCleared = false,
  devDebug = false
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  // Scale factor so 416x416 HiDPI HUD canvas and 600x600 fullscreen canvas share crisp proportions
  const scale = w >= 360 ? w / 208 : 1;
  ctx.clearRect(0, 0, w, h);

  // Deep NEO tactical radar backdrop
  ctx.fillStyle = '#060c18';
  ctx.fillRect(0, 0, w, h);

  const topPad = fullScreen ? 26 : Math.round(14 * scale);
  const sidePad = fullScreen ? 26 : Math.round(14 * scale);
  const bottomPad = fullScreen ? 32 : Math.round(14 * scale);
  const cellSize = Math.floor(
    Math.min((w - sidePad * 2) / 16, (h - topPad - bottomPad) / 16)
  );
  const gridW = cellSize * 16;
  const gridH = cellSize * 16;
  const ox = Math.floor((w - gridW) / 2);
  const oy = Math.floor(topPad + (h - topPad - bottomPad - gridH) / 2);

  // Subtle radar grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = Math.max(1, Math.round(0.6 * scale));
  for (let i = 0; i <= 16; i++) {
    ctx.beginPath();
    ctx.moveTo(ox + i * cellSize, oy);
    ctx.lineTo(ox + i * cellSize, oy + gridH);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ox, oy + i * cellSize);
    ctx.lineTo(ox + gridW, oy + i * cellSize);
    ctx.stroke();
  }

  // Outer radar frame
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
  ctx.lineWidth = Math.max(1, scale);
  ctx.strokeRect(ox - 0.5, oy - 0.5, gridW + 1, gridH + 1);

  // Cardinal compass markers (N / E / S / W) around the radar frame
  ctx.save();
  const compassFontPx = fullScreen ? 12 : Math.max(10, Math.round(8.5 * scale));
  ctx.font = `bold ${compassFontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fbbf24';
  ctx.fillText('N', ox + gridW / 2, oy - Math.max(7, compassFontPx * 0.65));
  ctx.fillStyle = '#64748b';
  ctx.fillText('S', ox + gridW / 2, oy + gridH + Math.max(7, compassFontPx * 0.65));
  ctx.fillText('W', ox - Math.max(7, compassFontPx * 0.65), oy + gridH / 2);
  ctx.fillText('E', ox + gridW + Math.max(7, compassFontPx * 0.65), oy + gridH / 2);
  ctx.restore();

  // Pass 1: Explored tiles & fog of war (only DEV mode reveals unexplored tiles!)
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const visited = state.explored.has(`${x},${y}`);
      const visible = visited || devDebug;
      const cx = ox + x * cellSize;
      const cy = oy + y * cellSize;
      const cell = state.geo.grid[y][x];

      if (!visible) {
        ctx.fillStyle = 'rgba(10, 16, 30, 0.85)';
        ctx.fillRect(cx + 1, cy + 1, cellSize - 2, cellSize - 2);
        continue;
      }

      // Explored floor vs dev-revealed unexplored floor
      ctx.fillStyle = visited
        ? 'rgba(30, 64, 150, 0.45)'
        : 'rgba(15, 23, 42, 0.42)';
      ctx.fillRect(cx + 1, cy + 1, cellSize - 2, cellSize - 2);

      // Dev-only ECL event trigger dots (hidden in normal play!)
      if (devDebug && cell.event > 0) {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.beginPath();
        ctx.arc(
          cx + cellSize / 2,
          cy + cellSize / 2,
          Math.max(2, cellSize * 0.14),
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
  }

  // Pass 2: Directional Vision Cone (drawn UNDER walls & arrow so corridors stay crisp!)
  const px = ox + (state.x + 0.5) * cellSize;
  const py = oy + (state.y + 0.5) * cellSize;
  const angle = (state.facing - 1) * (Math.PI / 2); // 0=N -> -pi/2, 1=E -> 0, 2=S -> pi/2, 3=W -> pi

  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, gridW, gridH);
  ctx.clip();

  // Highlight squad's current tile softly
  ctx.fillStyle = 'rgba(251, 191, 36, 0.2)';
  ctx.fillRect(ox + state.x * cellSize + 1, oy + state.y * cellSize + 1, cellSize - 2, cellSize - 2);

  // Translucent directional vision wedge projecting 2.4 tiles ahead
  const coneLen = cellSize * 2.4;
  const coneHalfAngle = 0.56; // ~32 degrees each side
  const coneGrad = ctx.createRadialGradient(px, py, cellSize * 0.15, px, py, coneLen);
  coneGrad.addColorStop(0, 'rgba(253, 224, 71, 0.52)');
  coneGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.28)');
  coneGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.arc(px, py, coneLen, angle - coneHalfAngle, angle + coneHalfAngle);
  ctx.closePath();
  ctx.fill();

  // Crisp center sightline tick extending slightly ahead of the arrow nose
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.65)';
  ctx.lineWidth = Math.max(1.2, cellSize * 0.08);
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px + Math.cos(angle) * cellSize * 1.15, py + Math.sin(angle) * cellSize * 1.15);
  ctx.stroke();
  ctx.restore();

  // Pass 3: Walls & Doors (N, E, S, W) — Open 2-way (cyan), 1-Way (amber), Locked/Sealed (crimson)
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (!devDebug && !state.explored.has(`${x},${y}`)) continue;
      const cx = ox + x * cellSize;
      const cy = oy + y * cellSize;
      const cell = state.geo.grid[y][x];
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
        ctx.lineWidth = isDoor
          ? Math.max(2.2, cellSize * 0.16)
          : Math.max(1.5, cellSize * 0.11);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
  }

  // Pass 4: Dev-only Objective / Exit Beacon (hidden in normal play!)
  const obj = SECTOR_OBJECTIVES[state.sector.eclKey];
  if (devDebug && obj && !objectiveCleared) {
    const bx = ox + (obj.x + 0.5) * cellSize;
    const by = oy + (obj.y + 0.5) * cellSize;
    const br = Math.max(4, cellSize * 0.32);
    ctx.save();
    ctx.fillStyle = 'rgba(52, 211, 153, 0.35)';
    ctx.beginPath();
    ctx.arc(bx, by, br * 1.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#34d399';
    ctx.strokeStyle = '#ecfdf5';
    ctx.lineWidth = 1.5;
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

  // Pass 5: Crisp, unmistakable Party Directional Arrow
  const r = Math.max(6, cellSize * 0.54);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);

  // Outer high-contrast dark halo + vivid gold arrowhead
  ctx.fillStyle = '#fde047';
  ctx.strokeStyle = '#020617';
  ctx.lineWidth = Math.max(2, cellSize * 0.12);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(r * 1.15, 0); // sharp nose pointing in facing direction
  ctx.lineTo(-r * 0.72, -r * 0.78);
  ctx.lineTo(-r * 0.32, 0);
  ctx.lineTo(-r * 0.72, r * 0.78);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bright white inner tip highlight for instant readability
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(r * 0.85, 0);
  ctx.lineTo(r * 0.08, -r * 0.24);
  ctx.lineTo(r * 0.08, r * 0.24);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Fullscreen map legend inside bottom margin
  if (fullScreen && h >= 200) {
    const legendItems: Array<{ color: string; label: string }> = [
      { color: '#38bdf8', label: 'OPEN DOOR' },
      { color: '#f59e0b', label: '1-WAY' },
      { color: '#f43f5e', label: 'LOCKED/SEALED' },
    ];
    if (devDebug) {
      legendItems.push({ color: '#facc15', label: 'EVENT (DEV)' });
      legendItems.push({ color: '#34d399', label: 'OBJ (DEV)' });
    }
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
