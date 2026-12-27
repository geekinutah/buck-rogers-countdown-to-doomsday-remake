// Core TypeScript types matching parsed .DAX schemas + 1988 Anime OVA Remake state

export type GameplayMode =
  | 'title'
  | 'party_create'
  | 'explore_3d'
  | 'combat_iso'
  | 'space_combat';

export type Direction = 0 | 1 | 2 | 3; // 0=N, 1=E, 2=S, 3=W

export interface RaceDef {
  id: number;
  name: string;
  playable: boolean;
  statAdjust: number[]; // [STR, DEX, CON, INT, WIS, CHA, TCH]
  baseMove: number;
  allowedCareers: number[];
  saveAdjust: number[];
  unarmedOverride?: { rolls: number; dice: number; bonus: number };
}

export interface CareerDef {
  id: number;
  name: string;
  playable: boolean;
  hitDie: number;
  statMins: number[];
  baseCombatByLevel: number[];
  xpTable: number[];
  careerSkills: number[];
  bonusSkills?: number[];
  exclusiveSkills?: number[];
  weaponSpecialization?: boolean;
  startingIcons?: { male: number; female: number };
}

export interface SkillDef {
  id: number;
  name: string;
  offered: boolean;
  ability: 'TCH' | 'INT' | 'DEX' | 'CHA' | 'WIS';
}

export interface ShipWeaponDef {
  id: number;
  name: string;
  short: string;
  range: number;
  damage: number;
  targetBonus: number;
  reloadSize: number;
  infiniteAmmo: boolean;
}

export interface RulesData {
  version: string;
  partySize: { min: number; max: number; maxWithNpcs: number };
  races: RaceDef[];
  careers: CareerDef[];
  baseSaves: number[];
  abilityTables: {
    conLevelBonus: number[];
    dexArmorAdj: number[];
    dexMissileAdj: number[];
    strToHitAdj: number[];
    strDamageAdj: number[];
    weightAllowance: number[];
  };
  skills: SkillDef[];
  skillPrerequisites: Record<
    string,
    Array<{ skill: number; gt: number }> | { any: Array<{ skill: number; gt: number }> }
  >;
  spaceCombat: {
    systems: string[];
    systemHitChances: number[];
    repairSkills: Array<number | null>;
    repairDice: number[];
    enemyXp: number[];
    weapons: ShipWeaponDef[];
  };
  shops: Record<string, number[]>;
  eclSoundCommands: number[];
}

export interface ItemTypeDef {
  id: number;
  slot: number;
  slotName: string;
  attacksPerTwoRounds: number;
  weaponClassOrArmor: number;
  weaponClassName?: string;
  armorBonus?: number;
  isHeavy: boolean;
  diceCount: number;
  diceSides: number;
  damageBonus: number;
  range: number;
  isConsumable: boolean;
}

export interface ItemTemplate {
  id: number;
  itemType: number;
  name: string;
  displayName?: string;
  nameIds: number[];
  plus: number;
  saveBonus: number;
  flags: number;
  readied: boolean;
  notTreasure: boolean;
  ammoClip: boolean;
  weight: number;
  quantity: number;
  value: number;
  special: number[];
}

export interface ItemsData {
  itemTypes: ItemTypeDef[];
  templates: ItemTemplate[];
}

export interface CharacterEffect {
  effectId: number;
  duration: number; // minutes (0 = permanent)
  strength: number;
  callsOnRemove: boolean;
}

export interface Character {
  uid: string;
  name: string;
  gender: 'male' | 'female';
  raceId: number;
  careerId: number;
  level: number;
  abilities: [number, number, number, number, number, number, number]; // STR..TCH
  saves: number[]; // 8 save thresholds
  hpMax: number;
  hpCurrent: number;
  negativeHp: number; // T3-04 fix: accumulated overkill past 0 HP
  xp: number;
  credits: number;
  baseMove: number;
  baseAC: number;
  iconId: number; // 0..35 from CHARS.DAX (Ready = iconId, Action = 0x80 + iconId)
  cpicKey?: string; // Authentic monster/NPC CPIC sprite key ("<dataSet>_<picId>")
  portraitId: number; // 0..35 matching 1988 Anime OVA portrait
  portraitTheme: PortraitStyle;
  skills: Record<number, number>; // skillId -> allocated pts
  weaponSpecializations: number[]; // itemType IDs
  inventory: ItemTemplate[];
  stash: ItemTemplate[]; // T2-01/T2-02: stored independently of inventory
  effects: CharacterEffect[];
  status:
    | 'Okay'
    | 'Dead'
    | 'Dying'
    | 'Unconscious'
    | 'Comatose'
    | 'Fled'
    | 'Poisoned'
    | 'Dodging'
    | 'Sprinting'
    | 'FailedZeroG'
    | 'UsingJetpack';
  side: 0 | 1; // 0 = party, 1 = hostile
  isNpc?: boolean;
  isCompanion?: boolean;
  xpAward?: number;
}

