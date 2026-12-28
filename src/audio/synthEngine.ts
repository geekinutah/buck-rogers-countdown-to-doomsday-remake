import type { MusicData, MusicInstrument, MusicTrack, VoiceClipRef } from '../engine/types';
import { hdAssetUrl } from '../engine/assetUrl';

export type AudioSynthMode = 'remaster' | 'opl2';

export type OstTrackKey =
  | 'OST_TITLE'
  | 'OST_SALVATION'
  | 'OST_SOLAR_CRUISE'
  | 'OST_EXPLORE'
  | 'OST_COMBAT_GROUND'
  | 'OST_COMBAT_SPACE'
  | 'OST_PLANET_OVERLAND'
  | 'OST_VICTORY';

interface OstTrackEntry {
  url: string;
  opl2Key: string;
  loop: boolean;
}

const OST_TRACKS: Record<OstTrackKey, OstTrackEntry> = {
  OST_TITLE: { url: '/hd_assets/audio/OST_TITLE.mp3', opl2Key: 'MUSIC_02', loop: true },
  OST_SALVATION: { url: '/hd_assets/audio/OST_SALVATION.mp3', opl2Key: 'MUSIC_02', loop: true },
  OST_SOLAR_CRUISE: { url: '/hd_assets/audio/OST_SOLAR_CRUISE.mp3', opl2Key: 'MUSIC_03', loop: true },
  OST_EXPLORE: { url: '/hd_assets/audio/OST_EXPLORE.mp3', opl2Key: 'MUSIC_02', loop: true },
  OST_COMBAT_GROUND: { url: '/hd_assets/audio/OST_COMBAT_GROUND.mp3', opl2Key: 'MUSIC_04', loop: true },
  OST_COMBAT_SPACE: { url: '/hd_assets/audio/OST_COMBAT_SPACE.mp3', opl2Key: 'MUSIC_06', loop: true },
  OST_PLANET_OVERLAND: { url: '/hd_assets/audio/OST_PLANET_OVERLAND.mp3', opl2Key: 'MUSIC_05', loop: true },
  OST_VICTORY: { url: '/hd_assets/audio/OST_VICTORY.mp3', opl2Key: 'MUSIC_07', loop: false },
};

const LEGACY_TO_OST: Record<string, OstTrackKey> = {
  MUSIC_02: 'OST_EXPLORE',
  MUSIC_03: 'OST_SOLAR_CRUISE',
  MUSIC_04: 'OST_COMBAT_GROUND',
  MUSIC_05: 'OST_PLANET_OVERLAND',
  MUSIC_06: 'OST_COMBAT_SPACE',
  MUSIC_07: 'OST_VICTORY',
};

function resolveOstKey(trackKey: string): OstTrackKey {
  if (trackKey in OST_TRACKS) return trackKey as OstTrackKey;
  return LEGACY_TO_OST[trackKey] ?? 'OST_EXPLORE';
}

// OPL2 multiplier lookup from 4-bit MULT field
const OPL_MULT = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 12, 12, 15, 15];

