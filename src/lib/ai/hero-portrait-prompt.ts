// Hero portrait prompt builder.
//
// Composes a stable style preamble + race descriptors + alliance/faction
// descriptors into a single prompt fed to Imagen 4 Ultra (2K, 1:1). The style
// preamble freezes the visual identity (round metallic frame, halo, stained
// glass arch, bottom emblem cartouche) so every generated portrait shares the
// same overall composition and only the character + cultural cues vary.

import { ALLIANCES } from '@/lib/card-engine/constants';

export type HeroRaceId =
  | 'humans'
  | 'elves'
  | 'dwarves'
  | 'halflings'
  | 'beastmen'
  | 'giants'
  | 'dark_elves'
  | 'orcs_goblins'
  | 'undead';

// Background fill color used as a chroma key. The post-processing step in
// src/lib/ai/chroma-key.ts removes pixels close to this color. Pure neon cyan
// is chosen because no hero alliance descriptor uses anywhere near pure
// (0, 255, 255), so chroma-keying it out won't bleed into the subject.
const CHROMA_KEY_DESCRIPTION =
  'a perfectly flat solid uniform pure neon cyan color, exact RGB(0, 255, 255), ' +
  'no gradient, no shading, no checkerboard pattern, no texture, no scenery, ' +
  'no architecture, no halo, no rays, no clouds, no decorative element';

const STYLE_PREAMBLE =
  'Highly detailed digital fantasy hero portrait in painterly matte concept-art style. ' +
  'PRIMARY SUBJECT (do NOT omit): a clearly humanoid hero — visible head, face with two eyes, ' +
  'two shoulders, torso bust — filling the central oval area of the composition and facing the viewer with an intense direct gaze. ' +
  'The character must be the focal point; do NOT replace them with abstract symbols, sigils, floating runes, ' +
  'kaleidoscopic patterns, mandalas, decorative-only motifs, or geometric arrangements of objects. ' +
  // Eyes are the most expressive feature of a portrait — without an explicit
  // rule Imagen tends to default to flat, uniform-yellow or hollow-glowing eyes
  // on mundane races (humans, dwarves, halflings, …). Force realistic anatomy
  // unless the per-race descriptor below mandates a supernatural variant.
  'EYE RULE: each eye must show a distinct round iris with a single naturalistic color (blue, grey, green, hazel, brown or amber) and a clearly defined dark pupil at its center, plus a small specular highlight. ' +
  'Avoid solid uniform yellow eyes, blank glowing orbs, sclera-only eyes, mismatched cartoonish eyes, or any unrealistic monochrome eye coloring — UNLESS the per-race descriptor explicitly mandates glowing / supernatural eyes (vampires, elementals, demons, undead, dark elves). ' +
  'Both eyes must look at the viewer in the same direction. ' +
  'A round ornate metallic frame surrounds the portrait, decorated with engraved filigree and small gemstones — ' +
  'this frame is decoration ONLY, it must not consume the central space where the character lives. ' +
  'A decorative metallic banner curves across the bottom, centered on a circular medallion bearing the alliance emblem. ' +
  `IMPORTANT BACKGROUND RULE: every single pixel OUTSIDE the round metallic frame must be ${CHROMA_KEY_DESCRIPTION}. ` +
  'The character, frame, and emblem must NOT use any neon cyan in their colors. ' +
  'Cinematic lighting on the character only, fine brushwork, ArtStation fantasy game art quality, 1:1 square composition.';

