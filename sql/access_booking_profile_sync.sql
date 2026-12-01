-- Dados cadastrais são acessíveis apenas aos perfis autorizados para agendamentos.
create or replace function access_private.booking_youth_profile(p_youth_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare y public.young_people%rowtype;
begin
  perform access_private.assert_controller();
  select * into y from public.young_people where id=p_youth_id and status<>'excluido' and deleted_at is null;
  if y.id is null then raise exception 'Cadastro do jovem não encontrado.'; end if;
  return jsonb_build_object('id',y.id,'full_name',y.full_name,'birth_date',y.birth_date,'cpf',y.cpf,'phone',y.phone,'email',y.email,'neighborhood',y.neighborhood,'street',y.street);
end $$;
create or replace function public.access_booking_youth_profile(p_youth_id uuid)
returns jsonb language sql set search_path='' as $$ select access_private.booking_youth_profile(p_youth_id) $$;
revoke all on function public.access_booking_youth_profile(uuid) from public, anon;
grant execute on function public.access_booking_youth_profile(uuid) to authenticated;
revoke all on function access_private.booking_youth_profile(uuid) from public, anon;
grant execute on function access_private.booking_youth_profile(uuid) to authenticated;

create or replace function access_private.create_booking_profile_sync(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; result jsonb; yid uuid; y public.young_people%rowtype; sid uuid;
begin
  actor:=access_private.assert_controller();
  result:=access_private.create_booking_v2(p_payload);
  yid:=(result->>'youth_id')::uuid;
  select * into y from public.young_people where id=yid for update;
  update public.young_people set
    cpf=coalesce(nullif(btrim(cpf),''),nullif(btrim(p_payload->>'requester_cpf'),'')),
    phone=coalesce(nullif(btrim(phone),''),nullif(btrim(p_payload->>'requester_phone'),'')),
    email=coalesce(nullif(btrim(email),''),nullif(btrim(p_payload->>'requester_email'),'')),
    neighborhood=coalesce(nullif(btrim(neighborhood),''),nullif(btrim(p_payload->>'requester_neighborhood'),'')),
    street=coalesce(nullif(btrim(street),''),nullif(btrim(p_payload->>'requester_address'),'')),
    updated_at=now() where id=yid returning * into y;
  sid:=app_private.refresh_initial_form_from_youth(yid,actor);
  update public.methodology_form_submissions set incomplete_fields=array_remove(array_remove(array_remove(array_remove(array_remove(coalesce(incomplete_fields,'{}'::text[]), case when nullif(btrim(y.cpf),'') is not null then 'cpf' end),case when nullif(btrim(y.phone),'') is not null then 'phone' end),case when nullif(btrim(y.email),'') is not null then 'email' end),case when nullif(btrim(y.neighborhood),'') is not null then 'neighborhood' end),case when nullif(btrim(y.street),'') is not null then 'street' end) where id=sid;
  update public.young_people set initial_form_pending_fields=(select incomplete_fields from public.methodology_form_submissions where id=sid) where id=yid;
  perform access_private.audit(actor,'cadastro_complementado_agendamento','youth',yid,null,jsonb_build_object('booking_id',result->>'id'),null);
  return result;
end $$;
create or replace function public.access_create_booking_profile_sync(p_payload jsonb)
returns jsonb language sql set search_path='' as $$ select access_private.create_booking_profile_sync(p_payload) $$;
revoke all on function public.access_create_booking_profile_sync(jsonb) from public, anon;
grant execute on function public.access_create_booking_profile_sync(jsonb) to authenticated;
revoke all on function access_private.create_booking_profile_sync(jsonb) from public, anon;
grant execute on function access_private.create_booking_profile_sync(jsonb) to authenticated;
