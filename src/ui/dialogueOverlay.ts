import type {
  CutsceneEntry,
  DialogueLine,
  GameDataBundle,
  PicAnimationRecord,
  VoiceClipRef,
  VoiceManifestData,
} from '../engine/types';
import { BuckRogersAudioEngine } from '../audio/synthEngine';
import { hdAssetUrl } from '../engine/assetUrl';
import { PICTURE_KEY_VIDEO_MAP } from '../engine/campaignState';

export interface ActiveDialogueBeat {
  id: string;
  ecl: string;
  addr: string;
  pictureKey: string | null;
  pictureKind: string;
  lines: DialogueLine[];
  matchedCutscene: CutsceneEntry | null;
  picAnim?: PicAnimationRecord | null;
  /** Muted looping video backdrop (e.g. CS_ECL1_B16_BUCK_STILL.mp4, CS_ECL1_B16_EARTH_LOOP.mp4) with TTS voiceover */
  loopVideoUrl?: string | null;
  /** Unmuted spoken Flow video (e.g. CS_ECL1_B16_OFFICER_BRIEFING.mp4) — plays Flow's own lip-synced audio, no TTS over it */
  spokenVideoUrl?: string | null;
  /** Optional header tag for multi-beat scripted sequences (shown in dev debug mode) */
  sequenceLabel?: string;
  /** Optional clean player-facing title override */
  titleOverride?: string;
  /** Auto-advance to the next beat 1s after the final line/video finishes (pausing 5s if user scrolls) */
  autoContinue?: boolean;
  /** Dock cleanly at the bottom edge with transparent backdrop so 3D corridor sprites stay fully visible */
  dockBottom?: boolean;
}

export function getDaxStillUrl(pictureKey: string | null | undefined): string | null {
  if (!pictureKey) return null;
  if (pictureKey.startsWith('/')) return hdAssetUrl(pictureKey);
  const safe = pictureKey.replace('.DAX#', '_').replace(/[^A-Za-z0-9_]/g, '');
  if (!safe) return null;
  return hdAssetUrl(`/hd_assets/stills/${safe}.png`);
}

export function formatSpeakerLabel(speaker: string): string {
  if (speaker === 'NARRATOR') return 'MISSION LOG';
  if (speaker === 'HOLOGRAM') return 'HOLOGRAM TRANSMISSION';
  if (speaker === 'LOGBOOK') return 'RECOVERED LOG';
  if (speaker === 'UNATTRIBUTED_QUOTE') return 'COMMS VOICE';
  if (speaker === 'DYNAMIC_OR_EMPTY') return 'SYSTEM SIGNAL';
  if (speaker.startsWith('PORTRAIT_')) return 'NPC COMMS';
  return speaker;
}

const AUTO_CONTINUE_DELAY_MS = 1000;
const INTER_LINE_DELAY_MS = 380;
const MANUAL_SCROLL_HOLD_MS = 5000;

export class DialogueOverlay {
  private dialog: HTMLDialogElement;
  private beat: ActiveDialogueBeat | null = null;
  private voiceManifest: VoiceManifestData | null = null;
  private devDebug = false;
  private textSpeed: 'typewriter' | 'instant' = 'typewriter';

  // Continuous scrolling transcript state
  private currentLineIdx = 0;
  private revealedCount = 0;
  private beatFinishedSpeaking = false;
  private isSpeaking = false;

  // Timers & manual scroll pause tracking
  private animTimer: number | null = null;
  private animFrameIdx = 0;
  private useOgCels = false;
  private nextLineTimer: number | null = null;
  private fallbackSpeechTimer: number | null = null;
  private autoContinueTimer: number | null = null;
  private scrollResumeTimer: number | null = null;
  private userScrollPauseUntil = 0;
  private programmaticScrollUntil = 0;

  private onComplete: (() => void) | null = null;
  private onSkipSequence: (() => void) | null = null;
  private onLaunchCutscene: ((cs: CutsceneEntry) => void) | null = null;
  private onOpenSaveLoad: (() => void) | null = null;
  private onLineReveal: ((line: DialogueLine, idx: number) => void) | null = null;
  private pausedForModal = false;

