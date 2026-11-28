"use client";

import { useEffect, useRef } from "react";
import { useGameStore } from "@/lib/store/gameStore";
import {
  type Particle,
  type ImpactEmit,
  subscribe,
  emitImpact,
  paletteFor,
  isBigHit,
  isHugeHit,
  SHAKE_THRESHOLD,
  colonneAscendante,
  ondesMultiples,
  poussiereAuSol,
  sillage,
  familleSortEnCours,
  directionalDebris,
  sparkBurst,
  embers,
  shockwaveSprite,
  risingMotes,
  haloRing,
  arcaneConverge,
  deathShards,
  ashFall,
  soulRise,
} from "@/lib/fx/impactFx";
import { findInstanceEl, getInstanceCenter, overlayRect, RALENTI_JEU, lent } from "@/lib/fx/overlayMotion";

// Pool size — a hit emits ~40-90 particles; 800 comfortably covers several
// overlapping hits (Fureur chains, multi-target) without per-emit allocation.
const POOL_SIZE = 800;
// DPR cap. Kept at 2 (NOT higher): additive blending is fill-rate bound, and on
// iPad/Retina a higher DPR janks the main thread enough to delay the
// setTimeout-gated state commits in dispatchAction — which desyncs the slower
// device 1-2s behind its opponent. 2 is the tested-good baseline; the sprite
// draw (cheaper than the old per-particle gradient) keeps headroom.
const MAX_DPR = 2;

function makePool(): Particle[] {
  const pool: Particle[] = new Array(POOL_SIZE);
  for (let i = 0; i < POOL_SIZE; i++) {
    pool[i] = {
      active: false,
      kind: "spark",
      x: 0, y: 0, vx: 0, vy: 0,
      age: 0, life: 0, size: 0,
      drag: 0, gravity: 0,
      r: 0, g: 0, b: 0, alpha: 0,
    };
  }
  return pool;
}

