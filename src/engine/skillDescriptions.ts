export type SkillCategoryTag =
  | 'COMBAT'
  | 'SPACE'
  | 'MEDICAL'
  | 'TECH'
  | 'EXPLORE'
  | 'SOCIAL'
  | 'LORE';

export interface SkillInfo {
  tag: SkillCategoryTag;
  shortHint: string;
  description: string;
}

/**
 * Spoiler-free tactical descriptions for all 84 Buck Rogers: Countdown to Doomsday skills
 * (matching rules.json skill IDs 1..84). Explains mechanical & gameplay usefulness cleanly.
 */
export const SKILL_DESCRIPTIONS: Record<number, SkillInfo> = {
  1: {
    tag: 'TECH',
    shortHint: 'Fixes damaged ship sensors, control & power wiring.',
    description:
      'Repairs ship Control & Sensors subsystems after space battles and fixes damaged electrical terminals during exploration.',
  },
  2: {
    tag: 'TECH',
    shortHint: 'Repairs mechanical systems, airlocks & jammed hatches.',
    description:
      'Fixes broken mechanical hatches, elevators, and ship mechanical components during exploration and post-battle repairs.',
  },
  3: {
    tag: 'SPACE',
    shortHint: 'Repairs ship Nuclear Engines & reactors after combat.',
    description:
      'Patches damaged ship Engines after space combat and handles reactor/drive troubleshooting in spacefaring sectors.',
  },
  4: {
    tag: 'SPACE',
    shortHint: 'Restores damaged ship Life Support systems.',
    description:
      'Repairs critical ship Life Support after space battles so your crew avoids suffocation on long interplanetary flights.',
  },
  5: {
    tag: 'SPACE',
    shortHint: 'Patches hull breaches & structural ship damage.',
    description:
      'Repairs ship Hull integrity after space battles, saving expensive drydock repair bills between missions.',
  },
  6: {
    tag: 'SPACE',
    shortHint: 'Emergency mid-battle ship patch & improvised fixes.',
    description:
      'Allows emergency mid-combat ship subsystem patches (Engineering station in space combat) and quick field bypasses on broken gear.',
  },
  7: {
    tag: 'EXPLORE',
    shortHint: 'Disables alarms, electronic locks & security grids.',
    description:
      'Bypasses electronic security panels, disables alarms, and opens secured doors and vaults without triggering ambushes.',
  },
  8: {
    tag: 'EXPLORE',
    shortHint: 'Picks mechanical doors, chests & locked lockers.',
    description:
      'Picks physical locks on doors, supply lockers, and hidden caches throughout bases and enemy vessels.',
  },
  9: {
    tag: 'SPACE',
    shortHint: 'Operates comms gear, intercepts & decodes signals.',
    description:
      'Operates ship and base communications consoles, intercepts hostile transmissions, and decodes orbital distress signals.',
  },
  10: {
    tag: 'SPACE',
    shortHint: 'Boosts space combat sensor lock (+to-hit) & scans.',
    description:
      'Operates the ship Sensors station in space combat to reveal enemy subsystems, gain targeting lock bonuses, and scan sectors.',
  },
  11: {
    tag: 'EXPLORE',
    shortHint: 'Breaches sealed bulkheads & handles explosives safely.',
    description:
      'Safely disarms explosive traps and plants charges to breach heavily reinforced doors or mission obstacles.',
  },
  12: {
    tag: 'SOCIAL',
    shortHint: 'Prepares rations & handles galley/survival encounters.',
    description:
      'Prepares field rations and occasionally resolves flavor or disguise checks in mess halls and frontier outposts.',
  },
  13: {
    tag: 'MEDICAL',
    shortHint: 'Stabilizes dying allies & restores minor HP in/after fights.',
    description:
      'Stabilizes Dying operatives in combat and automatically heals minor wounds after battles — useful on any squad member.',
  },
  14: {
    tag: 'TECH',
    shortHint: 'Repairs damaged ship weapon mounts & personal firearms.',
    description:
      'Restores damaged ship weapon mounts after space combat and repairs jammed or degraded equipment in the field.',
  },
  15: {
    tag: 'TECH',
    shortHint: 'Fixes damaged ship & base computer terminals.',
    description:
      'Repairs damaged computer hardware in bases and onboard ship, restoring access to locked data logs and controls.',
  },
  16: {
    tag: 'MEDICAL',
    shortHint: 'Medic-only: cryo/stasis life-support training (Comatose still requires a Med-Clinic).',
    description:
      'Medic-exclusive life-support specialty from the 1990 ruleset. Comatose operatives (-10 HP or worse, or untreated poison) cannot be revived in the field and must be treated at a Med-Clinic.',
  },
  17: {
    tag: 'MEDICAL',
    shortHint: 'Medic-only: bandages Dying in combat; heals light wounds post-combat.',
    description:
      'Medic-exclusive field medicine: bandages Dying allies to Unconscious during combat (no roll) and restores (1d8 × 2) HP during the post-combat medical phase.',
  },
  18: {
    tag: 'MEDICAL',
    shortHint: 'Medic-only: heals moderate-to-heavy wounds post-combat.',
    description:
      'Medic-exclusive surgical care that restores (2d8 + 1) × 2 HP during the post-combat medical phase (requires Treat Light Wounds).',
  },
  19: {
    tag: 'MEDICAL',
    shortHint: 'Medic-only: heals severe trauma post-combat.',
    description:
      'Medic-exclusive trauma surgery that restores (3d8 + 3) × 2 HP during the post-combat medical phase (requires Treat Serious Wounds; harder when self-treating).',
  },
  20: {
    tag: 'MEDICAL',
    shortHint: 'Medic-only: neutralizes toxins after combat without Antidotes.',
    description:
      'Medic-exclusive toxicology skill that cures Poisoned allies during the post-combat medical phase without burning Poison Antidotes.',
  },
  21: {
    tag: 'MEDICAL',
    shortHint: 'Medic-only: clears Stunned & Dizzy states mid-combat.',
    description:
      'Medic-exclusive emergency treatment that clears Stunned and Dizzy conditions on adjacent active allies during combat (difficulty 2 check).',
  },
  22: {
    tag: 'MEDICAL',
    shortHint: 'Medic-only: cures planetary & biological afflictions.',
    description:
      'Medic-exclusive pathology skill used to treat exotic illnesses and bio-hazards encountered on frontier worlds.',
  },
  23: {
    tag: 'MEDICAL',
    shortHint: 'Medic-only: identifies injuries, toxins & medical puzzles.',
    description:
      'Medic-exclusive diagnostic skill that assesses hidden ailments and supports medical investigation checks during exploration.',
  },
  24: {
    tag: 'LORE',
    shortHint: 'Broad solar-system trivia & everyday problem-solving.',
    description:
      'Covers general 25th-century facts, factions, and background clues when inspecting terminals, briefings, or unfamiliar locales.',
  },
  25: {
    tag: 'SPACE',
    shortHint: 'Identifies warship classes, weak spots & deck layouts.',
    description:
      'Recognizes vessel classes, weapons layouts, and tactical weak points during orbital encounters and boarding raids.',
  },
  26: {
    tag: 'LORE',
    shortHint: 'Drafting reports & prerequisite for artistic/comms skills.',
    description:
      'Covers clear written communication, log interpretation, and serves as a prerequisite for creative/cultural general skills.',
  },
  27: {
    tag: 'LORE',
    shortHint: 'Prerequisite for Astrogation, Physics & technical sciences.',
    description:
      'Core quantitative foundation used to unlock advanced sciences (Physics, Astrogation, Programming) and solve calculation puzzles.',
  },
  28: {
    tag: 'LORE',
    shortHint: 'Analyzes energy fields, zero-G mechanics & reactors.',
    description:
      'Helps understand energy barriers, orbital mechanics, and high-tech weaponry during scientific investigation events.',
  },
  29: {
    tag: 'LORE',
    shortHint: 'Evaluates rocky terrain, caves & asteroid formations.',
    description:
      'Identifies unstable rock, mineral deposits, and safe footing during asteroid and planetary canyon expeditions.',
  },
  30: {
    tag: 'LORE',
    shortHint: 'Understands planetary atmospheres, gravity & hazards.',
    description:
      'Assesses local gravity, toxic atmospheres, and environmental hazards when exploring unfamiliar worlds.',
  },
  31: {
    tag: 'COMBAT',
    shortHint: 'Boosts squad initiative in tactical ground combat!',
    description:
      'Checked at the start of every ground combat round to win tactical initiative, letting your squad act before hostile troops.',
  },
  32: {
    tag: 'LORE',
    shortHint: 'Analyzes compounds, fuels & chemical hazards.',
    description:
      'Identifies unknown chemical samples, toxic leaks, and industrial compounds encountered inside laboratories and plants.',
  },
  33: {
    tag: 'LORE',
    shortHint: 'Studies alien flora, fauna & biological specimens.',
    description:
      'Identifies mutated or engineered creatures, biological anomalies, and lab specimens across planetary biomes.',
  },
  34: {
    tag: 'TECH',
    shortHint: 'Reads complex blueprints & industrial facility layouts.',
    description:
      'Interprets architectural schematics, weapon prototypes, and heavy facility engineering systems.',
  },
  35: {
    tag: 'LORE',
    shortHint: 'Knowledge of pre-collapse Earth & faction history.',
    description:
      'Provides historical context on 20th–25th century archives, relics, and political rivalries.',
  },
  36: {
    tag: 'SPACE',
    shortHint: 'Celestial observation & orbital coordinate analysis.',
    description:
      'Reads star charts, orbital trajectories, and astronomical data; pairs naturally with Astrogation.',
  },
  37: {
    tag: 'LORE',
    shortHint: 'Identifies edible, medicinal, or hazardous plant life.',
    description:
      'Recognizes exotic flora and toxic spores in hydroponics bays and jungle lowlands.',
  },
  38: {
    tag: 'LORE',
    shortHint: 'Recognizes cultural references, codes & archives.',
    description:
      'Helps interpret literary references, classical ciphers, and archival texts found in terminals.',
  },
  39: {
    tag: 'SOCIAL',
    shortHint: 'Evaluates trade goods, manifests & market value.',
    description:
      'Analyzes corporate cargo manifests, financial records, and commercial trade dealings.',
  },
  40: {
    tag: 'LORE',
    shortHint: 'Evaluates alloys, armor plating & hull materials.',
    description:
      'Assesses structural metals, reinforced bulkheads, and salvageable high-grade alloys.',
  },
  41: {
    tag: 'SOCIAL',
    shortHint: 'Translates regional dialects, jargon & coded signage.',
    description:
      'Deciphers unfamiliar languages, slang, and technical markings encountered across colonies and outposts.',
  },
  42: {
    tag: 'SOCIAL',
    shortHint: 'Understands NEO/corporate regulations & legal procedure.',
    description:
      'Navigates official charters, security protocols, and bureaucratic disputes.',
  },
  43: {
    tag: 'TECH',
    shortHint: 'Hacks terminals, extracts files & overrides consoles.',
    description:
      'Breaks into locked computer terminals, extracts encrypted intelligence, and overrides automated facility systems.',
  },
  44: {
    tag: 'TECH',
    shortHint: 'Cracks encrypted transmissions & security ciphers.',
    description:
      'Decodes encrypted messages, passcode clues, and scrambled military transmissions.',
  },
  45: {
    tag: 'LORE',
    shortHint: 'Rapidly digs up key data from large computer databases.',
    description:
      'Speeds up searching archival databases and intelligence logs for hidden clues.',
  },
  46: {
    tag: 'SPACE',
    shortHint: 'Charts interplanetary courses & efficient orbital burns.',
    description:
      'Plots safe interplanetary trajectories and orbital intercepts; key Rocket Jock navigation skill (requires Mathematics).',
  },
  47: {
    tag: 'EXPLORE',
    shortHint: 'Keeps bearings on planetary surfaces & overland treks.',
    description:
      'Prevents getting lost during planetary overland treks and helps pinpoint surface landmarks.',
  },
  48: {
    tag: 'SOCIAL',
    shortHint: 'Imitates voices & accents to fool guards or comms.',
    description:
      'Impersonates enemy voices over intercoms or checkpoints to slip past security without fighting.',
  },
  49: {
    tag: 'LORE',
    shortHint: 'Recalls passcodes, sequences & briefing details accurately.',
    description:
      'Retains complex security sequences, map routes, and spoken codes during infiltration missions.',
  },
  50: {
    tag: 'SOCIAL',
    shortHint: 'Blends in using enemy uniforms or civilian cover.',
    description:
      'Conceals squad identity when infiltrating restricted compounds or passing hostile security patrols.',
  },
  51: {
    tag: 'SPACE',
    shortHint: 'Core Space Combat Helm skill: piloting, evasion & boarding!',
    description:
      'Primary Helm skill in space combat! Governs ship piloting, intercept escape checks, and orbital boarding maneuvers.',
  },
  52: {
    tag: 'SPACE',
    shortHint: 'Flies atmospheric aircraft, shuttles & winged landers.',
    description:
      'Operates fixed-wing atmospheric craft and planetary descent vehicles during surface transport sequences.',
  },
  53: {
    tag: 'EXPLORE',
    shortHint: 'Drives wheeled rovers & surface transport vehicles.',
    description:
      'Handles standard ground vehicles and planetary rovers across rough terrain.',
  },
  54: {
    tag: 'EXPLORE',
    shortHint: 'Pilots helicopters & vertical-lift atmospheric craft.',
    description:
      'Flies rotor-wing transports and tactical VTOL craft inside planetary atmospheres.',
  },
  55: {
    tag: 'EXPLORE',
    shortHint: 'Rides high-speed scout bikes across rough terrain.',
    description:
      'Operates fast two-wheeled recon cycles during surface chase or patrol encounters.',
  },
  56: {
    tag: 'COMBAT',
    shortHint: 'Controls personal Jetpacks in combat & Zero-G flight!',
    description:
      'Governs personal Jetpack flight in tactical combat and Zero-G sectors, letting operatives vault obstacles and maintain accuracy while airborne.',
  },
  57: {
    tag: 'EXPLORE',
    shortHint: 'Pilots watercraft & submersibles across liquid terrain.',
    description:
      'Operates surface boats and underwater craft when crossing swamps, canals, or oceans.',
  },
  58: {
    tag: 'EXPLORE',
    shortHint: 'Drives armored crawlers, trucks & heavy surface rigs.',
    description:
      'Operates heavy tracked transports, mining crawlers, and armored ground vehicles.',
  },
  59: {
    tag: 'EXPLORE',
    shortHint: 'Pilots high-speed hover/jet cars in urban & surface zones.',
    description:
      'Handles fast civilian and military jet-propelled skimmers and hover cars.',
  },
  60: {
    tag: 'EXPLORE',
    shortHint: 'Rides trained mounts across rugged planetary terrain.',
    description:
      'Controls riding beasts and pack mounts in frontier wilderness zones.',
  },
  61: {
    tag: 'COMBAT',
    shortHint: 'Rogue stealth: conceals operative & enables ambush setup.',
    description:
      'Lets Rogues and scouts stay undetected in dim corridors and position for surprise attacks.',
  },
  62: {
    tag: 'EXPLORE',
    shortHint: 'Slips past enemy patrols & guards without raising alarms.',
    description:
      'Moves quietly past sentries and scouts ahead without triggering hostile ambushes.',
  },
  63: {
    tag: 'EXPLORE',
    shortHint: 'Lifts keycards, credits & small items off targets.',
    description:
      'Steals keycards, pass tokens, or extra credits from distracted NPCs in stations and hubs.',
  },
  64: {
    tag: 'EXPLORE',
    shortHint: 'Dodges rockslides, collapses & environmental traps!',
    description:
      'Checked during canyon rockslides, unstable flooring, and physical hazard traps to dodge or halve incoming damage.',
  },
  65: {
    tag: 'EXPLORE',
    shortHint: 'Scales shafts, ledges & vertical access routes.',
    description:
      'Climbs maintenance shafts, canyon walls, and damaged superstructure safely.',
  },
  66: {
    tag: 'EXPLORE',
    shortHint: 'Navigates flooded corridors, canals & swamp water.',
    description:
      'Crosses deep water, flooded passages, and planetary wetlands safely without drowning or losing gear.',
  },
  67: {
    tag: 'COMBAT',
    shortHint: 'Essential in Zero-G battles & boarding actions!',
    description:
      'Prevents Zero-G movement and accuracy penalties when fighting in weightless orbital environments and ship boarding actions.',
  },
  68: {
    tag: 'SOCIAL',
    shortHint: 'Performs music to blend in or win over crowds.',
    description:
      'Entertains crowds in cantinas and spaceport districts to gather rumors or deflect suspicion.',
  },
  69: {
    tag: 'LORE',
    shortHint: 'Sketches layouts, forges visuals & analyzes artwork.',
    description:
      'Creates accurate visual records or forged credentials (requires Composition).',
  },
  70: {
    tag: 'SOCIAL',
    shortHint: 'Subtly influences or calms cooperative targets.',
    description:
      'Uses focused suggestion to extract buried memories or pacify rattled informants.',
  },
  71: {
    tag: 'SOCIAL',
    shortHint: 'Maintains a convincing cover identity under scrutiny.',
    description:
      'Sells a disguise or undercover role when questioned by suspicious guards or officers.',
  },
  72: {
    tag: 'COMBAT',
    shortHint: 'Demoralizes nearby foes in combat & coerces NPCs!',
    description:
      'Usable directly in tactical combat (INTIM button) to rattle adjacent enemies, and in exploration to bully hostile contacts into backing down.',
  },
  73: {
    tag: 'COMBAT',
    shortHint: 'Commands allied NPC escorts & keeps squad morale high!',
    description:
      'Checked when allied NPC companions fight alongside your squad (lets you issue tactical control and bolsters morale).',
  },
  74: {
    tag: 'SOCIAL',
    shortHint: 'Calms hostile creatures & wild planetary beasts.',
    description:
      'Soothes agitated alien wildlife to avoid unnecessary wilderness fights.',
  },
  75: {
    tag: 'SOCIAL',
    shortHint: 'Handles & directs domesticated or guard animals.',
    description:
      'Directs trained beasts and handles guard creatures in frontier settlements.',
  },
  76: {
    tag: 'SOCIAL',
    shortHint: 'Bluffs checkpoints, negotiates & talks out of trouble!',
    description:
      'High-value social skill used to talk past guarded checkpoints, persuade reluctant allies, and negotiate better outcomes without bloodshed.',
  },
  77: {
    tag: 'SOCIAL',
    shortHint: 'Vocal performance for cantina & crowd distractions.',
    description:
      'Draws attention or entertains locals in stations and spaceport social venues.',
  },
  78: {
    tag: 'EXPLORE',
    shortHint: 'Diverts guard attention so teammates can slip past.',
    description:
      'Creates timely diversions to draw sentries away from doors, terminals, or patrol posts.',
  },
  79: {
    tag: 'SOCIAL',
    shortHint: 'Navigates formal officer briefings & elite social circles.',
    description:
      'Makes a strong impression with high-ranking NEO commanders, diplomats, and station officials.',
  },
  80: {
    tag: 'EXPLORE',
    shortHint: 'Follows footprints, vehicle trails & patrol routes.',
    description:
      'Tracks enemy squads and hidden paths across planetary canyons and wilderness maps.',
  },
  81: {
    tag: 'EXPLORE',
    shortHint: 'Tails targets discreetly through crowded hubs.',
    description:
      'Follows suspects through stations and corridors without tipping them off.',
  },
  82: {
    tag: 'EXPLORE',
    shortHint: 'Reads silent conversations through viewports & glass.',
    description:
      'Gathers intelligence by observing distant speakers through soundproof windows or security monitors.',
  },
  83: {
    tag: 'EXPLORE',
    shortHint: 'Spots hidden doors, traps, ambushes & secret caches!',
    description:
      'Top-tier exploration skill! Detects concealed traps, secret panels, ambushes, and hidden loot caches when searching rooms.',
  },
  84: {
    tag: 'EXPLORE',
    shortHint: 'Finds shelter & survives harsh planetary wilderness.',
    description:
      'Helps the squad endure extreme planetary environments, forage safely, and avoid hazards during overland treks.',
  },
};

export function getSkillInfo(skillId: number): SkillInfo {
  return (
    SKILL_DESCRIPTIONS[skillId] ?? {
      tag: 'LORE',
      shortHint: 'Specialized 25th-century field competency.',
      description: 'Specialized field skill checked during matching sector and mission events.',
    }
  );
}

export const SKILL_TAG_STYLES: Record<SkillCategoryTag, string> = {
  COMBAT: 'bg-rose-500/20 text-rose-300 border-rose-400/50',
  SPACE: 'bg-sky-500/20 text-sky-300 border-sky-400/50',
  MEDICAL: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50',
  TECH: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50',
  EXPLORE: 'bg-amber-500/20 text-amber-300 border-amber-400/50',
  SOCIAL: 'bg-purple-500/20 text-purple-300 border-purple-400/50',
  LORE: 'bg-slate-700/60 text-slate-300 border-slate-500/50',
};
