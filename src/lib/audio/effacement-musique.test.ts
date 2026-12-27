// La musique S'EFFACE sous les sons DÉDIÉS (voix d'une unité qui arrive en jeu,
// bruitage de capacité) et sous l'alarme du chrono, puis remonte quand ils se
// sont tus. Les bruitages génériques ne la touchent pas : l'appelant le demande
// par `baisseMusique: true`.
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import AudioEngine from "./AudioEngine";
import SfxEngine from "./SfxEngine";

class FakeAudio {
  src = "";
  volume = 1;
  loop = false;
  paused = true;
  ended = false;
  duration = NaN;
  private listeners: Record<string, Array<() => void>> = {};
  play() { this.paused = false; this.ended = false; return Promise.resolve(); }
  pause() { this.paused = true; this.emit("pause"); }
  addEventListener(t: string, cb: () => void) { (this.listeners[t] ??= []).push(cb); }
  removeEventListener(t: string, cb: () => void) { this.listeners[t] = (this.listeners[t] ?? []).filter((f) => f !== cb); }
  emit(t: string) { for (const cb of [...(this.listeners[t] ?? [])]) cb(); }
  finish() { this.ended = true; this.paused = true; this.emit("ended"); }
}

const musique = (e: AudioEngine) => (e as unknown as { activeElement: FakeAudio }).activeElement;

describe("la musique s'efface sous les bruitages", () => {
  let music: AudioEngine;
  let sfx: SfxEngine;

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
    (SfxEngine as unknown as { instance: SfxEngine | undefined }).instance = undefined;
    (AudioEngine as unknown as { instance: AudioEngine | undefined }).instance = undefined;
    sfx = SfxEngine.getInstance();
    sfx.setMuted(false); sfx.setVolume(1);
    music = AudioEngine.getInstance();
    music.setMuted(false); music.setVolume(0.8);
    music.playMusic("plateau.mp3");
  });
  afterEach(() => { vi.useRealTimers(); });

  it("baisse pendant une voix, puis remonte au volume réglé", () => {
    expect(musique(music).volume).toBeCloseTo(0.8);
    const voix = sfx.play("voix.mp3", { baisseMusique: true }) as unknown as FakeAudio;
    vi.advanceTimersByTime(300);
    expect(musique(music).volume).toBeCloseTo(0.8 * 0.35);

    voix.finish();
    vi.advanceTimersByTime(200); // encore dans l'attente : toujours basse
    expect(musique(music).volume).toBeCloseTo(0.8 * 0.35);
    vi.advanceTimersByTime(2000);
    expect(musique(music).volume).toBeCloseTo(0.8);
  });

  it("deux sons rapprochés : pas de remontée entre les deux", () => {
    const a = sfx.play("a.mp3", { baisseMusique: true }) as unknown as FakeAudio;
    vi.advanceTimersByTime(300);
    a.finish();
    vi.advanceTimersByTime(200);
    const b = sfx.play("b.mp3", { baisseMusique: true }) as unknown as FakeAudio;
    vi.advanceTimersByTime(1500);
    expect(musique(music).volume).toBeCloseTo(0.8 * 0.35);
    b.finish();
    vi.advanceTimersByTime(2000);
    expect(musique(music).volume).toBeCloseTo(0.8);
  });

  it("deux sons simultanés : la musique attend la fin du DERNIER", () => {
    const a = sfx.play("a.mp3", { baisseMusique: true }) as unknown as FakeAudio;
    const b = sfx.play("b.mp3", { baisseMusique: true }) as unknown as FakeAudio;
    vi.advanceTimersByTime(300);
    a.finish();
    vi.advanceTimersByTime(2000);
    expect(musique(music).volume).toBeCloseTo(0.8 * 0.35);
    b.finish();
    vi.advanceTimersByTime(2000);
    expect(musique(music).volume).toBeCloseTo(0.8);
  });

  it("un son dont la fin n'arrive jamais ne laisse pas la musique basse", () => {
    sfx.play("bloque.mp3", { baisseMusique: true });
    vi.advanceTimersByTime(12000);
    expect(musique(music).volume).toBeCloseTo(0.8);
  });

  it("un bruitage générique ne touche pas à la musique", () => {
    sfx.play("degats.mp3");
    vi.advanceTimersByTime(300);
    expect(musique(music).volume).toBeCloseTo(0.8);
  });

  it("dans une chaîne, seuls les sons désignés la font baisser", () => {
    sfx.playChain(["pose.mp3", "capacite.mp3"], new Set(["capacite.mp3"]));
    vi.advanceTimersByTime(300);
    expect(musique(music).volume).toBeCloseTo(0.8); // son générique de pose
    vi.advanceTimersByTime(1500); // maillon suivant : le bruitage de capacité
    expect(musique(music).volume).toBeCloseTo(0.8 * 0.35);
  });

  it("le réglage du volume reste respecté pendant l'effacement", () => {
    sfx.play("voix.mp3", { baisseMusique: true });
    vi.advanceTimersByTime(300);
    music.setVolume(0.4);
    expect(musique(music).volume).toBeCloseTo(0.4 * 0.35);
  });
});

describe("arrêt volontaire d'un bruitage", () => {
  it("`stop` rend la musique sans attendre le plafond", () => {
    vi.useFakeTimers();
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;
    (SfxEngine as unknown as { instance: SfxEngine | undefined }).instance = undefined;
    (AudioEngine as unknown as { instance: AudioEngine | undefined }).instance = undefined;
    const sfx = SfxEngine.getInstance(); sfx.setMuted(false); sfx.setVolume(1);
    const music = AudioEngine.getInstance(); music.setMuted(false); music.setVolume(0.8);
    music.playMusic("plateau.mp3");
    const el = sfx.play("alarme.mp3", { baisseMusique: true });
    vi.advanceTimersByTime(300);
    sfx.stop(el);
    vi.advanceTimersByTime(2000);
    expect(musique(music).volume).toBeCloseTo(0.8);
    vi.useRealTimers();
  });
});
