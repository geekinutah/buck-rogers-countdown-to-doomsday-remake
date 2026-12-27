import type { Character } from '../engine/types';
import { hdAssetUrl } from '../engine/assetUrl';

export const FEMALE_TINKER_PORTRAIT_ID = 36;
export const MAX_PORTRAIT_ID = 36;

export function resolveCharacterPortraitId(char: Pick<Character, 'raceId' | 'gender' | 'portraitId' | 'iconId'>): number {
  const raw = char.portraitId ?? char.iconId ?? 0;
  if (char.raceId === 5 && char.gender === 'female' && raw === 17) {
    return FEMALE_TINKER_PORTRAIT_ID;
  }
  return raw;
}

export function getPortraitUrl(portraitId: number): string {
  const idx = Math.max(0, Math.min(MAX_PORTRAIT_ID, Math.floor(portraitId || 0)));
  return hdAssetUrl(`/hd_assets/portraits/portrait_${String(idx).padStart(2, '0')}.png`);
}

export function getIconUrl(iconId: number, frame: 'ready' | 'action' = 'ready'): string {
  const idx = Math.max(0, Math.min(35, Math.floor(iconId || 0)));
  return hdAssetUrl(`/hd_assets/icons/icon_${String(idx).padStart(2, '0')}_${frame}.png`);
}

// Renders the 1-to-1 1988 Japanese Sci-Fi Anime OVA HD Portrait PNG (with crisp SVG fallback)
export function renderCharacterPortraitSvg(char: Character): string {
  const pid = resolveCharacterPortraitId(char);
  const imgUrl = getPortraitUrl(pid);
  const fallback = renderFallbackPortraitSvg(char);
  return `
    <div class="relative w-full h-full bg-slate-950 overflow-hidden">
      <img
        src="${imgUrl}"
        alt="${char.name}"
        loading="lazy"
        class="w-full h-full object-cover object-top block"
        onerror="this.style.display='none';this.nextElementSibling.style.display='block';"
      />
      <div style="display:none" class="w-full h-full">${fallback}</div>
    </div>
  `;
}

