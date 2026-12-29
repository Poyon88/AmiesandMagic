-- ============================================================================
-- Inscription durcie — refus des e-mails jetables et plafond d'inscriptions
-- par adresse IP. (2026-12-29)
--
-- POURQUOI. Un compte neuf rapporte de l'essence (tutoriel, première victoire
-- du jour) : assez pour une forge. Créer des comptes à la chaîne devient donc
-- un moyen de vider le stock d'exemplaires numérotés. Le captcha (Turnstile,
-- actif côté Supabase Auth) arrête les scripts naïfs ; ceci arrête les deux
-- raccourcis suivants : une boîte jetable par compte, et cent comptes depuis
-- une même machine.
--
-- COMMENT. Un crochet « Before User Created » de Supabase Auth : la fonction
-- ci-dessous reçoit l'utilisateur sur le point d'être créé et l'adresse IP de
-- la demande, et peut refuser. Elle couvre TOUTES les voies d'inscription
-- (formulaire, OAuth), y compris un appel direct à l'API d'authentification
-- qui contournerait le site.
--
-- ⚠️ CETTE MIGRATION NE SUFFIT PAS : le crochet se branche à la main dans le
-- tableau de bord — Authentication → Hooks → « Before User Created » →
-- Postgres → schéma `public`, fonction `hook_before_user_created`. Tant qu'il
-- n'est pas branché, rien ne change pour personne.
--
-- Idempotente.
-- ============================================================================

