'use strict';
(() => {
 const $=s=>document.querySelector(s), all=s=>Array.from(document.querySelectorAll(s));
 const one=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e};
 const icon=id=>{const el=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS(el.namespaceURI,'use');u.setAttribute('href','#i-'+id);el.setAttribute('aria-hidden','true');el.append(u);return el};
 const button=(cls,label,click)=>{const b=one('button',cls,label);b.type='button';b.onclick=click;return b};
 const now=()=>Math.floor(Date.now()/1000);
 const fmt=(t,opts)=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',...opts}).format(t*1000);
 const pad=x=>String(x).padStart(2,'0');
 const day=t=>new Date((t+28800)*1000).toISOString().slice(0,10);
 const monthDay=t=>fmt(t,{month:'long',day:'numeric'});
 const short=t=>monthDay(t)+' '+fmt(t,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const dayLabel=t=>day(t)===day(now())?'今天':day(t)===day(now()+86400)?'明天':monthDay(t);
 const dayOf=p=>p.precision==='date'?p.edge-1:p.edge;
 const timeLabel=p=>p.precision==='date'?'时间待核':(p.precision==='noon'?'约 ':'')+fmt(p.edge,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const art=()=>{const e=document.createElementNS('http://www.w3.org/2000/svg','svg');e.classList.add('art');e.setAttribute('viewBox','0 0 240 240');e.setAttribute('aria-hidden','true');
 e.innerHTML='<g stroke="#d6ecff"><circle cx="150" cy="103" r="55" opacity=".36"/><circle cx="150" cy="103" r="73" opacity=".25"/><circle cx="150" cy="103" r="94" opacity=".18"/><circle cx="150" cy="103" r="112" opacity=".13"/><path d="M43 170C135 200 204 98 148 118C99 136 157 172 233 47" stroke-dasharray="4 5" opacity=".7"/><path d="m133 104 62-30-22 57-13-18z" fill="#d3e9ff" stroke="none"/><path d="m160 113 35-39-42 36-1 17z" fill="#78a8ff" stroke="none"/><circle cx="90" cy="145" r="3" fill="white"/><circle cx="117" cy="56" r="2" fill="white"/></g>';return e};
 const feedURL=new URL('feed.bin',location.href);feedURL.hash='';feedURL.search='';
 const raw='https://raw.githubusercontent.com/chensongs-001/chensongs-001.gihub.io/main/campus/feed.bin';
 const fromGit=location.hostname==='chensongs-001.github.io';
 let key=null,db=null,feed=null,tab='home',filter='全部',done=new Set(),busy=false,opened=null,online=false,saved=false,updated=0,epoch=0;
 const msg=s=>{$('#notice').textContent=s;$('#notice').hidden=!s};
 function store(kind,name,val){
   if(!db)return Promise.reject(new Error('storage'));
   return new Promise((resolve,reject)=>{
     const tx=db.transaction('vault',kind==='get'?'readonly':'readwrite'),s=tx.objectStore('vault');
     const op=kind==='get'?s.get(name):kind==='put'?s.put(val,name):s.clear();
     tx.oncomplete=()=>resolve(op.result);tx.onabort=tx.onerror=()=>reject(new Error('storage'));
   });
 }
 function initDB(){return new Promise((ok,no)=>{
    const r=indexedDB.open('campus-inbox-v1',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('vault');
    r.onsuccess=()=>{db=r.result;ok()}; r.onerror=r.onblocked=()=>no(new Error('storage'));
 })}
 const get=async n=>store('get',n).catch(()=>null);
 const put=async(n,v)=>store('put',n,v).then(()=>true,()=>false);
 async function decode(buf,k){
   const b=new Uint8Array(buf);
   if(b.length<36||b.length>4000000||new TextDecoder().decode(b.slice(0,8))!=='CampusV1')throw Error('format');
   let out;
   try{out=await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(8,20),additionalData:b.slice(0,8),tagLength:128},k,b.slice(20))}
   catch{throw Error('wrong')}
   const parsed=JSON.parse(new TextDecoder().decode(out));
   if(parsed.v!==1||!Array.isArray(parsed.items)||!Number.isSafeInteger(parsed.synced))throw Error('format');
   return parsed;
 }
 async function getKey(str){
   let s=str.trim().split('#k=').pop().trim();
   if(!/^[a-zA-Z0-9_-]{43}$/.test(s))throw Error('code');
   const bytes=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
   return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['decrypt']);
 }
 function active(){
   if(!feed)return [];
   const t=now();
   return feed.items.map(i=>{
      const times=i.times.filter(p=>p.edge>t),partial=i.partial||times.length<i.times.length;
      return {...i,times,partial,action:partial?'请按剩余科目或批次核对群内要求。':i.action};
   }).filter(i=>i.times.length).sort((a,b)=>a.times[0].edge-b.times[0].edge);
 }
 function dateBar(){
    $('#date').textContent=fmt(now(),{month:'long',day:'numeric',weekday:'long'})+'  ·  北京时间';
    $('#heading').textContent=tab==='home'?'校园信箱':tab==='done'?'已处理':'设置';
 }
 function render(){
    dateBar();
    $('#loading').hidden=true;$('#nav').hidden=!feed;$('#pair').hidden=!!feed;
    $('#home').hidden=!feed||tab==='settings';$('#settings').hidden=!feed||tab!=='settings';
    $('#refresh').hidden=!feed;
    if(!feed)return;
    all('#nav button').forEach(b=>{if(b.dataset.tab===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
    if(tab==='settings'){showSettings();return}
    const list=active().filter(i=>done.has(i.id)===(tab==='done'));
    $('#sync').textContent=(online?'已连接':'离线副本')+'  ·  '+list.length+' 条'+(tab==='done'?'已处理':'有效通知')+'  ·  最近更新 '+short(feed.synced);
    const filters=$('#filters');filters.replaceChildren();filters.hidden=tab==='done';
    const types=['全部','24 小时内',...new Set(list.map(i=>i.kind))];
    if(!types.includes(filter))filter='全部';
    for(const t of types){
       const b=button(t===filter?'selected':'',t,()=>{filter=t;render()});b.setAttribute('aria-pressed',String(t===filter));filters.append(b);
    }
    const visible=list.filter(i=>filter==='全部'||(filter==='24 小时内'?i.times[0].edge-now()<=86400:i.kind===filter));
    const cards=$('#cards');cards.replaceChildren();
    if(!visible.length){
        const empty=one('div','empty');empty.append(icon(tab==='done'?'done':'inbox'),one('h3','',tab==='done'?'还没有已处理的通知':filter==='全部'?'暂时没有待处理的通知':'没有符合条件的通知'),one('p','',tab==='done'?'在通知详情里标记后会显示在这里。':'过期内容自动隐藏，期限未明的内容保留在 Mac。'));cards.append(empty);
    }
    if(visible.length&&tab==='home')cards.append(feature(visible.shift()));
    let prev='';
    for(const i of visible){
      const p=i.times[0],date=dayOf(p);
      if(prev!==day(date)){
        const label=one('div','day',dayLabel(date));
        label.append(one('span','',fmt(date,{month:'long',day:'numeric',weekday:'long'})));cards.append(label);prev=day(date);
      }
      cards.append(card(i,p));
    }
    if(opened&&!active().some(x=>x.id===opened)){$('#sheet').close();opened=null}
 }
 function feature(i){
   const p=i.times[0],b=button('feature','',()=>openItem(i.id)),h=one('div','featuretop'),left=one('span');
   left.append(icon('clock'),document.createTextNode('最近截止'));h.append(left,one('span','',i.kind+' · '+i.category));
   const count=one('div','countdown'),minutes=Math.max(1,Math.ceil((p.edge-now())/60)),hours=Math.floor(minutes/60);
   if(p.precision==='date')count.append(one('span','',monthDay(dayOf(p))),one('small','','时刻待核'));
   else if(hours>=24)count.append(String(Math.floor(hours/24)),one('small','','天'),pad(hours%24),one('small','','小时'));
   else if(hours)count.append(String(hours),one('small','','小时'),pad(minutes%60),one('small','','分钟'));
   else count.append(String(minutes),one('small','','分钟'));
   const line=one('div','meta');line.append(one('span','',p.label),one('span','','· '+dayLabel(dayOf(p))+' '+timeLabel(p)));
   const foot=one('div','cardfoot');foot.append(one('b','',i.partial?'其他分项已截止':i.start>now()?'尚未开始':i.times.length>1?'共 '+i.times.length+' 个未到期时点':'查看通知详情'),icon('next'));
   b.append(art(),h,count,one('h2','',i.title),line,foot);return b;
 }
 function card(i,p){
   const b=button('entry','',()=>openItem(i.id)),head=one('div','badge-line');
   const sym=i.category.includes('教学')?'book':i.category.includes('活动')?'flag':'people';
   const tile=one('span','tile '+sym);tile.append(icon(sym));
   const instant=one('span','time',timeLabel(p));
   head.append(tile,one('span','',i.category+' · '+i.kind),instant);
   const meta=one('div','meta');meta.append(one('span','',p.label+(i.partial?' · 部分已截止':'')),icon('next'));
   b.append(head,one('h3','',i.title),meta);return b;
 }
 function openItem(id){
   let i=active().find(x=>x.id===id);
   if(!i){render();return}
   opened=id;
   const d=$('#detail');d.replaceChildren();
   const title=one('h2','',i.title);title.id='detail-title';d.append(title,one('p','note',i.kind+' · '+i.category+(i.posted?'  /  发布于 '+i.posted:'')));
   const label=(sym,text)=>{const h=one('div','label');h.append(icon(sym),document.createTextNode(text));d.append(h)};
   label('clock','未截止的时间点 · 北京时间');
   for(const p of i.times){const line=one('div','when');line.append(one('span','',p.label),one('b','',p.date));d.append(line)}
   if(i.partial)d.append(one('p','note','仅列出剩余时间点，其他分项已截止。'));
   if(i.times.some(p=>p.precision!=='exact'))d.append(one('p','note','未写具体时刻的请尽早核对原文，中午按 12 点估算。'));
   if(i.start>now())d.append(one('p','note',short(i.start)+' 开始办理。'));
   if(i.audience){label('people','适用对象');d.append(one('p','',i.audience))}
   if(i.action&&i.action!==i.title){label('inbox','通知要点');d.append(one('p','',i.action))}
   d.append(one('p','note','这是群通知的摘要。最新变更、链接和附件请回 QQ 核对。'));
   const flag=done.has(id);
   d.append(button('primary',flag?'恢复到通知':'标为已处理',async()=>{
      if(flag)done.delete(id);else done.add(id);
      $('#sheet').close();render();
      if(saved)await put('done',Array.from(done).slice(-500));
   }));
   if(!$('#sheet').open)$('#sheet').showModal();
 }
 function showSettings(){
   const s=$('#settings');s.replaceChildren();
   const panel=(sym,title)=>{const block=one('div','panel'),h=one('h3');h.append(icon(sym),document.createTextNode(title));block.append(h);s.append(block);return block};
   const conn=panel('shield','同步状态');
   for(const [n,v] of [['来源','Mac · 校园信箱'],['最近更新',short(feed.synced)],['有效通知',active().length+' 条'],['解密密钥',saved?'已保存在本设备':'仅本次有效']]){
     const line=one('div','settingline');line.append(one('span','',n),one('b','',v));conn.append(line)
   }
   conn.append(one('p','','仅同步能确认尚未截止的摘要。手机每分钟检查更新，并按北京时间隐藏过期内容。页面关闭后不后台读取 QQ。'),button('secondary','立即刷新',()=>refresh()));
   const install=panel('share','添加到 iPhone 主屏幕');
   install.append(one('p','','在 Safari 点“分享”，选择“添加到主屏幕”。如果主屏幕版本要求重新配对，请在 Mac 的「校园同步」中复制配对码，在手机上粘贴。'));
   const privacy=panel('controls','设备与隐私');
   privacy.append(one('p','','密文保存在公开仓库。配对码可以解锁通知，请只在自己的设备使用。已处理的标记只保存在当前浏览器。'));
   s.append(button('danger','移除此设备的配对',async()=>{
     if(!confirm('清除本设备的配对、离线副本和已处理标记？下次需重新扫码。'))return;
     epoch++;
     try{if(db)await store('clear')}catch{msg('未能移除配对，请在 Safari 设置中清除此站点的数据。');return}
     key=feed=null;done.clear();tab='home';filter='全部';saved=false;msg('');render();
   }));
 }
 async function request(url){
   const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),10000);
   try{
     const u=new URL(url);u.searchParams.set('t',String(Math.floor(now()/60)));
     const res=await fetch(u,{mode:'cors',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:ctrl.signal});
     if(!res.ok)throw Error('network');return await res.arrayBuffer();
   }finally{clearTimeout(timer)}
 }
 async function refresh(candidate){
   if(busy)return;
   const activeKey=candidate||key,ticket=epoch;
   if(!activeKey){render();return}
   busy=true;updated=Date.now();$('#refresh').classList.add('loading');$('#refresh').disabled=true;
   $('#unlock button').disabled=true;
   try{
      let buf,decoded,last;
      for(const u of (fromGit?[raw,feedURL]:[feedURL])){
         try{const b=await request(u);const f=await decode(b,activeKey);buf=b;decoded=f;break}
         catch(e){last=e}
      }
      if(ticket!==epoch)return;
      if(!decoded)throw last;
      if(!candidate&&feed&&decoded.synced<feed.synced){msg('服务器版本较旧，暂时保留较新的本地副本。');return}
      if(candidate||!key)saved=await put('key',activeKey);
      if(ticket!==epoch)return;
      key=activeKey;feed=decoded;online=true;
      if(saved)await put('box',buf);
      msg(saved?'':'浏览器未能保存配对，下次打开需要重新扫码。');
      if(opened){if(active().some(i=>i.id===opened))openItem(opened);else $('#sheet').close()}
   }catch(e){
      online=false;
      if(e.message==='wrong'||e.message==='code')msg('配对码与这份通知不匹配，请从 Mac 重新扫码。');
      else msg(feed?'暂时没有连上仓库，显示上一次成功同步的内容。':'无法获取通知，请检查网络或稍后重试。');
   }finally{
      busy=false;$('#refresh').disabled=false;$('#unlock button').disabled=false;$('#refresh').classList.remove('loading');render();
   }
 }
 async function enter(s){try{await refresh(await getKey(s))}catch{msg('配对码格式不正确，请重新复制。');render()}}
 async function start(){
   const fragment=location.hash.slice(1);
   if(fragment)history.replaceState(null,'',location.pathname);
   dateBar();
   $('#unlock').onsubmit=e=>{e.preventDefault();const s=$('#secret').value;$('#secret').value='';enter(s)};
   $('#refresh').onclick=()=>refresh();$('#close').onclick=()=>$('#sheet').close();
   $('#sheet').onclose=()=>{opened=null};$('#sheet').onclick=e=>{if(e.target===$('#sheet')&&e.clientY<$('#sheet').getBoundingClientRect().top)$('#sheet').close()};
   all('#nav button').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;filter='全部';render();window.scrollTo(0,0)});
   if(!window.isSecureContext||!crypto.subtle){msg('请用 Safari 打开 HTTPS 配对链接。');$('#loading').hidden=true;return}
   try{await initDB()}catch{}
   if('serviceWorker' in navigator&&fromGit)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
   key=await get('key');saved=!!key;done=new Set(await get('done')||[]);
   if(key){try{const b=await get('box');if(b)feed=await decode(b,key)}catch{}}
   if(feed)render();
   if(fragment.startsWith('k='))await enter(fragment.slice(2));
   else if(key)await refresh();else render();
   window.addEventListener('hashchange',()=>{
     const frag=location.hash.slice(1);history.replaceState(null,'',location.pathname);
     if(frag.startsWith('k='))enter(frag.slice(2));
   });
   let lastIds='';
   const tick=()=>{
     if(document.hidden||!feed)return;
     const ids=active().map(x=>x.id+':'+x.times.length).join('/');
     if(ids!==lastIds&&opened){if(active().some(x=>x.id===opened))openItem(opened);else $('#sheet').close()}
     lastIds=ids;
     if(tab!=='settings'&&!opened)render();
     if(Date.now()-updated>=60000)refresh();
   };
   setInterval(tick,15000);
   document.addEventListener('visibilitychange',()=>{if(!document.hidden){updated=0;tick()}});
   window.addEventListener('online',()=>refresh());
 }
 start().catch(()=>{msg('启动失败，请在 Safari 中重新打开链接。');render()});
})();
