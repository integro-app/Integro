"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"../js/modules/caixas-supervisao.js"),"utf8");
function setup(){
 const docs=items=>({docs:items.map(x=>({id:x.id,data:()=>({...x})}))});
 const equipes=[
 {id:"e1",nome:"Equipe Alfa",clientePlataformaId:"tenant-a",status:"ATIVO"},
 {id:"e2",nome:"Equipe Bloqueada",clientePlataformaId:"tenant-a",status:"INATIVO"}];
 const usuarios=[
 {id:"u1",nome:"Vendedor",tipoUsuario:"vendedor",equipeId:"e1",clientePlataformaId:"tenant-a",status:"ATIVO"},
 {id:"u2",nome:"Outro",tipoUsuario:"vendedor",equipeId:"e1",clientePlataformaId:"tenant-b",status:"ATIVO"}];
 const leituras=[];
 let ativa=false;
 const handlers={};
 const db={collection(name){
   const filtro={
     where(field,op,value){
       assert.equal(op,"==");
       if(field==="clientePlataformaId")assert.equal(value,"tenant-a");
       else assert.equal(field,"equipeId");
       return filtro;
     },
     limit(){return {get:async ({source})=>{
       assert.equal(source,"server");
       leituras.push(name);
       return docs(name==="equipes"?equipes:name==="usuarios"?usuarios:[]);
     }};}
   };
   return filtro;
 }};
 const control={disabled:false,addEventListener(){},setAttribute(){},dataset:{},isConnected:true};
 const host={innerHTML:"",querySelector:()=>control,querySelectorAll:()=>[]};
 const global={State:{getUsuario:()=>({authUid:"auth",clientePlataformaId:"tenant-a"}),getTenantId:()=>"tenant-a",getCaixas:()=>[]},
  IntegroAcesso:{acessoUsuario:()=>({perfil:"master_local"}),validarEscopo:()=>true},
  document:{getElementById:()=>({querySelector:()=>host,classList:{contains:()=>ativa}}),
   addEventListener:(evento,handler)=>{handlers[evento]=handler;}},db,console,setTimeout,clearTimeout,
  equipes,usuarios,leituras,host,
  navegar(tela){ativa=tela==="caixas";handlers["integro-tela-alterada"]({detail:{tela}});}
 };
 vm.runInNewContext(source,{window:global,console});
 return global;
}
test("caixas carrega equipes do Firestore sem depender de window.linhas",async()=>{
 const w=setup();await w.IntegroCaixasSupervisao.carregarEstrutura();
 const equipes=w.IntegroCaixasSupervisao.rows();
 assert.equal(equipes.length,1);assert.equal(equipes[0].nome,"Equipe Alfa");
 assert.equal(equipes[0].vendedores.length,1);
 assert.equal(equipes[0].vendedores[0].id,"u1");
});
test("não exibe equipe inativa nem vendedor de outro tenant",async()=>{
 const w=setup();await w.IntegroCaixasSupervisao.carregarEstrutura();
 assert.equal(w.IntegroCaixasSupervisao.rows().some(e=>e.id==="e2"),false);
 assert.equal(w.IntegroCaixasSupervisao.rows()[0].vendedores.some(v=>v.id==="u2"),false);
});
test("calendário depende de equipes verificadas, não de State desatualizado",()=>{
 const s=fs.readFileSync(require("node:path").join(__dirname,"../js/caixa-team-date-ui.js"),"utf8");
 assert.match(s,/IntegroCaixasSupervisao\?\.carregarEstrutura/);
 assert.match(s,/IntegroCaixasSupervisao\?\.rows/);
});

test("reentrada em Caixas atualiza equipe e vendedor sem ação manual nem consulta duplicada",async()=>{
 const w=setup(),cx=w.IntegroCaixasSupervisao;
 const concluir=()=>new Promise(resolve=>setImmediate(resolve));
 cx.render();assert.deepEqual(w.leituras,[]);
 w.navegar("caixas");await concluir();
 assert.deepEqual(cx.rows().map(r=>r.id).join(","),"e1");
 w.navegar("equipes");
 w.equipes.push({id:"e3",nome:"Equipe Norte",clientePlataformaId:"tenant-a",status:"ATIVO"});
 w.usuarios.push({id:"u3",nome:"Vendedor do Norte",tipoUsuario:"vendedor",equipeId:"e3",clientePlataformaId:"tenant-a",status:"ATIVO"});
 w.leituras.length=0;
 w.navegar("caixas");
 w.navegar("caixas"); // a navegação legada também pode sinalizar a mesma aba
 assert.match(w.host.innerHTML,/Equipe Alfa/);
 await concluir();
 assert.equal(cx.rows().find(r=>r.id==="e3")?.vendedores[0]?.id,"u3");
 assert.deepEqual(w.leituras.filter(nome=>nome!=="caixas"),["equipes","usuarios"]);
 assert.match(w.host.innerHTML,/Sincronizado/);
});