function midiToFreq(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

function slbrDurationSeconds(d: number, tickDiv: number): number {
  let x = 0x6900 >> (d & 7);
  if (d & 8) x = (x >> 1) * 3;
  if (d & 0x30) {
    const m = (d & 0x30) >> 3;
    x = Math.floor(x / (m + 1)) * m;
  }
  const ticks = Math.max(1, x / Math.max(1, tickDiv));
  // Sequencer step rate ≈ 36.41 Hz (1193182 / 0x4000 / 2)
  return Math.max(0.05, Math.min(2.5, ticks / 36.41));
}

export class BuckRogersAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private ostBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private vacuumFilter: BiquadFilterNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;
  private echoDelay: DelayNode | null = null;
  private echoFeedback: GainNode | null = null;
  private echoGain: GainNode | null = null;

  private musicData: MusicData | null = null;
  private mode: AudioSynthMode = 'remaster';
  private volume = 0.6;
  private musicVolume = 0.65;
  private sfxVolume = 0.85;
  private voiceVolume = 1.0;
  private muted = false;
  private musicMuted = false;
  private isVacuum = false;
  private isDucked = false;
  private currentTrackKey: string | null = null;
  private desiredTrackKey: string | null = null;
  private sequencerTimers = new Set<number>();
  private ostBufferCache = new Map<string, AudioBuffer>();
  private ostFetchInFlight = new Map<string, Promise<AudioBuffer>>();
  private activeOstSource: AudioBufferSourceNode | null = null;
  private activeOstGain: GainNode | null = null;
  private ostRunId = 0;
  private onModeChangeCb: ((mode: AudioSynthMode) => void) | null = null;
  private onStateChangeCb: (() => void) | null = null;
  private unlockBound = false;
  private lastUnlockedAtMs = 0;

  // Voice playback & Web Audio FX chain state (Safari-safe AudioBufferSourceNode)
  private voiceBufferCache = new Map<string, AudioBuffer>();
  private voiceBufferInFlight = new Map<string, Promise<AudioBuffer>>();
  private dynamicNumbersPreloaded = false;
  private voiceRunId = 0;
  private activeVoiceCleanup: (() => void) | null = null;
  private activeVoiceTimer: number | null = null;
  private voiceMuted = false;

  public bindAutoplayUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const unlock = () => {
      this.unlockFromGesture();
    };
    // Safari requires trusted activation events (click/mousedown/touchend/keydown) in capture phase
    for (const evt of ['click', 'mousedown', 'pointerdown', 'touchstart', 'touchend', 'keydown'] as const) {
      window.addEventListener(evt, unlock, { capture: true, passive: true });
    }
  }

  public onStateChange(cb: () => void): void {
    this.onStateChangeCb = cb;
  }

  public isRunning(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  public isBlockedByAutoplay(): boolean {
    return !this.muted && !this.musicMuted && this.desiredTrackKey !== null && !this.isRunning();
  }

  public wasJustUnlocked(withinMs = 450): boolean {
    return performance.now() - this.lastUnlockedAtMs < withinMs;
  }

  public unlockFromGesture(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      // Safari WebKit unlock: trigger a silent 1-sample buffer synchronously inside the user gesture
      try {
        const silent = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        // Ignore if context forbids buffer start before resume
      }
      this.lastUnlockedAtMs = performance.now();
      void ctx.resume().then(() => {
        if (this.ctx?.state === 'running') {
          this.lastUnlockedAtMs = performance.now();
          this.startDesiredTrackIfRunning();
        }
        this.onStateChangeCb?.();
      });
    } else {
      this.startDesiredTrackIfRunning();
    }
  }

  public loadMusicData(data: MusicData): void {
    this.musicData = data;
  }

  public onModeChange(cb: (mode: AudioSynthMode) => void): void {
    this.onModeChangeCb = cb;
  }

  public getMode(): AudioSynthMode {
    return this.mode;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
    this.onStateChangeCb?.();
  }

  public isMusicMuted(): boolean {
    return this.musicMuted;
  }

  public setMusicMuted(m: boolean): void {
    this.musicMuted = m;
    this.applyMusicGain(0.05);
    this.onStateChangeCb?.();
  }

  private effectiveMusicGain(): number {
    if (this.musicMuted) return 0;
    return this.isDucked ? this.musicVolume * 0.22 : this.musicVolume;
  }

  private applyMusicGain(tau = 0.05): void {
    if (!this.ctx) return;
    const target = this.effectiveMusicGain();
    this.musicBus?.gain.setTargetAtTime(target, this.ctx.currentTime, tau);
    this.ostBus?.gain.setTargetAtTime(target * 0.9, this.ctx.currentTime, tau);
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public setMusicVolume(v: number): void {
    this.musicVolume = Math.max(0, Math.min(1, v));
    this.applyMusicGain(0.05);
  }

  public setSfxVolume(v: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, v));
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.05);
    }
  }

  public setVoiceVolume(v: number): void {
    this.voiceVolume = Math.max(0, Math.min(1, v));
  }

  // Real-time F9 hotkey toggle: [1990 Authentic OPL2] <-> [25th-Century OVA OST]
  public toggleMode(): AudioSynthMode {
    this.mode = this.mode === 'remaster' ? 'opl2' : 'remaster';
    this.applyFxChainForMode();
    if (this.desiredTrackKey && this.ctx?.state === 'running') {
      const key = this.desiredTrackKey;
      this.currentTrackKey = null;
      this.playTrack(key);
    }
    this.onModeChangeCb?.(this.mode);
    return this.mode;
  }

  public setMode(m: AudioSynthMode): void {
    const changed = this.mode !== m;
    this.mode = m;
    this.applyFxChainForMode();
    if (changed && this.desiredTrackKey && this.ctx?.state === 'running') {
      const key = this.desiredTrackKey;
      this.currentTrackKey = null;
      this.playTrack(key);
    }
    this.onModeChangeCb?.(this.mode);
  }

  // Dynamic vacuum audio dampening for Zero-G / airless combat
  public setVacuumMode(enabled: boolean): void {
    this.isVacuum = enabled;
    if (this.vacuumFilter && this.ctx) {
      const targetFreq = enabled ? 520 : 18500;
      const targetQ = enabled ? 2.4 : 0.7;
      this.vacuumFilter.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.15);
      this.vacuumFilter.Q.setTargetAtTime(targetQ, this.ctx.currentTime, 0.15);
    }
  }

  // Sidechain ducking of background music during cinematic cutscenes & dialogue
  public setCutsceneDucking(ducked: boolean): void {
    this.isDucked = ducked;
    this.applyMusicGain(0.2);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.vacuumFilter = this.ctx.createBiquadFilter();
      this.vacuumFilter.type = 'lowpass';
      this.vacuumFilter.frequency.value = this.isVacuum ? 520 : 18500;
      this.vacuumFilter.Q.value = this.isVacuum ? 2.4 : 0.7;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.effectiveMusicGain();

      // Dedicated clean studio bus for 48kHz Lyria 4 OVA OST MP3s (bypasses OPL2 reverb/echo, keeps Zero-G vacuum filter!)
      this.ostBus = this.ctx.createGain();
      this.ostBus.gain.value = this.effectiveMusicGain() * 0.9;
      this.ostBus.connect(this.vacuumFilter);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.sfxVolume;

      // Space convolution reverb
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this.createSpaceImpulse(this.ctx, 2.4, 2.8);
      this.reverbGain = this.ctx.createGain();
      this.reverbGain.gain.value = this.mode === 'remaster' ? 0.34 : 0.0;

      // Tape echo delay line
      this.echoDelay = this.ctx.createDelay(1.0);
      this.echoDelay.delayTime.value = 0.27;
      this.echoFeedback = this.ctx.createGain();
      this.echoFeedback.gain.value = 0.32;
      const echoLP = this.ctx.createBiquadFilter();
      echoLP.type = 'lowpass';
      echoLP.frequency.value = 2600;
      this.echoGain = this.ctx.createGain();
      this.echoGain.gain.value = this.mode === 'remaster' ? 0.24 : 0.0;

      this.echoDelay.connect(echoLP);
      echoLP.connect(this.echoFeedback);
      this.echoFeedback.connect(this.echoDelay);
      echoLP.connect(this.echoGain);
      this.echoGain.connect(this.vacuumFilter);

      // Routing
      this.musicBus.connect(this.vacuumFilter);
      this.musicBus.connect(this.reverbNode);
      this.musicBus.connect(this.echoDelay);
      this.reverbNode.connect(this.reverbGain);
      this.reverbGain.connect(this.vacuumFilter);

      this.sfxBus.connect(this.vacuumFilter);
      this.vacuumFilter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.ctx.addEventListener('statechange', () => {
        if (this.ctx?.state === 'running') {
          this.startDesiredTrackIfRunning();
        }
        this.onStateChangeCb?.();
      });
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        if (this.ctx?.state === 'running') {
          this.startDesiredTrackIfRunning();
        }
        this.onStateChangeCb?.();
      });
    }
    return this.ctx;
  }

  private applyFxChainForMode(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const isRemaster = this.mode === 'remaster';
    this.reverbGain?.gain.setTargetAtTime(isRemaster ? 0.34 : 0.0, now, 0.06);
    this.echoGain?.gain.setTargetAtTime(isRemaster ? 0.24 : 0.0, now, 0.06);
  }

  private createSpaceImpulse(ctx: AudioContext, duration: number, decay: number): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * duration);
    const buffer = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      }
    }
    return buffer;
  }

  private stopOpl2Sequencer(): void {
    for (const id of this.sequencerTimers) {
      window.clearTimeout(id);
    }
    this.sequencerTimers.clear();
  }

  private fadeOutActiveOst(fadeSec = 0.35): void {
    const src = this.activeOstSource;
    const gain = this.activeOstGain;
    this.activeOstSource = null;
    this.activeOstGain = null;
    if (!src || !gain || !this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
      src.stop(now + fadeSec + 0.05);
    } catch {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
  }

  public stopMusic(): void {
    this.ostRunId++;
    this.stopOpl2Sequencer();
    this.fadeOutActiveOst(0.25);
    this.currentTrackKey = null;
  }

  private async loadOstBuffer(ctx: AudioContext, ostKey: OstTrackKey): Promise<AudioBuffer> {
    const url = hdAssetUrl(OST_TRACKS[ostKey].url);
    const cached = this.ostBufferCache.get(url);
    if (cached) return cached;
    const inflight = this.ostFetchInFlight.get(url);
    if (inflight) return inflight;

    const promise = (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`OST HTTP ${res.status}: ${url}`);
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      this.ostBufferCache.set(url, decoded);
      return decoded;
    })();
    this.ostFetchInFlight.set(url, promise);
    try {
      return await promise;
    } finally {
      this.ostFetchInFlight.delete(url);
    }
  }

  private startOstTrack(ostKey: OstTrackKey): void {
    const ctx = this.ctx;
    if (!ctx || !this.ostBus) return;
    this.stopOpl2Sequencer();
    this.currentTrackKey = ostKey;
    const runId = ++this.ostRunId;
    const entry = OST_TRACKS[ostKey];

    void this.loadOstBuffer(ctx, ostKey)
      .then((buffer) => {
        if (runId !== this.ostRunId || this.mode !== 'remaster' || !this.ctx || !this.ostBus) return;
        this.fadeOutActiveOst(0.45);
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = entry.loop;
        const fadeGain = this.ctx.createGain();
        const now = this.ctx.currentTime;
        fadeGain.gain.setValueAtTime(0.0001, now);
        fadeGain.gain.linearRampToValueAtTime(1.0, now + 0.45);
        src.connect(fadeGain);
        fadeGain.connect(this.ostBus);
        src.start(0);
        this.activeOstSource = src;
        this.activeOstGain = fadeGain;
      })
      .catch(() => {
        // Fallback to OPL2 synth if MP3 unavailable
        if (runId !== this.ostRunId || !this.musicData) return;
        const fallback = this.musicData.tracks[entry.opl2Key] ?? Object.values(this.musicData.tracks)[0];
        if (fallback) this.startSequencerForTrack(ostKey, fallback);
      });
  }

  public playTrack(trackKey = 'OST_TITLE'): void {
    const ostKey = resolveOstKey(trackKey);
    this.desiredTrackKey = ostKey;
    const ctx = this.ensureContext();
    if (!ctx) return;

    // In Safari, do not start playback while AudioContext is suspended
    if (ctx.state !== 'running') {
      this.stopMusic();
      this.onStateChangeCb?.();
      return;
    }

    if (this.mode === 'remaster') {
      if (this.currentTrackKey === ostKey && this.activeOstSource) return;
      this.startOstTrack(ostKey);
      return;
    }

    // Authentic 1990 AdLib OPL2 mode
    if (!this.musicData) return;
    const opl2Key = OST_TRACKS[ostKey].opl2Key;
    const track: MusicTrack | undefined =
      this.musicData.tracks[opl2Key] ?? Object.values(this.musicData.tracks)[0];
    if (!track) return;
    if (this.currentTrackKey === ostKey && this.sequencerTimers.size > 0) return;
    this.startSequencerForTrack(ostKey, track);
  }

  private startDesiredTrackIfRunning(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const key = resolveOstKey(this.desiredTrackKey ?? 'OST_TITLE');
    if (this.mode === 'remaster') {
      if (this.currentTrackKey === key && this.activeOstSource) return;
      this.desiredTrackKey = key;
      this.startOstTrack(key);
      return;
    }
    if (!this.musicData) return;
    if (this.currentTrackKey === key && this.sequencerTimers.size > 0) return;
    const opl2Key = OST_TRACKS[key].opl2Key;
    const track = this.musicData.tracks[opl2Key] ?? Object.values(this.musicData.tracks)[0];
    if (!track) return;
    this.desiredTrackKey = key;
    this.startSequencerForTrack(key, track);
  }

  private startSequencerForTrack(trackKey: string, track: MusicTrack): void {
    this.ostRunId++;
    this.fadeOutActiveOst(0.25);
    this.stopOpl2Sequencer();
    this.currentTrackKey = trackKey;

    // Voices 1..N-1 are the AdLib melodic channels (voice 0 is PC speaker monophonic)
    const playableVoices = track.voices.slice(1).filter((v) => v.events.length > 0);
    const voicesToRun = playableVoices.length > 0 ? playableVoices : track.voices.slice(0, 1);

    voicesToRun.forEach((voice, idx) => {
      const inst = track.instruments[idx % Math.max(1, track.instruments.length)] ?? null;
      this.scheduleVoiceStep(track, voice.events, 0, idx, inst);
    });
  }

  private scheduleVoiceStep(
    track: MusicTrack,
    events: MusicTrack['voices'][0]['events'],
    index: number,
    voiceIdx: number,
    inst: MusicInstrument | null
  ): void {
    if (!this.currentTrackKey || !this.ctx || this.ctx.state !== 'running') return;
    const ev = events[index % events.length];
    const nextIdx = (index + 1) % events.length;

    const scheduleNext = (delayMs: number) => {
      const timer = window.setTimeout(() => {
        this.sequencerTimers.delete(timer);
        this.scheduleVoiceStep(track, events, nextIdx, voiceIdx, inst);
      }, delayMs);
      this.sequencerTimers.add(timer);
    };

    if (ev.t === 'note' && ev.n !== undefined && ev.d !== undefined) {
      const dur = slbrDurationSeconds(ev.d, track.tickDiv);
      this.triggerFmNote(ev.n, dur, voiceIdx, inst);
      scheduleNext(Math.max(40, Math.floor(dur * 1000)));
    } else if (ev.t === 'rest' && ev.d !== undefined) {
      const dur = slbrDurationSeconds(ev.d, track.tickDiv);
      scheduleNext(Math.max(40, Math.floor(dur * 1000)));
    } else {
      scheduleNext(10);
    }
  }

  private triggerFmNote(
    midiNote: number,
    dur: number,
    voiceIdx: number,
    inst: MusicInstrument | null
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const now = ctx.currentTime;
    const freq = midiToFreq(Math.max(24, Math.min(96, midiNote)));

    // Derive OPL2 FM ratio and index from GLBR instrument bytes
    const modMult = inst ? OPL_MULT[inst.modChar & 0x0f] : 2;
    const carMult = inst ? OPL_MULT[inst.carChar & 0x0f] : 1;
    const modAtten = inst ? inst.modLevel & 0x3f : 24;
    const modIndex = Math.max(20, (63 - modAtten) * 7.5);

    const carrier = ctx.createOscillator();
    const modulator = ctx.createOscillator();
    const modGain = ctx.createGain();
    const env = ctx.createGain();
    const panner = ctx.createStereoPanner();

    carrier.type = this.mode === 'opl2' ? 'sine' : 'sawtooth';
    modulator.type = 'sine';
    carrier.frequency.setValueAtTime(freq * carMult, now);
    modulator.frequency.setValueAtTime(freq * modMult, now);
    modGain.gain.setValueAtTime(modIndex, now);
    modGain.gain.exponentialRampToValueAtTime(Math.max(5, modIndex * 0.25), now + dur * 0.8);

    const panOffset = this.mode === 'remaster' ? ((voiceIdx % 3) - 1) * 0.42 : 0;
    panner.pan.setValueAtTime(panOffset, now);

    const peak = this.mode === 'opl2' ? 0.14 : 0.11;
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.015);
    env.gain.exponentialRampToValueAtTime(peak * 0.45, now + Math.max(0.05, dur * 0.6));
    env.gain.exponentialRampToValueAtTime(0.0008, now + dur + 0.08);

    modulator.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(env);
    env.connect(panner);
    panner.connect(this.musicBus);

    carrier.start(now);
    modulator.start(now);
    carrier.stop(now + dur + 0.12);
    modulator.stop(now + dur + 0.12);

    // 25th-Century Synth Remaster Layer: Sub-bass octave follower + stereo chorus shimmer
    if (this.mode === 'remaster') {
      // Stereo chorus detuned voice
      const chorusOsc = ctx.createOscillator();
      const chorusGain = ctx.createGain();
      const chorusPan = ctx.createStereoPanner();
      chorusOsc.type = 'triangle';
      chorusOsc.frequency.setValueAtTime(freq * carMult * 1.006, now);
      chorusPan.pan.setValueAtTime(-panOffset || 0.35, now);
      chorusGain.gain.setValueAtTime(0.001, now);
      chorusGain.gain.linearRampToValueAtTime(0.055, now + 0.03);
      chorusGain.gain.exponentialRampToValueAtTime(0.0008, now + dur + 0.14);
      chorusOsc.connect(chorusGain);
      chorusGain.connect(chorusPan);
      chorusPan.connect(this.musicBus);
      chorusOsc.start(now);
      chorusOsc.stop(now + dur + 0.18);

      // Deep sub-bass octave follower on bass/lead channel 0
      if (voiceIdx === 0) {
        const sub = ctx.createOscillator();
        const subGain = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(freq * 0.5, now);
        subGain.gain.setValueAtTime(0.001, now);
        subGain.gain.linearRampToValueAtTime(0.16, now + 0.025);
        subGain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.15);
        sub.connect(subGain);
        subGain.connect(this.musicBus);
        sub.start(now);
        sub.stop(now + dur + 0.2);
      }
    }
  }

  // Procedural Sound Effects for original DOS soundCmd 2..20 with 3D pan (-1..1)
  public playSfx(soundCmd: number, pan = 0): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
    panner.connect(this.sfxBus);

    const isOpl2 = this.mode === 'opl2';

    // Laser / Ship Laser resonant filter sweep (14, 19)
    if (soundCmd === 14 || soundCmd === 19) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = isOpl2 ? 'square' : 'sawtooth';
      osc.frequency.setValueAtTime(soundCmd === 19 ? 1580 : 1240, now);
      osc.frequency.exponentialRampToValueAtTime(soundCmd === 19 ? 160 : 220, now + 0.26);
      filter.type = 'bandpass';
      filter.Q.value = isOpl2 ? 1.5 : 8.0;
      filter.frequency.setValueAtTime(2800, now);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.26);
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(panner);
      osc.start(now);
      osc.stop(now + 0.3);
      return;
    }

    // Explosion / Rocket / K-Cannon procedural whoom + filtered noise (11, 16, 3)
    if (soundCmd === 11 || soundCmd === 16 || soundCmd === 3) {
      const dur = soundCmd === 11 ? 0.65 : 0.38;
      // Sub whoom
      const sub = ctx.createOscillator();
      const subG = ctx.createGain();
      sub.type = isOpl2 ? 'triangle' : 'sine';
      sub.frequency.setValueAtTime(soundCmd === 11 ? 140 : 220, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + dur);
      subG.gain.setValueAtTime(0.35, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + dur);
      sub.connect(subG);
      subG.connect(panner);
      sub.start(now);
      sub.stop(now + dur + 0.04);

      // Noise burst
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(isOpl2 ? 1800 : 1200, now);
      lp.frequency.exponentialRampToValueAtTime(140, now + dur);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.26, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      noise.connect(lp);
      lp.connect(ng);
      ng.connect(panner);
      noise.start(now);
      return;
    }

    // Footstep / 3D corridor movement / turn (10)
    if (soundCmd === 10) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isOpl2 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.075);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      osc.connect(gain);
      gain.connect(panner);
      osc.start(now);
      osc.stop(now + 0.09);
      return;
    }

    // Default weapon / hit / miss / UI cue
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const baseFreq =
      soundCmd === 7 ? 520 : soundCmd === 9 ? 210 : soundCmd === 6 ? 880 : soundCmd === 12 ? 360 : 440;
    osc.type = isOpl2 ? 'square' : 'sawtooth';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(soundCmd === 9 ? 130 : baseFreq * 0.45, now + 0.16);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(panner);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playVictoryFanfare(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const notes = [60, 64, 67, 72, 76, 79];
    notes.forEach((n, idx) => {
      window.setTimeout(() => {
        this.triggerFmNote(n, idx === notes.length - 1 ? 1.1 : 0.22, idx % 3, null);
      }, idx * 145);
    });
  }

  /** Crisp 1988 OVA telemetry decrypt chime + electric charge zap for Logbook updates. */
  public playLogbookUpdatedSfx(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const isOpl2 = this.mode === 'opl2';

    // Rising futuristic telemetry triad (E5 -> B5 -> E6)
    const freqs = [659.25, 987.77, 1318.51];
    freqs.forEach((freq, i) => {
      const start = now + i * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isOpl2 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.015, start + 0.16);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(this.sfxBus!);
      osc.start(start);
      osc.stop(start + 0.3);
    });

    // Subtle electric spark crackle at the tail (~1.85s when card docks into button)
    const zapStart = now + 1.85;
    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(1480, zapStart);
    osc2.frequency.exponentialRampToValueAtTime(520, zapStart + 0.14);
    g2.gain.setValueAtTime(0.001, zapStart);
    g2.gain.linearRampToValueAtTime(0.08, zapStart + 0.01);
    g2.gain.exponentialRampToValueAtTime(0.001, zapStart + 0.16);
    osc2.connect(g2);
    g2.connect(this.sfxBus);
    osc2.start(zapStart);
    osc2.stop(zapStart + 0.18);
  }

  public isVoiceMuted(): boolean {
    return this.voiceMuted;
  }

  public setVoiceMuted(m: boolean): void {
    this.voiceMuted = m;
    if (m) this.stopVoice();
  }

  public stopVoice(): void {
    this.voiceRunId++;
    if (this.activeVoiceTimer !== null) {
      window.clearTimeout(this.activeVoiceTimer);
      this.activeVoiceTimer = null;
    }
    if (this.activeVoiceCleanup) {
      try {
        this.activeVoiceCleanup();
      } catch {
        // Ignore already-stopped nodes
      }
      this.activeVoiceCleanup = null;
    }
  }

  private makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
    const n = 22050;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    const deg = Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  private async loadVoiceBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer> {
    const resolvedUrl = hdAssetUrl(url);
    const cached = this.voiceBufferCache.get(resolvedUrl);
    if (cached) return cached;
    const existing = this.voiceBufferInFlight.get(resolvedUrl);
    if (existing) return existing;
    const p = (async () => {
      const res = await fetch(resolvedUrl);
      if (!res.ok) throw new Error(`Voice clip HTTP ${res.status}: ${resolvedUrl}`);
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      this.voiceBufferCache.set(resolvedUrl, decoded);
      return decoded;
    })();
    this.voiceBufferInFlight.set(resolvedUrl, p);
    try {
      return await p;
    } finally {
      this.voiceBufferInFlight.delete(resolvedUrl);
    }
  }

  /** Preload a batch of voice clips into memory so playback and dynamic stitching have zero fetch/decode stalls. */
  public preloadVoiceClips(urls: string[]): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    for (const url of urls) {
      void this.loadVoiceBuffer(ctx, url).catch(() => {
        // Ignore optional preload failures silently
      });
    }
  }

  /** Preload all Narrator number clips (0..20, 30..90, 100, 1000) and ALL act 1-6 dynamic deck/level/status prefixes into memory. */
  public preloadDynamicNumberClips(): void {
    if (this.dynamicNumbersPreloaded) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.dynamicNumbersPreloaded = true;
    const nums = [
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
      11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
      30, 40, 50, 60, 70, 80, 90, 100, 1000,
    ];
    const dynamicPrefixAndSuffixIds = [
      // Act 2: Derelict decks, airshaft, ship status
      'ECL2_B32_A325_s0', 'ECL2_B32_8F71_s0', 'ECL2_B33_A316_s0',
      'ECL2_B34_90F9_s0', 'ECL2_B34_9118_s0', 'ECL2_B34_9139_s0',
      'ECL2_B34_915B_s0', 'ECL2_B34_917C_s0', 'ECL2_B34_919F_s0',
      // Act 3: Docking bay, labs, pirate vessel levels & timer
      'ECL3_B48_891A_s0', 'ECL3_B49_978C_s0', 'ECL3_B49_97D1_s0',
      'ECL3_B50_8935_s0', 'ECL3_B50_922F_s0',
      // Act 4: Desert counts, Mars base levels, passcards, patrols & sensors
      'ECL4_B65_920A_s0', 'ECL4_B65_9218_s0', 'ECL4_B65_9C99_s0', 'ECL4_B65_9F72_s0',
      'ECL4_B66_86A6_s0', 'ECL4_B66_86A6_s1', 'ECL4_B66_8B33_s0', 'ECL4_B66_8B46_s0',
      'ECL4_B66_8B56_s0', 'ECL4_B66_8B64_s0', 'ECL4_B66_938E_s0', 'ECL4_B66_9D60_s0',
      'ECL4_B66_A076_s0', 'ECL4_B66_A203_s0', 'ECL4_B66_A2C7_s0', 'ECL4_B66_A2F5_s0',
      // Act 6: Citadel/Core countdowns, spaceport accounts & ship status
      'ECL6_B97_A048_s0', 'ECL6_B98_82FD_s0', 'ECL6_B98_845B_s0',
      'ECL6_B99_82A5_s0', 'ECL6_B99_8310_s0', 'ECL6_B99_835E_s0', 'ECL6_B99_8397_s0',
      'ECL6_B99_83AE_s0', 'ECL6_B99_8673_s0', 'ECL6_B99_879C_s0', 'ECL6_B99_87AD_s0',
      'ECL6_B99_87BE_s0', 'ECL6_B99_87CF_s0', 'ECL6_B99_87E0_s0', 'ECL6_B99_87F1_s0',
      'ECL6_B99_8B1A_s0', 'ECL6_B99_8B46_s0', 'ECL6_B99_8C1F_s0', 'ECL6_B99_8C36_s0',
      'ECL6_B99_8C4C_s0', 'ECL6_B99_8D1A_s0', 'ECL6_B99_8D31_s0',
    ];
    const urls = [
      ...nums.map((n) => `/hd_assets/voice/NUM_${n}.mp3`),
      ...dynamicPrefixAndSuffixIds.map((id) => `/hd_assets/voice/${id}.mp3`),
    ];
    this.preloadVoiceClips(urls);
  }

  /** Finds non-silent [startSec, durSec] within an AudioBuffer so stitched speech flows with zero awkward dead air. */
  private getTrimmedVoiceBounds(
    buffer: AudioBuffer,
    trimStart: boolean,
    trimEnd: boolean
  ): { offset: number; duration: number } {
    const sr = buffer.sampleRate;
    const len = buffer.length;
    if (len === 0) return { offset: 0, duration: 0 };
    const ch = buffer.getChannelData(0);
    const thresh = 0.012;
    let first = 0;
    let last = len - 1;
    if (trimStart) {
      while (first < len && Math.abs(ch[first]) < thresh) first++;
      first = Math.max(0, first - Math.floor(sr * 0.015));
    }
    if (trimEnd) {
      while (last > first && Math.abs(ch[last]) < thresh) last--;
      last = Math.min(len - 1, last + Math.floor(sr * 0.02));
    }
    if (first >= last) return { offset: 0, duration: buffer.duration };
    return { offset: first / sr, duration: (last - first + 1) / sr };
  }

  private routeVoiceWithFx(
    ctx: AudioContext,
    src: AudioBufferSourceNode,
    dest: AudioNode,
    filterType: string | null | undefined,
    durationSec: number
  ): () => void {
    const outGain = ctx.createGain();
    outGain.gain.value = 1.05 * this.voiceVolume;
    outGain.connect(dest);

    if (!filterType) {
      src.connect(outGain);
      return () => {
        try { src.stop(); } catch {}
        try { src.disconnect(); } catch {}
        try { outGain.disconnect(); } catch {}
      };
    }

    if (filterType === 'recovered_log') {
      // Heavy damaged flight-recorder static, tape crunch, narrowband EQ & radio feedback
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 460;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2500;
      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1380;
      mid.Q.value = 1.8;
      mid.gain.value = 6.5;

      const shaper = ctx.createWaveShaper();
      shaper.curve = this.makeDistortionCurve(28);
      shaper.oversample = '2x';

      const voiceGain = ctx.createGain();
      voiceGain.gain.value = 0.9;

      const noiseLen = Math.max(ctx.sampleRate, Math.ceil(ctx.sampleRate * Math.min(3, durationSec + 0.5)));
      const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
      const ch = noiseBuf.getChannelData(0);
      let pink = 0;
      for (let i = 0; i < noiseLen; i++) {
        const white = Math.random() * 2 - 1;
        pink = 0.92 * pink + 0.08 * white;
        const pop = Math.random() < 0.0022 ? (Math.random() * 2 - 1) * 1.9 : 0;
        ch[i] = Math.max(-1, Math.min(1, pink * 0.85 + white * 0.35 + pop));
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      const noiseBP = ctx.createBiquadFilter();
      noiseBP.type = 'bandpass';
      noiseBP.frequency.value = 1850;
      noiseBP.Q.value = 0.7;

      const noiseGain = ctx.createGain();
      noiseGain.gain.value = 0.24;

      const fbOsc = ctx.createOscillator();
      fbOsc.type = 'sine';
      fbOsc.frequency.value = 2320;
      const fbLfo = ctx.createOscillator();
      fbLfo.type = 'sine';
      fbLfo.frequency.value = 1.4;
      const fbLfoDepth = ctx.createGain();
      fbLfoDepth.gain.value = 160;
      const fbGain = ctx.createGain();
      fbGain.gain.value = 0.018;

      const now = ctx.currentTime;
      for (let t = 0.35; t < durationSec + 0.5; t += 2.5) {
        fbGain.gain.setValueAtTime(0.014, now + t);
        fbGain.gain.linearRampToValueAtTime(0.055, now + t + 0.14);
        fbGain.gain.exponentialRampToValueAtTime(0.014, now + t + 0.5);
        voiceGain.gain.setValueAtTime(0.9, now + t + 0.85);
        voiceGain.gain.setValueAtTime(0.28, now + t + 0.89);
        voiceGain.gain.setValueAtTime(0.9, now + t + 0.96);
      }

      src.connect(hp);
      hp.connect(lp);
      lp.connect(mid);
      mid.connect(shaper);
      shaper.connect(voiceGain);
      voiceGain.connect(outGain);

      noiseSrc.connect(noiseBP);
      noiseBP.connect(noiseGain);
      noiseGain.connect(outGain);

      fbLfo.connect(fbLfoDepth);
      fbLfoDepth.connect(fbOsc.frequency);
      fbOsc.connect(fbGain);
      fbGain.connect(outGain);

      noiseSrc.start();
      fbOsc.start();
      fbLfo.start();

      return () => {
        try { src.stop(); } catch {}
        try { noiseSrc.stop(); } catch {}
        try { fbOsc.stop(); } catch {}
        try { fbLfo.stop(); } catch {}
        try { outGain.disconnect(); } catch {}
      };
    }

    if (filterType === 'comms_bandpass' || filterType === 'pa_speaker') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = filterType === 'pa_speaker' ? 420 : 300;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = filterType === 'pa_speaker' ? 2800 : 3600;
      const peak = ctx.createBiquadFilter();
      peak.type = 'peaking';
      peak.frequency.value = 1550;
      peak.gain.value = filterType === 'pa_speaker' ? 5 : 2.5;
      src.connect(hp);
      hp.connect(lp);
      lp.connect(peak);
      peak.connect(outGain);
    } else if (filterType === 'hologram_shimmer') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 240;
      const delay = ctx.createDelay(0.2);
      delay.delayTime.value = 0.028;
      const wet = ctx.createGain();
      wet.gain.value = 0.34;
      src.connect(hp);
      hp.connect(outGain);
      hp.connect(delay);
      delay.connect(wet);
      wet.connect(outGain);
    } else if (filterType === 'robot_vocoder') {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 220;
      const delay = ctx.createDelay(0.1);
      delay.delayTime.value = 0.011;
      const fb = ctx.createGain();
      fb.gain.value = 0.45;
      const wet = ctx.createGain();
      wet.gain.value = 0.45;
      src.connect(hp);
      hp.connect(outGain);
      hp.connect(delay);
      delay.connect(fb);
      fb.connect(delay);
      delay.connect(wet);
      wet.connect(outGain);
    } else {
      src.connect(outGain);
    }

    return () => {
      try { src.stop(); } catch {}
      try { src.disconnect(); } catch {}
      try { outGain.disconnect(); } catch {}
    };
  }

  /** Deep sub-bass hull lurch / explosion rumble SFX for screen-shake beats */
  public playHullShakeRumble(intensity: 'mild' | 'heavy' = 'heavy'): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const dur = intensity === 'heavy' ? 1.15 : 0.7;

    // Deep sub-bass hull thud
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = this.mode === 'opl2' ? 'triangle' : 'sine';
    sub.frequency.setValueAtTime(intensity === 'heavy' ? 82 : 64, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + dur);
    subGain.gain.setValueAtTime(intensity === 'heavy' ? 0.45 : 0.24, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(subGain);
    subGain.connect(this.sfxBus);
    sub.start(now);
    sub.stop(now + dur + 0.05);

    // Filtered rumble noise burst (weapons recoil / bulkhead tremor)
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(intensity === 'heavy' ? 420 : 280, now);
    lp.frequency.exponentialRampToValueAtTime(65, now + dur);
    lp.Q.value = 2.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(intensity === 'heavy' ? 0.34 : 0.18, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(lp);
    lp.connect(ng);
    ng.connect(this.sfxBus);
    noise.start(now);
  }

  /** Procedural 1988 Anime OVA rocket thruster ignition & launch bay roar */
  public playRocketLaunchRumble(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const dur = 2.4;

    // Low-end rocket afterburner thrust noise
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.setValueAtTime(160, now);
    bp.frequency.exponentialRampToValueAtTime(980, now + 0.75);
    bp.frequency.exponentialRampToValueAtTime(240, now + dur);
    bp.Q.value = 1.6;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.01, now);
    ng.gain.linearRampToValueAtTime(0.36, now + 0.35);
    ng.gain.setValueAtTime(0.32, now + 1.3);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(this.sfxBus);
    noise.start(now);

    // Rising turbine spool whine
    const turbine = ctx.createOscillator();
    const tg = ctx.createGain();
    turbine.type = this.mode === 'opl2' ? 'square' : 'sawtooth';
    turbine.frequency.setValueAtTime(110, now);
    turbine.frequency.exponentialRampToValueAtTime(460, now + 1.1);
    turbine.frequency.exponentialRampToValueAtTime(280, now + dur);
    const tlp = ctx.createBiquadFilter();
    tlp.type = 'lowpass';
    tlp.frequency.value = 800;
    tg.gain.setValueAtTime(0.005, now);
    tg.gain.linearRampToValueAtTime(0.09, now + 0.4);
    tg.gain.exponentialRampToValueAtTime(0.001, now + dur);
    turbine.connect(tlp);
    tlp.connect(tg);
    tg.connect(this.sfxBus);
    turbine.start(now);
    turbine.stop(now + dur + 0.05);

    // Sub-bass ignition whoom
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(55, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + dur);
    sg.gain.setValueAtTime(0.01, now);
    sg.gain.linearRampToValueAtTime(0.34, now + 0.25);
    sg.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(sg);
    sg.connect(this.sfxBus);
    sub.start(now);
    sub.stop(now + dur + 0.05);
  }

  /** Metallic docking clamp + pneumatic airlock seal SFX */
  public playAirlockDockSfx(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;

    // Metallic clamp clunk
    const clunk = ctx.createOscillator();
    const cg = ctx.createGain();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(145, now);
    clunk.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    cg.gain.setValueAtTime(0.32, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    clunk.connect(cg);
    cg.connect(this.sfxBus);
    clunk.start(now);
    clunk.stop(now + 0.2);

    // Pneumatic airlock hiss
    const dur = 0.55;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const hiss = ctx.createBufferSource();
    hiss.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3400, now + 0.14);
    hp.frequency.exponentialRampToValueAtTime(1400, now + 0.14 + dur);
    hp.Q.value = 1.8;
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.001, now);
    hg.gain.setValueAtTime(0.14, now + 0.14);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.14 + dur);
    hiss.connect(hp);
    hp.connect(hg);
    hg.connect(this.sfxBus);
    hiss.start(now + 0.14);
  }

  public async playVoiceClips(
    clips: VoiceClipRef[],
    pauseMs = 150,
    onEnded?: () => void
  ): Promise<void> {
    this.stopVoice();
    if (this.voiceMuted || clips.length === 0) {
      onEnded?.();
      return;
    }
    const runId = this.voiceRunId;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) {
      onEnded?.();
      return;
    }
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore if blocked
      }
    }

    // Preload ALL clips in this sequence in parallel before starting so stitched playback never stalls
    const buffers = await Promise.all(
      clips.map((c) => this.loadVoiceBuffer(ctx, c.url).catch(() => null))
    );
    if (runId !== this.voiceRunId) return;

    const playable: Array<{ clip: VoiceClipRef; buffer: AudioBuffer }> = [];
    for (let i = 0; i < clips.length; i++) {
      const buf = buffers[i];
      if (buf) playable.push({ clip: clips[i], buffer: buf });
    }
    if (playable.length === 0) {
      onEnded?.();
      return;
    }

    // Seamless zero-pause Web Audio timeline scheduling when stitching dynamic clips (e.g. "You are on deck" + "3")
    if (playable.length > 1 && pauseMs <= 25) {
      const gapSec = Math.max(0, pauseMs / 1000);
      const cleanups: Array<() => void> = [];
      let cursor = ctx.currentTime + 0.015;
      let lastSrc: AudioBufferSourceNode | null = null;

      for (let i = 0; i < playable.length; i++) {
        const { clip, buffer } = playable[i];
        const isFirst = i === 0;
        const { offset, duration } = this.getTrimmedVoiceBounds(buffer, !isFirst, true);
        if (duration <= 0.01) continue;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const cleanup = this.routeVoiceWithFx(
          ctx,
          src,
          this.masterGain!,
          clip.engine_filter,
          duration
        );
        cleanups.push(cleanup);
        src.start(cursor, offset, duration);
        cursor += duration + gapSec;
        lastSrc = src;
      }

      if (!lastSrc) {
        onEnded?.();
        return;
      }

      const stopAll = () => {
        for (const fn of cleanups) {
          try {
            fn();
          } catch {
            // ignore
          }
        }
      };
      this.activeVoiceCleanup = stopAll;
      lastSrc.onended = () => {
        if (runId !== this.voiceRunId) return;
        stopAll();
        this.activeVoiceCleanup = null;
        onEnded?.();
      };
      return;
    }

    const playIndex = (idx: number) => {
      if (runId !== this.voiceRunId) return;
      if (idx >= playable.length) {
        this.activeVoiceCleanup = null;
        onEnded?.();
        return;
      }
      const { clip, buffer } = playable[idx];
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      // Connect straight to masterGain (bypassing vacuumFilter so dialogue stays crystal clear)
      const cleanup = this.routeVoiceWithFx(
        ctx,
        src,
        this.masterGain!,
        clip.engine_filter,
        buffer.duration
      );
      this.activeVoiceCleanup = cleanup;
      src.onended = () => {
        if (runId !== this.voiceRunId) return;
        cleanup();
        this.activeVoiceCleanup = null;
        if (idx + 1 < playable.length) {
          this.activeVoiceTimer = window.setTimeout(() => {
            this.activeVoiceTimer = null;
            playIndex(idx + 1);
          }, pauseMs);
        } else {
          onEnded?.();
        }
      };
      src.start(0);
    };

    playIndex(0);
  }
}
