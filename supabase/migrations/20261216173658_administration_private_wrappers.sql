-- Leva as duas escritas administrativas ao padrão do banco: corpo SECURITY
-- DEFINER em private e wrapper SECURITY INVOKER em public. O corpo, o dono e
-- os privilégios são preservados pelo ALTER ... SET SCHEMA.
alter function public.save_dispute_administration(jsonb) set schema private;
alter function public.save_competition_administration(jsonb) set schema private;
create function public.save_dispute_administration(p_command jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.save_dispute_administration(p_command)$$;
create function public.save_competition_administration(p_command jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.save_competition_administration(p_command)$$;
revoke all on function public.save_dispute_administration(jsonb),public.save_competition_administration(jsonb) from public,anon,service_role;
grant execute on function public.save_dispute_administration(jsonb),public.save_competition_administration(jsonb) to authenticated;
