-- Inseme #185 / #59. Technical incubation of Corsica2038 on JHN.
-- Data only, retry-safe; no political membership, Principal, mandate, DNS or deployment.
-- The existing Living Book at 2038.baronsmariani.org is not replaced.
DO $civic$
DECLARE
  root_id constant uuid := '00000000-0000-0000-0000-000000000001';
  corse_id uuid;
  item record;
  existing public.instance_config%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.instances WHERE id=root_id AND canonical_slug='jhn';
  IF NOT FOUND THEN RAISE EXCEPTION 'expected host missing'; END IF;
  PERFORM 1 FROM public.instances WHERE canonical_slug='pertitellu-corte'
    AND id='00000000-0000-0000-0000-000000000010' AND host_instance_id=root_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Corte baseline changed'; END IF;
  PERFORM 1 FROM public.instances WHERE canonical_slug='lepp-national'
    AND id='56cc64dd-56a9-452d-8bac-d0fdd8b179e7' AND host_instance_id=root_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'national baseline changed'; END IF;
  SELECT id INTO corse_id FROM public.instances WHERE canonical_slug='corsica2038' FOR UPDATE;
  IF corse_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.instances WHERE subject_ref='collective:corsica2038'
      OR subject_root_ref='twin:corsica2038'
      OR metadata->>'canonical_url'='https://2038.baronsmariani.org') THEN
      RAISE EXCEPTION 'Corsica2038 already represented elsewhere';
    END IF;
    INSERT INTO public.instances
      (host_instance_id,canonical_slug,display_name,bot_name,subject_ref,subject_root_ref,
       status,deployment_kind,subject_kind,is_claimable,metadata)
    VALUES
      (root_id,'corsica2038','Corsica2038','Ophélia','collective:corsica2038',
       'twin:corsica2038','provisional','civic','collective',false,
       '{"canonical_url":"https://2038.baronsmariani.org","host_domain":"2038.baronsmariani.org","scope":"corsica","application_profile":"civic-platform"}')
    RETURNING id INTO corse_id;
  ELSE
    PERFORM 1 FROM public.instances WHERE id=corse_id AND host_instance_id=root_id
      AND display_name='Corsica2038' AND subject_ref='collective:corsica2038'
      AND subject_root_ref='twin:corsica2038' AND deployment_kind='civic'
      AND subject_kind='collective' AND principal_id IS NULL AND status='provisional'
      AND is_claimable=false AND metadata->>'canonical_url'='https://2038.baronsmariani.org';
    IF NOT FOUND THEN RAISE EXCEPTION 'Corsica2038 identity conflict'; END IF;
  END IF;
  FOR item IN SELECT * FROM (VALUES
    ('corsica2038','canonical_slug',true),
    ('2038.baronsmariani.org','subdomain',false)
  ) AS t(alias,alias_kind,is_primary)
  LOOP
    INSERT INTO public.instance_aliases(instance_id,alias,alias_kind,is_primary)
      VALUES(corse_id,item.alias,item.alias_kind,item.is_primary) ON CONFLICT(alias) DO NOTHING;
    IF NOT EXISTS (SELECT 1 FROM public.instance_aliases
        WHERE alias=item.alias AND instance_id=corse_id) THEN
      RAISE EXCEPTION 'alias conflict: %',item.alias;
    END IF;
  END LOOP;
  FOR item IN SELECT * FROM (VALUES
    ('community_name','Corsica2038'),
    ('app_url','https://2038.baronsmariani.org'),
    ('host_domain','2038.baronsmariani.org'),
    ('canonical_url','https://2038.baronsmariani.org'),
    ('subdomain','corsica2038'),
    ('deployment_kind','civic'),
    ('application_profile','civic-platform'),
    ('bot_name','Ophélia'),
    ('living_book_url','https://2038.baronsmariani.org/index.html')
  ) AS t(key,new_value)
  LOOP
    SELECT * INTO existing FROM public.instance_config
      WHERE instance_id=corse_id AND key=item.key FOR UPDATE;
    IF NOT FOUND THEN
      INSERT INTO public.instance_config(instance_id,key,value,category,is_public,is_secret)
        VALUES(corse_id,item.key,item.new_value,'identity',true,false);
    ELSIF existing.is_public IS DISTINCT FROM true OR existing.is_secret IS DISTINCT FROM false
      OR existing.value_json IS NOT NULL OR existing.value IS DISTINCT FROM item.new_value THEN
      RAISE EXCEPTION 'config conflict: %',item.key;
    END IF;
  END LOOP;
END
$civic$;
