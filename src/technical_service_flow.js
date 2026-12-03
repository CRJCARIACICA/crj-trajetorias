import { apiMode, supabaseClient, getSession, createTechnicalService, createYouth, getYouth, updateYouth, saveFormSubmission } from './api.js?v=20261004-2';
import { canRegisterTechnicalService } from './permissions.js?v=20261026-technical-service1';
import { FORM_MAP } from './forms.js?v=20261003-6';

const TECH_ROLES=new Set(['assistente_social','psicologo','terapeuta_ocupacional']);
const PROGRAMS={
  pvida:'PVida',
  ptrampo:'PTrampo',
  'outras-demandas':'Outras Demandas'
};
const ROLE_LABELS={
  coordenacao_geral:'Coordenação Geral',
  assistente_social:'Assistente Social',
  psicologo:'Psicólogo(a)',
  terapeuta_ocupacional:'Terapeuta Ocupacional'
};
let me=null;
let opening=false;
let autoKey='';
let autoTimer=null;

const esc=(v='')=>String(v??'').replace(/[&<>'\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','\"':'&quot;'}[c]));
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const digits=v=>String(v||'').replace(/\D/g,'');
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function c(){if(apiMode()!=='live')throw new Error('Banco ainda não conectado.');return supabaseClient()}
function canWrite(){return canRegisterTechnicalService(me)}
function route(){const raw=(location.hash||'#dashboard').slice(1),[path,q='']=raw.split('?');return {parts:path.split('/').filter(Boolean),params:new URLSearchParams(q)}}
function currentYouthId(){const r=route();return r.parts[0]==='jovem'?r.parts[1]||'':''}
function technicalRoute(){return route().parts[0]==='equipe-tecnica'}
function monthParam(){return route().params.get('month')||today().slice(0,7)}
function toast(message,type='success'){const e=document.createElement('div');e.className=`pill ${type}`;e.textContent=message;Object.assign(e.style,{position:'fixed',right:'20px',bottom:'20px',zIndex:'2147483646',padding:'12px 16px',boxShadow:'0 10px 35px rgba(0,0,0,.2)'});document.body.appendChild(e);setTimeout(()=>e.remove(),3400)}

async function resolveProfile(){
  // getSession consulta profiles; nunca reutilizar a função de outra sessão.
  me=null;
  const session=await getSession();
  me=session?.user||null;
  return me;
}

