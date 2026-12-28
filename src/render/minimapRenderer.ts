import type { ExplorationState } from '../engine/eclRunner';
import { SECTOR_OBJECTIVES } from '../engine/campaignState';
import { isDerelictSector } from '../engine/derelictShipRuntime';
import {
  getActiveRegionId,
  getMinimapTileIcon,
  getSectorFloorPartition,
  resolveEffectiveDoorBarrier,
} from '../engine/sectorFloorMaps';

export interface MinimapRegionView {
  activeRegion: number;
  viewRegion?: number;
  geoId?: number;
  /** Optional custom banner label for the active region (e.g. ECL3_B50 live VM level 1..15) */
  activeBannerLabel?: string;
}

// Mode 2: Real-Time 2D Top-Down Tactical Minimap (renders onto HUD canvas & Tab-toggleable fullscreen canvas)
export function renderTacticalMinimap(
  canvas: HTMLCanvasElement,
  state: ExplorationState,
  fullScreen = false,
  objectiveCleared = false,
  devDebug = false,
  regionView?: MinimapRegionView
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

  const eclKey = state.sector.eclKey;
  const geoId = regionView?.geoId ?? state.activeGeoId ?? state.sector.geoId;
  const partition = getSectorFloorPartition(eclKey, state.geo, geoId);
  const isMulti = partition !== null;
  const isDerelict = isDerelictSector(eclKey);

  const activeRegion = isMulti
    ? (regionView?.activeRegion ?? getActiveRegionId(eclKey, state.geo, state.x, state.y, geoId))
    : 0;
  const viewRegion = isMulti ? (regionView?.viewRegion ?? activeRegion) : 0;

  // For all packed multi-floor / multi-deck / multi-pod GEOs (Acts 2..6), isolate and zoom cleanly
  // onto ONLY the selected region so physically stacked floors never bleed across shared walls.
  let viewMinX = 0;
  let viewMinY = 0;
  let cols = 16;
  let rows = 16;

  if (partition) {
    const meta = partition.getRegionMeta(viewRegion);
    const bw = meta.maxX - meta.minX + 1;
    const bh = meta.maxY - meta.minY + 1;
    const span = Math.max(6, bw, bh);
    cols = span;
    rows = span;
    viewMinX = meta.minX - Math.floor((span - bw) / 2);
    viewMinY = meta.minY - Math.floor((span - bh) / 2);
  }

  const headerH = isMulti ? (fullScreen ? 26 : Math.round(18 * scale)) : 0;
  const topPad = (fullScreen ? 26 : Math.round(14 * scale)) + headerH;
  const sidePad = fullScreen ? 26 : Math.round(14 * scale);
  const bottomPad = fullScreen ? 34 : Math.round(14 * scale);
  const cellSize = Math.floor(
    Math.min((w - sidePad * 2) / cols, (h - topPad - bottomPad) / rows)
  );
  const gridW = cellSize * cols;
  const gridH = cellSize * rows;
  const ox = Math.floor((w - gridW) / 2);
  const oy = Math.floor(topPad + (h - topPad - bottomPad - gridH) / 2);

  // Region header banner for multi-floor / multi-deck / multi-pod sectors
  if (partition) {
    const isViewingOther = viewRegion !== activeRegion;
    const viewMeta = partition.getRegionMeta(viewRegion);
    const activeMeta = partition.getRegionMeta(activeRegion);
    const label = !isViewingOther && regionView?.activeBannerLabel
      ? regionView.activeBannerLabel
      : viewMeta.label;
    ctx.save();
    ctx.fillStyle = isViewingOther ? 'rgba(14, 116, 144, 0.35)' : 'rgba(251, 191, 36, 0.14)';
    ctx.fillRect(0, 0, w, headerH + Math.round(3 * scale));
    ctx.strokeStyle = isViewingOther ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 191, 36, 0.38)';
    ctx.lineWidth = Math.max(1, 0.8 * scale);
    ctx.beginPath();
    ctx.moveTo(0, headerH + Math.round(3 * scale));
    ctx.lineTo(w, headerH + Math.round(3 * scale));
    ctx.stroke();

    const fontPx = fullScreen ? 13 : Math.max(10, Math.round(7.6 * scale));
    ctx.font = `bold ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isViewingOther ? '#7dd3fc' : '#fde047';
    const bannerText = isViewingOther
      ? `${label}  (SQUAD: ${activeMeta.shortLabel})`
      : label;
    ctx.fillText(bannerText, w / 2, (headerH + Math.round(3 * scale)) / 2, w - 12);
    ctx.restore();
  }

  // Subtle radar grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = Math.max(1, Math.round(0.6 * scale));
  for (let i = 0; i <= cols; i++) {
    ctx.beginPath();
    ctx.moveTo(ox + i * cellSize, oy);
    ctx.lineTo(ox + i * cellSize, oy + gridH);
    ctx.stroke();
  }
  for (let j = 0; j <= rows; j++) {
    ctx.beginPath();
    ctx.moveTo(ox, oy + j * cellSize);
    ctx.lineTo(ox + gridW, oy + j * cellSize);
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

  const cellInViewRegion = (gx: number, gy: number): boolean => {
    if (gx < 0 || gx >= 16 || gy < 0 || gy >= 16) return false;
    if (!partition) return true;
    return partition.getRegionForCell(gx, gy) === viewRegion;
  };

  let sawVerticalIcon = false;
  let sawAirshaftIcon = false;

  // Pass 1: Authentic OG-style full map reveal (no fog of war; dark void only outside active floor/region)
  for (let gy = viewMinY; gy < viewMinY + rows; gy++) {
    for (let gx = viewMinX; gx < viewMinX + cols; gx++) {
      const cx = ox + (gx - viewMinX) * cellSize;
      const cy = oy + (gy - viewMinY) * cellSize;

      if (!cellInViewRegion(gx, gy)) {
        // Hull exterior / another stacked floor — keep clearly dark void so active floor silhouette is unmistakable
        ctx.fillStyle = 'rgba(3, 7, 16, 0.96)';
        ctx.fillRect(cx + 0.5, cy + 0.5, cellSize - 1, cellSize - 1);
        continue;
      }

      const cell = state.geo.grid[gy][gx];

      // Blueprint tactical floor
      ctx.fillStyle = 'rgba(30, 64, 150, 0.44)';
      ctx.fillRect(cx + 1, cy + 1, cellSize - 2, cellSize - 2);

      // Mark vertical transit & docking landmarks cleanly across all acts
      const icon = getMinimapTileIcon(eclKey, gx, gy, cell.event ?? 0);
      if (icon === 'ladder' || icon === 'lift') {
        sawVerticalIcon = true;
        ctx.fillStyle = 'rgba(251, 191, 36, 0.2)';
        ctx.fillRect(cx + 2, cy + 2, cellSize - 4, cellSize - 4);
        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.font = `bold ${Math.max(10, Math.round(cellSize * 0.48))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⇅', cx + cellSize / 2, cy + cellSize / 2 + 1);
        ctx.restore();
      } else if (icon === 'airshaft') {
        sawAirshaftIcon = true;
        ctx.fillStyle = 'rgba(34, 211, 238, 0.2)';
        ctx.fillRect(cx + 2, cy + 2, cellSize - 4, cellSize - 4);
        ctx.save();
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = Math.max(1.2, cellSize * 0.06);
        const pad = Math.max(4, cellSize * 0.24);
        ctx.strokeRect(cx + pad, cy + pad, cellSize - pad * 2, cellSize - pad * 2);
        for (let s = 1; s <= 2; s++) {
          const sy = cy + pad + ((cellSize - pad * 2) * s) / 3;
          ctx.beginPath();
          ctx.moveTo(cx + pad + 2, sy);
          ctx.lineTo(cx + cellSize - pad - 2, sy);
          ctx.stroke();
        }
        ctx.restore();
      } else if (icon === 'airlock') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
        ctx.fillRect(cx + 2, cy + 2, cellSize - 4, cellSize - 4);
        ctx.save();
        ctx.fillStyle = '#7dd3fc';
        ctx.font = `bold ${Math.max(10, Math.round(cellSize * 0.44))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⇄', cx + cellSize / 2, cy + cellSize / 2 + 1);
        ctx.restore();
      }

      // Dev-only ECL event trigger dots (hidden in normal play!)
      if (devDebug && cell.event > 0) {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.beginPath();
        ctx.arc(
          cx + cellSize / 2,
          cy + cellSize / 2,
          Math.max(2, cellSize * 0.12),
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
  }

  // Pass 2: Directional Vision Cone (only when viewing the region the squad is currently in!)
  const showParty = !isMulti || viewRegion === activeRegion;
  const px = ox + (state.x - viewMinX + 0.5) * cellSize;
  const py = oy + (state.y - viewMinY + 0.5) * cellSize;
  const angle = (state.facing - 1) * (Math.PI / 2); // 0=N -> -pi/2, 1=E -> 0, 2=S -> pi/2, 3=W -> pi

  if (showParty) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, gridW, gridH);
    ctx.clip();

    // Highlight squad's current tile softly
    ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
    ctx.fillRect(
      ox + (state.x - viewMinX) * cellSize + 1,
      oy + (state.y - viewMinY) * cellSize + 1,
      cellSize - 2,
      cellSize - 2
    );

    // Translucent directional vision wedge projecting ahead
    const coneLen = cellSize * (cols <= 10 ? 1.85 : 2.4);
    const coneHalfAngle = 0.56;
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
    ctx.lineWidth = Math.max(1.2, cellSize * 0.06);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + Math.cos(angle) * cellSize * 0.9, py + Math.sin(angle) * cellSize * 0.9);
    ctx.stroke();
    ctx.restore();
  }

  // Pass 3: Walls & Doors (N, E, S, W) — Open 2-way (cyan), 1-Way (amber), Locked/Sealed (crimson)
  for (let gy = viewMinY; gy < viewMinY + rows; gy++) {
    for (let gx = viewMinX; gx < viewMinX + cols; gx++) {
      if (!cellInViewRegion(gx, gy)) continue;
      const cx = ox + (gx - viewMinX) * cellSize;
      const cy = oy + (gy - viewMinY) * cellSize;
      const cell = state.geo.grid[gy][gx];
      const sides: Array<[number, number, number, number, number, number, number]> = [
        [0, 0, -1, cx, cy, cx + cellSize, cy], // N
        [1, 1, 0, cx + cellSize, cy, cx + cellSize, cy + cellSize], // E
        [2, 0, 1, cx, cy + cellSize, cx + cellSize, cy + cellSize], // S
        [3, -1, 0, cx, cy, cx, cy + cellSize], // W
      ];
      for (const [d, dx, dy, x1, y1, x2, y2] of sides) {
        const wId = cell.walls[d];
        if (wId === 0) continue;
        const nx = gx + dx;
        const ny = gy + dy;
        const neighbor =
          nx >= 0 && nx < state.geo.width && ny >= 0 && ny < state.geo.height
            ? state.geo.grid[ny]?.[nx]
            : undefined;
        const rawB = cell.barriers[d] ?? 0;
        const oppWId = neighbor ? (neighbor.walls[(d + 2) % 4] ?? 0) : 0;
        const rawOppB = neighbor ? (neighbor.barriers[(d + 2) % 4] ?? 0) : 0;
        const b = resolveEffectiveDoorBarrier(eclKey, wId, rawB);
        const oppB = neighbor ? resolveEffectiveDoorBarrier(eclKey, oppWId, rawOppB) : 0;

        // If this edge separates the current region from another packed region:
        // draw hard walls (rawB === 0 && b === 0) as solid hull bulkhead,
        // but keep genuine passable doorways (rawB === 1, e.g. GEO4#66 canyon blast door or GEO3#50 airlock) cyan!
        const isRegionBoundary = isMulti && !cellInViewRegion(nx, ny);
        const isPassableCrossRegionDoor = isRegionBoundary && rawB === 1;
        const isAirshaftVentFace =
          isDerelict &&
          !isRegionBoundary &&
          ((cell.event & 63) === 5 || (cell.event & 63) === 6) &&
          wId === 5 &&
          neighbor &&
          (((neighbor.event & 63) === 5) || ((neighbor.event & 63) === 6));

        let strokeColor = '#e2e8f0';
        let isDoor = false;
        if (isPassableCrossRegionDoor) {
          strokeColor = '#22d3ee'; // Passable transit doorway into adjacent wing/pod
          isDoor = true;
        } else if (isRegionBoundary) {
          strokeColor = '#f8fafc';
        } else if (isAirshaftVentFace) {
          strokeColor = '#22d3ee'; // Passable vent hatch into airshaft
          isDoor = true;
        } else if (b === 1 && oppB === 1) {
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
          ? Math.max(2.4, Math.min(5, cellSize * 0.14))
          : isRegionBoundary
          ? Math.max(2.0, Math.min(4.2, cellSize * 0.11))
          : Math.max(1.5, Math.min(3.5, cellSize * 0.09));
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
  }

  // Pass 4: Dev-only Objective / Exit Beacon (hidden in normal play!)
  const obj = SECTOR_OBJECTIVES[eclKey];
  if (devDebug && obj && !objectiveCleared && cellInViewRegion(obj.x, obj.y)) {
    const bx = ox + (obj.x - viewMinX + 0.5) * cellSize;
    const by = oy + (obj.y - viewMinY + 0.5) * cellSize;
    const br = Math.max(4, Math.min(12, cellSize * 0.28));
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
  if (showParty) {
    const r = Math.max(6, Math.min(20, cellSize * (cols <= 10 ? 0.34 : 0.52)));
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);

    // Outer high-contrast dark halo + vivid gold arrowhead
    ctx.fillStyle = '#fde047';
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = Math.max(2, r * 0.22);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(r * 1.15, 0);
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
  }

  // Fullscreen map legend inside bottom margin
  if (fullScreen && h >= 200) {
    const legendItems: Array<{ color: string; label: string }> = [
      { color: '#38bdf8', label: 'OPEN DOOR' },
      { color: '#f59e0b', label: '1-WAY' },
      { color: '#f43f5e', label: 'LOCKED/SEALED' },
    ];
    if (isDerelict || sawVerticalIcon) {
      legendItems.push({ color: '#fbbf24', label: isDerelict ? '⇅ LADDER' : '⇅ LIFT' });
    }
    if (isDerelict || sawAirshaftIcon) {
      legendItems.push({ color: '#22d3ee', label: '▦ AIRSHAFT' });
    }
    if (devDebug) {
      legendItems.push({ color: '#facc15', label: 'EVENT (DEV)' });
      legendItems.push({ color: '#34d399', label: 'OBJ (DEV)' });
    }
    ctx.save();
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    const ly = h - 13;
    const itemWidths = legendItems.map((it) => 16 + ctx.measureText(it.label).width);
    const gap = 12;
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
