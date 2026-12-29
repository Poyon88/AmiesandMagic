-- ============================================================================
-- Surveillance des forges d'essence suspectes — lecture seule. (2026-12-29)
--
-- POURQUOI. Un compte neuf gagne assez d'essence (tutoriel) pour une forge, et
-- chaque forge retire du stock un exemplaire numéroté. Avant de contraindre les
-- joueurs, on REGARDE : cette fonction dresse, pour la page d'administration
-- « Forges suspectes », l'état de chaque compte qui a forgé ou qui partage sa
-- connexion avec plusieurs autres.
--
-- Elle lit `auth.users` et `auth.sessions`, inaccessibles par l'API : d'où une
-- fonction SECURITY DEFINER, exécutable par service_role seulement. Elle
-- n'écrit rien et ne rend AUCUNE adresse IP : les comptes d'une même connexion
-- sont regroupés sous une étiquette opaque (`grappe`).
--
-- Connexion = l'IPv4 entière ou le /64 d'une IPv6, lue dans les sessions
-- ENCORE OUVERTES : un compte déconnecté n'a plus de session, il sort des
-- grappes. C'est un indice, pas une preuve.
--
-- Idempotente.
-- ============================================================================

CREATE OR REPLACE FUNCTION admin_forges_suspectes()
RETURNS TABLE (
  user_id                 UUID,
  username                TEXT,
  role                    TEXT,
  cree_le                 TIMESTAMPTZ,
  email_confirme          BOOLEAN,
  forges                  INTEGER,
  premiere_forge          TIMESTAMPTZ,
  derniere_forge          TIMESTAMPTZ,
  forges_par_rarete       JSONB,
  essence_tutoriel        INTEGER,
  essence_victoires       INTEGER,
  essence_offerte         INTEGER,
  parties_finies          INTEGER,
  victoires               INTEGER,
  victoires_verifiees     INTEGER,
  adversaires_distincts   INTEGER,
  comptes_meme_connexion  INTEGER,
  grappe                  TEXT
) AS $$
  WITH cles AS (
    SELECT DISTINCT s.user_id,
      CASE WHEN family(s.ip) = 6 THEN host(network(set_masklen(s.ip, 64))) ELSE host(s.ip) END AS cle
    FROM auth.sessions s WHERE s.ip IS NOT NULL
  ),
  partagees AS (
    SELECT cle, count(*) AS n FROM cles GROUP BY cle HAVING count(*) > 1
  ),
  voisins AS (
    SELECT a.user_id,
           count(DISTINCT b.user_id)::int AS autres,
           substr(md5(min(a.cle)), 1, 6) AS grappe
    FROM cles a
    JOIN partagees p ON p.cle = a.cle
    JOIN cles b ON b.cle = a.cle AND b.user_id <> a.user_id
    GROUP BY a.user_id
  ),
  essence AS (
    SELECT t.user_id,
      (count(*) FILTER (WHERE t.type = 'craft'))::int AS forges,
      min(t.created_at) FILTER (WHERE t.type = 'craft') AS premiere_forge,
      max(t.created_at) FILTER (WHERE t.type = 'craft') AS derniere_forge,
      coalesce(sum(t.amount) FILTER (WHERE t.type = 'reward_tutorial'), 0)::int AS essence_tutoriel,
      coalesce(sum(t.amount) FILTER (WHERE t.type = 'reward_daily_win'), 0)::int AS essence_victoires,
      coalesce(sum(t.amount) FILTER (WHERE t.type = 'admin_credit' AND t.amount > 0), 0)::int AS essence_offerte
    FROM public.essence_transactions t GROUP BY t.user_id
  ),
  raretes AS (
    SELECT r.user_id, jsonb_object_agg(r.rarete, r.n) AS par_rarete
    FROM (
      SELECT t.user_id,
             CASE WHEN t.metadata->>'kind' = 'hero' THEN 'Héros' ELSE coalesce(t.metadata->>'rarity', '?') END AS rarete,
             count(*) AS n
      FROM public.essence_transactions t WHERE t.type = 'craft' GROUP BY 1, 2
    ) r GROUP BY r.user_id
  ),
  joutes AS (
    SELECT j.joueur,
      count(*)::int AS parties_finies,
      (count(*) FILTER (WHERE j.winner_id = j.joueur))::int AS victoires,
      (count(*) FILTER (WHERE j.winner_id = j.joueur AND j.result_source = 'server'))::int AS victoires_verifiees,
      count(DISTINCT j.adversaire)::int AS adversaires_distincts
    FROM (
      SELECT m.player1_id AS joueur, m.player2_id AS adversaire, m.winner_id, m.result_source
      FROM public.matches m WHERE m.status = 'finished' AND m.player1_id IS NOT NULL AND m.player2_id IS NOT NULL
      UNION ALL
      SELECT m.player2_id, m.player1_id, m.winner_id, m.result_source
      FROM public.matches m WHERE m.status = 'finished' AND m.player1_id IS NOT NULL AND m.player2_id IS NOT NULL
    ) j GROUP BY j.joueur
  )
  SELECT u.id, p.username, p.role, u.created_at, u.email_confirmed_at IS NOT NULL,
         coalesce(e.forges, 0), e.premiere_forge, e.derniere_forge, coalesce(r.par_rarete, '{}'::jsonb),
         coalesce(e.essence_tutoriel, 0), coalesce(e.essence_victoires, 0), coalesce(e.essence_offerte, 0),
         coalesce(j.parties_finies, 0), coalesce(j.victoires, 0), coalesce(j.victoires_verifiees, 0),
         coalesce(j.adversaires_distincts, 0),
         coalesce(v.autres, 0), v.grappe
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  LEFT JOIN essence e ON e.user_id = u.id
  LEFT JOIN raretes r ON r.user_id = u.id
  LEFT JOIN joutes j ON j.joueur = u.id
  LEFT JOIN voisins v ON v.user_id = u.id
  WHERE coalesce(e.forges, 0) > 0 OR coalesce(v.autres, 0) >= 2
  ORDER BY u.created_at DESC;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '';

REVOKE EXECUTE ON FUNCTION admin_forges_suspectes() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION admin_forges_suspectes() FROM anon, authenticated;
    GRANT EXECUTE ON FUNCTION admin_forges_suspectes() TO service_role;
  END IF;
END $$;
