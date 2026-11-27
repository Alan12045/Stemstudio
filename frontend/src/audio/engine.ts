import { SoundTouchNode } from "@soundtouchjs/audio-worklet";
import processorUrl from "@soundtouchjs/audio-worklet/processor?url";
import type { TrackMix } from "../types/api";
import { DEFAULT_MET, clickKind, barPos, type MetSettings, type ClickKind } from "./metronome";

interface Track { buffer: AudioBuffer; st: SoundTouchNode | null; gain: GainNode; pan: StereoPannerNode; src: AudioBufferSourceNode | null; mix: TrackMix }

/** One AudioContext, one shared transport origin. Every track's one-shot source starts at the same context time and offset,
 *  so inter-track alignment is sample-exact by construction. Pan law = StereoPannerNode, identical to the server export. */
export class Engine {
  ctx = new AudioContext({ sampleRate: 44100 });
  master = this.ctx.createGain();
  tracks = new Map<string, Track>();
  playing = false;
  private startCtx = 0;
  private offset = 0;
  loop: { a: number; b: number } | null = null;
  duration = 0;
  /** live tempo (1 = original; duration/position stay in SONG time) and pitch in semitones. Pitch-preserving via SoundTouch per stem. */
  tempo = 1; semitones = 0; stReady = false; stError = "";
  // metronome: clicks follow the analysed beat grid (song time), scheduled ahead on the audio clock
  metronomeOn = false; beats: number[] = []; bpm = 0; met: MetSettings = { ...DEFAULT_MET };
  private clickGain = this.ctx.createGain();
  private lookTimer: number | null = null; private nextBeat = 0;

  constructor() { this.master.connect(this.ctx.destination); this.clickGain.gain.value = this.met.volume; this.clickGain.connect(this.ctx.destination); }

  private async ensureSt() {
    if (this.stReady || this.stError) return;
    try { await SoundTouchNode.register(this.ctx, processorUrl); this.stReady = true; }
    catch (e) { this.stError = String((e as Error).message ?? e); }
  }

  private get useSt() { return this.stReady && (this.tempo !== 1 || this.semitones !== 0); }

  /** change live tempo (0.5-2) and/or pitch (-12..12 semitones). Playback continues from the same song position. */
  async setTempoPitch(tempo: number, semitones: number) {
    tempo = Math.max(0.5, Math.min(2, tempo)); semitones = Math.max(-12, Math.min(12, Math.round(semitones)));
    await this.ensureSt();
    if (this.stError && (tempo !== 1 || semitones !== 0)) throw new Error("Live tempo/pitch unavailable in this browser: " + this.stError);
    const wasPlaying = this.playing, pos = this.position(), needRebuild = (this.tempo === 1 && this.semitones === 0) !== (tempo === 1 && semitones === 0);
    if (!wasPlaying || needRebuild) { this.pause(); this.tempo = tempo; this.semitones = semitones; this.offset = pos; if (wasPlaying) await this.play(); return; }
    // already running through SoundTouch: retime in place and rebase the clock so position stays continuous
    this.offset = pos; this.startCtx = this.ctx.currentTime; this.tempo = tempo; this.semitones = semitones;
    for (const t of this.tracks.values()) { if (t.src) t.src.playbackRate.value = tempo; if (t.st) { t.st.playbackRate.value = tempo; t.st.pitchSemitones.value = semitones; } }
    this.refreshMetronome();
  }

  async addTrack(id: string, url: string, mix: TrackMix) {
    const data = await (await fetch(url)).arrayBuffer();
    const buffer = await this.ctx.decodeAudioData(data);
    const gain = this.ctx.createGain(), pan = this.ctx.createStereoPanner();
    gain.connect(pan); pan.connect(this.master);
    this.tracks.set(id, { buffer, st: null, gain, pan, src: null, mix });
    this.duration = Math.max(this.duration, buffer.duration);
    this.applyMix(id, mix);
  }

  applyAll(mixes: Record<string, TrackMix>) { for (const [id, m] of Object.entries(mixes)) this.applyMix(id, m); }

  applyMix(id: string, mix: TrackMix) {
    const t = this.tracks.get(id); if (!t) return; t.mix = mix; t.pan.pan.value = mix.pan;
    this.refreshAudibility();
  }

  setMaster(g: number) { this.master.gain.value = g; }

  /** solo wins; with any solo active only soloed tracks are audible, otherwise mute decides. */
  refreshAudibility() {
    const anySolo = [...this.tracks.values()].some((t) => t.mix.solo);
    for (const t of this.tracks.values()) {
      const audible = anySolo ? t.mix.solo : !t.mix.mute;
      t.gain.gain.value = audible ? t.mix.gain : 0;
    }
  }

  position(): number {
    if (!this.playing) return this.offset;
    let p = this.offset + Math.max(0, this.ctx.currentTime - this.startCtx) * this.tempo;
    if (this.loop && p >= this.loop.b) p = this.loop.a + ((p - this.loop.a) % (this.loop.b - this.loop.a));
    return Math.min(p, this.duration);
  }

