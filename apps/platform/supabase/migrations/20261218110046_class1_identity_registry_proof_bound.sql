-- PostgreSQL's ARE repetition bound is 255. Validate the reference length
-- separately; preserve the 256-character contract and existing ACLs.
do $fix$
declare f regprocedure; d text; revised text;
begin
  foreach f in array array['identity_registry.allocate(uuid,text,text,text)'::regprocedure,'identity_registry.link_email(uuid,text,text)'::regprocedure] loop
    d:=pg_get_functiondef(f);
    revised:=replace(d, 'p_proof_ref !~ ''^[A-Za-z0-9:._-]{1,256}$''', '(length(p_proof_ref)>256 or p_proof_ref !~ ''^[A-Za-z0-9:._-]+$'')');
    if revised=d then raise exception 'expected function revision not found'; end if;
    execute revised;
  end loop;
end $fix$;
