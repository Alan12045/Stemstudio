import { describe, it, expect, vi, beforeEach } from "vitest";

/** Drives the Engine's click scheduler with a fake audio clock. Checks WHEN clicks are scheduled (song beats mapped to the audio clock,
 *  loop wrap, speed, count-in, subdivisions). It does not test how the clicks sound. */
const clicks: { t: number; f: number }[] = []; let now = 0; const timers: (() => void)[] = [];
class P { value = 0; setValueAtTime() {} exponentialRampToValueAtTime() {} }
class FakeCtx {
  get currentTime() { return now; } destination = {}; sampleRate = 44100;
  resume = async () => {}; close = async () => {};
  createGain = () => ({ gain: new P(), connect() {}, disconnect() {} });
  createStereoPanner = () => ({ pan: new P(), connect() {}, disconnect() {} });
  createOscillator = () => { const o: any = { frequency: new P(), connect() {}, start: (t: number) => clicks.push({ t, f: o.frequency.value }), stop() {} }; return o; };
  createBufferSource = () => ({ buffer: null, playbackRate: new P(), loop: false, loopStart: 0, loopEnd: 0, connect() {}, disconnect() {}, start() {}, stop() {} });
}
async function mk() {
  vi.stubGlobal("AudioContext", FakeCtx); vi.stubGlobal("AudioWorkletNode", class {});
  vi.stubGlobal("window", { setInterval: (f: () => void) => { timers.push(f); return timers.length; }, clearInterval: (id: number) => { timers[id - 1] = () => {}; } });
  const { Engine } = await import("./engine"); const e: any = new Engine();
  e.tracks.set("a", { buffer: { duration: 40 }, st: null, gain: { gain: new P(), connect() {}, disconnect() {} }, pan: {}, src: null, mix: {} });
  e.duration = 40; e.beats = Array.from({ length: 80 }, (_, i) => i * 0.5); e.bpm = 120; e.metronomeOn = true; return e;
}
const run = (secs: number) => { for (let i = 0; i < secs * 20; i++) { now += 0.05; timers.forEach((f) => f()); } };
beforeEach(() => { clicks.length = 0; now = 0; timers.length = 0; });

describe("metronome scheduling", () => {
  it("clicks on the beats, accent on bar 1", async () => {
    const e = await mk(); await e.play(); run(2.2);
    const t = clicks.map((c) => +(c.t - 0.05).toFixed(3)); expect(t.slice(0, 5)).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(clicks.slice(0, 5).map((c) => c.f)).toEqual([1500, 1000, 1000, 1000, 1500]);
  });
  it("count-in of 2 bars delays the song and plays 8 clicks first", async () => {
    const e = await mk(); e.met = { ...e.met, countInBars: 2 }; await e.play();
    expect(clicks.length).toBe(8); expect(+(clicks[7].t - clicks[0].t).toFixed(3)).toBe(3.5);
    expect(e.startCtx).toBeCloseTo(0.05 + 4, 3);
  });
  it("speed 0.5x halves the click rate", async () => {
    const e = await mk(); e.tempo = 0.5; await e.play(); run(2.2); expect(+(clicks[1].t - clicks[0].t).toFixed(3)).toBe(1);
  });
  it("subdivision adds soft clicks between beats", async () => {
    const e = await mk(); e.met = { ...e.met, sub: true }; await e.play(); run(1.2);
    expect(clicks.slice(0, 4).map((c) => c.f)).toEqual([1500, 800, 1000, 800]);
  });
  it("clicks follow the loop: wraps back to the loop start with accent from the song's own bar position", async () => {
    const e = await mk(); e.loop = { a: 2, b: 4 }; e.offset = 2; await e.play(); run(5);
    const rel = clicks.map((c) => +(c.t - 0.05).toFixed(3)); expect(rel.slice(0, 9)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);   // second pass starts right after 2 s
    expect(clicks[0].f).toBe(1500); expect(clicks[4].f).toBe(1500);                                                                          // beat 4 (t=2 s) is a bar start in both passes
  });
  it("bar 1 can be moved to another beat", async () => {
    const e = await mk(); e.met = { ...e.met, downbeatIdx: 1 }; await e.play(); run(1.2);
    expect(clicks.slice(0, 3).map((c) => c.f)).toEqual([1000, 1500, 1000]);
  });
});
