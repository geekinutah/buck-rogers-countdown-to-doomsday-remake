import type {
  CpicManifestData,
  CutsceneBeatsData,
  CutsceneManifest,
  DialogueLine,
  DialogueLinesData,
  DungeonEncountersData,
  EclBlock,
  EclChoicesData,
  GameDataBundle,
  ItemsData,
  MapsData,
  MonsterRecord,
  MusicData,
  PicAnimationsData,
  RulesData,
  SectorEventsData,
  ShipsData,
  SpeakersData,
  VoiceManifestData,
} from './types';
import type { DoorEventsData } from './eclDoorEvents';
import type { EclBytecodeBundle } from './eclVm';

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load ${url}: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

async function fetchOptionalJson<T>(url: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(url);
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

export async function loadGameData(): Promise<GameDataBundle> {
  const [
    rules,
    items,
    monsters,
    ships,
    maps,
    eventTrees,
    music,
    cutscenes,
    dialogueLines,
    speakers,
    cutsceneBeats,
    dungeonEncounters,
    picAnimations,
    voiceManifest,
    sectorEvents,
    doorEvents,
    eclChoices,
    eclBytecode,
    cpicManifest,
  ] = await Promise.all([
    fetchJson<RulesData>('/data/rules.json'),
    fetchJson<ItemsData>('/data/items.json'),
    fetchJson<MonsterRecord[]>('/data/monsters.json'),
    fetchJson<ShipsData>('/data/ships.json'),
    fetchJson<MapsData>('/data/maps.json'),
    fetchJson<Record<string, EclBlock>>('/data/event_trees.json'),
    fetchJson<MusicData>('/data/music.json'),
    fetchJson<CutsceneManifest>('/data/cutscenes_manifest.json'),
    fetchJson<DialogueLinesData>('/data/dialogue_lines.json'),
    fetchJson<SpeakersData>('/data/speakers.json'),
    fetchJson<CutsceneBeatsData>('/data/cutscene_beats.json'),
    fetchJson<DungeonEncountersData>('/data/dungeon_encounters.json'),
    fetchJson<PicAnimationsData>('/data/pic_animations.json'),
    fetchOptionalJson<VoiceManifestData>('/data/voice_manifest.json', {
      schema_version: '1.0.0',
      model: 'gemini-3.8-flash-tts',
      line_count: 0,
      lines: {},
    }),
    fetchOptionalJson<SectorEventsData>('/data/sector_events.json', {
      schemaVersion: '1.0.0',
      sectors: {},
    }),
    fetchOptionalJson<DoorEventsData>('/data/door_events.json', {
      version: 1,
      rules: {},
      staticOneWayCount: 0,
    }),
    fetchOptionalJson<EclChoicesData>('/data/ecl_choices.json', {
      schemaVersion: 1,
      source: 'none',
      sectors: {},
    }),
    fetchOptionalJson<EclBytecodeBundle>('/data/ecl_bytecode.json', {
      schemaVersion: '1.0.0',
      blockCount: 0,
      totalBytes: 0,
      byBlockId: {},
      blocks: {},
    }),
    fetchOptionalJson<CpicManifestData>('/data/cpic_manifest.json', {
      entries: {},
      monsterDefaultCpic: {},
    }),
  ]);

  // Attach authentic 1990 CPIC default combat icon key to every MonsterRecord
  for (const m of monsters) {
    const defKey = cpicManifest.monsterDefaultCpic[String(m.id)];
    if (defKey && cpicManifest.entries[defKey]) {
      m.cpicKey = defKey;
    }
  }

  const dialogueLineById = new Map<string, DialogueLine>();
  for (const line of dialogueLines.lines) {
    dialogueLineById.set(line.id, line);
  }

  return {
    rules,
    items,
    monsters,
    ships,
    maps,
    eventTrees,
    music,
    cutscenes,
    dialogueLines,
    speakers,
    cutsceneBeats,
    dialogueLineById,
    dungeonEncounters,
    picAnimations,
    voiceManifest,
    sectorEvents,
    doorEvents,
    eclChoices,
    eclBytecode,
    cpicManifest,
  };
}
