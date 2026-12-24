# Voice bible

Textual voice-design prompts for speaking roles in the remake. Use one locked voice ID per speaker. Narrator and main characters get the most care. Match the speaker, the race or machine type, and the place where the line is introduced.

These prompts describe vocal identity only. Spoken lines come from the original ECL text in `data/parsed/dialogue_lines.json`.

The machine-readable cast for Gemini Voices API is `data/parsed/voice_cast.json`. Use `cast[].voice_description` as the Voice Design prompt, keep `default_style` empty, and apply `line_styles` only on lines that need a delivery shift. When an extract speaker bucket is mixed, resolve the line through `line_speakers` before synthesis.

Party members are player-created and have no fixed voice here.

## How to use a prompt

Feed the **Voice design** paragraph to Gemini TTS Voice Design, or to Flow Omni custom-voice styling. Keep the same voice ID for every later line by that speaker. Add a short delivery style only when the scene needs it, such as a whisper on a covert deck.

Scot.DOS should sound almost human: expressive, polite, and easy to mistake for a person, with only occasional brief static or feedback. Flat machine voices belong to robots, intercoms, and ship computers. Speech stays clear and intelligible.

Shared comms picture `PIC7.DAX#64` is a channel, not a person. Identify the speaker from the line, then use that speaker's voice.

## System voices

### NARRATOR
- Lines: 1923. Setting: every sector, often with no portrait.
- Voice design: Warm, deep, resonant adult narrator. Calm mid-low register, unhurried pace, clear diction, gentle authority. Cinematic space-opera storytelling voice. Close and human, with a little hall air. Steady across long stretches of play. No character accent, no comic color, no imitation of a specific real person.

### LOGBOOK
- Lines: 31. Setting: recovered logs and recorded notes, often after the speaker is gone.
- Voice design: Dry, close-miked recorded voice. Slightly thinner and flatter than the live narrator, with a faint recorder hiss and small-room tone. Neutral adult, careful and factual, as if reading a recovered log aloud.

### EARTH_ORIENTATION_HOLOGRAM
- Picture: `PIC8.DAX#72`. Setting: lecture-hall hologram at the start of `ECL1_B16`.
- Voice design: Ceremonial public-address voice. Smooth, mid register, slightly distant and amplified, as if projected into a darkened lecture hall. Formal, hopeful, and civic. Clear consonants, measured pace. Add only a faint synthetic shimmer and a hint of digital noise.

## Main characters

### CARLTON TURABIAN
- Portrait: `PIC1.DAX#66`. Setting: NEO lecture hall, then Salvation station command spaces in `ECL1_B16` and `ECL1_B17`.
- Voice design: Authoritative adult male commander. Deep, resonant, confident, and encouraging. Warm chest voice with clean military diction. Steady pace, firm but not harsh. Sounds like a senior officer briefing new recruits: calm command, quiet pride, and reassurance under pressure. No rasp, no shout, no comic flourish.

### WILMA DEERING
- Portrait: `PIC6.DAX#91`. Setting: covert approach and later NEO contact in `ECL6_B96`, `ECL6_B98`, and `ECL6_B99`. Often whispered.
- Voice design: Clear, bright alto. Crisp tactical officer, mid-30s, precise consonants, quick but controlled pace. Confident, urgent, and professional. Can drop to a close whisper without losing authority. Warm when she congratulates, sharp when she gives an order. No breathy glamour, no girlish lift.

### BUCK ROGERS
- Portrait: `PIC9.DAX#62`. Setting: shipboard and boarding actions in `ECL1_B17`, `ECL3_B49`, and `ECL3_B50`. The opening `ECL1_B16` portrait is narrator-only.
- Voice design: Young adult male hero. Clear mid baritone, open and confident, slightly informal. Energetic without shouting. Friendly, brave, and direct. Classic space-pilot ease, with a smile in the voice when he thanks the party. No antique radio affect, no modern slang drawl.

### SCOT.DOS
- Pictures: often `PIC7.DAX#64`, sometimes radio with no portrait. Setting: ship computer, later remote contact across sectors.
- Voice design: Warm, expressive male digital personality who sounds almost human, with natural inflection and a polite, slightly fussy delivery. A faint synthetic smoothness remains underneath, with only occasional brief static or radio feedback. Distinct from flat station computers and from the narrator.

## Named speakers

### TALON
- Portraits: `PIC3.DAX#58`, `PIC3.DAX#77`. Setting: pirate ship and asteroid approaches in `ECL2_B35`, `ECL3_B50`, and `ECL6_B95`.
- Voice design: Scarred alien pirate captain. Low, gravelly, dangerous baritone. Clipped commands, dry contempt, and a hard smile. Close and threatening in a metal ship interior. Fluent English with an unfamiliar foreign accent: lightly tapped R sounds, shifted vowels, and consonants placed slightly off General American. No cartoon pirate growl, no comic accent.

