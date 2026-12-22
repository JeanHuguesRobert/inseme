-- FixBugsFirst: the historical default 'slug' violates the alias_kind CHECK.
-- Unqualified aliases are alternatives; canonical aliases are explicit.
ALTER TABLE public.instance_aliases
  ALTER COLUMN alias_kind SET DEFAULT 'alternative';

-- Regression: actual insertion without alias_kind, plus explicit kind.
-- Roll back both synthetic aliases without modifying any existing row.
DO $qualification$
DECLARE
  target_id uuid;
  implicit_alias text := 'fixture-default-' || replace(gen_random_uuid()::text,'-','');
  explicit_alias text := 'fixture-explicit-' || replace(gen_random_uuid()::text,'-','');
  actual_kind text;
  actual_primary boolean;
BEGIN
  SELECT id INTO STRICT target_id FROM public.instances WHERE canonical_slug='jhn';
  BEGIN
    INSERT INTO public.instance_aliases(alias,instance_id)
      VALUES(implicit_alias,target_id)
      RETURNING alias_kind,is_primary INTO actual_kind,actual_primary;
    IF actual_kind IS DISTINCT FROM 'alternative' OR actual_primary IS DISTINCT FROM false
      THEN RAISE EXCEPTION 'implicit alias contract failed'; END IF;
    INSERT INTO public.instance_aliases(alias,instance_id,alias_kind)
      VALUES(explicit_alias,target_id,'short_name')
      RETURNING alias_kind INTO actual_kind;
    IF actual_kind IS DISTINCT FROM 'short_name'
      THEN RAISE EXCEPTION 'explicit alias kind was changed'; END IF;
    RAISE SQLSTATE 'PZ001' USING MESSAGE='rollback successful alias qualification';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;
  END;
  IF EXISTS(SELECT 1 FROM public.instance_aliases WHERE alias IN(implicit_alias,explicit_alias))
    THEN RAISE EXCEPTION 'alias qualification residue'; END IF;
END
$qualification$;