// Descriptors for granular ALLIANCES races that aren't covered by the legacy
// simplified set. Without these, abstract races (Fées, Feu, Phoenix…) make
// Imagen drift into decorative-only patterns instead of producing a clear
// humanoid hero. Each entry MUST start with "A humanoid …" so the model
// keeps the character anchored as a person, not a motif.
export const GRANULAR_RACE_DESCRIPTORS: Record<string, string> = {
  // Elfes alliance
  'Elfes':
    'A humanoid elven warrior, tall and slender, long pointed ears, sharp angular features, almond-shaped luminous eyes, flowing long hair.',
  'Aigles Géants':
    'A humanoid anthropomorphic giant eagle warrior — clearly bipedal humanoid silhouette, eagle-shaped feathered head with sharp golden eyes and beak, broad feathered shoulders, folded wings visible behind, talon-tipped hands.',
  'Fées':
    'A humanoid faerie warrior with iridescent butterfly or dragonfly wings tucked behind the shoulders, delicate elven features, glowing skin, intricate filigree clothing.',
  'Farfadets':
    'A humanoid leprechaun — small and wiry, weathered red-cheeked face under a wide green felt hat, buckled shoes and a worn waistcoat, clay pipe clenched in the teeth, a sly knowing grin and gold glinting at the belt.',
  'Korrigans':
    'A humanoid korrigan — stunted and squat, gnarled bark-like skin, oversized pointed ears, tangled mossy hair strung with small dolmen charms, stubborn set to the jaw, moonlight caught in deep-set eyes.',
  'Faunes':
    'A humanoid faun — human torso and arms above shaggy goat legs ending in cloven hooves, curling ram horns, pointed ears, ivy woven into the hair, reed panpipes held at the chest.',
  'Dryades':
    'A humanoid dryad — feminine tree spirit, skin of smooth living bark streaked with sap, hair of leaves and blossom, slender rooted limbs, calm green eyes, bearing herself with the unhurried patience of an old oak.',
  // Nains alliance
  'Nains':
    'A humanoid dwarf, stocky and broad-shouldered, weathered face, thick braided beard adorned with metal rings, deep-set piercing eyes.',
  'Golems':
    'A humanoid stone or metal golem warrior — rocky carved torso, glowing runic seams on the chest and forehead, broad rugged shoulders, expressionless but determined face.',
  // Hobbits alliance
  'Hobbits':
    'A humanoid halfling, youthful, rounded cheeks, curly hair, gentle but determined expression, small stature emphasized in framing.',
  'Hommes-Arbres':
    'A humanoid treant warrior — bark-textured skin, mossy beard, leafy hair, branch-like arms but clearly bipedal humanoid posture, kind weathered eyes glowing softly.',
  // Humains alliance
  'Humains':
    'A human warrior, expressive eyes, defined cheekbones, short trimmed beard, scar or mark of experience.',
  'Griffons':
    'A humanoid anthropomorphic griffin warrior — clearly bipedal humanoid silhouette, eagle-shaped feathered head with fierce golden eyes and hooked beak, leonine tawny fur on the shoulders and chest, folded wings visible behind, talon-tipped hands, regal heraldic bearing.',
  'Faucons':
    'A humanoid anthropomorphic falcon warrior — clearly bipedal humanoid silhouette, sleek falcon head with sharp piercing eyes and hooked beak, streamlined grey-and-white feathers, compact agile build, folded pointed wings behind the shoulders, talon-tipped hands.',
  'Pégases':
    'A humanoid anthropomorphic pegasus champion — clearly bipedal humanoid silhouette, noble white horse head with a long flowing mane, vast white feathered wings folded behind the shoulders, lean athletic build, light Greek bronze cuirass and greaves, proud untamed bearing.',
  'Sphinx':
    'A humanoid sphinx oracle — clearly bipedal humanoid silhouette, the stern beautiful face and bust of a woman framed by a striped Greek headcloth, tawny leonine fur on the arms and shoulders, clawed hands, great eagle wings folded behind, inscrutable knowing gaze, seated composure of one who asks the question.',
  'Yétis':
    'A humanoid yeti chieftain — clearly bipedal humanoid silhouette, shaggy white fur rimed with frost, broad ape-like face with pale blue-grey skin and deep-set icy eyes, massive shoulders, rough furs and a crude bronze torc of the northern kingdoms, breath steaming in the cold.',
  // Hommes-Bêtes alliance
  'Hommes-Loups':
    'A humanoid werewolf warrior — bipedal humanoid silhouette, lupine head with snout, fangs, pointed ears, thick fur over the shoulders, intelligent amber eyes.',
  'Hommes-Ours':
    'A humanoid werebear warrior — bipedal humanoid silhouette, ursine head with broad muzzle, thick brown fur, massive shoulders, calm but fierce eyes.',
  'Hommes-Félins':
    'A humanoid werefelid warrior — bipedal humanoid silhouette, feline head with whiskers, slit pupils, tufted ears, sleek spotted fur, agile build.',
  'Centaures':
    'A humanoid centaur — humanoid torso and head atop equine lower body (only the upper humanoid half framed in this bust portrait), wild mane braided into the hair, weathered features.',
  'Mimis':
    'An adorable little beast-folk — small rounded humanoid silhouette, oversized soft fur, big innocent eyes, tiny twitching nose, stubby paws, an endearingly cute and harmless expression that belies a brave little warrior.',
  'Insectes':
    'A humanoid insectoid warrior — bipedal humanoid silhouette, chitinous carapace plates in iridescent dark greens and bronze, faceted compound eyes, twitching antennae, small mandibles, translucent wing-cases folded at the shoulders, poised and predatory.',
  // Élémentaires alliance
  'La Colère des Flammes':
    'A humanoid fire elemental warrior — clearly bipedal humanoid silhouette, skin of glowing embers and flowing flame, hair made of living fire, eyes like burning coals.',
  'Le Socle du Monde':
    'A humanoid earth elemental warrior — bipedal humanoid silhouette, rocky stone-textured skin, mossy beard, glowing crystal veins running across the chest and brow.',
  'La Vague Sans Fin':
    'A humanoid water elemental warrior — bipedal humanoid silhouette, translucent flowing skin like rippling water, hair of cascading water droplets, calm deep-blue eyes.',
  'Le Souffle des Cimes':
    'A humanoid storm elemental warrior — bipedal humanoid silhouette, windswept wispy form with cloud-like hair, faint lightning veins crackling across the skin, fierce sky-blue eyes.',
  // Mercenaires alliance
  'Géants':
    'A humanoid giant warrior — towering bipedal silhouette filling the frame, massive shoulders, rugged stone-like skin, weathered noble face, deep-set eyes.',
  'Ogres':
    'A humanoid ogre warrior — bipedal silhouette, broad muscular shoulders, tusked under-bite, thick brutish features, low-slung brow, scarred green-grey skin.',
  'Dragons':
    'A humanoid dragon warrior — bipedal humanoid silhouette, scaled draconic skin, horned reptilian head, slit pupils, plated armor of dragon-bone, wings tucked behind.',
  'Chiens':
    'A humanoid hound warrior — bipedal humanoid silhouette, canine head with floppy ears or alert pricked ears, expressive loyal eyes, fur over the shoulders.',
  'Phoenix':
    'A humanoid phoenix warrior — bipedal humanoid silhouette, head and shoulders adorned with fiery red-gold feathers, plumage like flames, embered eyes, regal poise.',
  'Anges':
    'A humanoid angelic warrior — bipedal humanoid silhouette, large feathered white wings folded behind the shoulders, faint halo of light, serene determined face, heavenly plate armor.',
  'Ours':
    'A humanoid bear warrior — bipedal humanoid silhouette, ursine head with broad muzzle, thick brown fur, massive shoulders, calm but fierce eyes.',
  'Loups':
    'A humanoid wolf warrior — bipedal humanoid silhouette, lupine head with snout, fangs, pointed ears, thick grey fur over the shoulders, intelligent amber eyes.',
  // Orcs alliance
  'Orcs':
    'A humanoid orc warrior — bipedal humanoid silhouette, green-skinned, prominent tusks, heavy brow ridge, fierce yellow eyes, scarred skin, wild dark hair.',
  'Gobelins':
    'A humanoid goblin warrior — small bipedal humanoid silhouette, green-skinned, large pointed ears, sharp fangs in a wicked grin, mischievous yellow eyes.',
  'Trolls':
    'A humanoid troll warrior — towering bipedal silhouette, mossy stone-grey skin, hunched broad shoulders, prominent jaw with tusks, deep-set yellow eyes.',
  'Wargs':
    'A humanoid warg warrior — bipedal humanoid silhouette, wolf-like predatory head with fangs, dark fur over the shoulders, intelligent malevolent eyes.',
  // Morts-Vivants alliance
  'Squelettes':
    'A humanoid skeletal warrior — bipedal humanoid silhouette of bare bone, skull-faced head with hollow glowing sockets, fragments of armor and tattered cloth.',
  'Zombies':
    'A humanoid zombie warrior — bipedal humanoid silhouette, decaying flesh, sunken eyes glowing faintly, ragged armor, slack-jawed grim expression.',
  'Spectres':
    'A humanoid spectre warrior — translucent ghostly bipedal silhouette, hollow glowing eyes, drifting tattered shroud forming the upper body.',
  'Vampires':
    'A humanoid vampire warrior — bipedal humanoid silhouette, pale aristocratic features, sharp fangs visible at parted lips, piercing crimson eyes, regal dark cloak.',
  'Lich':
    'A humanoid lich warrior — bipedal humanoid silhouette, gaunt undead face under a dark hood, glowing necrotic eyes, skeletal hands clutching a dark relic.',
  'Banshees':
    'A humanoid banshee warrior — translucent ghostly female bipedal silhouette, mournful glowing eyes, tattered flowing robes, wisps of pale hair.',
  // Elfes Noirs alliance
  'Elfes Corrompus':
    'A humanoid corrupted dark-elf warrior — bipedal silhouette, ashen-grey or onyx skin, pointed ears, sharp predatory features, glowing crimson or violet eyes, long pale hair.',
  'Araignées Géantes':
    'A humanoid spider-warrior — bipedal humanoid upper torso atop arachnid lower body (only upper half visible in this bust), eight glittering eyes across the brow, chitinous black armor, fanged maw.',
  'Démons':
    'A humanoid demon warrior — bipedal humanoid silhouette, crimson or obsidian skin, horns curving from the brow, glowing infernal eyes, fanged mouth, broad muscular shoulders.',
  'Rejetons du Néant':
    'A humanoid spawn of the void — bipedal silhouette of living darkness and starless black vapor, features half-dissolved into drifting tatters, hollow pale eyes, a lipless maw opening onto nothing, edges unravelling into the air.',
  'Bêtes Abyssales':
    'A humanoid abyssal beast — towering bipedal brute of the pit, obsidian hide cracked by veins of ember light, a crown of crooked horns, an oversized jaw crowded with teeth, heavy clawed hands, sulphur smoke curling from the nostrils.',
  'Gnomes':
    'A diminutive gnome tinkerer — small stature, oversized inventive goggles pushed onto a bushy beard, leather apron with tools, clever bright eyes, clockwork trinkets.',
  'Machines':
    'A humanoid clockwork automaton — bipedal riveted brass and iron frame, exposed gears turning at the joints, steam venting from shoulder pipes, an engraved faceplate with glowing forge-lit eyes, engineered rather than born.',
  'Kobolds':
    'A humanoid kobold chieftain — small wiry bipedal figure, scaled skin, short snout with sharp teeth, stubby horns swept back, large lantern-bright eyes adapted to the dark, scavenged mismatched armour and a crude forged blade.',
  'Guerriers du Chaos':
    'A towering chaos warrior — hulking silhouette in blackened spiked plate armor, corrupted glowing runes, grim helm with burning eyes, aura of dread.',
  'Nagas':
    'A humanoid naga temple guardian — human torso and arms rising from a long coiling serpent body, fanned cobra hood behind the head, jewelled iridescent scales, calm ophidian eyes, Khmer temple gold ornaments.',
  'Tengu':
    'A humanoid tengu — a crow-spirit swordmaster of the Japanese mountains, human build with large black feathered wings, a crimson face with a very long nose (or a corvid beak), fierce golden eyes, yamabushi mountain-ascetic robes with a small black tokin cap, a feather fan or a katana at the belt, proud and severe.',
  'Oni':
    'A humanoid oni — a hulking Japanese ogre-demon, red or deep blue skin, two short horns, wild black mane, tusked jaw and heavy brow, massive muscular shoulders, tiger-skin loincloth and iron bracelets, a studded iron kanabo club, brutal and menacing.',
  'Qilins':
    'A humanoid anthropomorphic qilin sage — clearly bipedal humanoid silhouette, noble dragon-like head with a single branching antler and a flowing golden mane, shimmering jade-green and gold scales on the neck and arms, cloven-hoofed legs, Han dynasty court robes of jade silk, soft flame and mist about the feet, serene benevolent gaze.',
  'Ghoules':
    'A humanoid ghoul — bipedal but hunched and predatory, grey mottled skin stretched over a gaunt frame, elongated clawed fingers, a jaw that opens too wide, sunken luminous eyes, ravenous rather than mindless.',
  'Homuncules de Sang':
    'A humanoid blood homunculus — bipedal but undersized and malformed, translucent crimson flesh over a fragile skeletal frame, stitched seams and alchemical glass tubing, pale unblinking eyes, grown rather than born.',
  'Gargouilles':
    'A humanoid stone gargoyle — bipedal granite figure, cracked grey hide, curled horns swept back from the brow, leathery stone wings folded behind the shoulders, clawed talons, blank glowing eyes.',
  'Dhampirs':
    'A humanoid dhampir hunter — human silhouette, pale skin with faint fangs, dark leather duster and buckled straps, silvered blade at the hip, cold restrained stare, neither living nor undead.',
  'Chiroptères':
    'A humanoid bat — gaunt bipedal figure, huge membrane wings folded like a cloak, oversized ears and a flattened snout, dark fur, small keen eyes, clawed thumbs at the wing joints.',
  'Momies':
    'A humanoid mummy — upright and bipedal, wrapped head to foot in blackened funerary linen, gilded death mask and jewelled pectoral across the chest, desiccated limbs, empty sockets lit from within, regal rather than shambling.',
  'Chimères nécrotiques':
    'A humanoid necrotic chimera — broad bipedal frame stitched from several corpses, mismatched animal heads set on one bloated torso, crude iron sutures, exposed ribs and mottled dead flesh, hulking and asymmetrical.',
  'Vermines mortuaires':
    'A humanoid vermin swarm — a roughly man-shaped figure held together by teeming grave rats and carrion beetles, matted fur and glossy chitin in place of skin, countless red pinprick eyes, a silhouette that constantly crawls and reforms.',
  'Poltergeists':
    'A humanoid poltergeist — a man-shaped smear of translucent force, features half-forming and dissolving, hurled objects orbiting the silhouette and frozen mid-flight, cold blue glow, never quite solid.',
  'Dullahans':
    'A headless dullahan — upright armoured rider\'s silhouette in black plate, the neck a clean stump, its own severed grinning head carried under one arm and lit from within by green corpse-light, a whip of human spine coiled at the hip.',
  'Sluaghs':
    'A humanoid sluagh — gaunt winged spirit, ragged membranous wings swept back like a tattered cloak, hollow wailing face, long clawed hands, the shapes of lesser souls trailing in its wake.',
  'Ondins':
    'A humanoid undine — bipedal reef warrior, blue-green scaled skin, finned forearms and a crested ridge along the skull, coral-plated armour over the shoulders, calm luminous eyes, water running constantly from the body.',
  'Sirènes':
    'A siren — humanoid torso and arms above a long iridescent fish tail, wet flowing hair strung with pearls and small shells, webbed hands, hypnotic pale eyes, caught mid-song.',
  'Léviathans':
    'A humanoid leviathan — towering bipedal abyssal beast, barnacle-crusted armoured hide, ridged dorsal fins running down the back, a cavernous maw of jagged teeth, small cold eyes set deep, immense at any scale.',
  'Cristallins':
    'A humanoid crystalline — bipedal figure grown from faceted quartz and geode shards, light refracting through a translucent body, jagged mineral spurs along the shoulders and forearms, a glowing core visible within the chest.',
  'Troglodytes':
    'A humanoid troglodyte — pale hairless cave dweller, oversized lidless eyes adapted to the dark, elongated grasping fingers, a frame stooped from a life in low tunnels, stone-tipped spear in hand.',
  'Bêtes Chtoniennes':
    'A humanoid chthonic beast — towering bipedal horror of the deep earth, segmented stone-plated chitin, a circular maw ringed with grinding teeth in place of a face, blind and eyeless, dust and rubble falling from its plates.',
  'Salamandres':
    'A humanoid salamander — lithe bipedal fire lizard, black scaled hide split by veins of molten orange, a crest of guttering flame along the skull and spine, long counterweight tail, clawed hands, smoke curling from the nostrils.',
  'Sylphes':
    'A humanoid sylph — slender bipedal air spirit barely condensed out of moving air, translucent limbs, hair and trailing veils drawn into visible wind currents, weightless stance, silhouette dissolving into breeze at the edges.',
  'Néphélides':
    'A humanoid nephelid — cloud nymph with a clear humanoid silhouette formed of dense storm vapour, lightning flickering within the body, rain falling from a trailing lower half, eyes like breaks of clear sky.',
};