function injectStyle(){
  if(document.querySelector('#technical-service-flow-style'))return;
  const s=document.createElement('style');s.id='technical-service-flow-style';s.textContent=`
  .tsf-bg{position:fixed;inset:0;z-index:2147483500;background:rgba(6,22,25,.64);display:grid;place-items:center;padding:14px}
  .tsf-modal{width:min(980px,98vw);max-height:96vh;overflow:auto;background:#fff;border-radius:18px;box-shadow:0 30px 90px rgba(0,0,0,.35)}
  .tsf-head{position:sticky;top:0;z-index:4;background:#fff;border-bottom:1px solid var(--line,#e1e8e5);display:flex;justify-content:space-between;gap:12px;align-items:flex-start;padding:16px 18px}
  .tsf-head h3{margin:0}.tsf-head p{margin:4px 0 0}.tsf-close{border:0;background:transparent;font-size:26px;cursor:pointer}
  .tsf-body{padding:18px}.tsf-actions{position:sticky;bottom:0;background:#fff;border-top:1px solid var(--line,#e1e8e5);padding:13px 18px;display:flex;justify-content:flex-end;gap:8px;z-index:4}
  .tsf-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.tsf-section{border:1px solid var(--line,#dfe7e5);border-radius:13px;padding:13px;background:#fbfdfc;margin:12px 0}
  .tsf-search{position:relative}.tsf-results{margin-top:5px;max-height:280px;overflow:auto;border:1px solid var(--line,#dfe7e5);border-radius:12px;background:#fff}.tsf-results.hidden{display:none}
  .tsf-result{width:100%;border:0;border-bottom:1px solid var(--line,#edf1ef);background:#fff;padding:11px 12px;text-align:left;cursor:pointer;display:grid;gap:3px}.tsf-result:last-child{border-bottom:0}.tsf-result:hover{background:#f0f7f5}.tsf-result b{font-size:12px}.tsf-result span{font-size:10px;color:var(--muted,#687671)}
  .tsf-selected-list{display:grid;gap:7px;margin-top:8px}.tsf-selected{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center;border:1px solid #b7d8d0;background:#f2fbf8;border-radius:11px;padding:10px}.tsf-selected b{font-size:12px}.tsf-selected small{display:block;color:var(--muted,#687671);margin-top:2px}.tsf-selected button{border:0;background:transparent;color:var(--brand,#176b5a);cursor:pointer;text-decoration:underline}
  .tsf-identification{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px}.tsf-identification>div{border:1px solid var(--line,#e1e8e5);border-radius:9px;padding:8px;background:#fff}.tsf-identification small{display:block;color:var(--muted,#687671);font-size:10px}.tsf-identification b{font-size:12px}
  .tsf-techs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.tsf-tech{display:flex;gap:8px;align-items:flex-start;border:1px solid var(--line,#e1e8e5);border-radius:10px;padding:9px;background:#fff}.tsf-tech small{display:block;color:var(--muted,#687671)}
  .tsf-empty{padding:15px;text-align:center;color:var(--muted,#687671);font-size:11px}
  .tsf-annex{margin:12px 0;border:1px solid #dce8e3;border-radius:12px;padding:12px;background:#fff}
  .tsf-annex summary{cursor:pointer;font-weight:700}.tsf-annex h4{margin:9px 0}
  .tsf-field-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .tsf-field-grid .wide{grid-column:1/-1}.tsf-options{display:flex;flex-wrap:wrap;gap:8px}
  .tsf-options label{display:flex;gap:5px;align-items:center;font-size:12px}
  .tsf-registration[hidden],.tsf-documents:empty{display:none}
  @media(max-width:760px){.tsf-grid,.tsf-identification,.tsf-techs,.tsf-field-grid{grid-template-columns:1fr}.tsf-bg{padding:4px}.tsf-modal{width:100%;max-height:99vh}}
  `;document.head.appendChild(s);
}

async function loadPeopleAndTeam(){
  const client=c();
  const [yq,tq]=await Promise.all([
    client.from('young_people').select('id,full_name,preferred_name,neighborhood,cpf,birth_date,reference_person,reference_phone,phone,email,status,initial_form_status,initial_form_submission_id').order('full_name'),
    client.from('profiles').select('id,display_name,role,team,active').eq('active',true).order('display_name')
  ]);
  if(yq.error)throw yq.error;if(tq.error)throw tq.error;
  return {youth:yq.data||[],techs:(tq.data||[]).filter(x=>TECH_ROLES.has(x.role)||x.role==='coordenacao_geral')};
}

function personSearchText(y){return norm([y.full_name,y.preferred_name,y.neighborhood,digits(y.cpf)].filter(Boolean).join(' '))}
function resultHtml(y){
  const cpfLast=digits(y.cpf).slice(-4)||'----';
  return `<button type="button" class="tsf-result" data-tsf-person="${esc(y.id)}"><b>${esc(y.full_name||'Nome não informado')}</b><span>Apelido / nome preferido: ${esc(y.preferred_name||'não informado')} · Bairro: ${esc(y.neighborhood||'não informado')} · CPF final ${esc(cpfLast)}</span></button>`;
}
function selectedHtml(y){
  const cpfLast=digits(y.cpf).slice(-4)||'----';
  return `<div class="tsf-selected" data-tsf-selected="${esc(y.id)}"><div><b>${esc(y.full_name||'Nome não informado')}</b><small>Apelido / nome preferido: ${esc(y.preferred_name||'não informado')} · Bairro: ${esc(y.neighborhood||'não informado')} · CPF final ${esc(cpfLast)}</small></div><button type="button" data-tsf-remove="${esc(y.id)}">trocar/remover</button></div>`;
}
function identificationHtml(y){
  if(!y)return '<div class="tsf-empty">Selecione um jovem para vincular este atendimento à trajetória.</div>';
  return `<div class="tsf-identification"><div><small>Nome completo</small><b>${esc(y.full_name||'—')}</b></div><div><small>Apelido / nome preferido</small><b>${esc(y.preferred_name||'—')}</b></div><div><small>Bairro</small><b>${esc(y.neighborhood||'—')}</b></div><div><small>Data de nascimento</small><b>${esc(y.birth_date||'—')}</b></div></div>`;
}

