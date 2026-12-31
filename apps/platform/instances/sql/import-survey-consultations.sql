-- #208 / #59: reconciled, read-only snapshot of Survey public.consultations.
-- Source project opnotbjrbphwcezaqgim, 2026-12-30; zero historical responses.
-- The two original Survey records belong to Corte, regardless of subject scope
-- (Principal decision #59 8253614549). Keep original JSON/scope in this snapshot;
-- Quasquara's effective scope is regional per the later #208 decision.
-- This does not activate federation or replicate responses.
-- This is instance data, not a universal Platform schema migration.
-- Transactional and idempotent; refuse any conflicting identity or stored value.
DO $import$
DECLARE
  item jsonb; target uuid; wanted public.consultations%ROWTYPE;
  existing public.consultations%ROWTYPE; previous public.consultations%ROWTYPE;
BEGIN
  FOR item IN SELECT value FROM jsonb_array_elements($survey$
[
  {
    "id": "08d0ee63-a6f4-4205-b307-642852750d0a",
    "slug": "democratie-locale-2024",
    "title": "Baromètre de la démocratie locale",
    "description": "Consultation nationale fédérée sur le fonctionnement démocratique des communes françaises. Les réponses locales alimentent une base nationale permettant de comparer les pratiques entre communes.",
    "scope": "national",
    "status": "active",
    "starts_at": "2025-12-04 21:25:10.680502+00",
    "ends_at": null,
    "created_at": "2025-12-04 21:25:10.680502+00",
    "updated_at": "2025-12-04 21:25:10.680502+00",
    "schema": {
      "version": 1,
      "sections": [
        {
          "id": "connaissance",
          "title": "Connaissance de la vie locale",
          "questions": [
            {
              "id": "connaissanceEnjeuxLocaux",
              "type": "radio",
              "label": "Connaissez-vous les principaux enjeux de votre commune ?",
              "options": [
                "Très bien",
                "Assez bien",
                "Peu",
                "Pas du tout"
              ]
            },
            {
              "id": "participationConseil",
              "type": "radio",
              "label": "Avez-vous déjà assisté à une séance du conseil municipal ?",
              "options": [
                "Oui, régulièrement",
                "Oui, occasionnellement",
                "Une fois",
                "Jamais"
              ]
            },
            {
              "id": "suiviDeliberations",
              "type": "radio",
              "label": "Suivez-vous les délibérations de votre commune ?",
              "options": [
                "Oui, régulièrement",
                "Parfois",
                "Rarement",
                "Jamais"
              ]
            }
          ]
        },
        {
          "id": "transparence",
          "title": "Transparence municipale",
          "questions": [
            {
              "id": "satisfactionTransparence",
              "max": 5,
              "min": 1,
              "type": "scale",
              "label": "Comment évaluez-vous la transparence de votre mairie ?"
            },
            {
              "id": "accesInformation",
              "type": "radio",
              "label": "Trouvez-vous facilement les informations sur les décisions municipales ?",
              "options": [
                "Très facilement",
                "Assez facilement",
                "Difficilement",
                "Très difficilement"
              ]
            },
            {
              "id": "qualiteCommunication",
              "type": "radio",
              "label": "Comment jugez-vous la communication de votre mairie ?",
              "options": [
                "Excellente",
                "Bonne",
                "Moyenne",
                "Insuffisante"
              ]
            }
          ]
        },
        {
          "id": "participation",
          "title": "Participation citoyenne",
          "questions": [
            {
              "id": "satisfactionDemocratie",
              "max": 5,
              "min": 1,
              "type": "scale",
              "label": "Comment évaluez-vous le fonctionnement démocratique de votre commune ?"
            },
            {
              "id": "sentimentEcoute",
              "type": "radio",
              "label": "Avez-vous le sentiment d'être écouté par vos élus ?",
              "options": [
                "Oui, tout à fait",
                "Plutôt oui",
                "Plutôt non",
                "Pas du tout"
              ]
            },
            {
              "id": "opportunitesParticipation",
              "type": "radio",
              "label": "Y a-t-il suffisamment d'occasions de participer à la vie locale ?",
              "options": [
                "Oui, beaucoup",
                "Oui, quelques-unes",
                "Pas assez",
                "Aucune"
              ]
            },
            {
              "id": "favorableReferendum",
              "type": "radio",
              "label": "Seriez-vous favorable à des référendums locaux ?",
              "options": [
                "Oui, sur tous les sujets",
                "Oui, sur certains sujets",
                "Non, pas nécessaire",
                "Sans avis"
              ]
            }
          ]
        },
        {
          "id": "numerique",
          "title": "Services numériques",
          "questions": [
            {
              "id": "usageSiteWeb",
              "type": "radio",
              "label": "Utilisez-vous le site web de votre mairie ?",
              "options": [
                "Régulièrement",
                "Parfois",
                "Rarement",
                "Jamais",
                "Il n'y en a pas"
              ]
            },
            {
              "id": "demarchesEnLigne",
              "type": "radio",
              "label": "Pouvez-vous faire vos démarches administratives en ligne ?",
              "options": [
                "Oui, toutes",
                "Oui, certaines",
                "Très peu",
                "Aucune"
              ]
            },
            {
              "id": "ouvertureOpenData",
              "type": "radio",
              "label": "Savez-vous si votre commune publie des données ouvertes (open data) ?",
              "options": [
                "Oui, et je les consulte",
                "Oui, mais je ne les utilise pas",
                "Non",
                "Je ne sais pas"
              ]
            }
          ]
        },
        {
          "id": "profil",
          "title": "Profil",
          "optional": true,
          "questions": [
            {
              "id": "tailleCommune",
              "type": "select",
              "label": "Taille de votre commune",
              "options": [
                "<1000 hab",
                "1000-5000 hab",
                "5000-20000 hab",
                "20000-100000 hab",
                ">100000 hab"
              ]
            },
            {
              "id": "age",
              "type": "select",
              "label": "Tranche d'âge",
              "options": [
                "18-25",
                "26-40",
                "41-60",
                "60+"
              ]
            },
            {
              "id": "dureeHabitation",
              "type": "select",
              "label": "Depuis combien de temps habitez-vous cette commune ?",
              "options": [
                "<1 an",
                "1-5 ans",
                "5-10 ans",
                ">10 ans",
                "Toute ma vie"
              ]
            }
          ]
        }
      ],
      "federated": true
    },
    "source_instance": null,
    "source_consultation_id": null,
    "federation_config": {
      "auto_sync": true,
      "allow_import": true,
      "sync_interval_hours": 1,
      "anonymize_for_export": false,
      "collect_commune_data": true
    },
    "petition_local": null,
    "petition_regional": null,
    "petition_national": "https://petitions.senat.fr/",
    "petitions_metadata": {
      "national": {
        "icon": "🏛️",
        "title": "Pétitions citoyennes au Sénat",
        "platform": "Sénat"
      }
    },
    "response_count": 0,
    "synced_response_count": 0,
    "last_synced_at": null,
    "destination_slug": "pertitellu-corte",
    "created_by": null,
    "sync_endpoint": null,
    "sync_api_key": null
  },
  {
    "id": "722cff1d-e42b-406c-a797-5bd5c5e550e0",
    "slug": "quasquara-2024",
    "title": "Consultation citoyenne - L'affaire de Quasquara",
    "description": "Consultation sur la démocratie locale à Corte et l'affaire de la croix de Quasquara",
    "scope": "local",
    "status": "active",
    "starts_at": "2025-12-04 21:25:10.680502+00",
    "ends_at": null,
    "created_at": "2025-12-04 21:25:10.680502+00",
    "updated_at": "2025-12-04 21:25:10.680502+00",
    "schema": {
      "version": 1,
      "sections": [
        {
          "id": "quasquara",
          "title": "L'affaire de Quasquara",
          "questions": [
            {
              "id": "connaissanceQuasquara",
              "type": "radio",
              "options": [
                "Oui",
                "Non"
              ]
            },
            {
              "id": "positionQuasquara",
              "type": "radio",
              "options": [
                "Maintien",
                "Retrait",
                "Sans",
                "NoAnswer"
              ]
            },
            {
              "id": "quiDecide",
              "type": "radio",
              "options": [
                "Justice",
                "Élus locaux",
                "Référendum des habitants",
                "Autre"
              ]
            }
          ]
        },
        {
          "id": "democratie",
          "title": "Démocratie locale",
          "questions": [
            {
              "id": "satisfactionDemocratie",
              "max": 5,
              "min": 1,
              "type": "scale"
            },
            {
              "id": "declinVille",
              "max": 5,
              "min": 1,
              "type": "scale"
            },
            {
              "id": "favorableReferendum",
              "type": "radio",
              "options": [
                "Oui",
                "Non",
                "Selon"
              ]
            },
            {
              "id": "sujetsReferendum",
              "type": "checkbox",
              "options": [
                "urbanisme",
                "culture",
                "budget",
                "environnement",
                "patrimoine",
                "autre"
              ]
            },
            {
              "id": "horaireConseil",
              "type": "radio",
              "options": [
                "Oui",
                "Non",
                "Je ne sais pas",
                "Je préfère ne pas répondre"
              ]
            }
          ]
        },
        {
          "id": "profil",
          "title": "Profil",
          "optional": true,
          "questions": [
            {
              "id": "inscritListe",
              "type": "radio",
              "options": [
                "Oui",
                "Non",
                "Pas encore mais je compte le faire",
                "Je ne souhaite pas répondre"
              ]
            },
            {
              "id": "quartier",
              "type": "text"
            },
            {
              "id": "age",
              "type": "select",
              "options": [
                "18-25",
                "26-40",
                "41-60",
                "60+"
              ]
            },
            {
              "id": "dureeHabitation",
              "type": "select",
              "options": [
                "<1 an",
                "1-5 ans",
                "5-10 ans",
                ">10 ans",
                "toute ma vie"
              ]
            }
          ]
        },
        {
          "id": "contact",
          "title": "Contact",
          "optional": true,
          "questions": [
            {
              "id": "commentaire",
              "type": "textarea"
            },
            {
              "id": "accepteContact",
              "type": "checkbox"
            },
            {
              "id": "email",
              "type": "email",
              "conditionalOn": "accepteContact"
            },
            {
              "id": "participationEtudeIA",
              "type": "checkbox"
            }
          ]
        }
      ]
    },
    "source_instance": null,
    "source_consultation_id": null,
    "federation_config": {
      "allow_import": false
    },
    "petition_local": null,
    "petition_regional": null,
    "petition_national": null,
    "petitions_metadata": {},
    "response_count": 0,
    "synced_response_count": 0,
    "last_synced_at": null,
    "destination_slug": "pertitellu-corte",
    "created_by": null,
    "sync_endpoint": null,
    "sync_api_key": null
  }
]
$survey$::jsonb) LOOP
    SELECT id INTO STRICT target FROM public.instances
      WHERE canonical_slug=item->>'destination_slug' AND deployment_kind='civic'
        AND subject_kind='collective' AND status<>'archived';
    SELECT * INTO wanted FROM jsonb_populate_record(NULL::public.consultations,
      jsonb_build_object('id',item->>'id','instance_id',target,'slug',item->>'slug',
        'title',item->>'title','description',item->>'description','scope',
        CASE WHEN item->>'slug'='quasquara-2024' THEN 'regional' ELSE item->>'scope' END,
        'participation','open','status',item->>'status','starts_at',item->>'starts_at',
        'ends_at',item->>'ends_at','created_at',item->>'created_at','schema',item->'schema',
        'schema_version',(item->'schema'->>'version')::integer,
        'source_ref','supabase:opnotbjrbphwcezaqgim/public.consultations/'||(item->>'id')));
    -- One-time reconciliation of the exact former import, before any response
    -- or association exists. Lock the row so a concurrent submission cannot
    -- be lost. Do not weaken the ordinary published-definition invariant.
    SELECT * INTO existing FROM public.consultations WHERE id=wanted.id FOR UPDATE;
    IF FOUND AND to_jsonb(existing) IS DISTINCT FROM to_jsonb(wanted) THEN
      previous := wanted;
      previous.scope := item->>'scope';
      IF item->>'slug'='democratie-locale-2024' THEN
        SELECT id INTO STRICT previous.instance_id FROM public.instances WHERE canonical_slug='lepp-national';
      END IF;
      IF to_jsonb(existing) IS DISTINCT FROM to_jsonb(previous)
        OR EXISTS(SELECT 1 FROM public.consultation_responses WHERE consultation_id=wanted.id)
        OR EXISTS(SELECT 1 FROM public.consultation_imports WHERE source_consultation_id=wanted.id OR local_consultation_id=wanted.id)
      THEN RAISE EXCEPTION 'historical consultation reconciliation conflict: %',wanted.id; END IF;
      DELETE FROM public.consultations WHERE id=wanted.id;
    END IF;
    INSERT INTO public.consultations(id,instance_id,slug,title,description,scope,participation,status,starts_at,ends_at,schema,source_ref,created_at)
      VALUES(wanted.id,wanted.instance_id,wanted.slug,wanted.title,wanted.description,wanted.scope,wanted.participation,wanted.status,wanted.starts_at,wanted.ends_at,wanted.schema,wanted.source_ref,wanted.created_at)
      ON CONFLICT DO NOTHING;
    SELECT * INTO STRICT existing FROM public.consultations WHERE id=wanted.id;
    IF to_jsonb(existing) IS DISTINCT FROM to_jsonb(wanted) THEN
      RAISE EXCEPTION 'historical consultation conflict: %',wanted.id;
    END IF;
  END LOOP;
END $import$;

