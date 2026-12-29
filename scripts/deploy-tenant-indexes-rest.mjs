// Publicação exclusivamente aditiva dos índices da auditoria de isolamento e do ledger do vendedor. Sem DELETE ou escrita de documentos.
// Evita depender da compilação das Rules para um deploy somente de índices.
// Usa exclusivamente a conta de serviço do GitHub Actions; não grava credenciais.
import fs from 'node:fs';
import crypto from 'node:crypto';

const project = 'integro-novo';
const credsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!credsPath) throw new Error('Credencial Google do runner indisponível.');
const creds = JSON.parse(fs.readFileSync(credsPath,'utf8'));
if (!creds.client_email || !creds.private_key) throw new Error('Identidade Firebase incompleta.');
const base64url = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const now = Math.floor(Date.now()/1000);
const assertion = base64url({alg:'RS256',typ:'JWT'})+'.'+base64url({
  iss:creds.client_email, scope:'https://www.googleapis.com/auth/cloud-platform',
  aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600
});
const sig = crypto.sign('RSA-SHA256', Buffer.from(assertion),creds.private_key).toString('base64url');
const oauth = await fetch('https://oauth2.googleapis.com/token',{
  method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'},
  body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:assertion+'.'+sig}),
  signal:AbortSignal.timeout(30000)
});
const access = await oauth.json();
if (!oauth.ok || !access.access_token) throw new Error('Falha de autenticação Google: HTTP '+oauth.status);
const headers={Authorization:'Bearer '+access.access_token,'Content-Type':'application/json'};

const settings=JSON.parse(fs.readFileSync('firestore.indexes.json','utf8'));
const wanted=[
  ['clientes_operacionais','clienteLegadoId'],
  // Consulta por período e deduplicação canônica: dependências permanentes,
  // inclusive índices antigos que não aparecem no diff de uma nova release.
  ['clientes_operacionais','documentoNormalizado'],
  ['clientes_operacionais','criadoEm'],
  ['clientes','criadoEm'],
  ['lancamentos_financeiros','caixaId'],
  ['historicoCobrancas','caixaId'],
  ['pagamentos','caixaId'],
  ['parcelas','vendaId'],
  ['vendas','caixaId'],
  ['solicitacoes','caixaId'],
  ['recuperacao_credito','diaEncaminhamento'],
  ['recebimentos','dia','COLLECTION_GROUP']
].map(([group,field,queryScope='COLLECTION']) => {
  const index=settings.indexes.find(i=>i.collectionGroup===group &&
    i.queryScope===queryScope && i.fields?.length===2 &&
    i.fields[0].fieldPath==='clientePlataformaId' && i.fields[0].order==='ASCENDING' &&
    i.fields[1].fieldPath===field && i.fields[1].order==='ASCENDING');
  if (!index) throw new Error('Índice não declarado: '+group+'/'+field);
  return index;
});

// Consultas do ledger do vendedor filtram o tipo de lançamento permitido pelas Rules.
for (const campo of ['caixaId','vendedorAuthUid','vendedorId']) {
  const fields=['clientePlataformaId',campo,'tipoLancamento','dataOperacional'];
  const index=settings.indexes.find(i=>i.collectionGroup==='lancamentos_financeiros' &&
    i.queryScope==='COLLECTION' && i.fields?.length===4 &&
    i.fields.every((f,k)=>f.fieldPath===fields[k]&&f.order===(k===3?'DESCENDING':'ASCENDING')));
  if (!index) throw new Error('Índice de consulta do ledger não declarado: '+campo);
  wanted.push(index);
}

// Additional composites are calculated from the confirmed production revision.
// Never delete indexes or create any index absent from the checked-out manifest.
if (process.env.INTEGRO_INDEX_EXTRA_FILE) {
  const additional = JSON.parse(fs.readFileSync(process.env.INTEGRO_INDEX_EXTRA_FILE,'utf8'));
  if (!Array.isArray(additional)) throw new Error('Plano adicional de índices inválido.');
  const key = i => JSON.stringify([i.collectionGroup,i.queryScope,i.fields]);
  for (const index of additional) {
    const declared = settings.indexes.find(i => key(i) === key(index));
    if (!declared) throw new Error('Índice adicional fora do manifesto homologado.');
    if (!wanted.some(i => key(i) === key(declared))) wanted.push(declared);
  }
}