// Physical features per race. Kept short so it doesn't drown the alliance layer.
export const RACE_DESCRIPTORS: Record<HeroRaceId, string> = {
  humans:
    'A human warrior, expressive eyes, defined cheekbones, short trimmed beard, scar or mark of experience.',
  elves:
    'A tall elven figure with long pointed ears, sharp angular features, almond-shaped luminous eyes, flowing long hair.',
  dwarves:
    'A stocky dwarf with broad shoulders, weathered face, thick braided beard adorned with metal rings, deep-set piercing eyes.',
  halflings:
    'A youthful halfling with rounded cheeks, curly hair, gentle but determined expression, small stature emphasized in framing.',
  beastmen:
    'A bestial humanoid with feral features, fur-trimmed skin, animalistic eyes (slit pupils or amber glow), hints of fangs and pointed ears.',
  giants:
    'A towering giant figure, massive shoulders filling the frame, rugged stone-like skin texture, weathered noble face, deep-set eyes.',
  dark_elves:
    'A dark elf with ashen-grey or onyx skin, pointed ears, sharp predatory features, glowing crimson or violet eyes, long pale hair.',
  orcs_goblins:
    'A green-skinned orc with prominent tusks, heavy brow ridge, fierce yellow eyes, scarred skin, wild dark hair.',
  undead:
    'An undead figure with ghostly pale or grey skin, hollow glowing eyes, gaunt features, faint spectral mist drifting around the head.',
};

