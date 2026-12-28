#!/usr/bin/env python3
"""Renommage des cartes Communes, faction par faction (méthode du 2026-12-28).

Voir CLAUDE.md, « Noms de cartes », et docs/pilote-noms-dynastie-du-lotus.md.

  python3 scripts/renommer-cartes.py proposer  [faction…]   propositions → docs/noms/ (aucune écriture en base)
  python3 scripts/renommer-cartes.py doublons               règle les doublons ENTRE factions
  python3 scripts/renommer-cartes.py illustrations [faction…] corrige les noms qui contredisent l'image existante
  python3 scripts/renommer-cartes.py appliquer [faction…]   noms français + clans en base
  python3 scripts/renommer-cartes.py transcrire [faction…]  transcriptions non latines des clans
  python3 scripts/renommer-cartes.py traduire  [faction…]   noms dans les 13 autres langues

Sans faction en argument : toutes celles qui ont des clans dans
docs/CLANS-PAR-FACTION.md et qui ne sont pas encore traitées par l'étape.
Lit .env.local (Supabase, clé de service ; ANTHROPIC_API_KEY).
"""
import concurrent.futures
import json
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "noms")
DATA = os.path.join(OUT, "data")
os.makedirs(DATA, exist_ok=True)

env = {}
for line in open(os.path.join(ROOT, ".env.local"), encoding="utf-8"):
    if "=" in line:
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
SB = env["NEXT_PUBLIC_SUPABASE_URL"] + "/rest/v1"
SK = env["SUPABASE_SERVICE_ROLE_KEY"]
AK = env["ANTHROPIC_API_KEY"]
MODELES = ["claude-opus-5-6", "claude-sonnet-5-5"]
LANGUES = {"en": "English", "es": "Spanish", "de": "German", "it": "Italian", "pt": "Portuguese", "ja": "Japanese",
           "zh": "Simplified Chinese", "ru": "Russian", "ar": "Modern Standard Arabic", "ko": "Korean",
           "zh-TW": "Traditional Chinese (Taiwan)", "tr": "Turkish", "pl": "Polish"}
NON_LATINES = ["zh", "zh-TW", "ja", "ko", "ar"]
DEJA_FAIT = {"La Dynastie du Lotus"}  # pilote, appliqué à la main


def sb(method, path, body=None, prefer="return=representation"):
    headers = {"apikey": SK, "Authorization": "Bearer " + SK, "Content-Type": "application/json", "Prefer": prefer}
    err = None
    for attempt in range(5):
        try:
            req = urllib.request.Request(SB + path, data=json.dumps(body).encode() if body is not None else None,
                                         headers=headers, method=method)
            raw = urllib.request.urlopen(req, timeout=60).read()
            return json.loads(raw) if raw else []
        except Exception as e:  # réseau, 5xx : on réessaie
            err = e
            time.sleep(1.5 * (attempt + 1))
    raise err


def sb_tout(path):
    """GET paginé (PostgREST plafonne à 1 000 lignes)."""
    out, off = [], 0
    while True:
        sep = "&" if "?" in path else "?"
        page = sb("GET", f"{path}{sep}limit=1000&offset={off}")
        out += page
        if len(page) < 1000:
            return out
        off += 1000


def claude(prompt, max_tokens=16000, effort="medium", modeles=MODELES):
    err = None
    for modele in modeles:
        body = json.dumps({"model": modele, "max_tokens": max_tokens, "output_config": {"effort": effort},
                           "fallbacks": "default", "messages": [{"role": "user", "content": prompt}]}).encode()
        for attempt in range(4):
            try:
                req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=body, method="POST", headers={
                    "Content-Type": "application/json", "x-api-key": AK, "anthropic-version": "2023-06-01",
                    "anthropic-beta": "server-side-fallback-2026-07-01"})
                d = json.loads(urllib.request.urlopen(req, timeout=900).read())
                if d.get("stop_reason") == "refusal":
                    raise RuntimeError("refus du modèle")
                return "".join(b.get("text", "") for b in d["content"])
            except urllib.error.HTTPError as e:
                err = RuntimeError(f"{modele} HTTP {e.code}: {e.read()[:300]!r}")
                if e.code in (400, 404):
                    break  # modèle ou paramètre refusé : modèle suivant
                time.sleep(4 * (attempt + 1))
            except Exception as e:
                err = e
                time.sleep(4 * (attempt + 1))
    raise err


def slug(s):
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def cle(nom):
    """Clé de comparaison des noms : casse, apostrophes et espaces neutralisés."""
    return re.sub(r"\s+", " ", nom.replace("’", "'").strip().lower())


def lire_clans():
    out, fac = {}, None
    for line in open(os.path.join(ROOT, "docs", "CLANS-PAR-FACTION.md"), encoding="utf-8"):
        line = line.rstrip("\n")
        if line.startswith("### "):
            fac = line[4:].strip()
            out[fac] = []
        elif line.startswith("- ") and fac:
            out[fac].append(line[2:].strip())
    return out


