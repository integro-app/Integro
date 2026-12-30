/* Navegação por categorias: reaproveita rotas, controles e permissões existentes. */
(function(global){
  "use strict";
  if(global.IntegroMenuCategorias)return;
  const groups=new Map();
  let expanded='',pending=false,lastScreen='';
  const text=v=>String(v||'').trim();
  const navigation=()=>global.IntegroNavegacaoUnificada;
  const user=()=>navigation()?.usuario||global.State?.getUsuario?.()||{};
  const perfil=()=>global.IntegroAcesso?.acessoUsuario?.(user())?.perfil;
  const seller=()=>perfil()==='vendedor';
  const permitted=id=>{const n=navigation();return !!n&&n.permitido(user(),n.itemPorId(id));};
  const barSelector='.integro-horizontal-module-nav,.unified-profile-tabs,.clientes-module-nav,.config-module-nav,.vendedor-operacao-tabs,.vendedor-clientes-tabs,.integro-module-nav,.subnav-tabs,.indicacoes-module-nav,[data-dashboard-navigation],.movu-tabs';
  const roots={dashboard:['dashboard'],clientes:['clientes'],configuracoes:['configuracoes'],auditoria:['auditoria'],minhaConta:['minhaConta']};
  function sources(parent){
    return (roots[parent]||[]).flatMap(id=>[...(document.getElementById(id)?.querySelectorAll(barSelector)||[])]).filter(n=>!n.closest('.sidebar'));
  }
  function buttons(bar){return [...bar.querySelectorAll('button')].filter(b=>b.tagName==='BUTTON'&&!b.hidden&&b.getAttribute('aria-hidden')!=='true'&&getComputedStyle(b).display!=='none');}
  function label(b){const clone=b.cloneNode(true);clone.querySelectorAll('.material-symbols-rounded,.material-symbols-outlined').forEach(n=>n.remove());return text(clone.textContent);}
  function mirrored(parent){
    const bar=sources(parent).find(n=>buttons(n).length>=2);
    if(!bar)return [];
    if(!bar.classList.contains('iv-in-sidebar'))bar.classList.add('iv-in-sidebar');
    return buttons(bar).filter(b=>parent!=="dashboard"||!["comercial","carteira","operacao","operação"].includes(b.dataset.dashboardView||label(b).toLowerCase())).map((b,i)=>({key:parent+':'+i,label:label(b),icon:b.querySelector('.material-symbols-rounded,.material-symbols-outlined')?.textContent||'chevron_right',active:b.matches('.active,[aria-selected="true"],[aria-pressed="true"]'),run:()=>{navigation().abrirPorId(parent);setTimeout(()=>{const target=b.isConnected?b:sources(parent).flatMap(buttons).find(x=>label(x)===label(b));if(target)target.click();},0);}}));
  }
  function children(parent){
    if(!permitted(parent))return [];
    if(parent==='operacao'){
      const ids=[['caixas','Caixas','account_balance_wallet'],['operacao','Vendas','shopping_cart'],['aprovacoesFinanceiro','Aprovações','task_alt'],['supervisao','Gestão de equipes','groups']];
      const active=document.querySelector('main .screen.active')?.id||'';
      document.querySelectorAll('.integro-horizontal-module-nav[data-nav-unified="operacao"]').forEach(b=>{if(!b.classList.contains('iv-in-sidebar'))b.classList.add('iv-in-sidebar');});
      // Vendedor: a categoria dá acesso às três áreas já autorizadas, sem ampliar permissão.
      if(seller()){
        const can=chaves=>chaves.some(chave=>global.IntegroAcesso?.pode?.(user(),chave,{})===true);
        const items=[];
        if(permitted('clientes'))items.push({key:'operacao:clientes',label:'Clientes',icon:'groups',
          active:['clientes','adicionarCliente','indicacoes','captacao'].includes(active),run:()=>navigation().abrirPorId('clientes')});
        const naOperacao=['cobrancas','vendas','operacao'].includes(active);
        if(can(['operacao.cobrancas','cobrancas.ver']))items.push({key:'operacao:cobrancas',label:'Cobranças',icon:'payments',
          active:naOperacao&&document.getElementById('tabCobrancasBtn')?.classList.contains('active')===true,
          run:()=>global.abrirOperacaoVendedor?.(null,'cobrancas')});
        if(can(['operacao.vendas','vendas.ver']))items.push({key:'operacao:vendas',label:'Vendas',icon:'shopping_cart',
          active:naOperacao&&document.getElementById('tabVendasDiaBtn')?.classList.contains('active')===true,
          run:()=>global.abrirOperacaoVendedor?.(null,'vendas')});
        return items;
      }
      const items = ids.filter(([id])=>permitted(id)).map(([id,name,icon])=>({key:id,label:name,icon,active:id===(['vendas','cobrancas'].includes(active)?'operacao':active)||id==='aprovacoesFinanceiro'&&active==='financeiroOperacional'&&global.IntegroFinanceiroUnificado?.state?.activeTab==='aprovacoes',run:()=>navigation().abrirPorId(id)}));
      if(perfil()==='master_local')items.push({key:'caixa-operacional:caixas',label:'Conferência de caixas',icon:'point_of_sale',active:active==='financeiroOperacional'&&['caixas','divergencias'].includes(global.IntegroFinanceiroUnificado?.state?.activeTab),run:()=>navigation().abrirFinanceiroOperacional('caixas',null,'operacao')});
      if(perfil()!=='master_local'&&global.IntegroAcesso?.pode?.(user(),'financeiro.ver',{})) items.push({key:'extrato-operacional',label:'Extrato operacional',icon:'receipt_long',active:active==='financeiroOperacional',run:()=>navigation().abrirFinanceiroOperacional('lancamentos',null,'operacao')});
      return items;
    }
    if(parent==='clientes'){
      if(perfil()==='master_local'){
        const active=document.querySelector('main .screen.active')?.id||'';
        sources(parent).filter(n=>n.classList.contains('clientes-module-nav')).forEach(n=>n.classList.add('iv-in-sidebar'));
        const items=[{key:'clientes:0',label:'Consultar',icon:'manage_search',active:active==='clientes'||active==='adicionarCliente',run:()=>navigation().abrirPorId('clientes')}];
        if(permitted('captacao'))items.push({key:'clientes:leads',label:'Leads e Captação',icon:'campaign',
          active:active==='indicacoes'||active==='captacao',run:()=>global.abrirSubareaIndicacoesClientes?.('gerenciar')});
        items.push({key:'clientes:recuperacao',label:'Recuperação de Crédito',icon:'assignment_late',
          active:active==='recuperacaoCredito',run:()=>global.IntegroRecuperacaoCredito?.abrirModulo()});
        return items;
      }
      const current=mirrored(parent).filter(item=>!['leads','leads e captação','captação','indicações'].includes(item.label.trim().toLowerCase()));
      if(seller())current.sort((a,b)=>(a.label==='Minha carteira'?0:1)-(b.label==='Minha carteira'?0:1));
      if(!permitted('captacao'))return current;
      const active=document.querySelector('main .screen.active')?.id||'';
      const base=current.length?current:[{key:'clientes:carteira',label:'Clientes',icon:'groups',active:active==='clientes',run:()=>navigation().abrirPorId('clientes')}];
      return [...base,{key:'captacao',label:'Leads e captação',icon:'campaign',active:active==='captacao'||active==='indicacoes',run:()=>navigation().abrirPorId('captacao')}];
    }
    if(parent==='configuracoes'){
      const items=mirrored(parent);
      if(global.temAcessoModuloIntegro?.('cargos')===true &&
        typeof global.navegarEstruturaConfiguracoesIntegro==='function'){
        const estrutura=document.getElementById('configUsuariosPermissoesBox');
        const cargosAtivo=document.getElementById('configuracoes')?.classList.contains('active')===true &&
          estrutura && !estrutura.hidden && global.IntegroUsuariosPermissoes?.abaAtual==='cargos';
        if(cargosAtivo)items.forEach(item=>{if(item.label.toLowerCase()==='usuários e permissões')item.active=false;});
        items.push({key:'configuracoes:cargos',label:'Cargos e permissões',icon:'admin_panel_settings',
          active:cargosAtivo||document.getElementById('cargos')?.classList.contains('active')===true,
          run:()=>typeof global.IntegroUsuariosPermissoes?.abrir==='function'
            ? global.IntegroUsuariosPermissoes.abrir('cargos') : global.navegarEstruturaConfiguracoesIntegro('cargos')});
      }
      if(permitted('financeiro')){
        const ativo=document.getElementById('financeiro')?.classList.contains('active')===true&&['cadastros','fornecedores'].includes(global.IntegroControleFinanceiroUI?.state?.tab);
        if(ativo)items.forEach(item=>item.active=false);
        items.push({key:'configuracoes:cadastros-financeiros',label:'Cadastros financeiros',icon:'tune',active:ativo,run:()=>navigation().abrirFinanceiroEmpresarial(null,'cadastros')});
      }
      if(perfil()==='master_local'&&permitted('minhaConta')){
        const index=items.findIndex(item=>item.label.toLowerCase()==='minha conta');
        if(index>=0)items.splice(index,1);
        items.push({key:'configuracoes:minhaConta',label:'Minha conta',icon:'account_circle',
          active:document.getElementById('minhaConta')?.classList.contains('active')===true,
          run:()=>navigation().abrirPorId('minhaConta')});
      }
      return items;
    }
    if(parent==='auditoria'){
      const ui=global.IntegroAuditoriaUnificada;
      if(!ui)return mirrored(parent);
      sources(parent).forEach(n=>n.classList.add('iv-in-sidebar'));
      const items=[['logs','Logs e eventos','policy'],['usuarios','Usuários','groups'],['financeiro','Ledger financeiro','receipt_long'],
        ['caixas','Caixas','point_of_sale'],['vendas','Vendas','shopping_cart'],['indicacoes','Leads e indicações','campaign']]
        .map(([id,label,icon])=>({key:'auditoria:'+id,label,icon,active:ui.state?.tab===id,
          run:()=>{navigation().abrirPorId('auditoria');if(document.getElementById('auditoria')?.classList.contains('active'))ui.openTab(id);}}));
      if(perfil()==='master_local')items.push({key:'auditoria:operacional',label:'Auditoria operacional',icon:'account_balance_wallet',active:document.getElementById('financeiroOperacional')?.classList.contains('active')===true&&global.IntegroFinanceiroUnificado?.state?.activeTab==='auditoria',run:()=>navigation().abrirFinanceiroOperacional('auditoria',null,'auditoria')});
      if(document.getElementById('financeiroOperacional')?.classList.contains('active'))items.forEach(item=>{if(item.key!=='auditoria:operacional')item.active=false;});
      return items;
    }
    if(parent==='financeiro'){
      document.querySelectorAll('[data-controle-financeiro-empresarial]>.unified-profile-tabs').forEach(b=>{if(!b.classList.contains('iv-in-sidebar'))b.classList.add('iv-in-sidebar');});
      const current=global.IntegroControleFinanceiroUI?.state?.tab||'dashboard';
      return [['dashboard','Visão geral','dashboard',['dashboard']],...(global.IntegroControleFinanceiroUI?.canManageLaunches?.()?[['lancamentos','Lançamentos','receipt_long',['lancamentos']]]:[]),...(!permitted('configuracoes')?[['cadastros','Cadastros','tune',['cadastros','fornecedores']]]:[]),['relatorios','Relatórios','monitoring',['relatorios']],['aprovacoes','Aprovações','approval',['aprovacoes']]].map(([id,name,icon,tabs])=>({key:'financeiro:'+id,label:name,icon,active:tabs.includes(current),run:()=>navigation().abrirFinanceiroEmpresarial(null,id)}));
    }
    if(parent==='movimentacoes'){
      if(seller())return [];
      // O menu operacional nunca navega para contas a pagar/receber.
      const tab=global.IntegroFinanceiroUnificado?.state?.activeTab||'lancamentos';
      if(perfil()==='master_local')return [
        ['lancamentos','Lançamentos do caixa','receipt_long',['lancamentos']],
        ['relatorios','Relatórios de movimentações','monitoring',['relatorios','resumo']]
      ].map(([id,label,icon,tabs])=>({key:'caixa-operacional:'+id,label,icon,active:tabs.includes(tab),run:()=>navigation().abrirFinanceiroOperacional(id,null,'movimentacoes')}));
      return [['lancamentos','Lançamentos do caixa','receipt_long'],['aprovacoes','Aprovações de ingressos','task_alt'],['resumo','Resumo operacional','dashboard'],['caixas','Conferência de caixas','point_of_sale'],['divergencias','Divergências','warning'],['relatorios','Relatórios operacionais','monitoring'],['auditoria','Auditoria operacional','policy']].map(([id,label,icon])=>({key:'caixa-operacional:'+id,label,icon,active:tab===id,run:()=>navigation().abrirFinanceiroOperacional(id,null,'movimentacoes')}));
    }
    return mirrored(parent);
  }
  function activate(parent,key){
    navigation()?.ativarItem(parent);
    const group=groups.get(parent);if(group)group.selected=key;
    expanded=parent;sync();
  }
  function sync(){
    pending=false;
    const host=document.getElementById('integroSidebarMenu');if(!host||!navigation()||!host.querySelector('[data-menu-unificado]'))return;
    if(!document.body.classList.contains('integro-menu-categorias'))document.body.classList.add('integro-menu-categorias');
    for(const [id,g] of groups){if(!g.button.isConnected){g.panel.remove();groups.delete(id);}}
    host.querySelectorAll(':scope > [data-menu-unificado]').forEach(button=>{
      const parent=button.dataset.modulo,list=children(parent);
      let g=groups.get(parent);
      if(list.length<2&&!(seller()&&parent==='operacao'&&list.length>0)&&!(parent==='configuracoes'&&list.some(v=>['configuracoes:minhaConta','configuracoes:cadastros-financeiros'].includes(v.key)))){if(g){g.panel.remove();groups.delete(parent);button.classList.remove('integro-sidebar-group-trigger');button.removeAttribute('aria-expanded');button.removeAttribute('aria-controls');button.querySelector('.iv-category-arrow')?.remove();}return;}
      if(!g){
        const panel=document.createElement('div');panel.id='iv-menu-'+parent;panel.className='iv-sidebar-children';panel.dataset.ivParent=parent;
        panel.setAttribute('aria-label',button.getAttribute('aria-label')||parent);
        button.classList.add('integro-sidebar-group-trigger');button.setAttribute('aria-controls',panel.id);
        g={button,panel,signature:'',selected:''};groups.set(parent,g);
      }
      if(button.nextElementSibling!==g.panel)button.after(g.panel);
      const signature=list.map(v=>v.key+':'+v.label).join('|');
      if(g.signature!==signature){
        g.signature=signature;g.panel.replaceChildren();
        list.forEach(item=>{
          const child=document.createElement('button');child.type='button';child.className='iv-nav-child';child.dataset.ivNavChild=item.key;
          const icon=document.createElement('span');icon.className='iv-nav-icon material-symbols-rounded';icon.textContent=item.icon||'chevron_right';icon.setAttribute('aria-hidden','true');
          const caption=document.createElement('span');caption.textContent=item.label;child.append(icon,caption);
          child.onclick=()=>{if(!permitted(parent))return;const current=children(parent).find(v=>v.key===item.key);if(!current)return;const result=current.run();if(result===false)return;activate(parent,item.key);if(perfil()==='master_local')global.IntegroMobileNavigation?.closeSidebar?.({restoreFocus:false});};g.panel.append(child);
        });
      }
      const activeKey=list.find(v=>v.active)?.key||g.selected;
      g.panel.querySelectorAll('[data-iv-nav-child]').forEach(child=>{
        const active=child.dataset.ivNavChild===activeKey&&button.classList.contains('active');
        if(child.classList.contains('active')!==active)child.classList.toggle('active',active);
        if(active&&child.getAttribute('aria-current')!=='page')child.setAttribute('aria-current','page');
        if(!active&&child.hasAttribute('aria-current'))child.removeAttribute('aria-current');
      });
      const open=expanded===parent;
      if(g.panel.hidden===open)g.panel.hidden=!open;
      if(button.getAttribute('aria-expanded')!==String(open))button.setAttribute('aria-expanded',String(open));
    });
    document.querySelectorAll('.iv-submenu-trigger').forEach(b=>b.remove());
  }
  function schedule(){if(!pending){pending=true;requestAnimationFrame(sync);}}
  function alternar(button){if(!groups.has(button.dataset.modulo))sync();const g=groups.get(button.dataset.modulo);if(!g)return false;expanded=expanded===button.dataset.modulo?'':button.dataset.modulo;sync();return true;}
  function start(){
    if(!document.body?.dataset.integroPage)return;
    lastScreen=document.querySelector('main .screen.active')?.id||'';
    sync();
    new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden','aria-selected','aria-pressed']});
    document.addEventListener('integro-menu-unificado-renderizado',sync);
    document.addEventListener('integro-tela-alterada',e=>{
      const tela=document.querySelector('main .screen.active')?.id||e.detail?.tela||'';
      // Uma atualização da tela atual não deve recolher o grupo que a pessoa
      // acabou de abrir para escolher um submódulo.
      if(tela===lastScreen){schedule();return;}
      lastScreen=tela;
      const parent=navigation()?.moduloPai?.(e.detail?.tela)||navigation()?.MODULO_PAI[e.detail?.tela]||e.detail?.tela;expanded=groups.has(parent)?parent:'';schedule();
    });
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&expanded){const g=groups.get(expanded);if(g?.panel.contains(e.target)){e.preventDefault();expanded='';sync();g.button.focus();}}});
  }
  global.IntegroMenuCategorias={sync,alternar};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})(window);