  private click(when: number, kind: ClickKind | "sub") {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    const [f, v] = kind === "accent" ? [1500, 0.9] : kind === "medium" ? [1200, 0.65] : kind === "sub" ? [800, 0.22] : [1000, 0.5];
    o.frequency.value = f; g.gain.setValueAtTime(v, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
    o.connect(g); g.connect(this.clickGain); o.start(when); o.stop(when + 0.06);
  }

  /** Apply changed metronome settings; restarts the look-ahead scheduler from the current position when playing. */
  refreshMetronome() {
    this.clickGain.gain.value = this.met.volume;
    this.stopScheduler();
    if (this.playing && this.metronomeOn && this.beats.length) this.startScheduler(this.position(), this.ctx.currentTime + 0.03);
  }

  /** Clicks follow the beat grid in SONG time, mapped to the audio clock; inside a loop the schedule wraps with the audio. */
  private startScheduler(pos: number, at: number) {
    this.stopScheduler();
    const first = (p: number) => { const i = this.beats.findIndex((b) => b >= p - 1e-6); return i < 0 ? this.beats.length : i; };
    let segPos = pos, t0 = at, k = first(pos);
    this.lookTimer = window.setInterval(() => {
      if (!this.metronomeOn || !this.playing) return;
      const horizon = this.ctx.currentTime + 0.25, lp = this.loop, m = this.met;
      for (let guard = 0; guard < 64 && k < this.beats.length; guard++) {
        const bp = this.beats[k];
        if (lp && bp >= lp.b - 1e-6) {                                   // loop wrap: continue from the loop start
          t0 += (lp.b - segPos) / this.tempo; segPos = lp.a; k = first(lp.a);
          if (k >= this.beats.length || this.beats[k] >= lp.b - 1e-6) return; continue;
        }
        const t = t0 + (bp - segPos) / this.tempo;
        if (t > horizon) return;
        if (t >= this.ctx.currentTime - 0.02) {
          this.click(t, clickKind(barPos(k, m.downbeatIdx, m.bpb), m.accent, m.bpb, m.groups));
          if (m.sub && k + 1 < this.beats.length) {
            const mid = (bp + this.beats[k + 1]) / 2;
            if (!lp || mid < lp.b - 1e-6) this.click(t0 + (mid - segPos) / this.tempo, "sub");
          }
        }
        k++;
      }
    }, 50);
  }
  private stopScheduler() { if (this.lookTimer !== null) { clearInterval(this.lookTimer); this.lookTimer = null; } }

  async play() {
    if (this.playing) return;
    await this.ctx.resume();
    let at = this.ctx.currentTime + 0.05;
    const ci = this.met.countInBars * this.met.bpb;
    if (ci > 0 && this.bpm > 0) {                                    // count-in: N bars of clicks, then the song starts together on the next beat
      const step = 60 / (this.bpm * this.tempo);
      for (let i = 0; i < ci; i++) this.click(at + i * step, clickKind(i % this.met.bpb, this.met.accent, this.met.bpb, this.met.groups));
      at += ci * step;
    }
    for (const t of this.tracks.values()) {
      const s = this.ctx.createBufferSource(); s.buffer = t.buffer;
      if (this.useSt) {   // tempo via source rate, SoundTouch compensates pitch and applies the requested shift
        const st = new SoundTouchNode({ context: this.ctx }); st.playbackRate.value = this.tempo; st.pitchSemitones.value = this.semitones;
        s.playbackRate.value = this.tempo; s.connect(st); st.connect(t.gain); t.st = st;
      } else { s.connect(t.gain); t.st = null; }
      if (this.loop) { s.loop = true; s.loopStart = this.loop.a; s.loopEnd = this.loop.b; }
      s.start(at, Math.min(this.offset, t.buffer.duration)); t.src = s;
    }
    this.startCtx = at; this.playing = true;
    if (this.metronomeOn && this.beats.length) this.startScheduler(this.offset, at);
  }

  private stopSources() { for (const t of this.tracks.values()) { try { t.src?.stop(); } catch { /* already stopped */ } t.src?.disconnect(); t.src = null; t.st?.disconnect(); t.st = null; } }

  pause() { this.stopScheduler(); if (!this.playing) return; this.offset = this.position(); this.stopSources(); this.playing = false; }

  async seek(t: number) {
    const was = this.playing; this.pause(); this.offset = Math.max(0, Math.min(t, this.duration));
    if (was) await this.play();
  }

  async setLoop(l: { a: number; b: number } | null) {
    const was = this.playing; const pos = this.position(); this.pause(); this.loop = l;
    this.offset = l && (pos < l.a || pos >= l.b) ? l.a : pos; if (was) await this.play();
  }

  dispose() { this.stopSources(); void this.ctx.close(); }
}
