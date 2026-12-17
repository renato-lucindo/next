-- Anonymous readers have no usage on schema private: the public entry point
-- runs as its owner, like get_public_game_detail.
create or replace function public.get_public_game_sheet_print(p_game_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$select private.get_public_game_sheet_print(p_game_id)$$;
revoke all on function private.get_public_game_sheet_print(uuid) from anon,authenticated;
revoke all on function public.get_public_game_sheet_print(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_public_game_sheet_print(uuid) to anon,authenticated;