-- 1. Domaines refusés ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS signup_blocked_domains (
  domain   TEXT PRIMARY KEY CHECK (domain = lower(domain) AND domain <> ''),
  added_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE signup_blocked_domains ENABLE ROW LEVEL SECURITY;  -- aucune policy : service_role et le crochet seulement

-- Amorce : les services de boîtes jetables les plus répandus. La table se
-- complète par simple INSERT ; un sous-domaine d'un domaine listé est refusé
-- aussi (`x.mailinator.com`).
-- La liste complète (12 730 domaines, source publique) est dans
-- supabase-migration-inscription-durcie-domaines.sql, à appliquer ensuite.
INSERT INTO signup_blocked_domains (domain) VALUES
  ('0-mail.com'), ('10minutemail.com'), ('10minutemail.net'), ('10minutemail.org'), ('20minutemail.com'),
  ('anonbox.net'), ('anonymbox.com'), ('armyspy.com'),
  ('bccto.me'), ('burnermail.io'), ('byom.de'), ('chacuo.net'),
  ('cuvox.de'), ('dayrep.com'), ('deadaddress.com'), ('discard.email'), ('discardmail.com'),
  ('discardmail.de'), ('dispostable.com'), ('dropmail.me'), ('einrot.com'), ('emailfake.com'),
  ('emailondeck.com'), ('emailsensei.com'), ('emailtemporanea.com'), ('emailtemporanea.net'), ('emltmp.com'),
  ('fake-mail.net'), ('fakeinbox.com'), ('fakemail.net'), ('fakemailgenerator.com'), ('fleckens.hu'),
  ('getairmail.com'), ('getnada.com'), ('grr.la'), ('guerrillamail.biz'), ('guerrillamail.com'),
  ('guerrillamail.de'), ('guerrillamail.info'), ('guerrillamail.net'), ('guerrillamail.org'), ('guerrillamailblock.com'),
  ('gustr.com'), ('harakirimail.com'), ('incognitomail.com'), ('incognitomail.org'), ('inboxbear.com'),
  ('inboxkitten.com'), ('jetable.org'), ('jourrapide.com'), ('kurzepost.de'), ('laposte.tk'),
  ('linshiyouxiang.net'), ('luxusmail.org'), ('mail-temporaire.fr'), ('mail.tm'), ('mailcatch.com'),
  ('maildrop.cc'), ('mailexpire.com'), ('mailforspam.com'), ('mailinator.com'), ('mailinator.net'),
  ('mailinator.org'), ('mailnesia.com'), ('mailnull.com'), ('mailsac.com'), ('mailtemp.info'),
  ('mailtothis.com'), ('mintemail.com'), ('moakt.com'), ('mohmal.com'), ('mt2015.com'),
  ('mvrht.net'), ('mytemp.email'), ('mytrashmail.com'), ('nada.email'), ('nowmymail.com'),
  ('objectmail.com'), ('one-time.email'), ('owlymail.com'), ('pokemail.net'), ('proxymail.eu'),
  ('rcpt.at'), ('rhyta.com'), ('sharklasers.com'), ('shieldedmail.com'), ('spam4.me'),
  ('spamavert.com'), ('spambog.com'), ('spambox.us'), ('spamex.com'), ('spamfree24.org'),
  ('spamgourmet.com'), ('spamherelots.com'), ('spaml.de'), ('superrito.com'), ('teleworm.us'),
  ('temp-mail.io'), ('temp-mail.org'), ('tempail.com'), ('tempemail.co'), ('tempemail.net'),
  ('tempinbox.com'), ('tempmail.com'), ('tempmail.de'), ('tempmail.net'), ('tempmail.plus'),
  ('tempmailaddress.com'), ('tempmailo.com'), ('tempr.email'), ('throwam.com'), ('throwawaymail.com'),
  ('tmail.ws'), ('tmpmail.net'), ('tmpmail.org'), ('trash-mail.com'), ('trash-mail.de'),
  ('trashmail.com'), ('trashmail.de'), ('trashmail.io'), ('trashmail.me'), ('trashmail.net'),
  ('trbvm.com'), ('tyldd.com'), ('wegwerfmail.de'), ('wegwerfmail.net'), ('wegwerfmail.org'),
  ('yopmail.com'), ('yopmail.fr'), ('yopmail.net'), ('zetmail.com')
ON CONFLICT (domain) DO NOTHING;

-- 2. Journal des inscriptions acceptées, par adresse ---------------------------
-- `ip_key` : l'adresse IPv4 entière, ou le /64 d'une IPv6 (une même box en
-- distribue autant qu'on veut). Aucun e-mail ni identifiant de compte n'y est
-- conservé ; les lignes de plus de 30 jours sont purgées au fil de l'eau.
CREATE TABLE IF NOT EXISTS signup_attempts (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ip_key     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS signup_attempts_ip_idx ON signup_attempts (ip_key, created_at DESC);
ALTER TABLE signup_attempts ENABLE ROW LEVEL SECURITY;  -- aucune policy

-- 3. Le crochet ---------------------------------------------------------------
-- Plafond : 5 inscriptions par adresse et par 24 heures glissantes. Assez pour
-- un foyer, une colocation ou une salle de classe ; trop peu pour une ferme.
CREATE OR REPLACE FUNCTION hook_before_user_created(event JSONB)
RETURNS JSONB AS $$
DECLARE
  c_limit  CONSTANT INTEGER := 5;
  v_domain TEXT := lower(split_part(coalesce(event->'user'->>'email', ''), '@', 2));
  v_ip     INET;
  v_key    TEXT;
  v_count  INTEGER;
BEGIN
  -- E-mail jetable : le domaine, ou l'un de ses domaines parents, est listé.
  IF v_domain <> '' AND EXISTS (
    SELECT 1 FROM public.signup_blocked_domains b
    WHERE v_domain = b.domain OR v_domain LIKE '%.' || b.domain
  ) THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'signup_disposable_email'));
  END IF;

  -- Adresse illisible ou absente : on laisse passer plutôt que de fermer
  -- l'inscription à tout le monde sur un format inattendu.
  BEGIN
    v_ip := nullif(event->'metadata'->>'ip_address', '')::inet;
  EXCEPTION WHEN OTHERS THEN
    v_ip := NULL;
  END;
  IF v_ip IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;
  v_key := CASE WHEN family(v_ip) = 6 THEN host(network(set_masklen(v_ip, 64))) ELSE host(v_ip) END;

  -- Deux inscriptions simultanées depuis la même adresse se suivent.
  PERFORM pg_advisory_xact_lock(hashtext('signup:' || v_key));
  SELECT count(*) INTO v_count FROM public.signup_attempts
  WHERE ip_key = v_key AND created_at > now() - interval '24 hours';
  IF v_count >= c_limit THEN
    RETURN jsonb_build_object('error', jsonb_build_object('http_code', 429, 'message', 'signup_ip_limit'));
  END IF;

  INSERT INTO public.signup_attempts (ip_key) VALUES (v_key);
  DELETE FROM public.signup_attempts WHERE created_at < now() - interval '30 days';
  RETURN '{}'::jsonb;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

-- 4. Droits : le service d'authentification seulement --------------------------
REVOKE EXECUTE ON FUNCTION hook_before_user_created(JSONB) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION hook_before_user_created(JSONB) FROM anon, authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
    GRANT EXECUTE ON FUNCTION hook_before_user_created(JSONB) TO supabase_auth_admin;
  END IF;
END $$;