### TUSKON
- Portrait: `PIC4.DAX#59`. Race: Desert Runner. Setting: Martian desert village and hidden camp in `ECL4_B64`.
- Voice design: Desert Runner leader. Deep, dry, rumbling male voice with a light reptilian hiss on sibilants. Short, proud sentences. Outdoor desert air, close and watchful. Fierce when angered, spare when he offers aid. Keep the hiss subtle enough that every word stays clear.

### ATHA
- Portrait: `PIC4.DAX#94`. Race: Desert Runner. Setting: same Martian village in `ECL4_B64`, later `ECL4_B67`.
- Voice design: Desert Runner woman. Firm alto, cooler and clearer than Tuskon, with a faint hiss on sibilants. Calm, proud, and protective. Measured pace. She steadies a tense room. No whispery fragility, no human urban accent.

### LEANDER
- Portraits: `PIC5.DAX#60`, `PIC5.DAX#61`. Race: Lowlander. Setting: Venusian wilderness and Lowlander contact in `ECL5_B80`, `ECL5_B81`, and `ECL5_B82`.
- Voice design: Lowlander leader. Adult male, mid-low, with a clear sibilant accent: lengthened S and H sounds, as the original text writes them. Formal, wary, and proud. Humid Venusian outdoor tone. Loyal once trust is given. Keep speech intelligible.

### ZANE
- Setting: Venusian Lowlander child in `ECL5_B80` and `ECL5_B82`. Some extract lines tagged ZANE are spoken by Landon.
- Voice design: Small Lowlander child. High, light, sibilant voice with the same lengthened S and H sounds as other Lowlanders. Frightened at first, then grateful and eager. Clear enough for a child speaker. No adult pitch.

### LANDON
- Setting: Venusian RAM facility in `ECL5_B82`. Lowlander technician and Zane's father. Several of his lines are tagged ZANE in the extract.
- Voice design: Adult Lowlander male. Mid register, tired and anxious, with the Lowlander sibilant accent. Careful, grateful, and practical. Indoor facility tone, quieter than Leander.

### SUN KING
- Portrait: `PIC6.DAX#97`. Setting: Mercurian Mariposa court in `ECL6_B97` and `ECL6_B98`. One extract line tagged SUN KING is a Mercurian NEO officer speaking about him.
- Voice design: Eccentric court ruler. Older male, theatrical tenor-baritone, bright and imperious. Cultivated accent with easy French phrases mixed into English. Grand, vain, and changeable: sneering one moment, delighted the next. Palace room tone, not a battlefield bark.

### MARAT
- Portrait: `PIC6.DAX#85`. Setting: one-shot bazaar greeting on `ECL6_B96`, map square `(0,4)`.
- Voice design: Older woman shopkeeper. Warm, theatrical, welcoming alto with a smile. Street-bazaar color, a little grand for a small stall. Friendly and inviting. One short greeting, so the voice should be immediately distinctive.

### MILO PHILLIPS JR
- Setting: asteroid research base, among children, in `ECL3_B48` and `ECL3_B49`. Some extract lines tagged MILO are spoken by Jim.
- Voice design: Serious boy trying to sound adult. Clear child voice, precise diction, formal and slightly stiff. Earnest, proud, and a little pompous. Indoor base tone.

### JIM
- Setting: same asteroid base, often whispering to the party.
- Voice design: Quick, lively boy. Higher and more casual than Milo. Whisper-friendly, curious, and conspiratorial. Warm and informal. Distinct from Milo's formal child voice.

### JIM'S GRANDFATHER
- Setting: asteroid base evacuation.
- Voice design: Elderly male. Thin, shaken, grateful voice. Soft pace, close and emotional without sobbing. Indoor emergency tone.

### COMMANDER GILBERT
- Setting: Martian radium-mine tunnels in `ECL4_B67`. Often a voice in the tunnels before a face is shown.
- Voice design: RAM commander. Cool, amused, precise adult voice with a thin smile. Can read as a controlled, lightly mocking command voice that carries in stone tunnels. Calm under threat. No shout, no cartoon villain cackle.

### JUSTIN ROBENO
- Setting: station and library contact in `ECL6_B95` and `ECL6_B99`.
- Voice design: Practical adult male technician. Mid baritone, hurried and direct. Wary, then cooperative. Indoor station tone. Plain speech, little ornament.

### JACKSON DUPARE
- Setting: radium-mine prisoner in `ECL4_B67`.
- Voice design: Exhausted adult male. Weak, dry whisper, close-miked. Urgent but barely voiced. Mine-tunnel hush.

### GARRITY
- Setting: bar contact in `ECL6_B99`.
- Voice design: Worn adult male. Slack, slightly slurred baritone. Tired, transactional, and a little drunk. Close bar-room tone.

### MERCURIAN NEO OFFICER
- Setting: Salvation briefing mention in `ECL1_B17`. The extract tags this line SUN KING because the officer is describing him.
- Voice design: Mercurian staff officer. Dry, informed, slightly formal mid voice. Briefing-room aside, not the Sun King's theatrical court voice.

## Digital and machine voices