function renderFallbackPortraitSvg(char: Character): string {
  const t = char.portraitTheme;
  const hairVariant = t.hairStyle % 6;

  // Voluminous 1980s OVA hair silhouettes
  const hairBackPaths = [
    'M20,44 Q16,14 50,12 Q84,14 80,44 L84,72 Q68,66 50,68 Q32,66 16,72 Z', // feathered long
    'M24,42 Q22,12 50,11 Q78,12 76,42 L74,52 L26,52 Z', // retro pilot crop
    'M22,40 Q18,14 50,13 Q82,14 78,40 L82,62 L18,62 Z', // spiky mid
    'M18,46 Q18,12 50,10 Q82,12 82,46 L86,76 L14,76 Z', // voluminous wave
    'M25,40 Q25,15 50,14 Q75,15 75,40 L72,48 L28,48 Z', // sleek short
    'M22,42 Q20,16 50,16 Q80,16 78,42 L76,56 L24,56 Z', // desert scout
  ];

  const hairFrontPaths = [
    'M26,34 Q36,18 52,26 Q66,18 74,34 Q64,26 50,30 Q36,26 26,34 Z',
    'M26,32 Q42,16 62,22 Q72,24 74,32 Q58,24 26,32 Z',
    'M25,35 L36,22 L46,32 L58,20 L75,34 Q55,28 25,35 Z',
    'M24,36 Q38,16 52,25 Q68,17 76,36 Q60,26 50,29 Q38,26 24,36 Z',
    'M28,31 Q50,18 72,31 Q56,26 28,31 Z',
    'M26,34 Q46,20 74,34 Q52,27 26,34 Z',
  ];

  const isDesertOrTinker = char.raceId === 6 || char.raceId === 5;
  const earSvg =
    char.raceId === 6
      ? `<polygon points="24,42 15,38 24,48" fill="${t.skinTone}" stroke="#0b0f1a" stroke-width="2"/>
         <polygon points="76,42 85,38 76,48" fill="${t.skinTone}" stroke="#0b0f1a" stroke-width="2"/>`
      : '';

  return `
<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" class="w-full h-full block">
  <defs>
    <linearGradient id="bg_${char.uid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1530"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="suit_${char.uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${t.suitPrimary}"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
  </defs>
  <!-- Retro OVA star/grid backdrop -->
  <rect width="100" height="100" fill="url(#bg_${char.uid})"/>
  <path d="M0,78 L100,78 M0,20 L100,20" stroke="${t.visorAccent}" stroke-opacity="0.22" stroke-width="1"/>
  <circle cx="82" cy="18" r="9" fill="${t.visorAccent}" fill-opacity="0.14"/>

  <!-- Hair Back -->
  <path d="${hairBackPaths[hairVariant]}" fill="${t.hairColor}" stroke="#0b0f1a" stroke-width="2.4" stroke-linejoin="round"/>

  <!-- Tailored NEO Flight Suit Shoulders & Collar -->
  <path d="M10,100 L16,74 Q32,65 50,66 Q68,65 84,74 L90,100 Z" fill="url(#suit_${char.uid})" stroke="#0b0f1a" stroke-width="2.6"/>
  <!-- White cropped tactical jacket lapels + gold piping -->
  <path d="M22,100 L26,73 L44,78 L42,100 Z" fill="#f8fafc" stroke="#0b0f1a" stroke-width="2"/>
  <path d="M78,100 L74,73 L56,78 L58,100 Z" fill="#f8fafc" stroke="#0b0f1a" stroke-width="2"/>
  <path d="M26,73 L44,78 M74,73 L56,78 M32,86 L42,86 M58,86 L68,86" stroke="${t.suitTrim}" stroke-width="2.4" stroke-linecap="round"/>
  <!-- NEO brass collar badge -->
  <polygon points="50,74 55,80 50,86 45,80" fill="${t.suitTrim}" stroke="#0b0f1a" stroke-width="1.5"/>

  <!-- Neck & Head (cel-shaded) -->
  <rect x="43" y="56" width="14" height="14" rx="4" fill="${t.skinTone}" stroke="#0b0f1a" stroke-width="2"/>
  ${earSvg}
  <path d="M28,36 Q28,62 50,65 Q72,62 72,36 Q72,20 50,20 Q28,20 28,36 Z" fill="${t.skinTone}" stroke="#0b0f1a" stroke-width="2.4"/>
  <!-- Cel shadow on cheek -->
  <path d="M56,26 Q70,34 68,52 Q61,61 50,63 Q64,56 64,38 Z" fill="#000000" fill-opacity="0.11"/>

  <!-- 1988 Anime Eyes & Brows -->
  <path d="M35,37 Q40,34 45,36" stroke="#0b0f1a" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path d="M55,36 Q60,34 65,37" stroke="#0b0f1a" stroke-width="2" fill="none" stroke-linecap="round"/>
  <ellipse cx="40" cy="43" rx="4.2" ry="3.2" fill="#ffffff" stroke="#0b0f1a" stroke-width="1.8"/>
  <ellipse cx="60" cy="43" rx="4.2" ry="3.2" fill="#ffffff" stroke="#0b0f1a" stroke-width="1.8"/>
  <circle cx="40.5" cy="43" r="2.2" fill="${t.visorAccent}"/>
  <circle cx="59.5" cy="43" r="2.2" fill="${t.visorAccent}"/>
  <circle cx="41.4" cy="42" r="0.9" fill="#ffffff"/>
  <circle cx="60.4" cy="42" r="0.9" fill="#ffffff"/>
  <!-- Nose & confident OVA smirk -->
  <path d="M49,46 L48,50 L51,51" stroke="#0b0f1a" stroke-width="1.5" fill="none" stroke-linecap="round"/>
  <path d="M44,56 Q50,59 57,55" stroke="#0b0f1a" stroke-width="1.8" fill="none" stroke-linecap="round"/>

  <!-- Hair Bangs -->
  <path d="${hairFrontPaths[hairVariant]}" fill="${t.hairColor}" stroke="#0b0f1a" stroke-width="2.2" stroke-linejoin="round"/>

  <!-- Tactical Comms Headset & Mic Boom (or Amber Goggles for Tinker/Desert Runner) -->
  ${
    isDesertOrTinker
      ? `<rect x="31" y="25" width="16" height="9" rx="4" fill="#f59e0b" fill-opacity="0.85" stroke="#0b0f1a" stroke-width="1.8"/>
         <rect x="53" y="25" width="16" height="9" rx="4" fill="#f59e0b" fill-opacity="0.85" stroke="#0b0f1a" stroke-width="1.8"/>
         <line x1="47" y1="29" x2="53" y2="29" stroke="#0b0f1a" stroke-width="2"/>`
      : `<path d="M24,38 Q24,14 50,14 Q76,14 76,38" fill="none" stroke="#334155" stroke-width="3"/>
         <rect x="71" y="37" width="8" height="13" rx="3" fill="#1e293b" stroke="${t.suitTrim}" stroke-width="1.6"/>
         <path d="M74,49 Q69,56 58,56" fill="none" stroke="#0b0f1a" stroke-width="2"/>
         <circle cx="57" cy="56" r="2" fill="${t.visorAccent}"/>`
  }

  <!-- Subtle ink border -->
  <rect x="1.5" y="1.5" width="97" height="97" fill="none" stroke="${t.suitTrim}" stroke-opacity="0.65" stroke-width="2"/>
</svg>`;
}
