-- ============================================================================
-- ORDRE DES EFFETS COMPOSÉS « EN QUEUE » — trois cartes à ne pas déranger
-- (2026-12-29)
-- ============================================================================
--
-- Le tri des capacités change (src/lib/game/composed-position.ts) : une
-- `position` qui ne désigne aucun mot-clé de la carte (>= nombre de créneaux)
-- ne place plus l'effet devant un effet sans position. Les deux sont « en
-- queue » et se départagent par leur ORDRE DANS LE TABLEAU, celui de leur
-- création. C'est ce qui corrige « Temple en Marche » (id 2390), où des dégâts
-- en position 0 fantôme passaient devant l'Invocation créée avant eux.
--
-- Trois cartes JOUABLES devaient leur ordre actuel à l'ancien tri, et
-- l'auraient vu s'inverser :
--   · 1902 — deux dons à l'entrée en jeu (positions 3 puis 2) ;
--   · 2646 — Silence (position 1) PUIS Remontée : inversé, la cible serait
--            repartie en main avant d'être réduite au silence ;
--   · 3035 — Invocation (position 0) PUIS Poison.
--
-- On réécrit donc leur tableau dans l'ordre où elles se résolvent AUJOURD'HUI :
-- rien ne change pour elles, ni à l'écran ni en partie. Seul l'ordre relatif
-- des composés « en queue » compte (le reste est trié par clé à la lecture) ;
-- ils sont rangés à la fin, par ancienne clé (position, puis rang d'origine).
--
-- Idempotent : rejouée, la requête retrouve le même ordre. Limitée aux trois
-- identifiants relevés le 2026-12-29 — une carte créée depuis suit la nouvelle
-- règle dès sa création.
-- ============================================================================

UPDATE cards c
   SET capabilities = n.caps
  FROM (
    SELECT k.id,
           jsonb_agg(e.cap ORDER BY
             (e.cap ? 'composed' AND ((e.cap->>'position') IS NULL OR (e.cap->>'position')::int >= k.slots))::int,
             CASE WHEN e.cap ? 'composed' AND ((e.cap->>'position') IS NULL OR (e.cap->>'position')::int >= k.slots)
                  THEN COALESCE((e.cap->>'position')::int, 1000000) ELSE 0 END,
             e.ord) AS caps
      FROM (
        SELECT id, capabilities::jsonb AS caps,
               COALESCE(array_length(keywords, 1), 0)
               + CASE WHEN card_type = 'spell' AND jsonb_typeof(spell_keywords::jsonb) = 'array'
                      THEN jsonb_array_length(spell_keywords::jsonb) ELSE 0 END AS slots
          FROM cards
         WHERE id IN (1902, 2646, 3035)
           AND capabilities IS NOT NULL AND jsonb_typeof(capabilities::jsonb) = 'array'
      ) k, jsonb_array_elements(k.caps) WITH ORDINALITY e(cap, ord)
     GROUP BY k.id
  ) n
 WHERE c.id = n.id AND c.capabilities::jsonb IS DISTINCT FROM n.caps;
