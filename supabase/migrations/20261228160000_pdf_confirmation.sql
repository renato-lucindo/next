-- One confirmation for a PDF: creates what is missing, saves the review and publishes the
-- result in a single transaction. The PDF may omit the coach, so "not informed" becomes a
-- valid answer instead of assuming that the captain coached.
do $patch$
declare d text;
 procedure_name text;old_text text;new_text text;
begin
 for procedure_name,old_text,new_text in select * from (values
  ('private.pdf_publication_facts(jsonb,jsonb,jsonb,jsonb,text,boolean)',
   $a$if not private.context_keys(st,array['coachStaffEntryId','assistantStaffEntryId']) or$a$,
   $b$if not private.context_keys(st-'coachUnknown',array['coachStaffEntryId','assistantStaffEntryId']) or (st ? 'coachUnknown' and (jsonb_typeof(st->'coachUnknown') is distinct from 'boolean' or (st->'coachUnknown'='true'::jsonb and (st->>'coachStaffEntryId' is not null or st->>'assistantStaffEntryId' is not null)))) or$b$),
  ('private.pdf_publication_facts(jsonb,jsonb,jsonb,jsonb,text,boolean)',
   $a$from jsonb_array_elements(rows)),'staff',staff));$a$,
   $b$from jsonb_array_elements(rows)),'staff',jsonb_build_object('home',(staff->'home')-'coachUnknown','away',(staff->'away')-'coachUnknown')));$b$),
  ('private.publish_pdf_game(jsonb)',
   $a$if staff_source->>'coachStaffEntryId' is null then coach:=captain;end if;$a$,
   $b$if staff_source->>'coachStaffEntryId' is null and staff_source->'coachUnknown' is distinct from 'true'::jsonb then coach:=captain;end if;$b$),
  ('private.publish_pdf_game(jsonb)',
   $a$'captainIsCoach',staff_source->>'coachStaffEntryId' is null));$a$,
   $b$'captainIsCoach',staff_source->>'coachStaffEntryId' is null and staff_source->'coachUnknown' is distinct from 'true'::jsonb));$b$)
 ) v(a,b,c) loop
  d:=pg_get_functiondef(procedure_name::regprocedure);
  if (length(d)-length(replace(d,old_text,'')))/length(old_text)<>1 then raise exception 'pdf_confirmation: unexpected definition of %',procedure_name;end if;
  execute replace(d,old_text,new_text);
 end loop;
end$patch$;

create function private.confirm_pdf_game(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb;p jsonb;r jsonb;reason text;
begin
 perform private.require_competition_admin();
 if not private.context_keys(p_command,array['setup','publication']) or jsonb_typeof(p_command->'setup'->'review') is distinct from 'object' or jsonb_typeof(p_command->'publication'->'source') is distinct from 'object' then raise sqlstate 'PT400' using message='invalid_pdf_publication';end if;
 s:=p_command->'setup';p:=p_command->'publication';r:=s->'review';
 -- Both halves must describe the same PDF, game and review version.
 if p->>'gameId' is distinct from r->'document'->>'gameId' or p->'source'->>'sourceId' is distinct from r->>'sourceId'
  or not private.pdf_number(r->'expectedVersion') or not private.pdf_number(p->'source'->'reviewVersion')
  or (p->'source'->>'reviewVersion')::bigint<>(r->>'expectedVersion')::bigint+1
 then raise sqlstate 'PT400' using message='invalid_pdf_publication';end if;
 -- A published PDF keeps an audited reason even when the reviewer leaves no comment.
 reason:=btrim(coalesce(r->>'reason',''));
 if length(reason)<10 then s:=jsonb_set(s,'{review,reason}',to_jsonb(left('Conferência do PDF. Comentário: '||coalesce(nullif(reason,''),'não informado'),500)));end if;
 perform private.setup_pdf_review(s);
 return private.finalize_pdf_game(p);
end$$;
create function public.confirm_pdf_game(p_command jsonb) returns jsonb language sql set search_path='' as $$select private.confirm_pdf_game(p_command)$$;
revoke all on function private.confirm_pdf_game(jsonb),public.confirm_pdf_game(jsonb) from public,anon,authenticated,service_role;
grant execute on function private.confirm_pdf_game(jsonb),public.confirm_pdf_game(jsonb) to authenticated;

-- The preview shows athletes as the public page does (nickname first) and a reopened review
-- keeps an athlete who has left the roster since.
do $patch$
declare d text;old_text text;new_text text;
begin
 d:=pg_get_functiondef('public.get_pdf_setup(uuid,uuid)'::regprocedure);
 for old_text,new_text in select * from (values
  ($a$select e.id,e.person_id,e.registration_id,e.jersey from public.roster_entries e where e.dispute_id=p_dispute_id and e.ended_at is null$a$,
   $b$select distinct on(e.person_id) e.id,e.person_id,e.registration_id,e.jersey from public.roster_entries e
   left join (select (m.value->>'rosterEntryId')::uuid id from public.pdf_reviews r cross join lateral jsonb_array_elements(r.document->'mappings') m(value) where r.source_id=p_source_id and r.dispute_id=p_dispute_id) linked on linked.id=e.id
   where e.dispute_id=p_dispute_id and (e.ended_at is null or linked.id is not null) order by e.person_id,(linked.id is not null) desc,e.started_at desc,e.id$b$),
  ($a$select p.id,p.name,private.pdf_name_tokens(p.name) tokens$a$,$b$select p.id,p.name,p.nickname,private.pdf_name_tokens(p.name) tokens$b$),
  ($a$select k.id,k.name,a.id entry_id$a$,$b$select k.id,k.name,k.nickname,a.id entry_id$b$),
  ($a$jsonb_build_object('id',c.id,'name',c.name,$a$,$b$jsonb_build_object('id',c.id,'name',c.name,'nickname',c.nickname,$b$)
 ) v(a,b) loop
  if (length(d)-length(replace(d,old_text,'')))/length(old_text)<>1 then raise exception 'pdf_confirmation: unexpected definition of get_pdf_setup';end if;
  d:=replace(d,old_text,new_text);
 end loop;
 execute d;
end$patch$;

-- Published games are hidden by RLS while the championship is private; the listing is not public.
create function private.pdf_source_published(p_source_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.admin_access a where a.user_id=(select auth.uid()) and a.enabled)
  and exists(select 1 from public.published_games p join private.game_publication_versions v on v.game_id=p.game_id and v.version=p.version where v.source_kind='pdf' and v.source_id=p_source_id)
$$;
revoke all on function private.pdf_source_published(uuid) from public,anon,authenticated,service_role;
grant execute on function private.pdf_source_published(uuid) to authenticated;
-- Same listing, now telling which documents already have their result published.
create or replace function public.list_pdf_sources(p_dispute_id uuid,p_offset integer default 0) returns jsonb language sql stable set search_path='' as $$
 with found as(select s.id,coalesce(r.saved_at,s.saved_at) as saved_at,private.pdf_source_published(s.id) published from public.pdf_sources s left join public.pdf_reviews r on r.source_id=s.id where coalesce(r.dispute_id,s.dispute_id)=p_dispute_id order by coalesce(r.saved_at,s.saved_at) desc,s.id limit 21 offset greatest(0,least(coalesce(p_offset,0),100000))),page as(select * from found order by saved_at desc,id limit 20)
 select jsonb_build_object('items',coalesce((select jsonb_agg(public.get_pdf_source(id)||jsonb_build_object('published',published) order by saved_at desc,id) from page),'[]'::jsonb),'hasMore',(select count(*)>20 from found))
$$;