async function request(method,url,data) {
  for(let attempt=1;attempt<=4;attempt++) {
    try {
      const res=await fetch(url,{
        method,headers,body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(30000)
      });
      const body=await res.json().catch(()=>({}));
      if (res.ok) return body;
      if ([429,500,502,503,504].includes(res.status) && attempt<4) {
        await new Promise(done=>setTimeout(done,attempt*5000));
        continue;
      }
      const message=JSON.stringify(body.error?.message||body).slice(0,420);
      throw new Error(method+' '+url.split('?')[0]+' HTTP '+res.status+': '+message);
    } catch(error) {
      if ((error.name==='TimeoutError'||error.name==='AbortError'||error.name==='TypeError')&&attempt<4) {
        await new Promise(done=>setTimeout(done,attempt*5000));continue;
      }
      throw error;
    }
  }
}

function pathOf(group) {
  return 'https://firestore.googleapis.com/v1/projects/'+project+
    '/databases/(default)/collectionGroups/'+encodeURIComponent(group)+'/indexes';
}

function signature(fields) {
  const normalizados=[...fields];
  // A API remota inclui __name__; o manifesto normalmente o omite.
  // Não aceitar um índice READY com direção final diferente da consulta.
  if(!normalizados.some(f=>f.fieldPath==='__name__')){
    const ultimo=normalizados[normalizados.length-1];
    normalizados.push({fieldPath:'__name__',order:ultimo?.order==='DESCENDING'?'DESCENDING':'ASCENDING'});
  }
  return normalizados.map(f=>f.fieldPath+':'+(f.order||f.arrayConfig||f.vectorConfig?.dimension||'')).join('|');
}

function pertenceGrupoIndice(item,group){
  if(typeof item?.name!=='string')return false;
  let name;
  try{name=decodeURIComponent(item.name);}catch{return false;}
  const prefix='projects/'+project+'/databases/(default)/collectionGroups/'+group+'/indexes/';
  if(!name.startsWith(prefix))return false;
  const id=name.slice(prefix.length);
  return !!id&&!id.includes('/');
}

async function list(group){
  const indexes=[];
  let token='';
  do {
    const url=pathOf(group)+(token?'?pageToken='+encodeURIComponent(token):'');
    const result=await request('GET',url);
    // O endpoint pode devolver índices de outros collection groups; assinatura
    // idêntica não garante que o recurso pertence à coleção consultada.
    indexes.push(...(result.indexes||[]).filter(item=>pertenceGrupoIndice(item,group)));
    token=result.nextPageToken||'';
  } while(token);
  return indexes;
}

for(const expected of wanted){
  const all=await list(expected.collectionGroup);
  if(expected.collectionGroup==="clientes"&&expected.fields.some(f=>f.fieldPath==="criadoEm")){
    console.log("Metadados índices clientes: esperado",signature(expected.fields),"observados",all.map(item=>({escopo:item.queryScope,assinatura:signature(item.fields||[]),estado:item.state,recurso:item.name,apiScope:item.apiScope||"default"})));
  }
  const match=all.find(item=>item.queryScope===expected.queryScope &&
    signature(item.fields||[])===signature(expected.fields));
  if(match){
    console.log('Índice já presente',expected.collectionGroup,
      signature(expected.fields),'estado',match.state,'recurso',match.name);
    continue;
  }
  if(process.env.INTEGRO_INDEX_VERIFY_ONLY==='1') continue;
  const created=await request('POST',pathOf(expected.collectionGroup),{
    queryScope:expected.queryScope,fields:expected.fields
  });
  console.log('Criação de índice solicitada:',expected.collectionGroup,
    signature(expected.fields),'operação',created.name||'registrada');
}

