-- Cadastro inicial único e registro técnico simplificado. Registros antigos intactos.
alter table public.technical_service_youth
  add column if not exists initial_form_submission_id uuid references public.methodology_form_submissions(id) on delete set null,
  add column if not exists previous_service_id uuid references public.technical_service_records(id) on delete set null,
  add column if not exists registry_kind text check (registry_kind in ('primeiro_acesso','acompanhamento')),
  add column if not exists registry_referrals text[] not null default '{}',
  add column if not exists registry_mse_status text check (registry_mse_status in ('Egresso','Em cumprimento','Não se aplica'));
update public.technical_service_youth l set initial_form_submission_id=y.initial_form_submission_id
from public.young_people y where y.id=l.youth_id and l.initial_form_submission_id is null and y.initial_form_submission_id is not null;

create table if not exists public.technical_service_physical_attachments (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null, youth_id uuid not null,
  filename text not null check (char_length(filename) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
  file_bytes bytea not null check (octet_length(file_bytes) between 1 and 4194304),
  created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
  foreign key(service_id,youth_id) references public.technical_service_youth(service_id,youth_id) on delete cascade
);
alter table public.technical_service_physical_attachments enable row level security;
revoke all on public.technical_service_physical_attachments from public,anon,authenticated;
grant select,insert on public.technical_service_physical_attachments to authenticated;
create policy technical_physical_read on public.technical_service_physical_attachments for select to authenticated
using (app_private.is_active_staff() and app_private.has_any_role(array['assistente_social','psicologo','terapeuta_ocupacional','coordenacao_geral']));
create policy technical_physical_insert on public.technical_service_physical_attachments for insert to authenticated
with check (created_by=auth.uid() and app_private.is_active_staff() and app_private.has_any_role(array['assistente_social','psicologo','terapeuta_ocupacional']));
create index if not exists technical_physical_service_idx on public.technical_service_physical_attachments(service_id,youth_id);

create or replace function public.save_technical_service_registry(p_record jsonb,p_youth_ids uuid[],p_professional_ids uuid[],p_registry jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_service uuid; v_youth uuid; v_initial uuid; v_previous uuid; v_requested uuid;
  v_entry jsonb; v_file jsonb; v_bytes bytea; v_total bigint:=0;
  v_kind text; v_label text; v_status text:=coalesce(p_record->>'status','realizado');
  v_type text:=p_record->>'program_type'; v_date date:=(p_record->>'service_date')::date;
  v_referrals text[]; v_mse text;
begin
  if auth.uid() is null or not app_private.is_active_staff() or not app_private.has_any_role(array['assistente_social','psicologo','terapeuta_ocupacional']) then raise exception 'Acesso técnico não autorizado'; end if;
  if v_type is null or v_type not in ('pvida','ptrampo','outras-demandas') then raise exception 'Selecione PVida, PTrampo ou Outras Demandas'; end if;
  if v_date is null or v_status not in ('realizado','em_acompanhamento','encaminhado') then raise exception 'Data ou situação inválida'; end if;
  if coalesce(cardinality(p_youth_ids),0)=0 or coalesce(cardinality(p_professional_ids),0)=0 then raise exception 'Informe jovem e técnico responsável'; end if;
  if coalesce(p_record->>'service_type','individual')='individual' and cardinality(p_youth_ids)<>1 then raise exception 'Atendimento individual deve ter um único jovem'; end if;
  if jsonb_typeof(p_registry) is distinct from 'array' then raise exception 'Registro inválido'; end if;
  if jsonb_array_length(p_registry)<>cardinality(p_youth_ids) or exists(select 1 from unnest(p_youth_ids) y where (select count(*) from jsonb_array_elements(p_registry) d where d->>'youth_id'=y::text)<>1) then raise exception 'Registro nominal incompatível'; end if;
  if exists(select 1 from unnest(p_professional_ids) x where not exists(select 1 from public.profiles p where p.id=x and p.active and p.role::text in ('assistente_social','psicologo','terapeuta_ocupacional','coordenacao_geral'))) then raise exception 'Técnico inválido'; end if;
  v_label:=case v_type when 'pvida' then 'PVida' when 'ptrampo' then 'PTrampo' else 'Outras Demandas' end;
  insert into public.technical_service_records(service_date,service_type,program_type,reason,summary,status,duration_hours,created_by)
  values(v_date,coalesce(p_record->>'service_type','individual'),v_type,coalesce(nullif(btrim(p_record->>'reason'),''),'Atendimento da equipe técnica'),nullif(p_record->>'summary',''),v_status,nullif(p_record->>'duration_hours','')::numeric,auth.uid()) returning id into v_service;
  insert into public.technical_service_professionals(service_id,professional_id,responsibility)
    select v_service,x,'Técnico responsável' from (select distinct unnest(p_professional_ids) x) q;
  for v_youth in select distinct unnest(p_youth_ids) loop
    select y.initial_form_submission_id into v_initial from public.young_people y join public.methodology_form_submissions f on f.id=y.initial_form_submission_id and f.youth_id=y.id and f.form_slug='formulario-inicial' and f.deleted_at is null where y.id=v_youth and y.deleted_at is null;
    if v_initial is null then raise exception 'Preencha o Formulário Inicial do jovem antes de registrar o atendimento'; end if;
    select d into v_entry from jsonb_array_elements(p_registry) d where d->>'youth_id'=v_youth::text;
    v_requested:=nullif(v_entry->>'previous_service_id','')::uuid;
    v_previous:=null;
    if v_requested is not null then
      select s.id into v_previous from public.technical_service_records s join public.technical_service_youth l on l.service_id=s.id where s.id=v_requested and l.youth_id=v_youth and s.status<>'cancelado' and s.service_date<=v_date and s.program_type in ('pvida','ptrampo','outras-demandas');
      if v_previous is null then raise exception 'Atendimento anterior incompatível com o jovem ou a data'; end if;
    else
      select s.id into v_previous from public.technical_service_records s join public.technical_service_youth l on l.service_id=s.id where l.youth_id=v_youth and s.id<>v_service and s.status<>'cancelado' and s.service_date<=v_date and s.program_type in ('pvida','ptrampo','outras-demandas') order by s.service_date desc,s.created_at desc,s.id desc limit 1;
    end if;
    v_kind:=case when v_previous is null and v_entry->>'initial_created'='true' then 'primeiro_acesso' else 'acompanhamento' end;
    select coalesce(array_agg(distinct x),'{}') into v_referrals from jsonb_array_elements_text(coalesce(v_entry->'referrals','[]'::jsonb)) x;
    if not v_referrals <@ array['job','internship','mei','social','education','health','other']::text[] then raise exception 'Encaminhamento inválido'; end if;
    v_mse:=nullif(v_entry->>'mse_status','');
    insert into public.technical_service_youth(service_id,youth_id,initial_form_submission_id,previous_service_id,registry_kind,registry_referrals,registry_mse_status)
    values(v_service,v_youth,v_initial,v_previous,v_kind,v_referrals,v_mse);
    for v_file in select * from jsonb_array_elements(coalesce(v_entry->'attachments','[]'::jsonb)) loop
      if length(coalesce(v_file->>'base64',''))>5592408 then raise exception 'Arquivo excede 4 MB'; end if;
      v_bytes:=decode(v_file->>'base64','base64'); v_total:=v_total+octet_length(v_bytes);
      if v_total>8388608 then raise exception 'Anexos excedem 8 MB por atendimento'; end if;
      insert into public.technical_service_physical_attachments(service_id,youth_id,filename,mime_type,file_bytes)
      values(v_service,v_youth,v_file->>'filename',v_file->>'mime_type',v_bytes);
    end loop;
    insert into public.service_records(youth_id,service_date,category,description,status)
    values(v_youth,v_date,v_label,'Atendimento realizado pela Equipe Técnica',v_status);
    insert into public.journey_events(youth_id,event_type,title,details,visibility,event_date,source_type,source_id,created_by)
    values(v_youth,'atendimento',v_label,case when v_kind='primeiro_acesso' then 'Primeiro atendimento técnico vinculado ao Formulário Inicial' else 'Acompanhamento complementar vinculado ao Formulário Inicial' end,'technical',v_date::timestamp at time zone 'America/Sao_Paulo','technical_service_records',v_service,auth.uid());
  end loop;
  return jsonb_build_object('id',v_service);
end $$;
revoke all on function public.save_technical_service_registry(jsonb,uuid[],uuid[],jsonb) from public,anon;
grant execute on function public.save_technical_service_registry(jsonb,uuid[],uuid[],jsonb) to authenticated;

-- One row per indicator, date and activity/source. Never return participants' identities.
create or replace function public.dashboard_monthly_action_rows(p_month date)
returns table(metric text, day date, action text, quantity bigint)
language sql stable security invoker set search_path='' as $report$
with bounds as (select date_trunc('month',p_month)::date lo,(date_trunc('month',p_month)+interval '1 month')::date hi),
w as (select j->>'id' wid,j->>'name' title,(j->>'active')::boolean active,j->>'location_type' loc,(j->>'is_labpoca')::boolean lab from bounds b cross join lateral public.list_workshops_for_month(b.lo) j),
attendance as (
 select a.workshop_id,a.session_id,a.attendance_date d,a.youth_id person from public.attendance a,bounds where a.present and a.attendance_date>=lo and a.attendance_date<hi
 union select g.workshop_id,g.session_id,g.participation_date,coalesce(p.linked_youth_id,g.provisional_person_id) from public.workshop_guest_participations g left join public.provisional_people p on p.id=g.provisional_person_id,bounds where g.participation_date>=lo and g.participation_date<hi
), wr as (
 select a.*,w.title,w.active,coalesce(s.location_type,w.loc) loc,w.lab from attendance a join w on wid=a.workshop_id::text left join public.workshop_sessions s on s.id=a.session_id left join public.workshop_calendar c on c.id=s.calendar_entry_id where c.status is distinct from 'cancelada'
), tech as (
 select t.*,p.title,p.linked_action_types,p.location_type,e.id execution_id,coalesce(e.execution_date,t.service_date) d from public.technical_service_records t left join public.technical_action_executions e on e.service_record_id=t.id left join public.technical_action_plans p on p.id=e.plan_id,bounds
 where coalesce(e.execution_date,t.service_date)>=lo and coalesce(e.execution_date,t.service_date)<hi and t.status in ('realizado','em_acompanhamento','encaminhado') and coalesce(e.execution_status,'realizada') in ('realizada','parcial')
), tp as (
 select t.*,u.person from tech t cross join lateral (
 select a.youth_id person from public.technical_action_attendance a where a.execution_id=t.execution_id and a.present
 union select y.youth_id from public.technical_service_youth y where y.service_id=t.id and not exists(select 1 from public.technical_action_attendance a where a.execution_id=t.execution_id)
 ) u
), cf as (
 select a.attendance_date d,c.title,c.program_metric_links links,c.location_type loc,a.source_workshop_attendance_id origin from public.cfdh_attendance a join public.cfdh_actions c on c.id=a.action_id,bounds where a.present and a.attendance_date>=lo and a.attendance_date<hi and c.execution_status not in ('cancelada','cancelado')
), ed as (
 select e.* from public.educator_records e,bounds where record_date>=lo and record_date<hi
), forms as (
 select f.*,coalesce(t.service_date,case when f.payload->>'_service_date' ~ '^\d{4}-\d{2}-\d{2}$' then (f.payload->>'_service_date')::date end,(f.submitted_at at time zone 'America/Sao_Paulo')::date) d from public.methodology_form_submissions f left join public.technical_service_records t on f.source_type='technical_service_records' and f.source_id=t.id where f.form_slug in ('pvida','outras-demandas','ptrampo','acompanhamento') and f.deleted_at is null and f.record_state is distinct from 'draft' and t.status is distinct from 'cancelado'
), fm as (select f.* from forms f,bounds where d>=lo and d<hi),
dest(key,val,field,otherfield) as (values ('social','Assistência Social','external_social','social_service'),('education','Educação','external_education','education_service'),('health','Saúde','external_health','health_service'),('other','Outro','external_other','other_service'),('other','Cultura','external_culture','culture_service'),('job','Emprego',null,null),('internship','Estágio',null,null),('mei','MEI',null,null)),
form_refs as (
 select distinct k.key,f.d,coalesce(f.source_id,f.id) origin,f.youth_id from fm f cross join dest k where
 exists(select 1 from (values(f.payload->'work_referrals'),(f.payload->'first_referrals'),(f.payload->'referrals')) v(j) where v.j ? k.val or v.j=to_jsonb(k.val))
 or exists(select 1 from (values(f.payload->>k.field),(f.payload->>k.otherfield),(case when k.key='education' then f.payload->>'education_referrals' end)) v(s) where trim(coalesce(s,''))<>'' and lower(trim(s)) not in ('não','nenhum','não se aplica','não houve encaminhamento','-'))
 or (k.key='education' and f.payload->'first_actions' ? 'Rede de Ensino (Educação formal)')
), registry_refs as (
 select distinct k.key,t.d,t.id origin,l.youth_id from tech t join public.technical_service_youth l on l.service_id=t.id cross join lateral unnest(l.registry_referrals) k(key)
), all_mse as (
 select youth_id,d,payload->>'mse_status' status,submitted_at,id from fm where youth_id is not null and payload->>'mse_status' in ('Egresso','Em cumprimento','Não se aplica')
 union all select l.youth_id,t.d,l.registry_mse_status,t.created_at,t.id from tech t join public.technical_service_youth l on l.service_id=t.id where l.registry_mse_status is not null
), mse as (
 select distinct on(youth_id) youth_id,d,status from all_mse order by youth_id,d desc,submitted_at desc,id desc
), raw(k,d,label,n) as (
 select k,d,'Oficina · '||title,1 from wr cross join lateral (values ('workshops',active),('external',loc='Externa'),('lab',lab or loc='LABPoca')) v(k,yes) where yes
 union all select k,d,coalesce('Ação técnica · '||title,'Atendimento técnico · '||program_type),1 from tp cross join lateral (values (program_type,true),('shows',linked_action_types @> '[{"type":"mostra_profissoes"}]'),('external',location_type='atividade_externa' or linked_action_types @> '[{"type":"passeio"}]'),('benefit_activity',linked_action_types @> '[{"type":"atendimento_beneficio"}]'),('internship_activity',title ~* 'CIEE' and title ~* 'estágio'),('cfdh',linked_action_types @> '[{"type":"cfdh"}]')) v(k,yes) where yes and k in ('ptrampo','pvida','outras-demandas','shows','external','cfdh','benefit_activity','internship_activity')
 union all select k,d,'CFDH · '||coalesce(title,'Ação'),1 from cf cross join lateral (values ('cfdh',true),('pvida',links @> '[{"program":"pvida"}]'),('ptrampo',links @> '[{"program":"ptrampo"}]'),('shows',links @> '[{"program":"mostra_profissoes"}]' or links @> '[{"program":"mostra_crj"}]'),('lab',origin is null and (loc='LABPoca' or links @> '[{"program":"labpoca"}]')),('external',origin is null and (loc='Externa' or links @> '[{"program":"passeio_cultural"}]'))) v(k,yes) where yes
 union all select k,record_date,'Educadores · '||coalesce(title,record_type),coalesce(nullif(participants_count,0),case when coalesce(youth_id,provisional_person_id) is not null then 1 else participants_count end) from ed cross join lateral (values ('shows',record_type='mostra' or (record_type in ('passeio_visita','atividade_externa','evento_programacao') and title ~* '\mmostra\M')),('external',record_type in ('atividade_externa','passeio_visita')),('lab',record_type='trampo_labpoca' and workshop_id is null)) v(k,yes) where yes
 union all select 'other_activity',t.d,'Equipe técnica · '||t.program_type,1 from tp t where t.program_type not in ('pvida','ptrampo')
 union all select 'other_activity',record_date,'Educadores · '||record_type,coalesce(participants_count,case when coalesce(youth_id,provisional_person_id) is not null then 1 end) from ed where record_type not in ('mostra','atividade_externa','passeio_visita','trampo_labpoca','acompanhamento_oficina')
 union all select case when lower(trim(mapping_location_type)) in ('externa','externo','território') then 'external' else 'other_activity' end,collection_date,'Articulação · levantamento de demanda',coalesce(participant_count,case when young_person_id is not null then 1 end) from public.articulation_demand_records,bounds where collection_date>=lo and collection_date<hi and record_state is distinct from 'draft'
 union all select 'shows',scheduled_date,'Mostra Semestral · '||title,participants_count from public.professional_showcases,bounds where scheduled_date>=lo and scheduled_date<hi and status='realizada'
 union all select 'benefits',benefit_date,'Benefícios · concessão registrada',1 from public.benefits,bounds where benefit_date>=lo and benefit_date<hi and youth_id is not null
 union all select 'lab',l.list_date,'Recepção · uso iniciado no LABPoca',1 from public.access_presence_records r join public.access_daily_lists l on l.id=r.list_id,bounds where l.list_date>=lo and l.list_date<hi and exists(select 1 from public.access_presence_rooms room join public.access_resources res on res.id=room.room_id where room.presence_id=r.id and res.code='labpoca' and room.started_at is not null)
 union all select 'free',l.list_date,'Recepção · lista de uso livre',1 from public.access_presence_records r join public.access_daily_lists l on l.id=r.list_id,bounds where l.list_date>=lo and l.list_date<hi
 union all select key,d,'Equipe técnica · encaminhamento registrado em formulário',1 from (select * from form_refs union select * from registry_refs) refs
 union all select case lower(trim(area)) when 'emprego' then 'job' when 'estágio' then 'internship' when 'mei' then 'mei' when 'assistência social' then 'social' when 'educação' then 'education' when 'saúde' then 'health' else 'other' end,referral_date,'Encaminhamentos · registro formal',1 from public.referrals,bounds where referral_date>=lo and referral_date<hi and coalesce(status,'') not in ('cancelado','cancelada')
 union all select case status when 'Egresso' then 'former' else 'measure' end,d,'Acompanhamento · situação declarada',1 from mse where status<>'Não se aplica'
) select k,d,label,sum(n)::bigint from raw group by k,d,label order by k,d,label
$report$;
revoke all on function public.dashboard_monthly_action_rows(date) from public,anon;
grant execute on function public.dashboard_monthly_action_rows(date) to authenticated;

-- Institutional supervisors may inspect totals across teams. Other profiles retain row-level visibility.
create or replace function public.dashboard_monthly_institutional(p_month date)
returns table(metric text, day date, action text, quantity bigint)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and active and role in ('coordenacao_geral','monitoramento')) then
   raise exception 'Acesso institucional restrito' using errcode='42501';
 end if;
 return query select r.* from public.dashboard_monthly_action_rows(p_month) r;
end $$;
revoke all on function public.dashboard_monthly_institutional(date) from public,anon;
grant execute on function public.dashboard_monthly_institutional(date) to authenticated;