// Per-alliance palette, mood, and heraldic emblem. Falls back to a generic
// silver shield if a alliance is missing here. The emblem name is mentioned
// explicitly so Imagen places it in the bottom medallion.
export type AllianceDescriptor = {
  palette: string;
  mood: string;
  emblem: string;
  armor: string;
};

export const ALLIANCE_DESCRIPTORS: Record<string, AllianceDescriptor> = {
  Elfes: {
    palette: 'emerald green and silver with soft turquoise glow accents',
    mood: 'serene, wise, in harmony with nature',
    emblem: 'a silver stag head crest on a green disc',
    armor: 'elegant scale armor inscribed with leaf motifs and flowing organic ornaments',
  },
  Nains: {
    palette: 'burnished copper, deep gold, and forge-red',
    mood: 'stoic, proud, mountain-forged resilience',
    emblem: 'a crossed silver hammer and anvil on a copper disc',
    armor: 'thick riveted plate armor with hammered geometric patterns',
  },
  Hobbits: {
    palette: 'warm gold, autumn brown, and harvest yellow',
    mood: 'humble, brave, hearth-warm',
    emblem: 'a golden oak leaf on an earthen disc',
    armor: 'simple but finely woven tunic with leather pauldrons and bronze trim',
  },
  Humains: {
    palette: 'royal blue, white, and bright gold',
    mood: 'noble, balanced, upright crusader-king bearing',
    emblem: 'a silver rampant lion on a black disc',
    armor: 'ornate plate pauldrons and white tabard with a heraldic cross of gold',
  },
  'Hommes-Bêtes': {
    palette: 'earthen browns, tawny gold, and deep forest green',
    mood: 'feral, primal, untamed',
    emblem: 'a silver wolf head on a wooden disc',
    armor: 'fur-trimmed leather armor with bone fetishes and tribal totems',
  },
  Élémentaires: {
    palette: 'swirling colors of fire orange, water blue, earth ochre, and storm white',
    mood: 'primordial, otherworldly, raw natural force',
    emblem: 'a four-element sigil (flame, drop, mountain, swirl) on a stone disc',
    armor: 'armor that seems formed of living elemental matter, glowing fissures of energy',
  },
  Mercenaires: {
    palette: 'gold, brass, and blood-red',
    mood: 'roguish, mercenary, coin-hungry confidence',
    emblem: 'a golden coin pierced by a dagger on a red disc',
    armor: 'mismatched ornate armor pieces from many cultures, gold trim, hanging trinkets',
  },
  Orcs: {
    palette: 'savage green, bone white, and rust red',
    mood: 'brutal, war-hungry, savage horde leader',
    emblem: 'a jagged crossed cleavers on a bone-white skull disc',
    armor: 'crude spiked plate armor stitched with leather and bone trophies',
  },
  'Morts-Vivants': {
    palette: 'sickly purple, bone-white, and necrotic green',
    mood: 'unholy, eternal, drained of life',
    emblem: 'a grinning skull crowned in thorns on a violet disc',
    armor: 'tattered shroud over rusted blackened plate, glowing necrotic runes',
  },
  'Elfes Noirs': {
    palette: 'deep violet, obsidian black, and venom green accents',
    mood: 'cunning, predatory, shadow-touched',
    emblem: 'a silver spider sigil on a violet disc',
    armor: 'sleek black plate armor with venomous green inlays and spider-silk cloak',
  },
};