const start=Date.now();
while(true){
  const result=await Promise.all(wanted.map(async expected=>{
    const all=await list(expected.collectionGroup);
    return all.find(item=>item.queryScope===expected.queryScope &&
      signature(item.fields||[])===signature(expected.fields));
  }));
  const bad=result.find(x=>x?.state==='NEEDS_REPAIR');
  if(bad) throw new Error('Índice exige reparo: '+bad.name);
  if(result.every(x=>x?.state==='READY')){
    result.forEach((item,k)=>console.log('Índice READY confirmado:',wanted[k].collectionGroup,signature(wanted[k].fields),'recurso',item.name));
    console.log('ÍNDICES FIRESTORE CONFIRMADOS:',wanted.length,'índices READY em',project);
    break;
  }
  if(Date.now()-start>360000){
    console.log('Estados:',result.map((x,i)=>wanted[i].collectionGroup+
      '/'+wanted[i].fields[1].fieldPath+'='+(x?.state||'ainda não visível')).join(', '));
    throw new Error('Os índices ainda não estão READY; Hosting permanecerá na versão anterior.');
  }
  console.log('Aguardando índices:',result.map((x,i)=>wanted[i].fields[1].fieldPath+
    ':'+(x?.state||'CRIANDO')).join(', '));
  await new Promise(done=>setTimeout(done,15000));
}

// Verifica o avaliador real do Firestore, não apenas os metadados READY.
// Escopo fictício aleatório, somente leitura e nenhum documento real esperado.
const tenantSintetico='__integro_probe_indices__'+crypto.randomUUID();
const probeUrl='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents:runQuery';
for(const collectionId of ['clientes','clientes_operacionais']){
  const structuredQuery={
    from:[{collectionId,allDescendants:false}],
    where:{compositeFilter:{op:'AND',filters:[
      {fieldFilter:{field:{fieldPath:'clientePlataformaId'},op:'EQUAL',value:{stringValue:tenantSintetico}}},
      {fieldFilter:{field:{fieldPath:'criadoEm'},op:'GREATER_THAN_OR_EQUAL',value:{timestampValue:'2026-01-01T03:00:00.000Z'}}},
      {fieldFilter:{field:{fieldPath:'criadoEm'},op:'LESS_THAN',value:{timestampValue:'2026-01-02T03:00:00.000Z'}}}
    ]}},
    orderBy:[
      {field:{fieldPath:'criadoEm'},direction:'ASCENDING'},
      {field:{fieldPath:'__name__'},direction:'ASCENDING'}
    ],
    limit:1
  };
  try{
    const resposta=await request('POST',probeUrl,{structuredQuery});
    if(!Array.isArray(resposta)||resposta.some(item=>item.error||item.document))throw new Error('Resposta inesperada na consulta sintética, sem confirmação do índice.');
    console.log('CONSULTA FIRESTORE CONFIRMADA:',collectionId,'tenant + criadoEm ASC + __name__ ASC');
  }catch(erro){
    // A mensagem administrativa contém só metadados da consulta sintética;
    // não inclui token, resposta de documentos, ou dados da empresa.
    console.error('CONSULTA FIRESTORE NÃO CONFIRMADA:',collectionId,String(erro?.message||'').slice(0,420));
    throw new Error('A consulta por período de clientes não foi confirmada; Hosting permanecerá na versão anterior.');
  }
}

// Confirma também as duas consultas novas do relatório em tenant fictício.
for(const [collectionId,field,allDescendants] of [['recuperacao_credito','diaEncaminhamento',false],['recebimentos','dia',true]]){
  const structuredQuery={from:[{collectionId,allDescendants}],where:{compositeFilter:{op:'AND',filters:[
    {fieldFilter:{field:{fieldPath:'clientePlataformaId'},op:'EQUAL',value:{stringValue:tenantSintetico}}},
    {fieldFilter:{field:{fieldPath:field},op:'GREATER_THAN_OR_EQUAL',value:{stringValue:'2026-01-01'}}},
    {fieldFilter:{field:{fieldPath:field},op:'LESS_THAN_OR_EQUAL',value:{stringValue:'2026-01-02'}}}
  ]}},orderBy:[{field:{fieldPath:field},direction:'ASCENDING'},{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:1};
  const resposta=await request('POST',probeUrl,{structuredQuery});
  if(!Array.isArray(resposta)||resposta.some(item=>item.error||item.document))throw new Error('Consulta sintética de Recuperação não confirmada.');
  console.log('CONSULTA FIRESTORE CONFIRMADA:',collectionId,'tenant + '+field+' ASC');
}
