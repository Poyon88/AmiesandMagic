/**
 * AudioEngine — singleton managing music playback with crossfade support.
 * Uses two HTMLAudioElement instances to enable smooth transitions.
 */
import SfxEngine from "./SfxEngine";

/** Cadence du veilleur de panne (cf. `surveiller`). */
const VEILLE_MS = 4000;
/** Relevés figés consécutifs avant de conclure à une panne (≈ 8 s). */
const VEILLE_SEUIL = 2;

const CROSSFADE_MS = 1500;
const FADE_INTERVAL_MS = 50;

/** EFFACEMENT de la musique sous les bruitages (voix d'une unité qui arrive,
 *  bruitage de capacité…) : part du volume réglé qu'elle garde pendant qu'un
 *  son joue. */
const EFFACEMENT_NIVEAU = 0.35;
/** Descente rapide — la voix ne doit pas démarrer sous la musique. */
const EFFACEMENT_DESCENTE_MS = 150;
/** Attente après le dernier son avant de remonter : deux sons qui se suivent
 *  ne doivent pas faire « pomper » la musique entre eux. */
const EFFACEMENT_ATTENTE_MS = 400;
/** Remontée douce. */
const EFFACEMENT_REMONTEE_MS = 800;
const EFFACEMENT_PAS_MS = 30;

class AudioEngine {
  private static instance: AudioEngine;

  private activeElement: HTMLAudioElement;
  private nextElement: HTMLAudioElement;
  private fadeTimer: ReturnType<typeof setInterval> | null = null;

  private _volume = 0.5;
  /** Pause DÉLIBÉRÉE (alerte du chrono), à distinguer d'un élément simplement
   *  arrêté. Tant qu'elle dure, rien ne doit relancer la musique de soi-même. */
  private _paused = false;
  private _muted = false;
  private _currentUrl = "";
  private _playlist: string[] = [];
  private _playlistHandler: (() => void) | null = null;

  /** Écouteur de geste armé quand la reprise après veille a été refusée. */
  private _gesteArme = false;
  /** Veilleur de panne : dernière position lue, relevés figés d'affilée. */
  private _dernierTemps = -1;
  private _relevesFiges = 0;
  private _reparationArmee = false;

  /** Effacement sous les bruitages : facteur appliqué au volume (1 = plein),
   *  sa cible, et les minuteurs de la rampe et de l'attente avant remontée. */
  private _effacement = 1;
  private _effacementCible = 1;
  private _effacementRampe: ReturnType<typeof setInterval> | null = null;
  private _effacementAttente: ReturnType<typeof setTimeout> | null = null;