export interface PortraitStyle {
  suitPrimary: string;
  suitTrim: string;
  hairColor: string;
  skinTone: string;
  visorAccent: string;
  callsign: string;
  hairStyle: number;
}

export interface MonsterRecord {
  id: number;
  name: string;
  race: number;
  raceName: string;
  career: number;
  careerName: string;
  level: number;
  abilities: number[];
  saves: number[];
  hpMax: number;
  hpCurrent: number;
  baseCombat: number;
  baseAC: number;
  baseMove: number;
  iconDim: number;
  iconId: number;
  cpicKey?: string;
  unarmed: Array<{ rof2: number; rolls: number; dice: number; bonus: number }>;
  armorFlags: number;
  xpAward: number;
  credits: number;
  side: number;
  isCompanion: boolean;
  npcByte: number;
  skills: Record<string, number>;
  gear: ItemTemplate[];
  effects: CharacterEffect[];
}

export interface ShipWeaponSlot {
  slot: number;
  mount: 'pilot' | 'crew';
  weaponId: number;
  weaponName: string;
  maxStatus: number;
  status: number;
  ammo: number;
  reloads: number;
}

export interface ShipRecord {
  blockId: number;
  name: string;
  shipType: number;
  shipTypeName: string;
  race: number;
  tonnage: number;
  length: number;
  width: number;
  cargo: number;
  crew: number;
  armorClass: number;
  pilotSkill: number;
  repairSkill: number;
  gunneryValue: number;
  baseSpeed: number;
  reaction: number;
  maneuver: number;
  systems: Record<string, { current: number; max: number }>;
  weapons: ShipWeaponSlot[];
}

export interface ShipsData {
  partyShip: ShipRecord;
  enemyShips: ShipRecord[];
}

export interface GeoCell {
  walls: [number, number, number, number]; // N, E, S, W wall type (0..15)
  barriers: [number, number, number, number]; // N, E, S, W 2-bit barrier (1 = passable door)
  event: number;
  altBackdrop: boolean;
}

export interface GeoMap {
  dataSet: number;
  geoId: number;
  width: number;
  height: number;
  doorSides: number;
  uniqueEventIds: number[];
  grid: GeoCell[][];
}

export type MapsData = Record<
  string,
  {
    geoBlocks: Record<string, GeoMap>;
    wallDefIds: number[];
  }
>;

export interface EclOperand {
  type: number;
  kind: string;
  val?: number;
  word?: number;
  addr?: number;
  text?: string;
}

export interface EclInstruction {
  addr: number;
  op: number;
  mnemonic: string;
  args: EclOperand[];
  size: number;
}

export interface EclBlock {
  dataSet: number;
  blockId: number;
  rawSize: number;
  entryPoints: {
    preInput: string;
    lookOrStep: string;
    move: string;
    rest: string;
    init: string;
  };
  instructionCount: number;
  triggers: {
    geoLoads: Array<{ addr: string; geoId: number | null }>;
    areaKindWrites: Array<{ addr: string; areaKind: number | null }>;
    pictures: Array<{ addr: string; op: string; mode?: number | null; picId: number | null; archive: string }>;
    logbooks: Array<{ addr: string; entryNum: number | null }>;
    combats: Array<{ addr: string; solo: boolean }>;
    monstersSpawned: Array<{ addr: string; monsterId: number | null; count: number | null; cpicId: number | null }>;
    spaceCombats: Array<{ addr: string; enemyShipType: number | null; pilotSkill: number | null; gunneryThac0: number | null }>;
    eclTransitions: Array<{ addr: string; targetEcl: number | null }>;
    mapEventChecks: Array<{ addr: string; mapEventId: number | null }>;
  };
  instructions: EclInstruction[];
}

export interface MusicInstrument {
  fixedChannel: number;
  modChar: number;
  carChar: number;
  modLevel: number;
  carLevel: number;
  modAD: number;
  carAD: number;
  modSR: number;
  carSR: number;
  feedbackAlg: number;
}

export interface MusicEvent {
  t: 'note' | 'rest' | 'prog' | 'vel';
  n?: number;
  d?: number;
  v?: number;
}