export const DEFAULT_ALLIANCE_DESCRIPTOR: AllianceDescriptor = {
  palette: 'silver and steel-blue with subdued gold accents',
  mood: 'mysterious, neutral, reserved',
  emblem: 'a blank silver shield on a dark disc',
  armor: 'plain steel plate armor without specific heraldry',
};

// Per-faction accent layer. Adds a small distinctive touch on top of the alliance
// look (specific hood color, fabric pattern, accessory). Optional — falls back
// to the alliance look only when the faction isn't mapped.
export const FACTION_ACCENTS: Record<string, string> = {
  // Humains
  Templiers:
    'a deep crimson hood with gold-embroidered trim, white tabard bearing a vertical golden cross, gleaming gold pauldrons (the templar look)',
  Nordiques:
    'a thick wolf-fur cloak with frosted edges, braided icy-blonde hair, blue rune-painted face markings',
  Orientaux:
    'silken layered robes with dragon embroidery, ornate jade pendant, a single curved hairpin',
  Incas:
    'a feathered headdress with quetzal plumes, hammered-gold sun pectoral, vibrant woven mantle in red-and-ochre geometric patterns',
  Touaregs:
    'an indigo tagelmust veil wrapped around the face leaving only the eyes, flowing desert-blue robes, silver talismanic jewelry, sun-weathered bronze skin',
  // Elfes
  Sylvains:
    'a leaf-woven circlet, mossy-green hooded cape, traces of foliage and twigs in the hair',
  'Hauts-Elfes':
    'a tall silver tiara, pristine white-and-blue robes, delicate sapphire jewelry',
  'Elfes des Mers':
    'a coral-and-pearl headpiece, sea-blue layered fabrics, faintly iridescent skin',
  // Nains
  Montagnes:
    'a winged steel helm, cloak of bear fur, gold-banded braided beard',
  Collines:
    'a leather hood over a copper circlet, earth-toned tunic, pickaxe charm pendant',
  Lave:
    'glowing magma-veined skin patterns, blackened fire-forged armor, ember-orange beard streaks',
  // Hobbits
  Plaines: 'a wide-brimmed straw hat, simple linen tunic, golden wheat motif',
  Rivièrains:
    'a fishing-net scarf, river-blue cloak, small water-lily pendant',
  Landes: 'a heather-purple hood, peat-stained leather jerkin, twisted bramble bracelet',
  // Hommes-Bêtes / Orcs / Elfes Noirs (shared faction names)
  Forêt: 'moss-and-leaf camouflage, antler headpiece, bark-textured skin patches',
  Toundra: 'thick frost-covered fur cloak, ice-blue eye color, frost crystals on the brow',
  Savane: 'sun-bleached lion-mane mantle, ochre warpaint stripes',
  Marais: 'algae-stained leather, swamp-green skin tone, a bone-and-reed necklace',
  'La Forêt Enchantée':
    'big round innocent eyes, soft fluffy oversized ears, pastel-toned downy fur, a tiny flower tucked behind the ear, an endearingly cute and harmless expression',
  // Elfes Noirs
  'Abysses souterrains':
    'glowing violet eyes, obsidian crown, faintly luminescent skin veins',
  'Forêt maudite':
    'twisted blackthorn antlers, bark-like skin, eerie green firefly glow around the head',
  'Cités de cendres':
    'soot-grey hood, cracked-ash skin texture, ember-red gem set in the brow',
};