  private constructor() {
    this.activeElement = this.createElement();
    this.nextElement = this.createElement();
    SfxEngine.getInstance().surActivite((actif) => this.effacer(actif));
    // Veille de l'écran (iPhone/iPad) : le système met les éléments audio en
    // pause et ne les relance PAS au réveil. Rien dans le pilote audio ne le
    // voit — pour lui le bon morceau est « déjà en place » — donc la musique
    // restait muette jusqu'au prochain changement de contexte.
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") this.reprendreApresVeille();
      });
      // Retour depuis le cache avant/arrière de Safari : pas de visibilitychange.
      window.addEventListener?.("pageshow", () => this.reprendreApresVeille());
      if (typeof window.setInterval === "function") window.setInterval(() => this.surveiller(), VEILLE_MS);
    }
  }

  /**
   * VEILLEUR DE PANNE. Sur iPhone, le son d'une page est joué par un processus
   * à part (celui du rendu). Quand iOS le tue — mémoire —, Safari en relance un
   * autre et la page continue, mais ses lecteurs audio restent MORTS : plus de
   * musique ni de bruitages jusqu'à la fin de la partie, sans erreur visible
   * (vu le 2026-12-13 sur iPhone 13, au bout de dix minutes de jeu).
   *
   * On surveille donc la musique : censée sonner mais arrêtée, en erreur ou
   * figée sur place deux relevés de suite, c'est une panne. La réparation
   * attend le prochain geste du joueur, seul moment où Safari accepte de
   * relancer une lecture.
   */
  private surveiller() {
    const attendue = !!this._currentUrl && !this._paused && !this._muted && this._volume > 0 && !this.fadeTimer;
    if (!attendue || (typeof document !== "undefined" && document.visibilityState !== "visible")) {
      this._relevesFiges = 0;
      this._dernierTemps = -1;
      return;
    }
    const el = this.activeElement;
    // Morceau fini (victoire, défaite, ou playlist entre deux pistes) : normal.
    if (el.ended) { this._relevesFiges = 0; return; }
    const fige = el.error != null || el.paused || el.currentTime === this._dernierTemps;
    this._dernierTemps = el.currentTime;
    this._relevesFiges = fige ? this._relevesFiges + 1 : 0;
    if (this._relevesFiges >= VEILLE_SEUIL) this.armerReparation();
  }

  private armerReparation() {
    if (this._reparationArmee || typeof document === "undefined") return;
    this._reparationArmee = true;
    const reparer = () => {
      this._reparationArmee = false;
      document.removeEventListener("pointerdown", reparer);
      document.removeEventListener("keydown", reparer);
      this.reparer();
    };
    document.addEventListener("pointerdown", reparer);
    document.addEventListener("keydown", reparer);
  }

  /** Remplace les lecteurs (les anciens ne répondent plus) et relance ce qui
   *  devait sonner. À appeler DANS un geste du joueur. */
  private reparer() {
    this._relevesFiges = 0;
    this._dernierTemps = -1;
    const url = this._currentUrl;
    const playlist = [...this._playlist];
    const loop = this.activeElement.loop;
    this.stopFade();
    this.clearPlaylistHandler();
    for (const el of [this.activeElement, this.nextElement]) {
      try { el.pause(); el.removeAttribute("src"); } catch { /* lecteur déjà mort */ }
    }
    this.activeElement = this.createElement();
    this.nextElement = this.createElement();
    this.appliquerSilence();
    SfxEngine.getInstance().reconstruire();
    if (!url || this._paused) return;
    this._currentUrl = "";
    if (playlist.length > 1) {
      this._playlist = [];
      this.playPlaylist(playlist);
    } else {
      this.playMusic(url, { loop, fadeIn: false });
      if (playlist.length === 1) this._playlist = playlist;
    }
  }

  /**
   * Relance la musique que le SYSTÈME a coupée (veille, appel, bascule d'app).
   * Ne touche à rien si elle est coupée volontairement (alerte du chrono) ou
   * arrêtée, ni si elle sonne déjà.
   */
  reprendreApresVeille() {
    if (this._paused || !this._currentUrl) return;
    // Fondu surpris par la veille : le morceau entrant a été mis en pause, on
    // termine la bascule pour n'avoir qu'un élément à relancer.
    if (this.fadeTimer) {
      if (!this.nextElement.paused) return; // le fondu suit son cours
      this.finishFadeNow();
    }
    if (!this.activeElement.paused) return;
    // Un morceau de playlist fini pendant la veille ne se rejoue pas : on passe
    // au suivant (son « ended » a pu ne jamais aboutir).
    if (this.activeElement.ended && this._playlist.length > 1) {
      this.playOneFromPlaylist(this.pickNext(), false);
      return;
    }
    this.applyVolume(this.activeElement);
    this.activeElement.play().catch(() => this.armerRepriseAuGeste());
  }

  /** Safari peut refuser une lecture sans geste : on retente au premier toucher. */
  private armerRepriseAuGeste() {
    if (this._gesteArme || typeof document === "undefined") return;
    this._gesteArme = true;
    const retenter = () => {
      this._gesteArme = false;
      document.removeEventListener("pointerdown", retenter);
      document.removeEventListener("keydown", retenter);
      this.reprendreApresVeille();
    };
    document.addEventListener("pointerdown", retenter);
    document.addEventListener("keydown", retenter);
  }

  static getInstance(): AudioEngine {
    if (!AudioEngine.instance) {
      AudioEngine.instance = new AudioEngine();
    }
    return AudioEngine.instance;
  }

  private createElement(): HTMLAudioElement {
    const el = new Audio();
    el.preload = "auto";
    return el;
  }

  private applyVolume(el: HTMLAudioElement, volume?: number) {
    el.volume = Math.max(0, Math.min(1, this._muted ? 0 : (volume ?? this._volume) * this._effacement));
  }

  /**
   * Baisse la musique tant que des bruitages sonnent, puis la remonte. Appelé
   * par SfxEngine (cf. `surActivite`). La baisse est immédiate ; la remontée
   * attend un court silence, pour ne pas osciller entre deux sons rapprochés.
   *
   * Sans effet sur iPhone/iPad, qui ignorent `HTMLAudioElement.volume` (cf.
   * `appliquerSilence`).
   */
  effacer(actif: boolean) {
    if (this._effacementAttente) { clearTimeout(this._effacementAttente); this._effacementAttente = null; }
    if (actif) { this.viserEffacement(EFFACEMENT_NIVEAU, EFFACEMENT_DESCENTE_MS); return; }
    this._effacementAttente = setTimeout(() => {
      this._effacementAttente = null;
      this.viserEffacement(1, EFFACEMENT_REMONTEE_MS);
    }, EFFACEMENT_ATTENTE_MS);
  }

  /** Amène le facteur d'effacement à `cible` en `dureeMs` (pour la course
   *  complète entre le niveau bas et 1). */
  private viserEffacement(cible: number, dureeMs: number) {
    this._effacementCible = cible;
    if (this._effacementRampe) clearInterval(this._effacementRampe);
    const pas = (1 - EFFACEMENT_NIVEAU) / Math.max(1, dureeMs / EFFACEMENT_PAS_MS);
    this._effacementRampe = setInterval(() => {
      const ecart = this._effacementCible - this._effacement;
      if (Math.abs(ecart) <= pas) {
        this._effacement = this._effacementCible;
        if (this._effacementRampe) clearInterval(this._effacementRampe);
        this._effacementRampe = null;
      } else {
        this._effacement += Math.sign(ecart) * pas;
      }
      // Pendant un fondu enchaîné, c'est sa boucle qui écrit les volumes (elle
      // lit le facteur à chaque pas).
      if (!this.fadeTimer) this.applyVolume(this.activeElement);
    }, EFFACEMENT_PAS_MS);
  }

  /**
   * Play a music track. If something is already playing, crossfade to it.
   */
  playMusic(url: string, options?: { loop?: boolean; fadeIn?: boolean }) {
    this.clearPlaylist();
    const loop = options?.loop ?? true;

    // Déjà sur ce morceau : ne rien faire. Le `_paused` couvre le cas d'une
    // musique volontairement coupée par l'alerte du chrono — la relancer ici la
    // ressusciterait au premier re-rendu du pilote audio.
    if (this._currentUrl === url && (!this.activeElement.paused || this._paused)) return;

    // Changement RÉEL de morceau (contexte victoire/défaite, bascule tendue…) :
    // il prime sur la coupure du chrono, sinon la fin de partie resterait muette.
    this._paused = false;

    if (!this.activeElement.paused && options?.fadeIn !== false) {
      this.crossfadeTo(url, loop);
      return;
    }

    this.stopFade();
    this._currentUrl = url;
    this.activeElement.src = url;
    this.activeElement.loop = loop;
    this.applyVolume(this.activeElement);
    this.activeElement.play().catch((err) => {
      console.warn("[AudioEngine] play blocked:", err.message);
    });
  }

  /**
   * Play a random track from a playlist; on end, pick another random one
   * (avoiding immediate repetition when more than one track is available).
   * Crossfades between tracks.
   */
  playPlaylist(urls: string[]) {
    const unique = urls.filter(Boolean);
    if (unique.length === 0) {
      this.clearPlaylist();
      this.stopMusic();
      return;
    }
    if (unique.length === 1) {
      this._playlist = unique;
      this.clearPlaylistHandler();
      this.playMusic(unique[0], { loop: true });
      this._playlist = unique;
      return;
    }

    const same =
      this._playlist.length === unique.length &&
      this._playlist.every((u, i) => u === unique[i]);
    // Même playlist déjà en place : ne rien faire. Le test portait sur
    // `!paused`, si bien qu'une playlist volontairement mise en pause par
    // l'alerte du chrono était RELANCÉE — sur un autre morceau tiré au hasard —
    // au premier re-rendu du pilote audio.
    if (same && (!this.activeElement.paused || this._paused)) return;

    this._playlist = unique;
    const first = this.pickNext();
    this.playOneFromPlaylist(first, !this.activeElement.paused);
  }

  private pickNext(): string {
    const list = this._playlist;
    if (list.length <= 1) return list[0] ?? "";
    const remaining = list.filter((u) => u !== this._currentUrl);
    const pool = remaining.length > 0 ? remaining : list;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private playOneFromPlaylist(url: string, crossfade: boolean) {
    this.clearPlaylistHandler();
    this._currentUrl = url;

    const onEnded = () => {
      if (this._playlist.length === 0) return;
      const next = this.pickNext();
      this.playOneFromPlaylist(next, true);
    };

    if (crossfade) {
      // Attach the 'ended' listener to nextElement BEFORE crossfade; after the
      // swap inside crossfadeTo this becomes activeElement, so the listener
      // travels with the audio without needing a setTimeout.
      this.nextElement.addEventListener("ended", onEnded);
      this._playlistHandler = onEnded;
      this.crossfadeTo(url, false);
    } else {
      this.stopFade();
      this.activeElement.src = url;
      this.activeElement.loop = false;
      this.applyVolume(this.activeElement);
      this.activeElement.play().catch((err) => {
        console.warn("[AudioEngine] play blocked:", err.message);
      });
      this.activeElement.addEventListener("ended", onEnded);
      this._playlistHandler = onEnded;
    }
  }

  private clearPlaylistHandler() {
    if (this._playlistHandler) {
      this.activeElement.removeEventListener("ended", this._playlistHandler);
      this.nextElement.removeEventListener("ended", this._playlistHandler);
      this._playlistHandler = null;
    }
  }

  private clearPlaylist() {
    this._playlist = [];
    this.clearPlaylistHandler();
  }

  /**
   * Crossfade from current track to a new one. The target volume is
   * re-evaluated on every tick so changes to `_muted` / `_volume` during the
   * fade are honored immediately.
   */
  crossfadeTo(url: string, loop = true) {
    this.stopFade();

    // Set up the next element
    this._currentUrl = url;
    this.nextElement.src = url;
    this.nextElement.loop = loop;
    this.nextElement.volume = 0;
    this.nextElement.play().catch(() => {});

    const steps = CROSSFADE_MS / FADE_INTERVAL_MS;
    const outStartVolume = this.activeElement.volume;
    let step = 0;

    this.fadeTimer = setInterval(() => {
      step++;
      const progress = Math.min(1, step / steps);
      const target = this._muted ? 0 : this._volume * this._effacement;
      this.activeElement.volume = Math.max(0, outStartVolume * (1 - progress));
      this.nextElement.volume = target * progress;

      if (step >= steps) {
        this.stopFade();
        this.activeElement.pause();
        this.activeElement.src = "";

        // Swap elements
        const tmp = this.activeElement;
        this.activeElement = this.nextElement;
        this.nextElement = tmp;
        // Lock-in the exact post-fade volume on the new active element.
        this.applyVolume(this.activeElement);
      }
    }, FADE_INTERVAL_MS);
  }

  /**
   * Stop current music with optional fade out.
   */
  stopMusic(fadeOut = true) {
    this.clearPlaylist();
    this.stopFade();
    // Arrêt explicite : la coupure du chrono n'a plus lieu d'être, et une
    // lecture ultérieure ne doit pas être bloquée par un drapeau périmé.
    this._paused = false;
    // Vidé dès maintenant, fondu ou non : plus rien n'est « censé sonner », la
    // reprise après veille ne doit pas ressusciter un morceau arrêté.
    this._currentUrl = "";

    if (!fadeOut || this.activeElement.paused) {
      this.activeElement.pause();
      this.activeElement.src = "";
      return;
    }

    const steps = CROSSFADE_MS / FADE_INTERVAL_MS;
    const fadeOutStep = this.activeElement.volume / steps;
    let step = 0;

    this.fadeTimer = setInterval(() => {
      step++;
      this.activeElement.volume = Math.max(0, this.activeElement.volume - fadeOutStep);
      if (step >= steps) {
        this.stopFade();
        this.activeElement.pause();
        this.activeElement.src = "";
      }
    }, FADE_INTERVAL_MS);
  }

  /** iOS (iPhone, iPad) IGNORE `HTMLAudioElement.volume` : il y vaut toujours
   *  1, toute écriture est sans effet. Couper le son n'y passe donc que par
   *  `muted`, que Safari respecte. Posé sur les DEUX éléments et hors de tout
   *  fondu : ils s'échangent à chaque enchaînement de piste. Volume à zéro =
   *  coupé aussi, seul réglage du curseur qu'iOS puisse honorer. */
  private appliquerSilence() {
    const silence = this._muted || this._volume === 0;
    this.activeElement.muted = silence;
    this.nextElement.muted = silence;
  }

  setVolume(volume: number) {
    this._volume = Math.max(0, Math.min(1, volume));
    this.appliquerSilence();
    // During a crossfade the tick loop handles volumes itself; outside of it
    // we still want live-applied volume on whichever element is audible.
    if (this.fadeTimer) return;
    this.applyVolume(this.activeElement);
    this.applyVolume(this.nextElement);
  }

  setMuted(muted: boolean) {
    this._muted = muted;
    this.appliquerSilence();
    if (this.fadeTimer) return;
    this.applyVolume(this.activeElement);
    this.applyVolume(this.nextElement);
  }

  get isPlaying(): boolean {
    return !this.activeElement.paused;
  }

  /**
   * Temporarily pause the current track (source kept intact). `resume()` will
   * continue where we left off. No fade — meant for short dramatic silences.
   */
  pause() {
    // Un fondu enchaîné fait jouer les DEUX éléments à la fois. `stopFade()`
    // ne coupe que le minuteur : sans finir la bascule, on ne mettait en pause
    // que le morceau SORTANT et l'entrant continuait — l'alerte des 15 s ne
    // faisait alors pas taire la musique du plateau.
    this.finishFadeNow();
    this._paused = true;
    this.activeElement.pause();
  }

  /**
   * Resume a paused track. Does nothing if no track is loaded.
   */
  resume() {
    this._paused = false;
    if (!this.activeElement.src) return;
    this.applyVolume(this.activeElement);
    this.activeElement.play().catch(() => {});
  }

  /** La musique est-elle en pause DÉLIBÉRÉE (alerte du chrono) ? Distinct d'un
   *  `activeElement.paused` fortuit : c'est ce qui permet de ne pas la faire
   *  repartir toute seule. */
  get isDucked(): boolean {
    return this._paused;
  }

  /** Termine immédiatement un fondu en cours : le morceau ENTRANT devient
   *  l'actif, le sortant est coupé. Sans ça, toute opération qui ne touche que
   *  `activeElement` (pause, volume) rate la moitié du son en vol. */
  private finishFadeNow() {
    if (!this.fadeTimer) return;
    this.stopFade();
    this.activeElement.pause();
    this.activeElement.src = "";
    const tmp = this.activeElement;
    this.activeElement = this.nextElement;
    this.nextElement = tmp;
    this.applyVolume(this.activeElement);
  }

  get currentSrc(): string {
    return this.activeElement.src;
  }

  private stopFade() {
    if (this.fadeTimer) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }
}

export default AudioEngine;