export interface MusicTrack {
  blockId: number;
  tempo: number;
  tickDiv: number;
  initialVelocity: number;
  voiceCount: number;
  instruments: MusicInstrument[];
  voices: Array<{ voice: number; eventCount: number; events: MusicEvent[] }>;
}

export interface MusicData {
  tracks: Record<string, MusicTrack>;
}

export interface CutsceneEntry {
  id: string;
  title: string;
  type: 'world_or_npc' | 'involves_party';
  involves_party: boolean;
  approval_status: string;
  party_staging_choice?: string | null;
  render_mode?: string;
  staging_note?: string;
  trigger: {
    ecl?: string;
    addr?: string;
    dax_asset?: string;
    source?: string;
    opcode?: string;
    mode?: number;
    music_track?: string;
  };
  duration_sec: number;
  output_file: string;
  ingredients: string[];
  flow_prompt: string;
}

export interface CutsceneManifest {
  schema_version: string;
  art_style_bible: {
    reference_dossier: string;
    wilma_reference: string;
    style_prompt_prefix: string;
  };
  cutscenes: CutsceneEntry[];
}

export interface DialoguePicture {
  archive: string;
  pic_id: number;
  mode: number | null;
  kind: 'bigpic' | 'hologram' | 'portrait' | 'scene_still' | 'shared_pic' | 'none';
  key: string | null;
}

export interface DialogueLine {
  id: string;
  ecl: string;
  addr: string;
  op: 'PRINT' | 'PRINT_CLEAR' | 'LOGBOOK';
  text_kind: string;
  text: string | null;
  picture: DialoguePicture | null;
  picture_keys: string[];
  picture_load_id: string | null;
  picture_load_ids: string[];
  entry_vectors: string[];
  sprite_id: number | null;
  word_count: number;
  speaker: string;
  voice: 'narrator' | 'character' | 'hologram' | 'logbook' | 'unknown';
  confidence: 'high' | 'medium' | 'low';
  evidence: string;
  /** Optional runtime-stitched voice clips (e.g., literal prefix + dynamic spoken number + suffix) */
  dynamicClips?: VoiceClipRef[];
  dynamicPauseMs?: number;
}

export interface DialogueLinesData {
  schema_version: string;
  line_count: number;
  lines: DialogueLine[];
}

export interface SpeakerRecord {
  speaker: string;
  line_count: number;
  voices: Record<string, number>;
  line_ids: string[];
}

export interface SpeakersData {
  schema_version: string;
  portrait_bindings: Record<string, string>;
  unbound_face_portraits: Array<{ picture_key: string; load_ids: string[]; line_ids: string[] }>;
  speaker_count: number;
  speakers: SpeakerRecord[];
}

export interface PictureLoadRecord {
  id: string;
  ecl: string;
  addr: string;
  op: string;
  picture_key: string | null;
  picture_kind: string;
  entry_vectors: string[];
  map_events: number[];
  map_event_exclusive: boolean;
  facing: number[];
  facing_exclusive: boolean;
  geo_id: number | null;
  squares: Array<{ x: number; y: number }>;
  one_shot: { flag_addr: string; mask: number } | null;
  line_ids: string[];
  conditional_line_ids: string[];
}

export interface PictureSequenceRecord {
  id: string;
  ecl: string;
  start_addr: string;
  end_addr: string;
  picture_key: string | null;
  picture_kind: string;
  speakers: string[];
  voices: string[];
  line_ids: string[];
  cutscene_candidate: boolean;
  line_count: number;
  speaker_change_count: number;
}

export interface CutsceneBeatRecord {
  id: string;
  ecl: string;
  start_addr: string;
  end_addr: string;
  picture_key: string | null;
  picture_kind: string;
  speaker: string;
  voice: string;
  cutscene_candidate: boolean;
  line_ids: string[];
  line_count: number;
  word_count: number;
}

export interface CutsceneBeatsData {
  schema_version: string;
  beat_count: number;
  cutscene_candidate_count: number;
  picture_load_count: number;
  picture_loads: PictureLoadRecord[];
  picture_sequence_count: number;
  picture_sequences: PictureSequenceRecord[];
  beats: CutsceneBeatRecord[];
}

export interface CanonicalCorridorSprite {
  id: string;
  primary_key: string;
  aliases: string[];
  ova_sprite_url: string;
}