  constructor(private audio: BuckRogersAudioEngine) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'ova-dialog';
    this.dialog.setAttribute('aria-labelledby', 'dlg-speaker-title');
    this.dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      this.close(false);
    });
    this.dialog.addEventListener('keydown', (e) => {
      if (e.key === 'F10') {
        e.preventDefault();
        this.setDevDebug(!this.devDebug);
        return;
      }
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        this.handleManualNext();
      }
    });
    document.body.appendChild(this.dialog);
  }

  public setVoiceManifest(manifest: VoiceManifestData): void {
    this.voiceManifest = manifest;
  }

  public isDevDebug(): boolean {
    return this.devDebug;
  }

  public setDevDebug(enabled: boolean): void {
    this.devDebug = enabled;
    if (this.dialog.open) {
      this.applyDevVisibility();
    }
  }

  public setTextSpeed(speed: 'typewriter' | 'instant'): void {
    this.textSpeed = speed;
  }

  public getTextSpeed(): 'typewriter' | 'instant' {
    return this.textSpeed;
  }

  public setSaveLoadHandler(fn: () => void): void {
    this.onOpenSaveLoad = fn;
  }

  public setLineRevealHandler(fn: (line: DialogueLine, idx: number) => void): void {
    this.onLineReveal = fn;
  }

  public getActiveState(): { beat: ActiveDialogueBeat; currentLineIdx: number } | null {
    if (!this.dialog.open || !this.beat) return null;
    return {
      beat: structuredClone(this.beat),
      currentLineIdx: this.currentLineIdx,
    };
  }

  public pauseForModal(): void {
    if (!this.dialog.open) return;
    this.pausedForModal = true;
    if (this.nextLineTimer !== null) {
      window.clearTimeout(this.nextLineTimer);
      this.nextLineTimer = null;
    }
    if (this.fallbackSpeechTimer !== null) {
      window.clearTimeout(this.fallbackSpeechTimer);
      this.fallbackSpeechTimer = null;
    }
    if (this.autoContinueTimer !== null) {
      window.clearTimeout(this.autoContinueTimer);
      this.autoContinueTimer = null;
    }
    this.audio.stopVoice();
    this.isSpeaking = false;
    const sv = this.dialog.querySelector<HTMLVideoElement>('#dlg-spoken-video');
    if (sv && !sv.paused) {
      try { sv.pause(); } catch { /* ignore */ }
    }
  }

  public resumeFromModal(): void {
    if (!this.pausedForModal) return;
    this.pausedForModal = false;
    if (!this.dialog.open || !this.beat) return;
    const sv = this.dialog.querySelector<HTMLVideoElement>('#dlg-spoken-video');
    if (sv && sv.paused && !sv.ended) {
      sv.play().catch(() => {});
      return;
    }
    if (this.beatFinishedSpeaking && this.beat.autoContinue) {
      this.scheduleAutoContinue(AUTO_CONTINUE_DELAY_MS);
    }
  }

  public forceDismiss(): void {
    this.pausedForModal = false;
    this.clearAllTimers();
    this.stopEmbeddedVideos();
    this.audio.stopVoice();
    this.isSpeaking = false;
    this.audio.setCutsceneDucking(false);
    if (this.dialog.open) this.dialog.close();
    this.beat = null;
    this.onComplete = null;
    this.onSkipSequence = null;
    this.onLaunchCutscene = null;
  }

  public showBeat(
    beat: ActiveDialogueBeat,
    onLaunchCutscene?: (cs: CutsceneEntry) => void,
    onComplete?: () => void,
    onSkipSequence?: () => void,
    startLineIdx = 0
  ): void {
    const cleanLines = beat.lines.filter((l) => l.text && l.text.trim().length > 0);
    if (cleanLines.length === 0 && !beat.pictureKey && !beat.spokenVideoUrl && !beat.loopVideoUrl) {
      onComplete?.();
      return;
    }
    this.clearAllTimers();
    this.audio.stopVoice();
    const autoLoopVideo =
      !beat.spokenVideoUrl && !beat.loopVideoUrl && beat.pictureKey
        ? PICTURE_KEY_VIDEO_MAP[beat.pictureKey] ?? null
        : beat.loopVideoUrl ?? null;

    this.beat = {
      ...beat,
      loopVideoUrl: autoLoopVideo,
      lines:
        cleanLines.length > 0
          ? cleanLines
          : [
              {
                id: `${beat.id}_VISUAL`,
                ecl: beat.ecl,
                addr: beat.addr,
                op: 'PRINT',
                text_kind: 'literal',
                text: `VISUAL CONTACT LOCKED: ${beat.pictureKey ?? beat.id}`,
                picture: null,
                picture_keys: beat.pictureKey ? [beat.pictureKey] : [],
                picture_load_id: beat.id,
                picture_load_ids: [beat.id],
                entry_vectors: [],
                sprite_id: null,
                word_count: 4,
                speaker: 'NARRATOR',
                voice: 'narrator',
                confidence: 'high',
                evidence: 'visual_still',
              },
            ],
    };
    this.currentLineIdx = 0;
    this.revealedCount = 0;
    this.beatFinishedSpeaking = false;
    this.userScrollPauseUntil = 0;
    this.animFrameIdx = 0;
    this.onLaunchCutscene = onLaunchCutscene ?? null;
    this.onComplete = onComplete ?? null;
    this.onSkipSequence = onSkipSequence ?? null;
    this.audio.setCutsceneDucking(true);

    this.pausedForModal = false;
    this.renderShell();
    const shouldDockBottom = Boolean(
      this.beat.dockBottom ||
        (!this.beat.pictureKey && !this.beat.spokenVideoUrl && !this.beat.loopVideoUrl)
    );
    this.dialog.classList.toggle('ova-dialog--bottom', shouldDockBottom);
    if (!this.dialog.open) this.dialog.showModal();

    if (!this.beat.spokenVideoUrl) {
      const clampedStart = Math.max(0, Math.min(this.beat.lines.length - 1, Math.floor(startLineIdx || 0)));
      if (clampedStart > 0) {
        const list = this.dialog.querySelector<HTMLElement>('#dlg-transcript-list');
        if (list) {
          for (let i = 0; i < clampedStart; i++) {
            const prevLine = this.beat.lines[i];
            if (!prevLine) continue;
            const entry = document.createElement('div');
            entry.dataset.lineEntry = String(i);
            entry.className = 'transition-colors duration-300 text-slate-400 opacity-65';
            entry.innerHTML = `<p class="font-mono text-sm md:text-[15px] leading-relaxed whitespace-pre-line">${escapeHtml(prevLine.text ?? '')}</p>`;
            list.appendChild(entry);
          }
          this.revealedCount = clampedStart;
        }
      }
      this.revealAndSpeakLine(clampedStart);
    }
  }

  public isOpen(): boolean {
    return this.dialog.open;
  }

  private clearAllTimers(): void {
    if (this.animTimer !== null) {
      window.clearTimeout(this.animTimer);
      this.animTimer = null;
    }
    if (this.nextLineTimer !== null) {
      window.clearTimeout(this.nextLineTimer);
      this.nextLineTimer = null;
    }
    if (this.fallbackSpeechTimer !== null) {
      window.clearTimeout(this.fallbackSpeechTimer);
      this.fallbackSpeechTimer = null;
    }
    if (this.autoContinueTimer !== null) {
      window.clearTimeout(this.autoContinueTimer);
      this.autoContinueTimer = null;
    }
    if (this.scrollResumeTimer !== null) {
      window.clearTimeout(this.scrollResumeTimer);
      this.scrollResumeTimer = null;
    }
  }

  private stopEmbeddedVideos(): void {
    this.dialog.querySelectorAll<HTMLVideoElement>('video').forEach((v) => {
      try {
        v.pause();
        v.currentTime = 0;
      } catch {
        // ignore
      }
    });
  }

  private isUserScrolling(): boolean {
    return performance.now() < this.userScrollPauseUntil;
  }

  private markUserScrollInteraction(): void {
    this.userScrollPauseUntil = performance.now() + MANUAL_SCROLL_HOLD_MS;
    if (this.autoContinueTimer !== null) {
      window.clearTimeout(this.autoContinueTimer);
      this.autoContinueTimer = null;
    }
    const badge = this.dialog.querySelector<HTMLElement>('#dlg-scroll-paused');
    if (badge) badge.classList.remove('hidden');

    if (this.scrollResumeTimer !== null) {
      window.clearTimeout(this.scrollResumeTimer);
    }
    this.scrollResumeTimer = window.setTimeout(() => {
      this.scrollResumeTimer = null;
      this.userScrollPauseUntil = 0;
      const b = this.dialog.querySelector<HTMLElement>('#dlg-scroll-paused');
      if (b) b.classList.add('hidden');
      this.smoothScrollToActiveBottom();
      // If the beat already finished speaking while the player was scrolling, auto-continue now!
      if (this.beatFinishedSpeaking && this.beat?.autoContinue) {
        this.scheduleAutoContinue(AUTO_CONTINUE_DELAY_MS);
      }
    }, MANUAL_SCROLL_HOLD_MS);
  }

  private smoothScrollToActiveBottom(): void {
    const box = this.dialog.querySelector<HTMLElement>('#dlg-transcript-box');
    if (!box) return;
    this.programmaticScrollUntil = performance.now() + 650;
    box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
  }

  private scheduleAutoContinue(delayMs: number): void {
    if (this.autoContinueTimer !== null) {
      window.clearTimeout(this.autoContinueTimer);
    }
    if (this.isUserScrolling()) return;
    this.autoContinueTimer = window.setTimeout(() => {
      this.autoContinueTimer = null;
      if (!this.dialog.open || !this.beat) return;
      if (this.isUserScrolling()) return;
      this.close(false);
    }, delayMs);
  }

  private getVoiceClipsForLine(
    line: DialogueLine | undefined
  ): { clips: VoiceClipRef[]; pauseMs: number } | null {
    if (!line) return null;
    if (line.dynamicClips && line.dynamicClips.length > 0) {
      return { clips: line.dynamicClips, pauseMs: line.dynamicPauseMs ?? 55 };
    }
    const vEntry = this.voiceManifest?.lines[line.id];
    if (vEntry && vEntry.clips.length > 0) {
      return { clips: vEntry.clips, pauseMs: vEntry.pause_ms ?? 150 };
    }
    return null;
  }

  private revealAndSpeakLine(idx: number): void {
    if (!this.beat) return;
    const line = this.beat.lines[idx];
    if (!line) return;

    this.currentLineIdx = idx;
    this.beatFinishedSpeaking = false;
    this.onLineReveal?.(line, idx);
    if (this.nextLineTimer !== null) {
      window.clearTimeout(this.nextLineTimer);
      this.nextLineTimer = null;
    }
    if (this.fallbackSpeechTimer !== null) {
      window.clearTimeout(this.fallbackSpeechTimer);
      this.fallbackSpeechTimer = null;
    }
    if (this.autoContinueTimer !== null) {
      window.clearTimeout(this.autoContinueTimer);
      this.autoContinueTimer = null;
    }

    const hasPlayableVoice = (l: DialogueLine): boolean => {
      if (this.audio.isVoiceMuted()) return false;
      return this.getVoiceClipsForLine(l) !== null;
    };

    const appendLineToTranscript = (lineIdx: number, highlight: boolean) => {
      const l = this.beat?.lines[lineIdx];
      if (!l || !list || lineIdx < this.revealedCount) return;
      if (highlight) {
        // Dim previously spoken lines softly so the newly active line pops
        list.querySelectorAll<HTMLElement>('[data-line-entry]').forEach((el) => {
          el.classList.remove('text-slate-100', 'text-amber-100', 'text-cyan-200', 'opacity-100');
          el.classList.add('text-slate-400', 'opacity-65');
        });
      }
      const tone =
        l.voice === 'hologram'
          ? 'text-cyan-200'
          : l.voice === 'character'
          ? 'text-amber-100'
          : 'text-slate-100';

      const entry = document.createElement('div');
      entry.dataset.lineEntry = String(lineIdx);
      entry.className = `dialogue-entry-enter transition-colors duration-300 ${tone} opacity-100`;
      entry.innerHTML = `
        <p class="font-mono text-sm md:text-[15px] leading-relaxed whitespace-pre-line">${escapeHtml(l.text ?? '')}</p>
        <div data-dev-only class="${this.devDebug ? '' : 'hidden '}mt-1 flex items-center justify-between text-[10px] font-mono text-slate-500">
          <span>OP: ${l.op} (${l.confidence})</span>
          <span>ID: ${l.id}</span>
        </div>
      `;
      list.appendChild(entry);
      this.revealedCount = lineIdx + 1;
    };

    // Append line into scrollable transcript if not already revealed
    const list = this.dialog.querySelector<HTMLElement>('#dlg-transcript-list');

    // If textSpeed === 'instant', immediately populate all lines of the beat into the transcript box
    // (voiceover still speaks the current line smoothly, and unvoiced lines close in 1 Enter!)
    if (this.textSpeed === 'instant' && this.beat.lines.length > 1) {
      for (let i = 0; i < this.beat.lines.length; i++) {
        appendLineToTranscript(i, false);
      }
      if (!hasPlayableVoice(line) && !this.beat.autoContinue) {
        this.currentLineIdx = this.beat.lines.length - 1;
      }
    }

    // If this line has no playable voice clip (unsynthesized or muted) and we're NOT in an auto-paced briefing,
    // immediately reveal all consecutive unvoiced lines together so short multi-line signs close with 1 press of Enter!
    if (!hasPlayableVoice(line) && !this.beat.autoContinue) {
      let lastIdx = idx;
      appendLineToTranscript(idx, false);
      while (lastIdx + 1 < this.beat.lines.length && !hasPlayableVoice(this.beat.lines[lastIdx + 1])) {
        lastIdx += 1;
        appendLineToTranscript(lastIdx, false);
      }
      this.currentLineIdx = lastIdx;
      const lastLine = this.beat.lines[lastIdx];
      const counterEl = this.dialog.querySelector('#dlg-line-counter');
      if (counterEl) counterEl.textContent = `${lastIdx + 1}/${this.beat.lines.length}`;
      const addrEl = this.dialog.querySelector('#dlg-line-addr');
      if (addrEl) {
        addrEl.textContent = `${lastLine.ecl} • ${lastLine.addr}${this.beat.pictureKey ? ` • ${this.beat.pictureKey}` : ''}`;
      }
      const nextBtn = this.dialog.querySelector<HTMLButtonElement>('#dlg-next');
      if (nextBtn) {
        const hasMore = lastIdx < this.beat.lines.length - 1;
        nextBtn.textContent = hasMore ? 'NEXT [SPACE] →' : 'CONTINUE [ENTER] ✓';
      }
      if (!this.isUserScrolling()) {
        requestAnimationFrame(() => this.smoothScrollToActiveBottom());
      }
      this.audio.stopVoice();
      this.isSpeaking = false;
      this.updateDevReplayBadge();
      if (lastIdx < this.beat.lines.length - 1) {
        // Next line IS voiced — hand off to it after a brief beat
        this.nextLineTimer = window.setTimeout(() => {
          this.nextLineTimer = null;
          if (this.dialog.open && this.beat) this.revealAndSpeakLine(lastIdx + 1);
        }, INTER_LINE_DELAY_MS);
      } else {
        this.beatFinishedSpeaking = true;
      }
      return;
    }

    appendLineToTranscript(idx, true);

    // Update dev header telemetry & player Next/Continue button label
    const counterEl = this.dialog.querySelector('#dlg-line-counter');
    if (counterEl) counterEl.textContent = `${idx + 1}/${this.beat.lines.length}`;
    const addrEl = this.dialog.querySelector('#dlg-line-addr');
    if (addrEl) {
      addrEl.textContent = `${line.ecl} • ${line.addr}${this.beat.pictureKey ? ` • ${this.beat.pictureKey}` : ''}`;
    }
    const nextBtn = this.dialog.querySelector<HTMLButtonElement>('#dlg-next');
    if (nextBtn) {
      const hasMore = idx < this.beat.lines.length - 1;
      nextBtn.textContent = hasMore ? 'NEXT [SPACE] →' : 'CONTINUE [ENTER] ✓';
    }

    // Smoothly scroll the newly spoken text up into the active bottom slot (unless user is scrolling!)
    if (!this.isUserScrolling()) {
      requestAnimationFrame(() => this.smoothScrollToActiveBottom());
    }

    // Play voiceover audio (or timed reading fallback if voice is muted / unsynthesized)
    this.audio.stopVoice();
    this.isSpeaking = false;
    this.updateDevReplayBadge();

    const onLineDone = () => {
      if (!this.dialog.open || !this.beat || this.currentLineIdx !== idx) return;
      this.isSpeaking = false;
      this.updateDevReplayBadge();

      if (idx < this.beat.lines.length - 1) {
        this.nextLineTimer = window.setTimeout(() => {
          this.nextLineTimer = null;
          if (this.dialog.open && this.beat) {
            this.revealAndSpeakLine(idx + 1);
          }
        }, INTER_LINE_DELAY_MS);
      } else {
        this.beatFinishedSpeaking = true;
        if (this.beat.autoContinue) {
          this.scheduleAutoContinue(AUTO_CONTINUE_DELAY_MS);
        }
      }
    };

    const resolvedVoice = this.getVoiceClipsForLine(line);
    if (resolvedVoice && !this.audio.isVoiceMuted()) {
      this.isSpeaking = true;
      this.updateDevReplayBadge();
      void this.audio.playVoiceClips(resolvedVoice.clips, resolvedVoice.pauseMs, onLineDone);
    } else if (this.beat.autoContinue || idx < this.beat.lines.length - 1) {
      // Natural reading speed fallback (~55ms per char, min 2.2s, max 8.5s) when voice is muted/unvoiced
      const textLen = (line.text ?? '').length;
      const readMs = Math.max(2200, Math.min(8500, textLen * 55));
      this.fallbackSpeechTimer = window.setTimeout(() => {
        this.fallbackSpeechTimer = null;
        onLineDone();
      }, readMs);
    }
  }

  private handleManualNext(): void {
    if (!this.beat) return;
    if (this.beat.spokenVideoUrl) {
      this.close(false);
      return;
    }
    if (this.currentLineIdx < this.beat.lines.length - 1) {
      this.audio.playSfx(10, 0);
      this.userScrollPauseUntil = 0;
      this.revealAndSpeakLine(this.currentLineIdx + 1);
    } else {
      this.close(false);
    }
  }

  private updateDevReplayBadge(): void {
    const btn = this.dialog.querySelector<HTMLButtonElement>('#dlg-replay-voice');
    if (!btn) return;
    if (this.isSpeaking) {
      btn.textContent = '🔊 SPEAKING...';
    } else {
      btn.textContent = '↻ REPLAY VOICE';
    }
  }

  private applyDevVisibility(): void {
    this.dialog.querySelectorAll<HTMLElement>('[data-dev-only]').forEach((el) => {
      el.classList.toggle('hidden', !this.devDebug);
    });
  }

  public close(skippedSequence = false): void {
    this.clearAllTimers();
    this.stopEmbeddedVideos();
    this.audio.stopVoice();
    this.isSpeaking = false;
    this.audio.setCutsceneDucking(false);
    if (this.dialog.open) this.dialog.close();
    const cb = skippedSequence ? this.onSkipSequence : this.onComplete;
    this.beat = null;
    this.onComplete = null;
    this.onSkipSequence = null;
    this.onLaunchCutscene = null;
    cb?.();
  }

  private startPicAnimLoop(anim: PicAnimationRecord): void {
    if (this.animTimer !== null) {
      window.clearTimeout(this.animTimer);
      this.animTimer = null;
    }
    this.animFrameIdx = 0;

    const tick = () => {
      const imgEl = this.dialog.querySelector<HTMLImageElement>('#dlg-visual-img');
      const fxEl = this.dialog.querySelector<HTMLElement>('#dlg-anim-fx');
      const badgeEl = this.dialog.querySelector<HTMLElement>('#dlg-frame-badge');
      if (!imgEl || !this.dialog.open) return;

      const fIdx = this.animFrameIdx;
      const total = anim.frame_count;
      if (badgeEl) {
        badgeEl.textContent = `${this.useOgCels ? 'OG' : 'OVA'} F${fIdx + 1}/${total}`;
      }

      if (this.useOgCels && anim.og_frame_urls[fIdx]) {
        imgEl.src = hdAssetUrl(anim.og_frame_urls[fIdx]);
        imgEl.style.imageRendering = 'pixelated';
        imgEl.style.transform = '';
        imgEl.style.filter = '';
        if (fxEl) fxEl.style.opacity = '0';
      } else {
        imgEl.style.imageRendering = 'auto';
        if (anim.safe_id === 'PIC1_32') {
          const isFiring = fIdx >= 3;
          imgEl.src = hdAssetUrl(
            isFiring ? '/hd_assets/stills/PIC1_32_action.png' : '/hd_assets/stills/PIC1_32.png'
          );
          imgEl.style.transform = isFiring ? 'scale(1.04) translate(-2px, -1px)' : 'scale(1.0)';
          imgEl.style.filter = isFiring ? 'brightness(1.18) contrast(1.08)' : '';
          if (fxEl) {
            fxEl.style.background = 'radial-gradient(circle at 22% 24%, rgba(254,240,138,0.45), transparent 55%)';
            fxEl.style.opacity = isFiring ? '1' : '0';
          }
        } else {
          imgEl.src = getDaxStillUrl(anim.picture_key) ?? imgEl.src;
          const phase = fIdx / Math.max(1, total - 1);
          const pulse = Math.sin(phase * Math.PI);
          if (anim.safe_id === 'PIC2_67' || anim.safe_id === 'PIC3_58' || anim.safe_id === 'PIC5_84') {
            const dx = (fIdx % 2 === 0 ? -1 : 1) * (1.5 + pulse * 2.5);
            const sc = 1.0 + pulse * 0.055;
            imgEl.style.transform = `scale(${sc.toFixed(3)}) translate(${dx.toFixed(1)}px, ${(-pulse * 3).toFixed(1)}px)`;
            imgEl.style.filter = `contrast(${(1 + pulse * 0.14).toFixed(2)})`;
            if (fxEl) fxEl.style.opacity = '0';
          } else if (anim.safe_id === 'PIC5_83' || anim.safe_id === 'PIC6_93' || anim.safe_id === 'PIC3_76') {
            const peak = fIdx >= Math.floor(total / 2);
            imgEl.style.transform = peak ? 'scale(1.035)' : 'scale(1.0)';
            imgEl.style.filter = peak ? 'brightness(1.25) saturate(1.2)' : '';
            if (fxEl) {
              fxEl.style.background =
                anim.safe_id === 'PIC5_83'
                  ? 'radial-gradient(circle at 75% 58%, rgba(251,191,36,0.52), transparent 62%)'
                  : 'radial-gradient(circle at 50% 45%, rgba(56,189,248,0.42), transparent 60%)';
              fxEl.style.opacity = peak ? '1' : '0.15';
            }
          } else {
            const bright = 1.0 + (fIdx % 2 === 1 ? 0.12 : 0);
            imgEl.style.transform = `scale(${(1.0 + pulse * 0.015).toFixed(3)})`;
            imgEl.style.filter = `brightness(${bright.toFixed(2)})`;
            if (fxEl) {
              fxEl.style.background = 'linear-gradient(180deg, rgba(56,189,248,0.12), transparent 60%)';
              fxEl.style.opacity = fIdx % 2 === 1 ? '0.6' : '0.1';
            }
          }
        }
      }

      const delayDs = Math.max(1, anim.delays_ds[fIdx] ?? 2);
      const nextIdx = fIdx + 1 >= total ? anim.loop_start : fIdx + 1;
      this.animFrameIdx = nextIdx;
      this.animTimer = window.setTimeout(tick, delayDs * 100);
    };

    tick();
  }

  private renderShell(): void {
    if (!this.beat) return;
    const firstLine = this.beat.lines[0];
    const activePicKey = firstLine?.picture?.key ?? this.beat.pictureKey;
    const activePicKind = firstLine?.picture?.kind ?? this.beat.pictureKind;
    const stillUrl = getDaxStillUrl(activePicKey);
    const picAnim = this.beat.picAnim ?? null;
    const isHologram = firstLine?.voice === 'hologram' || activePicKind === 'hologram';
    const isMap = activePicKey === 'BIGPIC4.DAX#113' || activePicKey === 'BIGPIC5.DAX#114';
    const hasLoopVideo = Boolean(this.beat.loopVideoUrl);
    const hasSpokenVideo = Boolean(this.beat.spokenVideoUrl);
    const isWidescreen = hasLoopVideo || activePicKind === 'bigpic' || isMap;
    const devHidden = this.devDebug ? '' : 'hidden ';

    const isPortrait =
      !isWidescreen &&
      !hasSpokenVideo &&
      (activePicKind === 'portrait' || activePicKind === 'encounter_closeup' || isHologram);

    const speakerLabel =
      this.beat.titleOverride ??
      (activePicKind === 'encounter_closeup'
        ? `ENCOUNTER CLOSE-UP`
        : formatSpeakerLabel(firstLine?.speaker ?? 'NARRATOR'));

    const matchedCs = this.beat.matchedCutscene;
    const hasVideoCutscene =
      !hasSpokenVideo &&
      !hasLoopVideo &&
      !this.onSkipSequence &&
      matchedCs &&
      matchedCs.output_file.endsWith('.mp4') &&
      matchedCs.render_mode !== 'planetary_overland_map';

    // Spoken Flow video mode (UNMUTED Flow video audio, clean player frame, auto-continues 1s after video ends)
    if (hasSpokenVideo) {
      this.dialog.innerHTML = `
        <div class="w-[min(94vw,900px)] rounded-2xl bg-slate-950/95 border-2 border-amber-400/90 shadow-[0_0_50px_rgba(251,191,36,0.28)] overflow-hidden text-slate-100">
          <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-900/95 border-b border-slate-800 font-mono text-[11px]">
            <div class="flex items-center gap-2 min-w-0">
              <span data-dev-only class="${devHidden}px-2 py-0.5 rounded border uppercase font-bold bg-emerald-500/20 text-emerald-300 border-emerald-400/70">FLOW VIDEO AUDIO</span>
              <h2 id="dlg-speaker-title" class="text-sm font-bold tracking-wider text-amber-300 truncate">${speakerLabel}</h2>
            </div>
            <div data-dev-only class="${devHidden}flex items-center gap-2 text-slate-400">
              ${this.beat.sequenceLabel ? `<span class="text-sky-300 font-bold">${this.beat.sequenceLabel}</span>` : ''}
            </div>
          </div>

          <div class="relative aspect-video bg-black">
            <video
              id="dlg-spoken-video"
              src="${hdAssetUrl(this.beat.spokenVideoUrl ?? '')}"
              autoplay
              playsinline
              class="w-full h-full object-cover pointer-events-none"
            ></video>
          </div>

          <div class="px-4 py-3 bg-slate-900/95 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
            <div class="flex items-center gap-2">
              ${
                this.onOpenSaveLoad
                  ? `<button id="dlg-saveload" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-sky-200 font-bold cursor-pointer">💾 SAVE / LOAD</button>`
                  : ''
              }
              <span data-dev-only class="${devHidden}text-slate-400 text-[11px]">UNMUTED FLOW DIALOGUE • GAME MUSIC DUCKED</span>
            </div>
            <div class="flex items-center gap-2 ml-auto">
              ${
                this.onSkipSequence
                  ? `<button id="dlg-skip-seq" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 cursor-pointer">SKIP BRIEFING</button>`
                  : ''
              }
              <button id="dlg-next" type="button" autofocus class="px-4 py-1.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold cursor-pointer">
                CONTINUE [ENTER] →
              </button>
            </div>
          </div>
        </div>
      `;

      const sv = this.dialog.querySelector<HTMLVideoElement>('#dlg-spoken-video');
      if (sv) {
        sv.muted = false;
        sv.volume = 1.0;
        sv.play().catch(() => {});
        sv.addEventListener('ended', () => {
          this.beatFinishedSpeaking = true;
          if (this.beat?.autoContinue) {
            this.scheduleAutoContinue(AUTO_CONTINUE_DELAY_MS);
          }
        });
      }
      this.dialog.querySelector('#dlg-saveload')?.addEventListener('click', () => this.onOpenSaveLoad?.());
      this.dialog.querySelector('#dlg-next')?.addEventListener('click', () => this.close(false));
      this.dialog.querySelector('#dlg-skip-seq')?.addEventListener('click', () => this.close(true));
      return;
    }

    // Muted Looping Video OR 1988 OVA Still/Portrait + Continuous Auto-Scrolling Transcript
    const visualBlock = hasLoopVideo
      ? `
        <div class="relative rounded-xl overflow-hidden border-2 ${
          isHologram ? 'border-cyan-400/80' : 'border-amber-400/70'
        } bg-black aspect-video w-full">
          <video
            id="dlg-loop-video"
            src="${hdAssetUrl(this.beat.loopVideoUrl ?? '')}"
            autoplay
            loop
            muted
            playsinline
            class="w-full h-full object-cover"
          ></video>
          ${
            isHologram
              ? `<div class="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,rgba(34,211,238,0.14)_0px,rgba(34,211,238,0.14)_1px,transparent_2px,transparent_4px)]"></div>`
              : ''
          }
          <div data-dev-only class="${devHidden}absolute bottom-2 left-2 right-2 flex items-center justify-between text-[10px] font-mono pointer-events-none">
            <span class="px-2 py-0.5 rounded bg-slate-950/85 text-amber-300 border border-amber-400/40">${activePicKey ?? 'OVA VIDEO'}</span>
            <span class="px-2 py-0.5 rounded bg-slate-950/85 text-sky-300 border border-sky-400/40">MUTED LOOP + VOICEOVER</span>
          </div>
        </div>
      `
      : stillUrl
      ? `
        <div class="dlg-visual-frame relative w-full min-w-0 rounded-xl overflow-hidden border-2 ${
          activePicKind === 'encounter_closeup'
            ? 'border-rose-400/80'
            : isHologram
            ? 'border-cyan-400/80'
            : isWidescreen
            ? 'border-amber-400/70'
            : 'border-sky-400/50'
        } bg-black ${isWidescreen ? 'aspect-video w-full' : isPortrait ? 'aspect-square max-h-[260px]' : 'aspect-video'} flex items-center justify-center">
          <img
            id="dlg-visual-img"
            src="${stillUrl}"
            alt="${speakerLabel}"
            class="w-full h-full object-cover transition-transform duration-100 ${isHologram ? 'brightness-110 contrast-115' : ''}"
            onerror="var f=this.closest('.dlg-visual-frame');if(f){f.style.display='none';}"
          />
          <div id="dlg-anim-fx" class="pointer-events-none absolute inset-0 transition-opacity duration-100 opacity-0"></div>
          ${
            isHologram
              ? `<div class="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,rgba(34,211,238,0.16)_0px,rgba(34,211,238,0.16)_1px,transparent_2px,transparent_4px)]"></div>`
              : ''
          }
          <div data-dev-only class="${devHidden}absolute bottom-1.5 left-2 right-2 flex items-center justify-between text-[9px] font-mono pointer-events-none">
            <span class="px-1.5 py-0.5 rounded bg-slate-950/85 text-amber-300 border border-amber-400/40">${activePicKey ?? ''}</span>
            <span id="dlg-frame-badge" class="px-1.5 py-0.5 rounded bg-slate-950/85 text-sky-300 border border-sky-400/40 uppercase">${
              picAnim ? `LOOP ${picAnim.frame_count}F` : isMap ? 'SURFACE MAP' : activePicKind
            }</span>
          </div>
        </div>
      `
      : '';

    const isBottomDocked = Boolean(
      this.beat.dockBottom || (!activePicKey && !hasSpokenVideo && !hasLoopVideo)
    );
    const layoutClass = isWidescreen
      ? 'p-4 md:p-5 flex flex-col gap-3.5'
      : isBottomDocked
      ? 'p-3 md:p-3.5 flex flex-col gap-2.5'
      : `p-4 md:p-5 grid grid-cols-1 ${
          stillUrl ? (isPortrait ? 'md:grid-cols-[250px_1fr]' : 'md:grid-cols-[340px_1fr]') : ''
        } gap-4 items-stretch`;

    const hasMoreInit = this.beat.lines.length > 1;

    this.dialog.innerHTML = `
      <div class="w-[min(94vw,880px)] rounded-2xl bg-slate-950/95 border-2 ${
        activePicKind === 'encounter_closeup'
          ? 'border-rose-400/90 shadow-[0_0_45px_rgba(244,63,94,0.3)]'
          : isHologram
          ? 'border-cyan-400/90 shadow-[0_0_40px_rgba(34,211,238,0.3)]'
          : 'border-amber-400/80 shadow-[0_0_45px_rgba(14,165,233,0.28)]'
      } overflow-hidden text-slate-100">
        <!-- Header Bar -->
        <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-900/95 border-b border-slate-800 font-mono text-[11px]">
          <div class="flex items-center gap-2 min-w-0">
            <span data-dev-only class="${devHidden}px-2 py-0.5 rounded border uppercase font-bold bg-sky-500/15 text-sky-300 border-sky-400/50">
              ${isMap ? 'OVERLAND MAP' : activePicKind === 'encounter_closeup' ? 'CLOSE-UP ANIM' : (firstLine?.voice ?? 'narrator').toUpperCase()}
            </span>
            <h2 id="dlg-speaker-title" class="text-sm font-bold tracking-wider text-amber-300 truncate">
              ${speakerLabel}
            </h2>
          </div>
          <div data-dev-only class="${devHidden}flex flex-wrap items-center gap-2 text-slate-400 shrink-0">
            ${this.beat.sequenceLabel ? `<span class="text-emerald-300 font-bold">${this.beat.sequenceLabel}</span>` : ''}
            <button id="dlg-replay-voice" type="button" class="px-2.5 py-0.5 rounded border border-sky-400/60 bg-slate-800 hover:bg-slate-700 text-sky-200 cursor-pointer">↻ REPLAY VOICE</button>
            ${
              picAnim && !hasLoopVideo
                ? `<button id="dlg-toggle-og" type="button" class="px-2 py-0.5 rounded border border-sky-400/60 bg-slate-800 hover:bg-slate-700 text-sky-200 cursor-pointer">
                    ${this.useOgCels ? 'VIEW: 1990 OG CELS' : 'VIEW: 1988 OVA ANIM'}
                  </button>`
                : ''
            }
            <span id="dlg-line-addr">${firstLine?.ecl ?? ''} • ${firstLine?.addr ?? ''}${activePicKey ? ` • ${activePicKey}` : ''}</span>
            <span id="dlg-line-counter" class="text-sky-300 font-bold">1/${this.beat.lines.length}</span>
          </div>
        </div>

        <!-- Visual + Scrolling Dialogue Transcript -->
        <div class="${layoutClass}">
          ${visualBlock}

          <div class="min-w-0 flex flex-col justify-between gap-2.5 ${isWidescreen || isBottomDocked ? '' : 'min-h-[180px]'}">
            <div class="relative rounded-xl bg-slate-900/90 border border-slate-800 overflow-hidden flex-1">
              <div
                id="dlg-transcript-box"
                class="dialogue-scrollbox ${
                  isBottomDocked
                    ? 'h-24 md:h-28'
                    : isWidescreen
                    ? 'h-32 md:h-36'
                    : 'h-40 md:h-48'
                } overflow-y-auto px-4 py-3 pr-3 scroll-smooth"
              >
                <div id="dlg-transcript-list" class="space-y-4"></div>
              </div>
              <div
                id="dlg-scroll-paused"
                class="hidden pointer-events-none absolute top-2 right-4 px-2 py-0.5 rounded bg-slate-950/90 border border-amber-400/50 text-[10px] font-mono text-amber-300"
              >
                SCROLL PAUSED (5s)
              </div>
            </div>

            <!-- Player Controls -->
            <div class="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
              <div class="flex flex-wrap items-center gap-2">
                <button id="dlg-voice-mute" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 cursor-pointer">
                  ${this.audio.isVoiceMuted() ? '🔇 VOICE OFF' : '🔊 VOICE ON'}
                </button>
                ${
                  this.onOpenSaveLoad
                    ? `<button id="dlg-saveload" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-sky-400/50 text-sky-200 font-bold cursor-pointer">💾 SAVE / LOAD</button>`
                    : ''
                }
                ${
                  hasVideoCutscene
                    ? `<button id="dlg-play-video" type="button" class="px-3 py-1.5 rounded bg-indigo-900/90 hover:bg-indigo-800 border border-sky-400/70 text-sky-100 font-bold cursor-pointer">▶ PLAY OVA CUTSCENE</button>`
                    : ''
                }
              </div>
              <div class="flex items-center gap-2">
                ${
                  this.onSkipSequence
                    ? `<button id="dlg-skip-seq" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 cursor-pointer">${
                        this.beat.id.includes('LAUNCH') || this.beat.id.includes('TRANSIT') ? 'SKIP LAUNCH' : 'SKIP BRIEFING'
                      }</button>`
                    : `<button id="dlg-close" type="button" class="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 cursor-pointer">CLOSE [ESC]</button>`
                }
                <button id="dlg-next" type="button" autofocus class="px-4 py-1.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold cursor-pointer">
                  ${hasMoreInit ? 'NEXT [SPACE] →' : 'CONTINUE [ENTER] ✓'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    // Enforce muted looping video strictly when loopVideoUrl is set
    const lv = this.dialog.querySelector<HTMLVideoElement>('#dlg-loop-video');
    if (lv) {
      lv.muted = true;
      lv.loop = true;
      lv.play().catch(() => {});
    }

    // Detect manual scrolling / dragging on the dialogue transcript box (5s pause before auto-resume)
    const box = this.dialog.querySelector<HTMLElement>('#dlg-transcript-box');
    if (box) {
      box.addEventListener('wheel', () => this.markUserScrollInteraction(), { passive: true });
      box.addEventListener('pointerdown', () => this.markUserScrollInteraction(), { passive: true });
      box.addEventListener('touchstart', () => this.markUserScrollInteraction(), { passive: true });
      box.addEventListener('scroll', () => {
        if (performance.now() < this.programmaticScrollUntil) return;
        const distFromBottom = box.scrollHeight - box.scrollTop - box.clientHeight;
        if (distFromBottom > 14) {
          this.markUserScrollInteraction();
        }
      }, { passive: true });
    }

    // Bind player & dev controls
    this.dialog.querySelector('#dlg-voice-mute')?.addEventListener('click', (e) => {
      const nextMuted = !this.audio.isVoiceMuted();
      this.audio.setVoiceMuted(nextMuted);
      (e.currentTarget as HTMLButtonElement).textContent = nextMuted ? '🔇 VOICE OFF' : '🔊 VOICE ON';
      if (!nextMuted && this.beat) {
        const line = this.beat.lines[this.currentLineIdx];
        const resolvedVoice = this.getVoiceClipsForLine(line);
        if (resolvedVoice) {
          void this.audio.playVoiceClips(resolvedVoice.clips, resolvedVoice.pauseMs);
        }
      }
    });
    this.dialog.querySelector('#dlg-replay-voice')?.addEventListener('click', () => {
      if (!this.beat) return;
      const line = this.beat.lines[this.currentLineIdx];
      const resolvedVoice = this.getVoiceClipsForLine(line);
      if (resolvedVoice && !this.audio.isVoiceMuted()) {
        this.isSpeaking = true;
        this.updateDevReplayBadge();
        void this.audio.playVoiceClips(resolvedVoice.clips, resolvedVoice.pauseMs, () => {
          this.isSpeaking = false;
          this.updateDevReplayBadge();
        });
      }
    });
    this.dialog.querySelector('#dlg-toggle-og')?.addEventListener('click', () => {
      this.useOgCels = !this.useOgCels;
      const btn = this.dialog.querySelector<HTMLButtonElement>('#dlg-toggle-og');
      if (btn) btn.textContent = this.useOgCels ? 'VIEW: 1990 OG CELS' : 'VIEW: 1988 OVA ANIM';
    });
    this.dialog.querySelector('#dlg-saveload')?.addEventListener('click', () => this.onOpenSaveLoad?.());
    this.dialog.querySelector('#dlg-next')?.addEventListener('click', () => this.handleManualNext());
    this.dialog.querySelector('#dlg-close')?.addEventListener('click', () => this.close(false));
    this.dialog.querySelector('#dlg-skip-seq')?.addEventListener('click', () => this.close(true));
    this.dialog.querySelector('#dlg-play-video')?.addEventListener('click', () => {
      const cs = this.beat?.matchedCutscene;
      const launcher = this.onLaunchCutscene;
      this.close(false);
      if (cs && launcher) launcher(cs);
    });

    if (picAnim && !hasLoopVideo) {
      this.startPicAnimLoop(picAnim);
    }
  }
}