/** Accent de faction tiré de la charte graphique (costume seulement), ou null. */
function factionStyleText(
  faction: string | null | undefined,
  sg: { palette?: string | null; materials?: string | null; motifs?: string | null; avoid?: string | null } | null | undefined,
): string | null {
  if (!faction || !sg) return null;
  const morceaux = [
    sg.palette?.trim() && `palette ${sg.palette.trim()}`,
    sg.materials?.trim() && `costume and gear: ${sg.materials.trim()}`,
    sg.motifs?.trim() && `motifs: ${sg.motifs.trim()}`,
    sg.avoid?.trim() && `avoid: ${sg.avoid.trim()}`,
  ].filter(Boolean);
  if (morceaux.length === 0) return null;
  return `Faction art direction (${faction}, house style guide written in French — apply to costume and accents only, keep the plain background): ${morceaux.join('; ')}. `;
}

export function buildHeroPortraitPrompt(input: {
  name?: string | null;
  // Accepts both legacy simplified IDs ("humans", "elves", …) and the
  // granular ALLIANCES races ("Aigles Géants", "Hommes-Loups", …).
  race: string;
  alliance?: string | null;
  faction?: string | null;
  /** Charte graphique de la faction (style_guides). Seule la partie COSTUME est
   *  retenue — palette, matériaux, motifs, interdits : le portrait est détouré
   *  sur fond uni, décor et lumière de la charte le casseraient. */
  factionStyle?: { palette?: string | null; materials?: string | null; motifs?: string | null; avoid?: string | null } | null;
  extraContext?: string | null;
}): string {
  // Lookup order:
  // 1. Granular ALLIANCES race descriptor (humanoid-anchored, prevents the
  //    model from drifting into abstract patterns for races like Fées, Feu,
  //    Phoenix, …).
  // 2. Legacy simplified-ID descriptor (existing 9-race system).
  // 3. Generic humanoid fallback.
  // For alliances whose physical look lives on the faction (Élémentaires: race
  // "Élémentaire", faction = element), fall back to the faction-keyed descriptor so
  // the elemental body still anchors the portrait.
  const racePart =
    GRANULAR_RACE_DESCRIPTORS[input.race]
    ?? (input.faction ? GRANULAR_RACE_DESCRIPTORS[input.faction] : undefined)
    ?? (RACE_DESCRIPTORS as Record<string, string>)[input.race]
    ?? `A clearly humanoid ${input.race} fantasy hero — visible head, face, and shoulders — fitting the iconic look of that race.`;

  const allianceDef = input.alliance ? ALLIANCE_DESCRIPTORS[input.alliance] : null;
  const fd = allianceDef ?? DEFAULT_ALLIANCE_DESCRIPTOR;

  // Alignment cue from the ALLIANCES table to bias the lighting/mood (good →
  // warm gold, maléfique → cold/sinister, neutre → balanced).
  const alignment = input.alliance ? ALLIANCES[input.alliance]?.alignment : null;
  const alignmentCue =
    alignment === 'maléfique' ? 'cold sinister rim light cast on the character only, dark mood on the subject (background remains pure neon cyan)' :
    alignment === 'bon' ? 'warm golden noble lighting on the character only (background remains pure neon cyan)' :
    alignment === 'spéciale' ? 'mixed warm-and-cool enigmatic lighting on the character only (background remains pure neon cyan)' :
    'even balanced cinematic lighting on the character only (background remains pure neon cyan)';

  const factionAccent = input.faction ? FACTION_ACCENTS[input.faction] : null;

  const alliancePart =
    `Alliance look: ${fd.mood}, color palette of ${fd.palette}. ` +
    `Wearing ${fd.armor}. ` +
    (factionStyleText(input.faction, input.factionStyle)
      ?? (factionAccent ? `Faction accent (${input.faction}): ${factionAccent}. ` : '')) +
    `The bottom medallion of the frame must clearly display ${fd.emblem}.`;

  const extraPart = input.extraContext && input.extraContext.trim()
    ? `Additional character details requested by the author: ${input.extraContext.trim()}.`
    : '';

  return [
    STYLE_PREAMBLE,
    racePart,
    alliancePart,
    extraPart,
    alignmentCue + '.',
  ].filter(Boolean).join(' ');
}
