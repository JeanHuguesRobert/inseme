-- Inseme #59, Principal decision 2026-12-29.
-- Data-only reconciliation. No DDL, privileges, mandates, membership, legacy
-- alias transfer, civic records, or DNS. One atomic transaction; retry-safe.
DO $civic$
DECLARE
  root_id constant uuid := '00000000-0000-0000-0000-000000000001';
  corte_id constant uuid := '00000000-0000-0000-0000-000000000010';
  national_id uuid;
  item record;
  existing public.instance_config%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.instances
    WHERE id = root_id AND canonical_slug = 'jhn';
  IF NOT FOUND THEN RAISE EXCEPTION 'expected host missing'; END IF;

  PERFORM 1 FROM public.instances
    WHERE id = corte_id AND canonical_slug = 'pertitellu-corte'
      AND subject_ref = 'collective:pertitellu-corte'
      AND subject_root_ref = 'twin:pertitellu-corte'
      AND host_instance_id = root_id AND deployment_kind = 'civic'
      AND display_name IN ('Le Petit Parti — Corte', 'U Pertitellu')
      AND metadata->>'canonical_url' IN ('https://lepp.fr','https://pertitellu.baronsmariani.org')
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Corte identity differs from observed baseline'; END IF;

  SELECT id INTO national_id FROM public.instances
    WHERE canonical_slug='lepp-national' FOR UPDATE;
  IF national_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.instances WHERE subject_ref='collective:lepp-national'
          OR subject_root_ref='twin:lepp-national') THEN
      RAISE EXCEPTION 'national subject already represented elsewhere';
    END IF;
    INSERT INTO public.instances
      (host_instance_id,canonical_slug,display_name,bot_name,subject_ref,subject_root_ref,
       status,deployment_kind,subject_kind,is_claimable,metadata)
    VALUES
      (root_id,'lepp-national','Le Petit Parti','Ophélia','collective:lepp-national',
       'twin:lepp-national','provisional','civic','collective',false,
       '{"canonical_url":"https://lepp.baronsmariani.org","host_domain":"lepp.baronsmariani.org","scope":"national","application_profile":"civic-platform"}')
    RETURNING id INTO national_id;
  ELSE
    PERFORM 1 FROM public.instances WHERE id=national_id
      AND host_instance_id=root_id AND display_name='Le Petit Parti'
      AND subject_ref='collective:lepp-national' AND subject_root_ref='twin:lepp-national'
      AND deployment_kind='civic' AND subject_kind='collective'
      AND metadata->>'canonical_url'='https://lepp.baronsmariani.org';
    IF NOT FOUND THEN RAISE EXCEPTION 'national identity conflict'; END IF;
  END IF;

  UPDATE public.instances SET display_name='U Pertitellu',
      metadata=metadata || '{"canonical_url":"https://pertitellu.baronsmariani.org","host_domain":"pertitellu.baronsmariani.org"}'::jsonb,
      updated_at=now()
    WHERE id=corte_id AND
      (display_name IS DISTINCT FROM 'U Pertitellu' OR
       metadata->>'canonical_url' IS DISTINCT FROM 'https://pertitellu.baronsmariani.org' OR
       metadata->>'host_domain' IS DISTINCT FROM 'pertitellu.baronsmariani.org');

  FOR item IN SELECT * FROM (VALUES
    (corte_id,'pertitellu.baronsmariani.org','subdomain',false),
    (national_id,'lepp-national','canonical_slug',true),
    (national_id,'lepp.baronsmariani.org','subdomain',false)
  ) AS t(instance_id,alias,alias_kind,is_primary)
  LOOP
    INSERT INTO public.instance_aliases(instance_id,alias,alias_kind,is_primary)
      VALUES(item.instance_id,item.alias,item.alias_kind,item.is_primary)
      ON CONFLICT(alias) DO NOTHING;
    IF NOT EXISTS (SELECT 1 FROM public.instance_aliases
        WHERE alias=item.alias AND instance_id=item.instance_id) THEN
      RAISE EXCEPTION 'alias conflict: %',item.alias;
    END IF;
  END LOOP;

  FOR item IN SELECT * FROM (VALUES
    (corte_id,'community_name','U Pertitellu','Le Petit Parti — Corte'),
    (corte_id,'app_url','https://pertitellu.baronsmariani.org','https://lepp.fr'),
    (corte_id,'host_domain','pertitellu.baronsmariani.org','lepp.fr'),
    (corte_id,'canonical_url','https://pertitellu.baronsmariani.org',NULL),
    (corte_id,'subdomain','pertitellu-corte',NULL),
    (national_id,'community_name','Le Petit Parti',NULL),
    (national_id,'app_url','https://lepp.baronsmariani.org',NULL),
    (national_id,'host_domain','lepp.baronsmariani.org',NULL),
    (national_id,'canonical_url','https://lepp.baronsmariani.org',NULL),
    (national_id,'subdomain','lepp-national',NULL),
    (national_id,'deployment_kind','civic',NULL),
    (national_id,'application_profile','civic-platform',NULL),
    (national_id,'bot_name','Ophélia',NULL),
    (national_id,'living_book_url','https://capable.acorsica.org/',NULL),
    (national_id,'living_book_label','Capable — Livre Vivant',NULL)
  ) AS t(instance_id,key,new_value,old_value)
  LOOP
    SELECT * INTO existing FROM public.instance_config
      WHERE instance_id=item.instance_id AND key=item.key FOR UPDATE;
    IF NOT FOUND THEN
      IF item.old_value IS NOT NULL THEN
        RAISE EXCEPTION 'expected config missing: %',item.key;
      END IF;
      INSERT INTO public.instance_config(instance_id,key,value,category,is_public,is_secret)
        VALUES(item.instance_id,item.key,item.new_value,'identity',true,false);
    ELSE
      IF existing.is_public IS DISTINCT FROM true OR existing.is_secret IS DISTINCT FROM false
         OR existing.value_json IS NOT NULL THEN
        RAISE EXCEPTION 'unexpected config visibility/type: %',item.key;
      END IF;
      IF existing.value IS DISTINCT FROM item.new_value THEN
        IF item.old_value IS NULL OR existing.value IS DISTINCT FROM item.old_value THEN
          RAISE EXCEPTION 'config conflict: %',item.key;
        END IF;
        UPDATE public.instance_config SET previous_value=existing.value,
          value=item.new_value,version=coalesce(existing.version,0)+1,updated_at=now()
          WHERE id=existing.id;
      END IF;
    END IF;
  END LOOP;
END
$civic$;