export interface DungeonEncounterRecord {
  id: string;
  ecl: string;
  data_set: number;
  geo_id: number | null;
  addr: string;
  sprite_id: number | null;
  sprite_key: string | null;
  canonical_sprite: string | null;
  max_dist: number | null;
  closeup_pic_id: number | null;
  closeup_pic_key: string | null;
  approach_mask: number | null;
  advance_steps: number;
  delay_ops: number;
  entry_vectors: string[];
  map_events: number[];
  facing: number[];
  squares: Array<{ x: number; y: number }>;
}

export interface DungeonEncountersData {
  schema_version: string;
  total_sprit_blocks: number;
  unique_canonical_sprites: number;
  sprite_to_canonical: Record<string, string>;
  canonical_sprites: CanonicalCorridorSprite[];
  encounter_count: number;
  approach_encounter_count: number;
  encounters: DungeonEncounterRecord[];
}

export interface PicAnimationRecord {
  picture_key: string;
  safe_id: string;
  frame_count: number;
  base: number;
  loop_start: number;
  delays_ds: number[];
  og_frame_urls: string[];
}

export interface PicAnimationsData {
  schema_version: string;
  multiframe_count: number;
  animations: Record<string, PicAnimationRecord>;
}

export interface VoiceClipRef {
  seg_index: number;
  speaker: string;
  role?: string;
  url: string;
  engine_filter?: string | null;
}

export interface VoiceLineManifest {
  line_id: string;
  ecl: string;
  pause_ms: number;
  clips: VoiceClipRef[];
}

export interface VoiceManifestData {
  schema_version: string;
  model: string;
  line_count: number;
  lines: Record<string, VoiceLineManifest>;
}

export interface ZoneMonsterSpawn {
  monsterId: number;
  count: number;
}

export interface ZoneEventRecord {
  handlerAddr: string;
  lineIds: string[];
  inlineText?: string;
  spriteEncId: string | null;
  pictureKey: string | null;
  monsters: ZoneMonsterSpawn[];
  hasCombat: boolean;
  hasTreasure: boolean;
  eclTransition: number | null;
}

export interface SectorEventData {
  eclKey: string;
  dataSet: number;
  geoId: number;
  startX: number;
  startY: number;
  startFacing: Direction;
  eventCount: number;
  events: Record<string, ZoneEventRecord>;
}

export interface SectorEventsData {
  schemaVersion: string;
  sectors: Record<string, SectorEventData>;
}

export interface EclChoiceOptionRecord {
  label: string;
  outcome: 'combat' | 'avoided_combat' | 'reward' | 'hazard' | 'continue';
  responseText: string;
  xp: number;
  credits: number;
  skillId?: number;
  skillName?: string;
  difficulty?: number;
}

export interface EclChoiceSkillCheck {
  addr: string;
  kind: 'skill_check' | 'skill_check_quiet';
  skillId: number;
  skillName: string;
  difficulty: number;
  prompt: string;
  successText: string;
  successOutcome: 'combat' | 'avoided_combat' | 'reward' | 'hazard' | 'continue';
}

export interface EclChoiceRecord {
  addr: string;
  kind: 'menu' | 'action_menu' | 'yes_no' | 'skill_check' | 'skill_check_quiet';
  prompt: string;
  skillCheck?: EclChoiceSkillCheck;
  options: EclChoiceOptionRecord[];
}

export interface EclChoicesData {
  schemaVersion: number;
  source: string;
  sectors: Record<string, Record<string, EclChoiceRecord>>;
}

import type { DoorEventsData } from './eclDoorEvents';
import type { EclBytecodeBundle } from './eclVm';

export interface CpicEntry {
  dataSet: number;
  picId: number;
  width: number;
  height: number;
  ready: string;
  action: string;
}

export interface CpicManifestData {
  entries: Record<string, CpicEntry>;
  monsterDefaultCpic: Record<string, string>;
}

export interface GameDataBundle {
  rules: RulesData;
  items: ItemsData;
  monsters: MonsterRecord[];
  ships: ShipsData;
  maps: MapsData;
  eventTrees: Record<string, EclBlock>;
  music: MusicData;
  cutscenes: CutsceneManifest;
  dialogueLines: DialogueLinesData;
  speakers: SpeakersData;
  cutsceneBeats: CutsceneBeatsData;
  dialogueLineById: Map<string, DialogueLine>;
  dungeonEncounters: DungeonEncountersData;
  picAnimations: PicAnimationsData;
  voiceManifest: VoiceManifestData;
  cpicManifest?: CpicManifestData;
  sectorEvents: SectorEventsData;
  doorEvents?: DoorEventsData;
  eclChoices?: EclChoicesData;
  eclBytecode?: EclBytecodeBundle;
}