function annexField(f,value,prefix){
  const vals=Array.isArray(value)?value:(value==null||value===''?[]:[String(value)]);
  const attr=`data-tsf-field="${esc(f.key)}" data-tsf-prefix="${esc(prefix)}"`;
  if(f.type==='multiselect'){
    return `<div class="field wide" ${attr}><label>${esc(f.label)}</label><div class="tsf-options">${(f.options||[]).map(o=>`<label><input type="checkbox" value="${esc(o)}" ${vals.includes(o)?'checked':''}> ${esc(o)}</label>`).join('')}</div></div>`;
  }
  if(f.type==='select'){
    return `<div class="field" ${attr}><label>${esc(f.label)}</label><select><option value="">Selecione</option>${(f.options||[]).map(o=>`<option value="${esc(o)}" ${vals.includes(o)?'selected':''}>${esc(o)}</option>`).join('')}</select></div>`;
  }
  if(f.type==='textarea')return `<div class="field wide" ${attr}><label>${esc(f.label)}</label><textarea>${esc(value||'')}</textarea></div>`;
  return `<div class="field" ${attr}><label>${esc(f.label)}</label><input class="input" type="${esc(f.type||'text')}" value="${esc(value??'')}"></div>`;
}
function annexSections(def,values,prefix){
  return (def?.sections||[]).map(section=>`<section><h4>${esc(section.title)}</h4><div class="tsf-field-grid">${(section.fields||[]).map(f=>annexField(f,values?.[f.key],prefix)).join('')}</div></section>`).join('');
}
function readAnnex(container,prefix){
  const result={};
  container.querySelectorAll('[data-tsf-field]').forEach(box=>{
    if(box.dataset.tsfPrefix!==prefix)return;
    const inputs=box.querySelectorAll('input[type="checkbox"]');
    if(inputs.length){result[box.dataset.tsfField]=[...inputs].filter(x=>x.checked).map(x=>x.value);return}
    const el=box.querySelector('input,select,textarea');
    if(el){let value=String(el.value||'').trim();if(el.type==='number')value=value===''?null:Number(value);result[box.dataset.tsfField]=value}
  });
  return result;
}
function identityValues(y){return {full_name:y.full_name||'',preferred_name:y.preferred_name||'',birth_date:y.birth_date||'',cpf:y.cpf||'',reference_person:y.reference_person||'',reference_phone:y.reference_phone||''}}

function clearNewServiceParams(){
  const r=route();if(r.parts[0]!=='equipe-tecnica')return;
  r.params.delete('new');r.params.delete('youth');r.params.delete('return_youth');r.params.delete('program');
  const q=r.params.toString();
  history.replaceState(null,'','#equipe-tecnica'+(q?'?'+q:''));
}