export function buildBeatFromPictureLoad(
  bundle: GameDataBundle,
  loadId: string
): ActiveDialogueBeat | null {
  const pl = bundle.cutsceneBeats.picture_loads.find((p) => p.id === loadId);
  if (!pl) return null;
  const ids = pl.line_ids.length > 0 ? pl.line_ids : pl.conditional_line_ids;
  const lines = ids
    .map((id) => bundle.dialogueLineById.get(id))
    .filter((l): l is DialogueLine => Boolean(l && l.text));
  const matchedCutscene = pl.picture_key
    ? bundle.cutscenes.cutscenes.find((c) => c.trigger.dax_asset?.includes(pl.picture_key!)) ?? null
    : null;
  const picAnim = pl.picture_key ? bundle.picAnimations.animations[pl.picture_key] ?? null : null;
  return {
    id: pl.id,
    ecl: pl.ecl,
    addr: pl.addr,
    pictureKey: pl.picture_key,
    pictureKind: pl.picture_kind,
    lines,
    matchedCutscene,
    picAnim,
  };
}

export function buildBeatFromPictureSequence(
  bundle: GameDataBundle,
  seqId: string
): ActiveDialogueBeat | null {
  const seq = bundle.cutsceneBeats.picture_sequences.find((s) => s.id === seqId);
  if (!seq) return null;
  const lines = seq.line_ids
    .map((id) => bundle.dialogueLineById.get(id))
    .filter((l): l is DialogueLine => Boolean(l && l.text));
  const matchedCutscene = seq.picture_key
    ? bundle.cutscenes.cutscenes.find((c) => c.trigger.dax_asset?.includes(seq.picture_key!)) ?? null
    : null;
  const picAnim = seq.picture_key ? bundle.picAnimations.animations[seq.picture_key] ?? null : null;
  return {
    id: seq.id,
    ecl: seq.ecl,
    addr: seq.start_addr,
    pictureKey: seq.picture_key,
    pictureKind: seq.picture_kind,
    lines,
    matchedCutscene,
    picAnim,
  };
}