// Pre-rendered soft-dot sprites, one per colour, built lazily and cached for the
// page's lifetime. This replaces a fresh `createRadialGradient` for EVERY glow
// particle EVERY frame (thousands of gradient objects/sec) with a single cached
// `drawImage` — removing all per-frame allocation, which is what lets the layer
// run at higher DPR and particle density. Palettes use a small fixed set of
// colours, so the cache stays tiny.
const SPRITE_R = 32; // sprite half-size in px (the gradient extent)
const spriteCache = new Map<string, HTMLCanvasElement>();
function dotSprite(r: number, g: number, b: number): HTMLCanvasElement {
  const key = `${r},${g},${b}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;
  const spr = document.createElement("canvas");
  spr.width = spr.height = SPRITE_R * 2;
  const c = spr.getContext("2d")!;
  const grad = c.createRadialGradient(SPRITE_R, SPRITE_R, 0, SPRITE_R, SPRITE_R, SPRITE_R);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  c.fillStyle = grad;
  c.fillRect(0, 0, SPRITE_R * 2, SPRITE_R * 2);
  spriteCache.set(key, spr);
  return spr;
}

/**
 * Full-screen additive Canvas particle layer for combat impacts. Mounted once,
 * body-fixed (sibling of DamageOverlay) so the shaking/overflow/zoom board
 * wrapper can't clip or rescale it. A single rAF loop that SLEEPS when no
 * particle is alive and re-arms on the next emit. Driven by `damageEvents`
 * (deterministic on both clients) via the impactFx emitter — visual randomness
 * never feeds game state.
 */
export default function ImpactFxLayer() {
  const damageEvents = useGameStore((s) => s.damageEvents);
  const deathEvents = useGameStore((s) => s.deathEvents);
  const summonEvents = useGameStore((s) => s.summonEvents);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // --- Render engine: pool + rAF, lives for the component lifetime ----------
  const poolRef = useRef<Particle[] | null>(null);
  const cursorRef = useRef(0);
  const liveRef = useRef(0);
  const runningRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef(0);
  const reducedRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    poolRef.current = makePool();
    const pool = poolRef.current;

    // Honour reduced-motion / coarse pointer: suppress the canvas burst
    // entirely (mobile/touch already runs reduced animations elsewhere).
    const reducedMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const coarseMq = window.matchMedia("(pointer: coarse)");
    const updateReduced = () => {
      reducedRef.current = reducedMq.matches || coarseMq.matches;
    };
    updateReduced();
    reducedMq.addEventListener("change", updateReduced);
    coarseMq.addEventListener("change", updateReduced);

    // DPR-aware sizing. CSS size = viewport; backing store = ×dpr (capped).
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // draw in CSS px
    };
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", resize);

    const acquire = (): Particle => {
      const p = pool[cursorRef.current];
      cursorRef.current = (cursorRef.current + 1) % POOL_SIZE;
      if (!p.active) {
        p.active = true;
        liveRef.current++;
      }
      // (if stomping a still-active slot, liveRef stays correct — slot remains
      //  active, just reinitialised; a rare pop only under extreme load.)
      return p;
    };

    // SIGNATURE D'UNE FAMILLE DE SORT sur sa cible : chaque famille a son
    // GESTE (ce qui monte, tombe, converge ou éclate), pas seulement sa couleur.
    const signatureFamille = (famille: string | undefined, x: number, y: number, pal: ReturnType<typeof paletteFor>) => {
      switch (famille) {
        case "feu": // éruption : gerbe et braises qui montent
          sparkBurst(acquire, x, y, 8, true, pal);
          embers(acquire, x, y, 12, true, pal);
          shockwaveSprite(acquire, x, y, true, pal);
          break;
        case "givre": // cristaux qui se referment puis retombent
          arcaneConverge(acquire, x, y, 8, pal);
          deathShards(acquire, x, y, pal);
          haloRing(acquire, x, y, pal);
          break;
        case "foudre": // décharge : étincelles vives en tous sens, deux ondes
          directionalDebris(acquire, x, y, 0, 0, 12, true, pal);
          ondesMultiples(acquire, x, y, 2, pal);
          break;
        case "terre": // éclats qui retombent lourdement
          deathShards(acquire, x, y, pal);
          sparkBurst(acquire, x, y, 5, false, pal);
          shockwaveSprite(acquire, x, y, true, pal);
          break;
        case "poison": // miasme : bulles lentes qui montent, résidu qui coule
          risingMotes(acquire, x, y, 10, pal);
          ashFall(acquire, x, y, pal);
          haloRing(acquire, x, y, pal);
          break;
        case "sacre": // colonne de lumière
          colonneAscendante(acquire, x, y, pal);
          haloRing(acquire, x, y, pal);
          break;
        case "ombre": // implosion, puis l'âme s'échappe
          arcaneConverge(acquire, x, y, 12, pal);
          ashFall(acquire, x, y, pal);
          soulRise(acquire, x, y, pal);
          break;
        case "nature": // pollen et pousse
          risingMotes(acquire, x, y, 9, pal);
          sparkBurst(acquire, x, y, 4, false, pal);
          haloRing(acquire, x, y, pal);
          break;
        case "soin": // douce montée
          risingMotes(acquire, x, y, 12, pal);
          haloRing(acquire, x, y, pal);
          break;
        case "acier": // étincelles de fer, sèches
          directionalDebris(acquire, x, y, 0, 0, 8, false, pal);
          shockwaveSprite(acquire, x, y, false, pal);
          break;
        default: // arcane — la signature d'origine
          arcaneConverge(acquire, x, y, 7, pal);
          haloRing(acquire, x, y, pal);
      }
    };

    const spawn = (e: ImpactEmit) => {
      if (reducedRef.current) return;
      const intensity = Math.min(e.amount, 12);
      if (e.type === "secousse") return; // rien à peindre : lu par useScreenShake
      if (e.type === "trainee") {
        sillage(acquire, e.x, e.y, paletteFor(e.paletteKey ?? "summon"));
        arm();
        return;
      }
      if (e.type === "poussiere") {
        // Carte qui se pose : poussière au sol, ralentie comme le reste de l'entrée.
        const k = e.lenteur ?? 1;
        const prises: Particle[] = [];
        poussiereAuSol(() => { const p = acquire(); prises.push(p); return p; }, e.x, e.y, intensity, e.teinte);
        for (const p of prises) {
          p.life *= k; p.age *= k;
          p.vx /= k; p.vy /= k;
          p.gravity /= k * k; p.drag /= k;
        }
        arm();
        return;
      }
      if (e.type === "summon_unique") {
        // Entrée d'une Unique — l'énergie converge, une colonne jaillit, deux
        // ondes partent au sol. Corps teinté à la couleur de la faction.
        // Ralenti propre à l'effet : on note les particules prises, puis on
        // étire leur vie et on freine leur mouvement d'autant (vitesse ÷ k,
        // gravité ÷ k², frottement ÷ k ⇒ même trajectoire, parcourue k× plus
        // lentement).
        const k = e.lenteur ?? 1;
        const prises: Particle[] = [];
        const prendre = k === 1 ? acquire : () => { const p = acquire(); prises.push(p); return p; };
        const base = paletteFor("unique");
        const pal = e.teinte ? { ...base, ember: e.teinte, ring: e.teinte } : base;
        // Trois paliers : Unique (colonne, deux ondes), Épique (allégé, sans
        // colonne), Rare (quelques motes et une onde, sans convergence).
        const palier = e.palier ?? 4;
        if (palier >= 4) {
          arcaneConverge(prendre, e.x, e.y, 12, pal);
          colonneAscendante(prendre, e.x, e.y, pal);
          sparkBurst(prendre, e.x, e.y, 8, true, base);
          ondesMultiples(prendre, e.x, e.y, 2, pal);
        } else if (palier === 3) {
          arcaneConverge(prendre, e.x, e.y, 6, pal);
          risingMotes(prendre, e.x, e.y, 9, pal);
          sparkBurst(prendre, e.x, e.y, 3, false, base);
          ondesMultiples(prendre, e.x, e.y, 1, pal);
        } else {
          risingMotes(prendre, e.x, e.y, 5, pal);
          ondesMultiples(prendre, e.x, e.y, 1, pal);
        }
        for (const p of prises) {
          p.life *= k; p.age *= k;
          p.vx /= k; p.vy /= k;
          p.gravity /= k * k; p.drag /= k;
        }
        arm();
        return;
      }
      if (e.type === "fatal") {
        // Héros abattu — la plus grosse explosion du jeu.
        const pal = paletteFor("fatal");
        ondesMultiples(acquire, e.x, e.y, 4, pal);
        sparkBurst(acquire, e.x, e.y, 12, true, pal);
        sparkBurst(acquire, e.x, e.y, 12, true, paletteFor("damage"));
        directionalDebris(acquire, e.x, e.y, 0, 0, 12, true, pal);
        deathShards(acquire, e.x, e.y, pal);
        embers(acquire, e.x, e.y, 12, true, pal);
        colonneAscendante(acquire, e.x, e.y, pal);
        arm();
        return;
      }
      if (e.type === "death") {
        // The unit comes apart — shards fall, ash settles, soul rises.
        // Tuée par un sort : la dépouille se défait dans la matière du sort
        // (braises pour le feu, éclats de givre…) au lieu de la cendre neutre.
        const pal = paletteFor(e.poisoned ? "death_poison" : e.paletteKey ?? "death");
        if (e.famille && !e.poisoned) signatureFamille(e.famille, e.x, e.y, pal);
        deathShards(acquire, e.x, e.y, pal);
        ashFall(acquire, e.x, e.y, pal);
        soulRise(acquire, e.x, e.y, pal);
        haloRing(acquire, e.x, e.y, pal);
        arm();
        return;
      }
      if (e.type === "summon") {
        // Materialisation — energy gathers inward, a portal ring swells, and
        // motes rise as the unit forms.
        const pal = paletteFor("summon");
        arcaneConverge(acquire, e.x, e.y, 6, pal);
        risingMotes(acquire, e.x, e.y, 7, pal);
        haloRing(acquire, e.x, e.y, pal);
        arm();
        return;
      }
      if (e.type === "cast") {
        // Spell / hero-power RELEASE at the card — energy radiates outward so
        // it frames the card rather than covering it.
        const pal = paletteFor(e.paletteKey ?? "spell");
        haloRing(acquire, e.x, e.y, pal);
        sparkBurst(acquire, e.x, e.y, 6, false, pal);
        risingMotes(acquire, e.x, e.y, 5, pal);
        arm();
        return;
      }
      if (e.type === "cast_hit") {
        // Spell ARRIVAL on a target — energy gathers in just before the impact.
        const pal = paletteFor(e.paletteKey ?? "spell");
        signatureFamille(e.famille, e.x, e.y, pal);
        arm();
        return;
      }
      // Dégâts d'un sort : teintés à sa famille, et signés de sa recette.
      const pal = paletteFor(e.paletteKey ?? e.type);
      if (e.type === "buff") {
        // Stat boost — graceful ascending gold. L'anneau est désormais rendu
        // en DOM derrière la carte (BoardCreature) ; on garde les motes montantes.
        risingMotes(acquire, e.x, e.y, intensity, pal);
      } else if (e.type === "empower") {
        // Capability acquired — arcane implosion + rising flourish. L'anneau
        // (halo) est rendu en DOM derrière la carte ; pas de haloRing Canvas ici.
        arcaneConverge(acquire, e.x, e.y, intensity, pal);
        risingMotes(acquire, e.x, e.y, 4, pal);
      } else {
        // Combat damage — directional shockwave + debris.
        shockwaveSprite(acquire, e.x, e.y, e.big, pal);
        sparkBurst(acquire, e.x, e.y, intensity, e.big, pal);
        directionalDebris(acquire, e.x, e.y, e.dirX, e.dirY, intensity, e.big, pal);
        embers(acquire, e.x, e.y, intensity, e.big, pal);
        // Le GESTE de la famille est réservé aux vrais coups (3 dégâts et plus).
        // Les petits coups en rafale (Tempête : une goutte de 1 par éclair)
        // gardent la teinte du sort mais pas sa gerbe — sinon quatre éclairs
        // d'affilée empilaient quatre explosions par-dessus leurs propres
        // impacts, et la résolution devenait illisible.
        if (e.famille && e.amount >= SHAKE_THRESHOLD) signatureFamille(e.famille, e.x, e.y, pal);
        // Palier « énorme » : seconde salve et ondes en cascade.
        if (isHugeHit(e.amount)) {
          ondesMultiples(acquire, e.x, e.y, 3, pal);
          directionalDebris(acquire, e.x, e.y, 0, 0, intensity, true, pal);
        }
      }
      arm();
    };

    const frame = (now: number) => {
      // Temps SIMULÉ ralenti du facteur global (RALENTI_JEU) : durées de vie,
      // vitesses et gravité suivent toutes, sans retoucher chaque émetteur.
      const dt = Math.min((now - lastTimeRef.current) / 1000, 0.05) / RALENTI_JEU;
      lastTimeRef.current = now;

      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter"; // additive bloom

      for (let i = 0; i < POOL_SIZE; i++) {
        const p = pool[i];
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          liveRef.current--;
          continue;
        }
        // Staggered-emission particles carry a small negative birth offset —
        // hold them invisible at the spawn point until they're "born".
        if (p.age < 0) continue;
        const t = p.age / p.life; // 0→1
        // Integrate motion (skip for static rings). Exponential decay is
        // frame-rate independent (the old linear 1−drag·dt drifted at low FPS).
        if (p.kind !== "ring") {
          const damp = Math.exp(-p.drag * dt);
          p.vx *= damp;
          p.vy = p.vy * damp + p.gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
        }

        if (p.kind === "ring") {
          // Ease-out expansion: the ring lunges out then decelerates, and its
          // alpha snaps bright then trails off (cubic) so the shockwave reads as
          // a crack rather than a linearly-dissolving circle.
          const easeOut = 1 - (1 - t) * (1 - t);
          const expand = 1 + easeOut * 5;
          const radius = p.size * expand;
          const fade = (1 - t) * (1 - t) * (1 - t);
          ctx.globalAlpha = p.alpha * fade;
          ctx.strokeStyle = `rgb(${p.r},${p.g},${p.b})`;
          ctx.lineWidth = Math.max(0.5, (1 - t) * (1 - t) * 4);
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          // Soft glowing dot via a pre-rendered, colour-tinted sprite (one
          // cached drawImage instead of a fresh radial gradient per particle
          // per frame). Attack/decay envelope: a fast fade-in (first 12% of
          // life) kills the hard-edged spawn pop, then an ease-out fade so
          // debris burns out instead of blinking off at a fixed size/alpha.
          const env = t < 0.12 ? t / 0.12 : Math.pow(1 - t, 1.6);
          const a = p.alpha * env;
          const radius = p.size * (p.kind === "spark" ? Math.max(0.02, Math.pow(1 - t, 0.7)) : 1);
          const glow = radius * 2.2; // draw extent (matches the old gradient radius)
          const spr = dotSprite(p.r, p.g, p.b);
          ctx.globalAlpha = a;
          ctx.drawImage(spr, p.x - glow, p.y - glow, glow * 2, glow * 2);
        }
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";

      if (liveRef.current > 0 && document.visibilityState === "visible") {
        rafRef.current = requestAnimationFrame(frame);
      } else {
        // Sleep — one last clear so no stale glow lingers, then stop the loop.
        ctx.clearRect(0, 0, w, h);
        runningRef.current = false;
        rafRef.current = null;
      }
    };

    const arm = () => {
      if (runningRef.current) return;
      runningRef.current = true;
      lastTimeRef.current = performance.now();
      rafRef.current = requestAnimationFrame(frame);
    };

    // Pause/resume on tab visibility so a backgrounded tab never spins.
    const onVisibility = () => {
      if (document.visibilityState === "visible" && liveRef.current > 0) arm();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const unsub = subscribe(spawn);

    return () => {
      unsub();
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      runningRef.current = false;
      window.removeEventListener("resize", resize);
      window.removeEventListener("orientationchange", resize);
      document.removeEventListener("visibilitychange", onVisibility);
      reducedMq.removeEventListener("change", updateReduced);
      coarseMq.removeEventListener("change", updateReduced);
    };
  }, []);

  // --- Bridge: damageEvents → emitImpact ------------------------------------
  // Dédoublonné par RÉFÉRENCE, plus par contenu : deux vagues identiques
  // (deux râles « 2 au héros ») sont deux coups, la seconde n'était pas
  // explosée. Seul un lot re-posé tel quel par le store est écarté.
  const lastBatchRef = useRef<typeof damageEvents | null>(null);
  // Explosions différées de TOUTES les vagues : une vague suivante ne les
  // annule plus (le nettoyage par lot coupait les coups encore en attente
  // d'un sort de zone à plusieurs cibles). Vidées au démontage seulement.
  const impactTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => { for (const t of impactTimersRef.current) clearTimeout(t); }, []);
  useEffect(() => {
    if (damageEvents === lastBatchRef.current) return;
    lastBatchRef.current = damageEvents;
    if (damageEvents.length === 0) return;

    const FX_TYPES = new Set(["damage", "buff", "empower"]);
    const timers = impactTimersRef.current;
    for (const ev of damageEvents) {
      const evType = ev.type ?? "damage";
      if (!FX_TYPES.has(evType)) continue;
      const emit = () => {
        const familleSort = familleSortEnCours();
        // Position inconnue au départ de l'action (cible apparue EN COURS :
        // jeton invoqué par un effet, puis frappé) : on retente à l'émission,
        // quand elle est montée. Toujours introuvable ⇒ rien à dessiner.
        let x = ev.x;
        let y = ev.y;
        if (x < -9000) {
          const centre = getInstanceCenter(ev.targetId);
          if (!centre) return;
          x = centre.x;
          y = centre.y;
        }
        const hasSrc = ev.srcX != null && ev.srcY != null && ev.srcX > -9000;
        let dirX = 0;
        let dirY = 0;
        if (hasSrc) {
          const dx = x - (ev.srcX as number);
          const dy = y - (ev.srcY as number);
          const len = Math.hypot(dx, dy) || 1;
          dirX = dx / len;
          dirY = dy / len;
        }
        emitImpact({
          x,
          y,
          amount: ev.amount,
          type: ev.type ?? "damage",
          dirX,
          dirY,
          big: isBigHit(ev.amount),
          // Dégâts infligés pendant la résolution d'un sort : à sa famille.
          ...(evType === "damage" && familleSort ? { paletteKey: `sort_${familleSort}`, famille: familleSort } : {}),
          // Seuls les vrais dégâts énormes secouent le plateau.
          ...(evType === "damage" && isHugeHit(ev.amount) ? { secousse: 9 } : {}),
        });
      };
      const delay = ev.delayMs ?? 0;
      if (delay <= 0) emit();
      else timers.push(setTimeout(emit, delay));
    }
  }, [damageEvents]);

  // --- Bridge: deathEvents → emitImpact("death") ----------------------------
  const lastDeathSigRef = useRef("");
  useEffect(() => {
    const signature = deathEvents.map((e) => `${e.instanceId}:${e.poisoned}`).join("|");
    if (signature === lastDeathSigRef.current) return;
    lastDeathSigRef.current = signature;
    if (deathEvents.length === 0) return;
    const familleSort = familleSortEnCours();
    for (const ev of deathEvents) {
      if (ev.x < -9000) continue; // node was already gone — nothing to draw
      emitImpact({
        ...(familleSort ? { paletteKey: `sort_${familleSort}`, famille: familleSort } : {}),
        x: ev.x,
        y: ev.y,
        amount: 0,
        type: "death",
        dirX: 0,
        dirY: 0,
        big: false,
        poisoned: ev.poisoned,
      });
    }
  }, [deathEvents]);

  // --- Bridge: summonEvents → emitImpact("summon") --------------------------
  // The creatures mount in the same render that set summonEvents, so resolve
  // each one's centre from the DOM. A short delay lets the entry spring carry
  // it toward its resting spot before the portal bursts there.
  const lastSummonSigRef = useRef("");
  useEffect(() => {
    const signature = summonEvents.join("|");
    if (signature === lastSummonSigRef.current) return;
    lastSummonSigRef.current = signature;
    if (summonEvents.length === 0) return;

    const ids = [...summonEvents];
    const timer = setTimeout(() => {
      for (const id of ids) {
        // Prefer the on-board creature over the just-played hand copy that may
        // still be mid-exit-animation with the same instanceId.
        const el = findInstanceEl(id);
        if (!el) continue;
        const r = overlayRect(el);
        emitImpact({
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          amount: 0,
          type: "summon",
          dirX: 0,
          dirY: 0,
          big: false,
        });
      }
    }, lent(110));
    return () => clearTimeout(timer);
  }, [summonEvents]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100vh",
        pointerEvents: "none",
        zIndex: 99, // just below DamageOverlay's 100 → number stays crisp on top
      }}
    />
  );
}