export async function openTechnicalService({initialYouthId='',returnYouthId='',initialProgram='',followupServiceId='' }={}){
  if(opening||document.querySelector('#technical-service-flow-modal'))return false;
  opening=true;
  const entryHash=location.hash;
  try{
    await resolveProfile();
    if(!canWrite())throw new Error('Seu perfil não possui permissão para abrir atendimento da Equipe Técnica.');
    const {youth,techs}=await loadPeopleAndTeam();
    if(location.hash!==entryHash)return false;
    const byId=new Map(youth.map(y=>[y.id,y]));
    const selected=new Set();
    if(initialYouthId&&byId.has(initialYouthId))selected.add(initialYouthId);
    const program=PROGRAMS[initialProgram]?initialProgram:'';
    const initialCreated=new Set(), registryDrafts=new Map();
    document.querySelector('#technical-service-flow-modal')?.remove();
    const bg=document.createElement('div');bg.id='technical-service-flow-modal';bg.className='tsf-bg';
    bg.innerHTML=`<div class="tsf-modal"><div class="tsf-head"><div><h3>Novo atendimento da Equipe Técnica</h3><p class="muted">O registro será associado automaticamente à trajetória do jovem selecionado.</p></div><button type="button" class="tsf-close" data-tsf-close>×</button></div><form id="technical-service-unified-form"><div class="tsf-body"><div class="notice info"><b>Registro técnico simplificado.</b><br>O Formulário Inicial é único. Preencha a ficha técnica em papel e registre aqui o atendimento, com digitalização opcional.</div><div class="tsf-grid" style="margin-top:12px"><div class="field"><label>Data do atendimento</label><input class="input" type="date" name="service_date" value="${today()}" required></div><div class="field"><label>Modalidade</label><select name="service_type" required><option value="individual">Individual</option><option value="coletivo">Coletivo</option></select></div></div><div class="field"><label>Duração do atendimento (horas)</label><input class="input" type="number" min="0" step="0.25" name="duration_hours" placeholder="Ex.: 1,5"></div><div class="field"><label>Tipo de atendimento</label><select name="program_type" required><option value="">Selecione o tipo de atendimento</option>${Object.entries(PROGRAMS).map(([k,v])=>`<option value="${k}" ${program===k?'selected':''}>${esc(v)}</option>`).join('')}</select><small>Mesmos tipos utilizados na Área da Equipe Técnica.</small></div><div class="tsf-section"><h4 style="margin:0 0 8px">Jovem(ns) atendido(s)</h4><div class="field tsf-search"><label>Buscar por CPF ou nome</label><input class="input" type="search" data-tsf-search autocomplete="off" placeholder="Digite nome, apelido ou CPF"><div class="tsf-results hidden" data-tsf-results></div></div><div class="actions" style="margin-top:8px"><button type="button" class="btn secondary" data-tsf-new-person>+ Cadastrar jovem pelo Formulário Inicial</button></div><div class="tsf-registration tsf-annex" data-tsf-registration hidden><h4>Anexo 1 · Formulário Inicial</h4><p class="muted">Preencha o cadastro e adicione o jovem a este atendimento.</p><div data-tsf-initial-fields></div><button type="button" class="btn secondary" data-tsf-create-person>Salvar cadastro e selecionar</button></div><div class="tsf-selected-list" data-tsf-selected-list></div><div data-tsf-identification></div></div><div class="tsf-documents" data-tsf-documents></div><div class="tsf-section"><h4 style="margin:0 0 8px">Técnico(s) responsável(is)</h4><div class="tsf-techs">${techs.map(p=>`<label class="tsf-tech"><input type="checkbox" name="professional_ids" value="${esc(p.id)}" ${p.id===me.id?'checked':''}><span><b>${esc(p.display_name)}</b><small>${esc(ROLE_LABELS[p.role]||p.role)}</small></span></label>`).join('')||'<div class="tsf-empty">Nenhum técnico ativo disponível.</div>'}</div></div><div class="field"><label>Motivo do atendimento (opcional)</label><input class="input" name="reason" placeholder="Ex.: orientação familiar, demanda escolar, PTrampo..."></div><div class="field"><label>Resumo técnico interno / evolução</label><textarea name="summary"></textarea><small>Opcional. Conteúdo restrito à equipe autorizada.</small></div><div class="field"><label>Situação</label><select name="status"><option value="realizado">Realizado</option><option value="em_acompanhamento">Em acompanhamento</option><option value="encaminhado">Encaminhado</option></select></div></div><div class="tsf-actions"><button class="btn secondary" type="button" data-tsf-close>Cancelar</button><button class="btn primary" type="submit">Salvar atendimento</button></div></form></div>`;
    document.body.appendChild(bg);
    clearNewServiceParams();
    const form=bg.querySelector('#technical-service-unified-form'),search=bg.querySelector('[data-tsf-search]'),results=bg.querySelector('[data-tsf-results]'),selectedList=bg.querySelector('[data-tsf-selected-list]'),identity=bg.querySelector('[data-tsf-identification]'),serviceType=form.querySelector('[name="service_type"]'),programSelect=form.querySelector('[name="program_type"]'),docRoot=bg.querySelector('[data-tsf-documents]');

    const draftFor=id=>{if(!registryDrafts.has(id))registryDrafts.set(id,{files:[],referrals:[],mse_status:''});return registryDrafts.get(id)};
    const referralOptions={job:'Emprego',internship:'Estágio',mei:'MEI',social:'Assistência social',education:'Educação',health:'Saúde',other:'Outros'};
    const drawDocuments=()=>{
      docRoot.innerHTML=[...selected].map(id=>{
        const person=byId.get(id),d=draftFor(id);
        if(!person.initial_form_submission_id)return `<section class="tsf-annex" data-tsf-registry="${esc(id)}"><h4>${esc(person.full_name)}</h4><p>Formulário Inicial ainda não vinculado. Preencha uma única vez.</p><button class="btn secondary" type="button" data-tsf-complete-initial>Preencher Formulário Inicial</button><div data-tsf-existing-initial></div></section>`;
        return `<section class="tsf-annex" data-tsf-registry="${esc(id)}"><h4>${esc(person.full_name)} · ${initialCreated.has(id)?'Primeiro acesso':'Acompanhamento complementar'}</h4><p class="muted">Formulário Inicial já vinculado${person.initial_form_status==='provisorio'?' (cadastro provisório; pendências podem ser completadas na trajetória)':''}. Não será gerada outra ficha técnica.</p><label>Ficha física digitalizada (opcional) <input class="input" type="file" data-tsf-files accept="application/pdf,image/jpeg,image/png,image/webp" multiple></label><small data-tsf-files-label>${esc(d.files.map(f=>f.name).join(', ')||'PDF, JPEG, PNG ou WEBP — até 4 MB por arquivo e 8 MB no atendimento.')}</small><button type="button" class="btn secondary" data-tsf-clear-files ${d.files.length?'':'hidden'}>Remover anexos</button><details><summary>Indicadores complementares (opcional)</summary><p class="muted">Marque somente encaminhamentos realizados.</p><div class="tsf-options">${Object.entries(referralOptions).map(([k,v])=>`<label><input type="checkbox" data-tsf-referral value="${k}" ${d.referrals.includes(k)?'checked':''}> ${esc(v)}</label>`).join('')}</div><label>Situação socioeducativa <select data-tsf-mse><option value="">Não informada neste atendimento</option>${['Em cumprimento','Egresso','Não se aplica'].map(x=>`<option ${d.mse_status===x?'selected':''} value="${esc(x)}">${esc(x)}</option>`).join('')}</select></label></details></section>`;
      }).join('');
      docRoot.querySelectorAll('[data-tsf-registry]').forEach(section=>{
        const id=section.dataset.tsfRegistry,d=draftFor(id),input=section.querySelector('[data-tsf-files]');
        if(input){
          const label=section.querySelector('[data-tsf-files-label]'),clear=section.querySelector('[data-tsf-clear-files]');
          input.onchange=()=>{const next=[...input.files];if(next.some(f=>!['application/pdf','image/jpeg','image/png','image/webp'].includes(f.type)||!f.size||f.size>4194304)){input.value='';toast('Selecione PDF, JPEG, PNG ou WEBP de até 4 MB.','danger');return}d.files=next;label.textContent=next.map(f=>f.name).join(', ')||'Nenhum arquivo selecionado';clear.hidden=!next.length};
          clear.onclick=()=>{d.files=[];input.value='';label.textContent='Nenhum arquivo selecionado';clear.hidden=true};
          section.querySelectorAll('[data-tsf-referral]').forEach(x=>x.onchange=()=>{d.referrals=[...section.querySelectorAll('[data-tsf-referral]:checked')].map(y=>y.value)});
          section.querySelector('[data-tsf-mse]').onchange=e=>{d.mse_status=e.target.value};
        }
        const initialButton=section.querySelector('[data-tsf-complete-initial]');
        if(initialButton)initialButton.onclick=async()=>{
          initialButton.disabled=true;
          try{
            const existing=await getYouth(id),fields=section.querySelector('[data-tsf-existing-initial]'),prefix=id+'::initial';
            fields.innerHTML=annexSections(FORM_MAP['formulario-inicial'],{...(existing.core||{}),...(existing.demographics||{})},prefix)+'<button class="btn primary" type="button" data-tsf-save-initial>Salvar Formulário Inicial</button>';
            fields.querySelector('[data-tsf-save-initial]').onclick=async e=>{
              const button=e.currentTarget,payload=readAnnex(fields,prefix);
              if(!payload.full_name||!payload.preferred_name||!payload.birth_date){toast('Informe nome completo, nome preferido e data de nascimento.','danger');return}
              button.disabled=true;
              try{await updateYouth(id,payload);const doc=await saveFormSubmission('formulario-inicial',id,payload);if(!doc?.id)throw new Error('Formulário Inicial não vinculado.');Object.assign(byId.get(id),payload,{initial_form_submission_id:doc.id});initialCreated.add(id);drawSelected()}
              catch(err){toast(err.message||String(err),'danger');button.disabled=false}
            };
          }catch(err){toast(err.message||String(err),'danger');initialButton.disabled=false}
        };
      });
    };
    const drawSelected=()=>{
      selectedList.innerHTML=[...selected].map(id=>byId.get(id)).filter(Boolean).map(selectedHtml).join('');
      const first=byId.get([...selected][0]);identity.innerHTML=identificationHtml(first);
      selectedList.querySelectorAll('[data-tsf-remove]').forEach(b=>b.addEventListener('click',()=>{selected.delete(b.dataset.tsfRemove);drawSelected();search.focus()}));
      drawDocuments();
    };
    const searchNow=()=>{
      const raw=String(search.value||'').trim(),q=norm(raw),qd=digits(raw);
      if(!q){results.classList.add('hidden');results.innerHTML='';return;}
      const matches=youth.filter(y=>{
        const text=personSearchText(y),cpf=digits(y.cpf);
        return text.includes(q)||(qd.length>=3&&cpf.includes(qd));
      }).slice(0,12);
      results.innerHTML=matches.map(resultHtml).join('')||'<div class="tsf-empty">Nenhum jovem encontrado por nome ou CPF.</div>';
      results.classList.remove('hidden');
      results.querySelectorAll('[data-tsf-person]').forEach(b=>b.addEventListener('click',()=>{
        const id=b.dataset.tsfPerson;
        if(serviceType.value==='individual')selected.clear();
        selected.add(id);search.value='';results.classList.add('hidden');drawSelected();
      }));
    };
    search.addEventListener('input',searchNow);search.addEventListener('focus',searchNow);
    serviceType.addEventListener('change',()=>{if(serviceType.value==='individual'&&selected.size>1){const first=[...selected][0];selected.clear();selected.add(first);drawSelected()}});
    // A troca de tipo não altera cadastro ou anexos.
    const registration=bg.querySelector('[data-tsf-registration]');
    bg.querySelector('[data-tsf-new-person]').addEventListener('click',()=>{
      registration.hidden=!registration.hidden;
      if(!registration.hidden&&!registration.querySelector('[data-tsf-field]'))registration.querySelector('[data-tsf-initial-fields]').innerHTML=annexSections(FORM_MAP['formulario-inicial'],{},'initial');
    });
    bg.querySelector('[data-tsf-create-person]').addEventListener('click',async e=>{
      const button=e.currentTarget,person=readAnnex(registration,'initial');
      if(!person.full_name||!person.preferred_name||!person.birth_date){toast('Informe nome completo, nome preferido e data de nascimento.','danger');return}
      if(youth.some(y=>(person.cpf&&digits(y.cpf)&&digits(y.cpf)===digits(person.cpf))||(norm(y.full_name)===norm(person.full_name)&&y.birth_date===person.birth_date))){toast('Já existe um cadastro com este CPF ou com o mesmo nome e data de nascimento. Selecione o jovem existente.','danger');return}
      button.disabled=true;button.textContent='Salvando cadastro...';
      try{
        const id=await createYouth(person),fresh=await getYouth(id),created={...person,...fresh.core,id,status:'ativo'};
        if(!created.initial_form_submission_id)throw new Error('Cadastro criado sem vínculo inicial. Localize o jovem para completar.');
        initialCreated.add(id);
        youth.push(created);byId.set(id,created);if(serviceType.value==='individual')selected.clear();selected.add(id);
        registration.hidden=true;drawSelected();toast('Formulário Inicial salvo e jovem selecionado.');
      }catch(err){toast(err.message||String(err),'danger')}
      finally{button.disabled=false;button.textContent='Salvar cadastro e selecionar'}
    });
    drawSelected();
    bg.querySelectorAll('[data-tsf-close]').forEach(b=>b.addEventListener('click',()=>bg.remove()));
    bg.addEventListener('click',e=>{if(e.target===bg)bg.remove()});
    form.addEventListener('submit',async e=>{
      e.preventDefault();const submit=form.querySelector('[type="submit"]'),fd=new FormData(form),ys=[...selected],ps=[...form.querySelectorAll('[name="professional_ids"]:checked')].map(x=>x.value);
      if(!fd.get('program_type')){toast('Selecione o tipo de atendimento.','danger');return}
      if(!ys.length){toast('Selecione ao menos um jovem por nome ou CPF.','danger');search.focus();return}
      if(fd.get('service_type')==='individual'&&ys.length!==1){toast('Atendimento individual deve ter apenas um jovem.','danger');return}
      if(!ps.length){toast('Selecione ao menos um técnico responsável.','danger');return}
      submit.disabled=true;const label=submit.textContent;submit.textContent='Salvando...';
      try{
        if(ys.some(id=>!byId.get(id)?.initial_form_submission_id))throw new Error('Preencha o Formulário Inicial dos jovens pendentes.');
        const type=String(fd.get('program_type')),registry=[];
        let totalBytes=0;
        for(const id of ys){
          const draft=draftFor(id),attachments=[];
          for(const file of draft.files){
            totalBytes+=file.size;if(totalBytes>8388608)throw new Error('Os anexos somados devem ter até 8 MB.');
            const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('Falha ao ler anexo.'));reader.readAsDataURL(file)});
            attachments.push({filename:file.name,mime_type:file.type,base64});
          }
          registry.push({youth_id:id,initial_created:initialCreated.has(id),previous_service_id:id===initialYouthId?followupServiceId||null:null,referrals:draft.referrals,mse_status:draft.mse_status,attachments});
        }
        await createTechnicalService({service_date:fd.get('service_date'),service_type:fd.get('service_type'),program_type:type,youth_ids:ys,professional_ids:ps,reason:String(fd.get('reason')||'').trim(),summary:String(fd.get('summary')||'').trim(),status:fd.get('status')||'realizado',duration_hours:fd.get('duration_hours')||null,registry});
        bg.remove();toast('Atendimento técnico registrado e vinculado à trajetória.');
        if(returnYouthId&&ys.includes(returnYouthId)&&currentYouthId()!==returnYouthId){location.hash='jovem/'+returnYouthId;return}
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }catch(err){toast(err.message||String(err),'danger');submit.disabled=false;submit.textContent=label}
    });
    return true;
  }catch(err){toast(err.message||String(err),'danger');return false}
  finally{opening=false}
}

async function autoOpen(){
  if(!technicalRoute())return;
  const r=route();if(r.params.get('new')!=='service')return;
  const key=location.hash;if(autoKey===key)return;
  const opened=await openTechnicalService({initialYouthId:r.params.get('youth')||'',returnYouthId:r.params.get('return_youth')||'',initialProgram:r.params.get('program')||''});
  if(opened)autoKey=key;
}
function scheduleAuto(){clearTimeout(autoTimer);autoTimer=setTimeout(()=>autoOpen().catch(err=>toast(err.message||String(err),'danger')),100)}

function boot(){
  injectStyle();
  window.addEventListener('hashchange',()=>{autoKey='';scheduleAuto()});
  window.addEventListener('crj:route-rendered',scheduleAuto);
  window.addEventListener('crj:features-ready',scheduleAuto);
  scheduleAuto();
}
boot();