### HOLOGRAM_CHANNEL
- Use only when a hologram line has no identified person. Prefer the named speaker when the text names one.
- Voice design: Clean projected voice with light hologram shimmer and a little distance. Neutral adult, intelligible, slightly less intimate than a live speaker. Add a faint synthetic noise floor and a light vocoder edge.

### RAM_INTERCOM
- Setting: facility speakers and countdown announcements, including Mariposa alert lines.
- Voice design: Flat institutional female or neutral PA voice. Even pace, no emotion, slight speaker distortion. Add a faint digital noise floor and a light synthetic edge. Distinct from Scot.DOS and from the Earth orientation hologram.

### RAM_SECURITY_ROBOT
- Setting: ship and base security encounters.
- Voice design: Hard machine voice. Low, metallic, evenly stressed syllables. No breath, no warmth. Short command cadence. Add a light vocoder edge, faint digital noise, and a touch of autotune, while keeping every word clear.

### SHIP_COMPUTER
- Setting: voice-print locks, destruct countdowns, elevator and passcard prompts.
- Voice design: Neutral synthetic system voice. Clean, polite, and impersonal. Add a slight vocoder sheen, faint digital noise, and a hint of autotune. Less personality than Scot.DOS.

### MARIPOSA_PARROT
- Setting: Mariposa street encounter in `ECL6_B96`.
- Voice design: Bright comic parrot. Squawky, sing-song, slightly muffled bird voice. Playful and repetitive. Not a human accent.

## Race and setting families

Use these when an unnamed speaker's race or place is clear. Give recurring unnamed speakers their own locked variant inside the family, so a guard and a technician do not share one voice.

### TERRAN_NEO
- Setting: Chicagorg, Salvation, and NEO ships.
- Voice design: Human military or station voice. Clear General American diction, practical and alert. Officers firmer, workers more casual, medics tired and brisk.

### TERRAN_RAM
- Setting: RAM bases, ships, and occupied facilities.
- Voice design: Human RAM personnel. Harder and more clipped than NEO voices. Technicians nervous, warriors blunt, officers cold.

### DESERT_RUNNER
- Setting: Martian desert villages and camps.
- Voice design: Dry outdoor voice with a light hiss on sibilants. Proud, spare, and watchful. Elders thinner, sentries sharper, children lighter. Keep Tuskon and Atha as unique named voices inside this family.

### LOWLANDER
- Setting: Venusian swamps, towns, and hidden camps.
- Voice design: Sibilant Lowlander accent with lengthened S and H sounds. Humid outdoor or hut tone. Wary with strangers, warmer with allies. Keep Leander, Landon, and Zane as unique named voices inside this family.

### VENUSIAN_OFFWORLD
- Setting: bars and ports where a Venusian traveler speaks.
- Voice design: Human-sounding Venusian traveler. Slightly brighter vowels, port-city ease, informative and casual.

### MERCURIAN
- Setting: Mariposa streets, court servants, and local officials.
- Voice design: Cultivated station voice. Lighter and more formal than Terran military speech, with a faint theatrical lift. Servants quieter, commanders more polished.

### PIRATE_CREW
- Setting: pirate ship and port gossip.
- Voice design: Rough spacer voice. Casual, loud, and opportunistic. Distinct from Talon's colder captain voice.

### CHILD_CIVILIAN
- Setting: evacuation and frightened civilians.
- Voice design: Young, clear, and immediate. Fear or relief close to the surface. Distinct from Milo and Jim.

## Unnamed role voices

The extract marks 462 lines as `UNATTRIBUTED_QUOTE`. Many are signs, combat noise, or split quotes. The speaking ones are mostly unnamed people. Use a role voice keyed to the setting:

- NEO officer, orderly, worker, rocket jock, soldier, bar patron: `TERRAN_NEO` variants.
- RAM technician, guard, warrior, official, captain: `TERRAN_RAM` variants.
- Desert Runner sentry, guardwoman, elder, villager: `DESERT_RUNNER` variants.
- Lowlander refugee, medic, townsfolk: `LOWLANDER` variants.
- Mariposa servant, parade reveler, security commander: `MERCURIAN` variants.
- Pirate, waiter, bartender, mercenary, old soldier: port and ship variants.
- Recorded logs, PA systems, robots, and computers: the machine voices above.

A one-line unnamed speaker can use the family voice. A speaker who returns, or who carries a scene, should get a locked variant.

## Extract notes for voice assignment

- `HOLOGRAM` mixes the Earth orientation voice, Scot.DOS, and some intercom lines.
- `PIC7.DAX#64` is a shared comms picture.
- Some named buckets include lines spoken by someone nearby. Assign the voice from the line, then lock that speaker.
- `BEOWULF SAND`, `JASON BRAGA`, and `CARLOS RIOJA` appear in monster data and have no extracted spoken lines.
- `HUER.DOS` is mentioned in briefing text and has no extracted spoken lines.
- `HOLZERHEIN.DOS` is named as RAM's digital personality. Current extracted alerts are delivered by station voices. If Holzerhein later speaks, give that personality a unique cold, vast, precise machine voice, separate from Scot.DOS, with a faint digital noise floor and a light autotune edge.
