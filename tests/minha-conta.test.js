const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "js", "minha-conta.js"), "utf8");
const master = fs.readFileSync(path.join(root, "master-local.html"), "utf8");

test("Minha Conta atualiza o documento operacional resolvido, não assume authUid como doc id", () => {
  assert.match(source, /function usuarioDocId\(\).*usuario\(\)\.id/);
  assert.match(source, /const docId = usuarioDocId\(\)/);
  assert.match(source, /collection\("usuarios"\)\.doc\(docId\)\.update\(patch\)/);
  assert.doesNotMatch(source, /collection\("usuarios"\)\.doc\(uid\(\)\)\.set\(/);
});

test("Minha Conta limita a edição do próprio perfil a campos seguros", () => {
  assert.match(source, /const patch = \{ telefone, atualizadoEm:/);
  assert.match(source, /if \(fotoUrl\) patch\.fotoUrl = fotoUrl/);
  assert.doesNotMatch(source, /atualizadoEmTexto:/);
  assert.match(source, /if \(!authId \|\| !docId \|\| !tenantId\)/);
});

test("painel carrega versão atual de Minha Conta", () => {
  assert.match(master, /js\/minha-conta\.js\?v=20261105-perfil-seguro-v1/);
});

test("Foto de perfil compartilhada usa apenas o objeto autorizado e retorna às iniciais",()=>{
  const vm=require("node:vm"),chat=fs.readFileSync(path.join(root,"js/chat-ui.js"),"utf8");
  const user={authUid:"uid-pessoa",clientePlataformaId:"empresa-a",nome:"Maria Cliente"};
  const foto="https://firebasestorage.googleapis.com/v0/b/integro-test.appspot.com/o/"+encodeURIComponent("tenants/empresa-a/perfis/uid-pessoa/avatar_1760000000000.jpg")+"?alt=media&token=ficticio";
  user.fotoUrl=foto;
  const document={addEventListener(){},createElement(){
    return {dataset:{},style:{},addEventListener(name,fn){this[name]=fn;}};
  }};
  const window={firebase:{app:()=>({options:{storageBucket:"integro-test.appspot.com"}})},addEventListener(){}};
  vm.runInNewContext(chat,{window,document,URL,console,setTimeout(){}});
  const api=window.IntegroProfileAvatar;
  const target=()=>{let value="",child=null;const classes=new Set();return {
    style:{},classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},
    get textContent(){return value;},set textContent(v){value=v;if(child)child.parentNode=null;child=null;},
    querySelector(){return child;},appendChild(img){child=img;img.parentNode=this;}
  };};
  assert.equal(api.url(user),foto);
  for(const person of [{...user,clientePlataformaId:"empresa-b"},{...user,authUid:"outro"},
    {...user,fotoUrl:"https://exemplo.com/foto.jpg"},{...user,fotoUrl:foto.replace("integro-test","outro-bucket")},
    {...user,fotoUrl:foto.replace("avatar_1760000000000.jpg","documento.jpg")}]) assert.equal(api.url(person),"");
  const sidebar=target(),contact=target(),account=target();
  for(const avatar of [sidebar,contact,account]) {api.apply(avatar,user,"MC");assert.equal(avatar.querySelector().src,foto);}
  const old=contact.querySelector();api.apply(contact,user,"MC");assert.equal(contact.querySelector(),old);
  old.error();assert.equal(contact.textContent,"MC");assert.equal(contact.classList.contains("has-photo"),false);
  api.apply(sidebar,{nome:"Outra pessoa"},"OP");assert.equal(sidebar.textContent,"OP");assert.equal(sidebar.querySelector(),null);
  assert.match(chat,/preencherAvataresContatos\(box\)/);
  assert.match(chat,/aplicarAvatar\(el\("chatAvatar"\), avatarDoContato\(conversa\)/);
  assert.match(source,/IntegroProfileAvatar\?\.apply\(root\.querySelector/);
  assert.match(source,/dispatchEvent\(new CustomEvent\("integro-perfil-atualizado"\)\)/);
  assert.match(master,/document\.addEventListener\('integro-perfil-atualizado', atualizarProfileCard\)/);
});