CLANS = lire_clans()


def fichier(faction):
    return os.path.join(DATA, slug(faction) + ".json")


def charger(faction):
    p = fichier(faction)
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None


def sauver(faction, d):
    json.dump(d, open(fichier(faction), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def factions_demandees(args):
    if args:
        inconnues = [a for a in args if a not in CLANS]
        if inconnues:
            sys.exit(f"Faction inconnue de docs/CLANS-PAR-FACTION.md : {inconnues}")
        return args
    return [f for f in CLANS if f not in DEJA_FAIT]


# ─── 1. Propositions ─────────────────────────────────────────────────────────

EXEMPLES = """Stratège des Batailles Différées → C | Stratège Tianheng | Tianheng
Maîtresse des Dix Mille Traits → C | Maîtresse-archère Tiesuan | Tiesuan
Copiste du Pavillon de Jade → C | Copiste Moyun | Moyun
Novice des Pins Silencieux → C | Novice Baihe | Baihe
Garde des Marches du Palais → C | Garde Yulong | Yulong
Maître des Cartes Dépliées → C | Cartographe Moyun | Moyun
Lancier du Rempart Pourpre → C | Lancier Zhulin | Zhulin
Moine Errant → G | Moine Errant | Baihe
Tigre de Guerre → G | Tigre de Guerre | Zhulin
Apprenti calligraphe → G | Apprenti calligraphe | Moyun
Prêtresse des Ancêtres → G | Prêtresse des Ancêtres | Qinglian
Chien de Guerre Dressé → S | Chien de guerre | Zhulin
Dragon des Méandres d’Argent → S | Dragon d’Argent | Yulong
Dragon des Pluies Fines → S | Dragon de Pluie | Yulong
Jeune Dragon des Nuages → S | Jeune Dragon | Yulong
Phénix de l’Aube Écarlate → S | Phénix Écarlate | Jinfeng
Gardien du Trône Intérieur → S | Gardien du Trône | Yulong
(action) Ordre de Marche → G | Ordre de Marche |
(action) Volée Coordonnée → G | Volée Coordonnée |
(action) Manœuvre des Ailes Fermées → S | Manœuvre en tenaille |
(action) Crue des Mille Marches → S | Crue soudaine |
(action) Jugement de la Voûte Céleste → S | Jugement céleste |
(action) Plan des Neuf Étapes → C | Plan Tianheng | Tianheng
(action) Sentence du Sceau Impérial → C | Sentence Yuxi | Yuxi"""


def prompt_proposer(faction, alliance, clans, cartes):
    lignes = "\n".join(
        f"{c['id']}\t{'U' if c['card_type'] == 'creature' else 'A'}\t{c['mana_cost']}\t{c.get('race') or '-'}\t"
        f"{(str(c['attack']) + '/' + str(c['health'])) if c['card_type'] == 'creature' else '-'}\t{c['name'].strip()}\t"
        f"{','.join(c.get('keywords') or [])}" for c in cartes)
    return f"""Tu es directeur éditorial d'« Armies of Legends », un jeu de cartes à collectionner médiéval-fantastique en français. Tu reprends les NOMS des cartes Communes de la faction « {faction} » (alliance : {alliance}).

PROBLÈME À CORRIGER. Beaucoup de noms suivent le gabarit « rôle + de/des + lieu ou abstraction inventée », et ce complément sonne tiré par les cheveux : « Stratège des Batailles Différées », « Veilleur des Torches Éteintes », « Passeur des Ossuaires Dorés », « Maréchale des Tempêtes Closes ». Les bons noms sont simples et concrets : « Moine Errant », « Tigre de Guerre », « Messager à cheval ».

LES DIX CLANS de la faction (noms propres, à écrire EXACTEMENT ainsi, jamais traduits ni accordés) :
{', '.join(clans)}

MÉTHODE.
1. Donne d'abord à chaque clan une « couleur » : ce qu'il regroupe dans cette faction (un métier, une arme, une caste, un type de créature…), en t'appuyant sur le sens ou la sonorité de son nom et sur les cartes fournies. Les dix couleurs doivent être distinctes et couvrir toute la faction.
2. Pour chaque UNITÉ (type U), choisis une décision :
   - G (garder) : le nom actuel est déjà simple et concret (trois mots au plus, pas de complément abstrait ni de nombre décoratif). Tu le recopies à l'identique.
   - C (clan) : « rôle + clan » en apposition, sans préposition : « Stratège Tianheng », « Lancier Zhulin ». Le rôle est un métier, un grade ou une fonction concrète ; garde le genre grammatical du nom actuel (Maîtresse, Éclaireuse…). C'est la décision normale pour un personnage au nom alambiqué.
   - S (simplifier) : pour une CRÉATURE (bête, monstre, esprit, élémentaire, machine, mort-vivant anonyme…) ou quand le clan sonnerait faux : un qualificatif simple et concret, sans clan : « Dragon de Pluie », « Chien de guerre », « Phénix Écarlate ».
   Toute unité reçoit un clan (colonne clan), même en G ou en S : celui dont la couleur lui va.
3. Pour chaque ACTION (type A) : nomme-la par le geste ou l'événement, en deux à quatre mots. Garde (G) les actions déjà nettes ; simplifie (S) les autres. Pas de clan, sauf pour UNE action signature par clan au plus (décision C, « Plan Tianheng »), et seulement si c'est naturel.

RÈGLES STRICTES.
- Aucun nom propre de personnage : ils sont réservés aux cartes Uniques. Si le nom actuel est de la forme « Prénom, Titre », donne un nom de rôle.
- Aucun doublon dans ta réponse. Deux cartes ne peuvent pas s'appeler « Garde X » dans le même clan : varie le rôle (Garde, Sentinelle, Piquier, Vétéran, Capitaine…) ou change de clan.
- Trois mots au plus pour une unité (quatre si un article ou « de » compte), 26 caractères au plus. Pas de virgule.
- Pas de nombres décoratifs (« des Neuf Routes », « aux Sept Clochettes »), pas de participes abstraits (« Différées », « Closes », « Oubliées »).
- Le nom doit rester cohérent avec la race, le coût et les capacités de la carte : un 1/1 à 1 mana n'est pas un « Général », un 7 mana n'est pas un « Apprenti ».
- Français soigné, capitales comme dans les exemples. Noms de rôle variés sur l'ensemble de la faction.
- Répartis les unités entre les dix clans de façon à peu près équilibrée.

EXEMPLES (autre faction, « La Dynastie du Lotus ») — nom actuel → décision | nom proposé | clan
{EXEMPLES}

CARTES À TRAITER (colonnes : id, type, coût, race, attaque/vie, nom actuel, capacités) :
{lignes}

FORMAT DE RÉPONSE, strict, sans rien d'autre :
=== CLANS ===
une ligne par clan : nom du clan<TAB>sa couleur en une phrase courte
=== CARTES ===
une ligne par carte, dans l'ordre reçu : id<TAB>décision (G, C ou S)<TAB>nom proposé<TAB>clan (vide pour une action sans clan)
"""


def lire_reponse(txt):
    clans, cartes, mode = {}, {}, None
    for line in txt.split("\n"):
        line = line.rstrip()
        if "=== CLANS" in line:
            mode = "clans"
            continue
        if "=== CARTES" in line:
            mode = "cartes"
            continue
        p = [x.strip() for x in line.split("\t")]
        if mode == "clans" and len(p) >= 2 and p[0]:
            clans[p[0]] = p[1]
        elif mode == "cartes" and len(p) >= 3 and p[0].isdigit():
            # apostrophe typographique, comme le reste du catalogue
            cartes[int(p[0])] = {"d": p[1].upper()[:1], "nom": re.sub(r"\s+", " ", p[2]).strip().replace("'", "’"),
                                 "clan": (p[3] if len(p) > 3 and p[3] else None)}
    return clans, cartes


def controler(cartes, propositions, clans, pris):
    """Renvoie {id: raison} pour les propositions refusées. `pris` : clés de noms déjà utilisées ailleurs."""
    refus, vus = {}, {}
    for c in cartes:
        i, actuel, unite = c["id"], c["name"].strip(), c["card_type"] == "creature"
        p = propositions.get(i)
        if not p:
            refus[i] = "ligne absente de la réponse"
            continue
        nom, clan, d = p["nom"], p["clan"], p["d"]
        if d not in ("G", "C", "S"):
            refus[i] = "décision inconnue"
        elif not nom:
            refus[i] = "nom vide"
        elif d == "G" and cle(nom) != cle(actuel):
            refus[i] = "décision G mais le nom a changé : utiliser C ou S"
        elif "," in nom:
            refus[i] = "virgule interdite (pas de nom propre de personnage)"
        elif len(nom) > 28 and d != "G":
            refus[i] = f"trop long ({len(nom)} caractères, 26 au plus)"
        elif unite and clan not in clans:
            refus[i] = f"clan absent ou inconnu pour une unité : choisir parmi {', '.join(clans)}"
        elif clan and clan not in clans:
            refus[i] = "clan inconnu"
        elif d == "C" and not re.search(r"(?<![\w’'-])" + re.escape(clan or "\0") + r"(?![\w-])", nom):
            refus[i] = "décision C mais le nom ne contient pas le clan indiqué"
        elif d != "C" and any(re.search(r"(?<![\w’'-])" + re.escape(x) + r"(?![\w-])", nom) for x in clans):
            refus[i] = "le nom contient un clan : la décision doit être C"
        elif d == "C" and len(nom.split()) > 4:
            refus[i] = "trop de mots pour un nom « rôle + clan »"
        else:
            k = cle(nom)
            if k in pris and cle(actuel) != k:
                refus[i] = "ce nom existe déjà pour une autre carte du jeu"
            elif k in vus:
                refus[i] = f"doublon avec la carte {vus[k]} de ta réponse"
                refus.setdefault(vus[k], f"doublon avec la carte {i} de ta réponse")
            else:
                vus[k] = i
    return refus


def prompt_corriger(faction, clans, cartes, propositions, refus, interdits=()):
    lignes = "\n".join(
        f"{c['id']}\t{'U' if c['card_type'] == 'creature' else 'A'}\t{c['mana_cost']}\t{c.get('race') or '-'}\t{c['name'].strip()}\t"
        f"{(propositions.get(c['id']) or {}).get('nom', '')}\t{refus[c['id']]}" for c in cartes if c["id"] in refus)
    deja = sorted({p["nom"] for i, p in propositions.items() if i not in refus})
    return f"""Suite du renommage des cartes Communes de « {faction} » (jeu « Armies of Legends », en français). Certaines de tes propositions sont refusées. Corrige UNIQUEMENT les cartes ci-dessous.

Rappel de la méthode : unité = « rôle + clan » en apposition (décision C), ou qualificatif simple sans clan pour une créature (S), ou nom actuel gardé s'il est simple et concret (G) ; toute unité reçoit un clan ; action nommée par le geste, sans clan sauf action signature (C). Aucun nom propre de personnage, pas de virgule, 26 caractères au plus, pas de nombre décoratif.

Clans de la faction : {', '.join(clans)}

Noms DÉJÀ pris dans cette faction (ne pas les réutiliser) : {'; '.join(deja)}
{('Noms pris ailleurs dans le jeu (interdits aussi) : ' + '; '.join(sorted(interdits))) if interdits else ''}

Cartes à corriger (id, type, coût, race, nom actuel, ta proposition refusée, raison du refus) :
{lignes}

Réponds par une ligne par carte, sans rien d'autre : id<TAB>décision (G, C ou S)<TAB>nom proposé<TAB>clan (vide pour une action sans clan)
"""


def proposer(faction, pris_global):
    cartes = sb_tout(f"/cards?faction=eq.{urllib.parse.quote(faction)}&rarity=eq.Commune&card_type=in.(creature,spell)"
                     "&select=id,name,card_type,mana_cost,race,attack,health,keywords,alliance&order=card_type,mana_cost,name")
    if not cartes:
        return faction, "aucune carte commune"
    clans = CLANS[faction]
    alliance = cartes[0].get("alliance") or "?"
    propres = {cle(c["name"]) for c in cartes}
    pris = pris_global - propres
    couleurs, props = lire_reponse(claude(prompt_proposer(faction, alliance, clans, cartes)))
    for _ in range(4):
        refus = controler(cartes, props, clans, pris)
        if not refus:
            break
        interdits = {props[i]["nom"] for i in refus if i in props and "existe déjà" in refus[i]}
        _, corr = lire_reponse("=== CARTES ===\n" + claude(prompt_corriger(faction, clans, cartes, props, refus, interdits), max_tokens=6000))
        props.update(corr)
    refus = controler(cartes, props, clans, pris)
    for c in cartes:  # dernier recours : on garde le nom actuel, clan du premier voisin valide
        if c["id"] in refus:
            ancien = props.get(c["id"]) or {}
            props[c["id"]] = {"d": "G", "nom": c["name"].strip(),
                              "clan": (ancien.get("clan") if ancien.get("clan") in clans else (clans[c["id"] % 10] if c["card_type"] == "creature" else None)),
                              "repli": refus[c["id"]]}
    sauver(faction, {"faction": faction, "alliance": alliance, "clans": [{"nom": k, "couleur": couleurs.get(k, "")} for k in clans],
                     "cartes": [{"id": c["id"], "type": "U" if c["card_type"] == "creature" else "A", "cout": c["mana_cost"],
                                 "race": c.get("race"), "avant": c["name"], **{k: v for k, v in props[c["id"]].items()}} for c in cartes]})
    ecrire_doc(faction)
    return faction, f"{len(cartes)} cartes, {sum(1 for c in cartes if cle(props[c['id']]['nom']) != cle(c['name']))} renommées, {len(refus)} replis"


def ecrire_doc(faction):
    d = charger(faction)
    V = {"G": "garder", "C": "clan", "S": "simplifier"}
    U = [c for c in d["cartes"] if c["type"] == "U"]
    A = [c for c in d["cartes"] if c["type"] == "A"]
    L = [f"# Noms de cartes : {faction}\n",
         f"Alliance : {d['alliance']}. Propositions pour les cartes Communes, selon la méthode décrite dans `CLAUDE.md`. "
         f"{'**Appliqué en base le ' + d['applique'] + '.**' if d.get('applique') else 'Non appliqué.'}\n",
         "## Les dix clans\n", "| Clan | Ce qu'il regroupe | Unités |\n|---|---|---|"]
    for cl in d["clans"]:
        L.append(f"| **{cl['nom']}** | {cl['couleur']} | {sum(1 for c in U if c.get('clan') == cl['nom'])} |")
    for titre, rows, clan_col in ((f"Unités ({len(U)})", U, True), (f"Actions ({len(A)})", A, False)):
        n = {k: sum(1 for c in rows if c["d"] == k) for k in "GCS"}
        L.append(f"\n## {titre}\n\n{n['G']} gardées, {n['C']} avec leur clan, {n['S']} simplifiées.\n")
        L.append("| Coût | Nom d'avant | Décision | Nom proposé | Clan |\n|---|---|---|---|---|")
        for c in rows:
            meme = cle(c["nom"]) == cle(c["avant"]) and c["nom"] == c["avant"].strip()
            L.append(f"| {c['cout']} | {c['avant'].strip()} | {V[c['d']]}{' (repli)' if c.get('repli') else ''} | {'—' if meme else '**' + c['nom'] + '**'} | {c.get('clan') or ''} |")
    open(os.path.join(OUT, slug(faction) + ".md"), "w", encoding="utf-8").write("\n".join(L) + "\n")


def cmd_proposer(args):
    factions = [f for f in factions_demandees(args) if args or not charger(f)]
    pris = {cle(c["name"]) for c in sb_tout("/cards?select=name")}
    with concurrent.futures.ThreadPoolExecutor(6) as ex:
        for f, msg in ex.map(lambda f: _sur(proposer, f, pris), factions):
            print(f"{f} : {msg}", flush=True)


def _sur(fn, f, *a):
    try:
        return fn(f, *a)
    except Exception as e:
        return f, f"ÉCHEC {type(e).__name__}: {e}"


def cmd_doublons(args):
    """Deux factions générées en parallèle peuvent proposer le même nom : la seconde est corrigée."""
    tous = [f for f in CLANS if charger(f) and f not in DEJA_FAIT]
    en_base = {cle(c["name"]): c["id"] for c in sb_tout("/cards?select=id,name")}
    ids_traites = {c["id"] for f in tous for c in charger(f)["cartes"]}
    pris = {k for k, i in en_base.items() if i not in ids_traites}  # cartes hors chantier : noms fixes
    for f in tous:
        d = charger(f)
        refus = {}
        for c in d["cartes"]:
            k = cle(c["nom"])
            if k in pris:
                refus[c["id"]] = "ce nom existe déjà pour une autre carte du jeu"
        if refus:
            cartes = [{"id": c["id"], "name": c["avant"], "card_type": "creature" if c["type"] == "U" else "spell",
                       "mana_cost": c["cout"], "race": c.get("race")} for c in d["cartes"]]
            props = {c["id"]: {"d": c["d"], "nom": c["nom"], "clan": c.get("clan")} for c in d["cartes"]}
            clans = CLANS[f]
            for _ in range(4):
                interdits = {props[i]["nom"] for i in refus}
                _, corr = lire_reponse("=== CARTES ===\n" + claude(prompt_corriger(f, clans, cartes, props, refus, interdits), max_tokens=4000))
                props.update(corr)
                refus = {i: r for i, r in controler(cartes, props, clans, pris).items()}
                if not refus:
                    break
            for c in d["cartes"]:
                p = props[c["id"]]
                if c["id"] in refus:  # repli : nom d'avant
                    p = {"d": "G", "nom": c["avant"].strip(), "clan": c.get("clan")}
                    c["repli"] = "doublon entre factions non résolu"
                c.update({"d": p["d"], "nom": p["nom"], "clan": p.get("clan") or c.get("clan")})
            sauver(f, d)
            ecrire_doc(f)
            print(f"{f} : doublons corrigés ({len(refus)} replis)", flush=True)
        pris |= {cle(c["nom"]) for c in d["cartes"]}
    print("doublons : terminé")


# ─── 1 bis. Cohérence avec l'illustration existante ──────────────────────────

def illustrations(faction):
    """Les cartes ont déjà une image. Un nom dont le rôle a changé peut la contredire
    (« Messagères » devenues « Lancières »). On confronte chaque unité renommée à sa
    consigne d'illustration et on corrige les noms incompatibles."""
    d = charger(faction)
    if not d or d.get("applique") or d.get("illustrations"):
        return faction, "rien à faire"
    cibles = [c for c in d["cartes"] if c["type"] == "U" and c["d"] != "G"]
    if not cibles:
        d["illustrations"] = 0
        sauver(faction, d)
        return faction, "aucune unité renommée"
    ids = ",".join(str(c["id"]) for c in cibles)
    consignes = {r["id"]: (r.get("illustration_prompt") or "") for r in sb_tout(f"/cards?id=in.({ids})&select=id,illustration_prompt")}
    clans = CLANS[faction]
    lignes = "\n".join(f"{c['id']}\t{c['cout']}\t{c.get('race') or '-'}\t{c['avant'].strip()}\t{c['nom']}\t{c.get('clan') or ''}\t"
                       f"{re.sub(chr(92) + 's+', ' ', consignes.get(c['id'], ''))[:260] or '(pas de consigne)'}" for c in cibles)
    txt = claude(f"""Contrôle de cohérence pour le jeu de cartes « Armies of Legends », faction « {faction} ». Les unités ci-dessous viennent d'être renommées en français, mais leur ILLUSTRATION existe déjà et ne changera pas. Pour chacune tu as : id, coût, race, ancien nom, nouveau nom, clan, et le début de la consigne qui a servi à générer l'illustration (en anglais).

Un nouveau nom est INCOMPATIBLE s'il annonce autre chose que ce que montre l'image : un autre métier ou une autre arme (« Lancières » pour des messagères à cheval), un nombre différent (singulier pour un groupe, ou l'inverse), un autre genre, une autre créature, un rang sans rapport. Une simple reformulation du même personnage est compatible. En l'absence de consigne, fie-toi à l'ancien nom.

Ne signale QUE les incompatibles et propose pour chacun un nom corrigé, avec la même méthode : « rôle + clan » en apposition (décision C, le clan écrit exactement comme dans la colonne), ou qualificatif simple sans clan pour une créature (décision S). Trois mots au plus, 26 caractères au plus, pas de virgule, pas de nom propre de personnage, pas de nombre décoratif.

Clans de la faction : {', '.join(clans)}

id\tcoût\trace\tancien nom\tnouveau nom\tclan\tconsigne d'illustration
{lignes}

Réponds par une ligne par carte INCOMPATIBLE, et rien d'autre (aucune ligne si tout est compatible) :
id<TAB>décision (C ou S)<TAB>nom corrigé<TAB>clan""", max_tokens=8000)
    _, corr = lire_reponse("=== CARTES ===\n" + txt)
    connus = {c["id"] for c in cibles}
    corr = {i: p for i, p in corr.items() if i in connus}
    if corr:
        cartes = [{"id": c["id"], "name": c["avant"], "card_type": "creature" if c["type"] == "U" else "spell",
                   "mana_cost": c["cout"], "race": c.get("race")} for c in d["cartes"]]
        props = {c["id"]: {"d": c["d"], "nom": c["nom"], "clan": c.get("clan")} for c in d["cartes"]}
        avant = dict(props)
        props.update(corr)
        en_base = {cle(c["name"]): c["id"] for c in sb_tout("/cards?select=id,name")}
        ids_faction = {c["id"] for c in d["cartes"]}
        autres = set()
        for f2 in CLANS:
            d2 = charger(f2)
            if d2 and f2 != faction:
                autres |= {cle(c["nom"]) for c in d2["cartes"]}
        pris = {k for k, i in en_base.items() if i not in ids_faction} | autres
        refus = controler(cartes, props, clans, pris)
        for i in list(corr):  # une correction refusée par les contrôles : on garde la proposition d'origine
            if i in refus:
                props[i] = avant[i]
                del corr[i]
        for c in d["cartes"]:
            if c["id"] in corr:
                p = props[c["id"]]
                c["avant_illustration"] = c["nom"]
                c.update({"d": p["d"], "nom": p["nom"], "clan": p.get("clan") or c.get("clan")})
    d["illustrations"] = len(corr)
    sauver(faction, d)
    ecrire_doc(faction)
    return faction, f"{len(cibles)} unités confrontées à leur illustration, {len(corr)} noms corrigés"


def cmd_illustrations(args):
    # séquentiel : chaque faction doit voir les corrections des précédentes (unicité)
    for f in factions_demandees(args):
        print("%s : %s" % _sur(illustrations, f), flush=True)


# ─── 2. Application en base ──────────────────────────────────────────────────

def appliquer(faction):
    d = charger(faction)
    if not d or d.get("applique"):
        return faction, "rien à faire"

    def une(c):
        body = {"name": c["nom"]}
        if c.get("clan"):
            body["clan"] = c["clan"]
        r = sb("PATCH", f"/cards?id=eq.{c['id']}", body)
        return len(r) == 1

    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        ok = sum(ex.map(une, d["cartes"]))
    d["applique"] = time.strftime("%Y-%m-%d")
    sauver(faction, d)
    ecrire_doc(faction)
    return faction, f"{ok}/{len(d['cartes'])} cartes écrites"


def cmd_appliquer(args):
    for f in factions_demandees(args):
        print("%s : %s" % _sur(appliquer, f), flush=True)


# ─── 3. Transcriptions et traductions ────────────────────────────────────────

def transcrire(faction):
    d = charger(faction)
    if not d or d.get("transcriptions"):
        return faction, "rien à faire"
    clans = CLANS[faction]
    txt = claude(f"""For the card game "Armies of Legends", fix ONE transcription per clan name and per language, to be reused on every card. The ten clans below belong to the faction « {faction} » (alliance: {d['alliance']}). Each is a proper noun and must NOT be translated by meaning — except when the name is itself a word of that language family written in Latin letters (a Mandarin pinyin name gets its Chinese characters in zh, zh-TW and ja; a Japanese rōmaji name gets its kanji or kana in ja), in which case restore the native writing.

Otherwise transcribe the SOUND, using the standard conventions of each language (katakana for ja, hangul for ko, phonetic characters for zh and zh-TW, Arabic script for ar).

Clans: {', '.join(clans)}

Answer with one line per clan and nothing else:
clan<TAB>zh<TAB>zh-TW<TAB>ja<TAB>ko<TAB>ar""", max_tokens=3000, effort="low", modeles=["claude-sonnet-5-5"])
    tr = {}
    for line in txt.split("\n"):
        p = [x.strip() for x in line.split("\t")]
        if len(p) == 6 and p[0] in clans and all(p[1:]):
            tr[p[0]] = dict(zip(NON_LATINES, p[1:]))
    if set(tr) != set(clans):
        return faction, f"ÉCHEC : {len(tr)}/10 clans transcrits"
    d["transcriptions"] = tr
    sauver(faction, d)
    return faction, "10 clans"


def cmd_transcrire(args):
    with concurrent.futures.ThreadPoolExecutor(6) as ex:
        for f, msg in ex.map(lambda f: _sur(transcrire, f), factions_demandees(args)):
            print(f"{f} : {msg}", flush=True)
    L = ["# Transcription des clans hors alphabet latin\n",
         "Un nom de clan ne se traduit pas. Dans les langues à alphabet latin, en russe compris, il s'écrit tel quel. "
         "Dans les cinq langues ci-dessous il suit une transcription fixée une fois pour toutes, pour qu'une même carte "
         "ne soit pas transcrite de deux façons. Table produite par `scripts/renommer-cartes.py transcrire` "
         "(La Dynastie du Lotus : à la main, lors du pilote).\n"]
    pilote = {"Yulong": "玉龙|玉龍|玉龍|위룽|يولونغ", "Tianheng": "天衡|天衡|天衡|톈헝|تيانهنغ", "Zhulin": "竹林|竹林|竹林|주린|تشولين",
              "Tiesuan": "铁算|鐵算|鉄算|톄쏸|تييسوان", "Moyun": "墨云|墨雲|墨雲|모윈|مويون", "Yuxi": "玉玺|玉璽|玉璽|위시|يوشي",
              "Baihe": "白鹤|白鶴|白鶴|바이허|بايهي", "Hanyue": "寒月|寒月|寒月|한웨|هانيوي", "Jinfeng": "金凤|金鳳|金鳳|진펑|جينفنغ",
              "Qinglian": "青莲|青蓮|青蓮|칭롄|تشينغليان"}
    for f in CLANS:
        d = charger(f)
        tr = d.get("transcriptions") if d else ({k: dict(zip(NON_LATINES, v.split("|"))) for k, v in pilote.items()} if f == "La Dynastie du Lotus" else None)
        if not tr:
            continue
        L += [f"\n## {f}\n", "| Clan | zh | zh-TW | ja | ko | ar |\n|---|---|---|---|---|---|"]
        L += [f"| {c} | " + " | ".join(tr[c][l] for l in NON_LATINES) + " |" for c in CLANS[f] if c in tr]
    open(os.path.join(ROOT, "docs", "CLANS-TRANSCRIPTIONS.md"), "w", encoding="utf-8").write("\n".join(L) + "\n")


def clan_dans(nom, clans):
    return next((c for c in clans if re.search(r"(?<![\w’'-])" + re.escape(c) + r"(?![\w-])", nom)), None)


def traduire_langue(faction, d, lignes, actuelles, loc):
    clans = CLANS[faction]
    tr = d.get("transcriptions", {})
    fixe = loc in NON_LATINES
    regle = ("- A clan name is a proper noun. In this language write it EXACTLY as given in the CLAN column of the row (fixed transcription); never translate its meaning."
             if fixe else
             f"- A clan name ({', '.join(clans)}) is a proper noun: keep it in Latin letters, spelled exactly the same, never translated, never inflected.")

    def bloc(rows):
        out = []
        for c in rows:
            cl = clan_dans(c["nom"], clans)
            out.append(f"{c['id']}\t{c['avant'].strip()}\t{actuelles.get((c['id'], loc), '')}\t{c['nom']}\t{(tr[cl][loc] if fixe and cl else (cl or ''))}")
        return "\n".join(out)

    def demander(rows):
        txt = claude(f"""You are localizing card names for "Armies of Legends", a fantasy collectible card game, from French into {LANGUES[loc]}. The cards belong to the faction « {faction} ».

Each card was just RENAMED in French. For each row you get: id, OLD French name, CURRENT translation of the old name, NEW French name, CLAN (empty if the new name has no clan). Produce the {LANGUES[loc]} translation of the NEW French name.

Rules:
- Short, natural card-name style; title case where the language uses it. No quotes, no final period.
- Reuse the wording of the current translation for the part that did not change (the role or creature), so established terms stay stable.
{regle}
- "role + clan" names: use the natural order of the language (English "Tianheng Strategist"; Romance languages "Estratega Tianheng"); prefer the shortest natural form.
- Keep the grammatical gender of the French role where the language marks it.
- Output ONLY tab-separated lines "id<TAB>translated name", one per row, same order, nothing else.

id\told French\tcurrent translation\tnew French\tclan
{bloc(rows)}""", max_tokens=12000, effort="low", modeles=["claude-sonnet-5-5"])
        out = {}
        for line in txt.strip().split("\n"):
            p = line.split("\t")
            if len(p) >= 2 and p[0].strip().isdigit() and p[1].strip():
                out[int(p[0])] = p[1].strip()
        return out

    def mauvais(res):
        bad = []
        for c in lignes:
            t = res.get(c["id"])
            cl = clan_dans(c["nom"], clans)
            attendu = (tr[cl][loc] if fixe else cl) if cl else None
            if not t or (attendu and attendu not in t):
                bad.append(c)
        return bad

    res = demander(lignes)
    for _ in range(2):
        bad = mauvais(res)
        if not bad:
            break
        res.update(demander(bad))
    bad = {c["id"] for c in mauvais(res)}
    return loc, {i: t for i, t in res.items() if i not in bad}, len(bad)


def traduire(faction):
    d = charger(faction)
    if not d or not d.get("applique") or d.get("traduit"):
        return faction, "rien à faire"
    if not d.get("transcriptions"):
        return faction, "ÉCHEC : transcriptions manquantes"
    lignes = [c for c in d["cartes"] if cle(c["nom"]) != cle(c["avant"])]
    if not lignes:
        d["traduit"] = time.strftime("%Y-%m-%d")
        sauver(faction, d)
        return faction, "aucun nom changé"
    ids = ",".join(str(c["id"]) for c in lignes)
    existantes = sb_tout(f"/card_translations?card_id=in.({ids})&select=*")
    actuelles = {(r["card_id"], r["locale"]): r["name"] for r in existantes}
    par_cle = {(r["card_id"], r["locale"]): r for r in existantes}
    with concurrent.futures.ThreadPoolExecutor(7) as ex:
        resultats = list(ex.map(lambda loc: traduire_langue(faction, d, lignes, actuelles, loc), LANGUES))
    lots, rates = [], 0
    for loc, res, nb_bad in resultats:
        rates += nb_bad
        for i, nom in res.items():
            r = par_cle.get((i, loc))
            if r:  # on ne crée pas de ligne : une carte jamais traduite reste à rattraper par le script habituel
                r = {k: v for k, v in r.items() if k != "updated_at"}
                r["name"] = nom
                lots.append(r)
    ecrites = 0
    for k in range(0, len(lots), 400):
        ecrites += len(sb("POST", "/card_translations?on_conflict=card_id,locale", lots[k:k + 400], prefer="resolution=merge-duplicates,return=representation"))
    d["traduit"] = time.strftime("%Y-%m-%d")
    d["traductions_ratees"] = rates
    sauver(faction, d)
    return faction, f"{len(lignes)} noms × 13 langues : {ecrites} écrites, {rates} ratées, {len(lignes) * 13 - len(lots) - rates} sans ligne existante"


def cmd_traduire(args):
    with concurrent.futures.ThreadPoolExecutor(4) as ex:
        for f, msg in ex.map(lambda f: _sur(traduire, f), factions_demandees(args)):
            print(f"{f} : {msg}", flush=True)


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in ("proposer", "doublons", "illustrations", "appliquer", "transcrire", "traduire"):
        sys.exit(__doc__)
    {"proposer": cmd_proposer, "doublons": cmd_doublons, "illustrations": cmd_illustrations, "appliquer": cmd_appliquer,
     "transcrire": cmd_transcrire, "traduire": cmd_traduire}[sys.argv[1]](sys.argv[2:])