export function buildEncounterCloseupBeat(
  bundle: GameDataBundle,
  ecl: string,
  addr: string,
  spriteKey: string,
  picKey: string
): ActiveDialogueBeat {
  const picAnim = bundle.picAnimations.animations[picKey] ?? null;
  const matchedCutscene =
    bundle.cutscenes.cutscenes.find((c) => c.trigger.dax_asset?.includes(picKey)) ?? null;
  return {
    id: `CLOSEUP_${ecl}_${addr.replace('0x', '')}`,
    ecl,
    addr,
    pictureKey: picKey,
    pictureKind: 'encounter_closeup',
    matchedCutscene,
    picAnim,
    lines: [
      {
        id: `CLOSEUP_LINE_${ecl}_${addr.replace('0x', '')}`,
        ecl,
        addr,
        op: 'PRINT',
        text_kind: 'literal',
        text: `HOSTILE CONTACT AT POINT-BLANK RANGE (${spriteKey} → ${picKey}). PREPARE FOR TACTICAL ENGAGEMENT!`,
        picture: null,
        picture_keys: [picKey],
        picture_load_id: null,
        picture_load_ids: [],
        entry_vectors: ['lookOrStep'],
        sprite_id: null,
        word_count: 12,
        speaker: 'NARRATOR',
        voice: 'narrator',
        confidence: 'high',
        evidence: 'sprite_start_closeup',
      },
    ],
  };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
