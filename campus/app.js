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
 const nextTime=p=>p?.begin>now()?p.begin:p?.edge;
 const timeLabel=p=>p.begin?clock(p.begin)+'–'+clock(p.edge):p.precision==='date'?(p.personal?'全天':'时间待核'):(p.precision==='noon'?'约 ':'')+fmt(p.edge,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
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
 // Local tasks use a separate database. Refreshing or removing the QQ feed never
 // rewrites these records. ISO calendar dates are interpreted in Asia/Shanghai.
 let tasks=[],planner=null,localMode=false,overrides={},editing=null,initial='',saving=false;
 const today=()=>day(now()), monthOf=d=>d.slice(0,7);
 const stamp=(d,time='00:00')=>Date.parse(d+'T'+time+':00+08:00')/1000;
 const monthStart=m=>stamp(m+'-01');
 const chineseDay=d=>fmt(stamp(d),{month:'long',day:'numeric',weekday:'long'});
 const clock=t=>fmt(t,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const uid=()=>crypto.randomUUID();
 let month=monthOf(today()),selected='',includeDone=true;
 const iconButton=(cls,name,sym,click)=>{
    const b=button(cls,'',click);b.append(icon(sym));b.setAttribute('aria-label',name);return b;
 };
 function initPlanner(){
    return new Promise((ok,no)=>{
      const req=indexedDB.open('campus-personal-v1',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('tasks',{keyPath:'id'});
      req.onsuccess=()=>{planner=req.result;planner.onversionchange=()=>planner.close();ok()};
      req.onerror=req.onblocked=()=>no(Error('storage'));
    });
 }
 function readTasks(){
    return new Promise((ok,no)=>{
       const r=planner.transaction('tasks').objectStore('tasks').getAll();
       r.onsuccess=()=>{tasks=r.result;ok()};r.onerror=()=>no(Error('storage'));
    });
 }
 async function changeTask(id,revision,value){
    if(!planner)throw Error('storage');
    await new Promise((ok,no)=>{
       const tx=planner.transaction('tasks','readwrite'),s=tx.objectStore('tasks'),r=s.get(id);
       let conflict=false;
       r.onsuccess=()=>{
          if(r.result?.rev!==revision){conflict=true;tx.abort();return}
          if(value)s.put({...value,rev:uid()});else s.delete(id);
       };
       tx.oncomplete=()=>ok();tx.onabort=tx.onerror=()=>no(Error(conflict?'conflict':'storage'));
    });
    await readTasks();
 }
 const storageError=e=>e.message==='conflict'?'另一页面已经修改这条事项，请取消后重新打开。':'保存失败，请检查本机存储空间和浏览器的网站数据权限。';
 const taskDate=t=>t.date?(t.time?stamp(t.date,t.time):stamp(t.date)+86400):Infinity;
 const categories=['个人','学习','课程','作业','考试','班级','年级','学校','社团','生活'];
 const priorities=['none','low','medium','high'];
 const rank=i=>i.personal?Math.max(0,priorities.indexOf(i.priority)):0;
 const priorityText=i=>['','低优先级','中优先级','高优先级'][rank(i)];
 const joined=(...parts)=>parts.filter(Boolean).join(' · ');
 const taskInfo=i=>joined(i.category,priorityText(i));
 const categoryKey=i=>(i.personal?'manual:':'feed:')+i.category;
 // Category is editable. Only the storage source determines sync and completion.
 const retentionChoices=[1,3,7];
 let retention=7;
 try{const days=Number(localStorage.getItem('campus-recent-days'));if(retentionChoices.includes(days))retention=days}catch{}
 const horizon=()=>now()-retention*86400;
 const taskItem=t=>{
    const edge=taskDate(t),p={edge,label:t.time?'计划时间':'全天',precision:t.time?'exact':'date',date:t.date+(t.time?' '+t.time:' · 全天'),personal:true};
    return {...t,personal:true,category:t.category||'个人',priority:t.priority||'none',place:t.place||'',late:edge<=now(),times:t.date?[p]:[]};
 };
 const edgeOf=i=>(i.late?i.times.at(-1)?.edge:nextTime(i.times[0]))??Infinity;
 const completed=i=>i.personal?i.done:done.has(i.id);
 const pending=(a,b)=>edgeOf(a)-edgeOf(b)||rank(b)-rank(a)||Number(b.flag)-Number(a.flag)||a.title.localeCompare(b.title,'zh-CN');
 function school(){
    const t=now(),cut=horizon();
    // A publication date isn't a due date. The same limit applies offline.
    const review=(feed?.review||[]).filter(i=>i.published<=t&&i.published>t-7*86400).map(i=>{
       const o=overrides[i.id]||{};
       return {...i,review:true,times:[],prior:[],late:false,
               original:i.title,title:o.title||i.title,note:o.note||'',flag:!!o.flag};
    });
    // Re-evaluate even a cached snapshot. A notice with one remaining deadline
    // is still a single live item, with its past milestones in the calendar.
    return [...(feed?.items||[]),...(feed?.recent||[])].map(i=>{
       const upcoming=i.times.filter(p=>p.edge>t);
       const past=[...(i.prior||[]),...i.times].filter(p=>p.edge<=t&&p.edge>cut);
       const late=upcoming.length===0,times=late?past:upcoming;
       const partial=!late&&!i.event&&(i.partial||upcoming.length<i.times.length);
       const o=overrides[i.id]||{};
       const action=partial?'请按剩余科目或批次核对群内要求。':late&&i.partial?'各批次均已截止，请回群内核对原文。':i.action;
       return {...i,times,late,prior:late?[]:past,partial,action,
               original:i.title,title:o.title||i.title,note:o.note||'',flag:!!o.flag};
    }).filter(i=>i.times.length).concat(review);
 }
 const active=()=>school().concat(tasks.map(taskItem)).sort(pending);
 const points=i=>[...(i.prior||[]),...i.times];
 const pastLabel=i=>i.personal?'已逾期':i.event?'已开始':i.times.some(p=>p.begin)?'已结束':'已过期';
 function urgency(i,p){
    if(completed(i))return 'finished';
    if(!p)return 'undated';
    const left=nextTime(p)-now();
    if(left<=0)return 'elapsed';
    if(left<=7200&&p.precision==='exact')return 'soon';
    return left<=86400?'today':'later';
 }
 const hues=['jade','violet','ocean','rose','gold','sky'];
 function hue(i){
    if(/考试|考务/.test(i.category))return 'violet';
    if(/活动|社团|招募/.test(i.category))return 'rose';
    if(/学习|作业|课程|教学/.test(i.category))return 'ocean';
    if(/生活|个人/.test(i.category))return 'jade';
    if(/费用|资助/.test(i.category))return 'gold';
    if(/班级|年级|学校|校务/.test(i.category))return 'sky';
    return hues[Array.from(i.category).reduce((n,c)=>n+c.codePointAt(0),0)%hues.length];
 }
 function dateText(p){
    const at=dayOf(p),d=day(at);
    if(d===today())return '今天';
    if(d===day(now()+86400))return '明天';
    if(d===day(now()-86400))return '昨天';
    return d.slice(0,4)===today().slice(0,4)?monthDay(at):d.replaceAll('-','/');
 }
 function leftText(p){
    if(p.precision==='date')return p.personal?'全天':'时刻待核';
    const minutes=Math.max(1,Math.ceil((nextTime(p)-now())/60)),h=Math.floor(minutes/60),m=minutes%60;
    const text=h>=24?Math.floor(h/24)+' 天'+(h%24?' '+h%24+' 小时':''):h?h+' 小时'+(m?' '+m+' 分':''):m+' 分钟';
    return (p.precision==='noon'?'约剩 ':'剩 ')+text;
 }
 function statusText(i,p){
    if(completed(i))return '已处理';
    if(!p)return '';
    if(p.edge<=now())return pastLabel(i);
    if(p.begin)return p.begin>now()?'距开始 '+leftText(p).replace(/^剩 /,''):'进行中';
    if(p.precision!=='date'&&p.edge-now()<=86400)return leftText(p);
    return i.personal?fmt(dayOf(p),{weekday:'short'}):i.event?'活动开始':'截止';
 }
 const summaryFor=(i,p)=>i.personal?joined(i.place,i.note):i.note||(i.event?joined(i.action||p.label,i.update):i.partial||i.times.length>1?p.label:i.action||p.label);
 function categoryFilter(list){
    const control=one('label','category-filter'),select=one('select');
    select.id='filter-category';select.setAttribute('aria-label','按分类筛选');
    select.add(new Option('全部分类','全部'));
    let label='分类';
    for(const manual of [true,false]){
       const group=one('optgroup'),names=new Map();
       group.label=manual?'自建事项':'群通知';
       for(const i of list)if(!!i.personal===manual)names.set(categoryKey(i),i.category);
       for(const [id,name] of names){
          group.append(new Option(name,id));
          if(filter===id)label=name;
       }
       if(names.size)select.append(group);
    }
    select.value=filter;
    if(select.selectedIndex<0)select.value='全部';
    control.classList.toggle('selected',select.value!=='全部');
    select.onchange=()=>{filter=select.value;render()};
    control.append(one('span','',label),icon('next'),select);
    return control;
 }
 function dateBar(){
    $('#date').textContent=fmt(now(),{month:'long',day:'numeric',weekday:'long'})+'  ·  北京时间';
    $('#heading').textContent=({home:'校园信箱',done:'已处理',calendar:'月历总览',settings:'设置'})[tab];
 }
 function render(){drawPage();shadeTabs()}
 function drawPage(){
    dateBar();
    const entered=!!feed||localMode;
    $('#loading').hidden=true;$('#nav').hidden=!entered;$('#pair').hidden=entered;
    $('#home').hidden=!entered||!['home','done'].includes(tab);
    const calendarMode=entered&&tab==='calendar';
    $('main').classList.toggle('month-view',calendarMode);
    $('#month-nav').hidden=!calendarMode;
    if(!calendarMode&&$('#day-sheet').open)$('#day-sheet').close();
    $('#calendar').hidden=!entered||tab!=='calendar';$('#settings').hidden=!entered||tab!=='settings';
    $('#refresh').hidden=!feed||tab==='calendar';
    $('#add').hidden=!entered||!['home','calendar'].includes(tab);
    $('#local').textContent=tasks.length?'打开自建事项':'仅使用自建事项';
    if(!entered)return;
    $('#nav').dataset.view=tab;
    all('#nav button').forEach(b=>{if(b.dataset.tab===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
    const entries=active();
    if(opened&&!entries.some(x=>x.id===opened))closeDetail();
    if(tab==='settings'){showSettings();return}
    if(tab==='calendar'){renderMonth(entries);return}
    const base=entries.filter(i=>completed(i)===(tab==='done'));
    const list=base.filter(i=>tab==='done'||filter==='往期'||!i.late||edgeOf(i)>horizon());
    const total=tab==='done'?base.length:base.filter(i=>!i.late&&!i.review).length;
    const uncertain=base.filter(i=>i.review).length;
    const count=tab==='done'?total+' 项已处理':total+' 项待处理'+(uncertain?' · '+uncertain+' 待核':'');
    $('#sync').textContent=count+(feed?'  ·  '+(online?'摘要发布 ':'离线副本 ')+short(feed.synced):'  ·  自建事项保存在此设备');
    const filters=$('#filters'),left=filters.scrollLeft;filters.replaceChildren();filters.hidden=tab==='done';
    const types=['全部','今天','24 小时内',...(feed?['自建','群通知']:[]),'重要',...new Set(list.filter(i=>!i.personal).map(i=>i.kind))];
    if(list.some(i=>i.priority==='high'))types.splice(3,0,'高优先级');
    if(base.some(i=>i.late))types.splice(2,0,'往期');
    if(uncertain)types.splice(1,0,'时间待核');
    if(!types.includes(filter)&&!list.some(i=>categoryKey(i)===filter))filter='全部';
    for(const t of types){
       const b=button(t===filter?'selected':'',t,()=>{filter=t;render()});
       b.setAttribute('aria-pressed',String(t===filter));filters.append(b);
       if(t==='全部'&&list.length)filters.append(categoryFilter(list));
    }
    filters.scrollLeft=filter==='全部'?0:left;
    const visible=list.filter(i=>{
       switch(filter){
         case '自建':return !!i.personal;
         case '群通知':return !i.personal;
         case '高优先级':return i.priority==='high';
         case '重要':return i.flag;
         case '往期':return i.late;
         case '时间待核':return !!i.review;
         case '今天':return i.times.some(p=>day(dayOf(p))===today());
         case '24 小时内':return edgeOf(i)>now()&&edgeOf(i)-now()<=86400;
         default:return filter==='全部'||categoryKey(i)===filter||!i.personal&&i.kind===filter;
       }
    });
    const cards=$('#cards');cards.replaceChildren();
    if(!visible.length){
        const empty=one('div','empty');
        empty.append(icon(tab==='done'?'done':'inbox'),one('h3','',tab==='done'?'还没有已处理的事项':filter==='全部'?'没有待处理的事项':'没有符合条件的事项'));
        if(tab==='home')empty.append(button('new-link','＋ 新建事项',()=>edit()));
        else empty.append(one('p','','完成的事项和近期已处理的通知会显示在这里。'));
        cards.append(empty);return;
    }
    const current=visible.filter(i=>!i.late&&!i.review);
    const review=visible.filter(i=>i.review).sort((a,b)=>b.published-a.published);
    const past=visible.filter(i=>i.late).sort((a,b)=>edgeOf(b)-edgeOf(a));
    if(current[0]?.times.length&&tab==='home')cards.append(feature(current.shift()));
    for(const i of current)cards.append(compact(i));
    if(review.length){
       const label=one('div','recap');
       label.append(icon('clock'),one('h2','','时间待核'),one('span','','近 7 天 · '+review.length+' 项'));
       cards.append(label);
       for(const i of review)cards.append(compact(i));
    }
    if(past.length){
       const label=one('div','recap');
       label.append(icon('history'),one('h2','',tab==='done'||filter==='往期'?'过往事项':'近期回顾'),
          one('span','',(filter==='往期'||tab==='done'?'':'近 '+retention+' 天 · ')+past.length+' 项'));
       cards.append(label);
       for(const i of past)cards.append(compact(i));
    }
 }
 function tags(i){
    const line=one('div','tags');
    const tag=one('span','cat');
    tag.append(icon(i.personal?'tag':'inbox'),one('span','',i.category));
    line.append(tag);
    if(i.flag)line.append(icon('flag'));
    if(rank(i))line.append(one('span','priority '+i.priority,priorityText(i)));
    if(!i.personal)line.append(one('small','',i.kind));
    return line;
 }
 function compact(i){
    const p=i.late?i.times.at(-1):i.times[0];
    const row=one('article','compact '+(i.personal?'personal-row':'school-row')+' '+hue(i)+' '+urgency(i,p));
    row.append(toggleButton(i));
    const b=button(i.personal?'row-body personal-text':'row-body entry','',()=>openItem(i.id));
    const info=one('div','body-info');
    info.append(tags(i),one('h3',completed(i)?'strike':'',i.title));
    const detail=i.note||(i.personal?i.place:i.review||i.event||p?.begin?i.action:joined(i.partial?'部分已截止':'',p.label))||'';
    if(detail&&detail!==i.title&&detail!=='截止')info.append(one('p','row-note',i.personal?summaryFor(i):detail));
    const when=one('div','stamp');
    if(p){
       const instant=one('strong',p.begin?'range':p.precision==='date'?'all-day':'',timeLabel(p));
       when.append(one('span','stamp-date',dateText(p)),instant,one('small','stamp-status',statusText(i,p)));
       when.setAttribute('aria-label',joined(chineseDay(day(dayOf(p))),timeLabel(p),statusText(i,p)));
    }else if(i.review){
       when.append(one('span','stamp-date',dateText({edge:i.published})+'发布'),
                   one('small','stamp-status',i.sourceCount>1?i.sourceCount+' 个群':'截止待核'));
    }else when.append(one('span','stamp-date','未定日期'));
    b.append(info);
    if(!i.personal)b.append(when);
    if(i.update)b.append(one('p','update-line',i.update));
    row.append(b);
    if(i.personal){
       const editButton=button('quick-edit','',()=>edit(i));
       editButton.setAttribute('aria-label',joined('编辑事项',i.title,when.textContent));
       when.firstElementChild.prepend(icon('pencil'));
       editButton.append(when);row.append(editButton);
    }
    return row;
 }
 function toggleButton(i){
    const checked=completed(i);
    const b=button('check'+(checked?' checked':''),'',()=>toggle(i,b));
    b.setAttribute('aria-label',(checked?'恢复 ':'完成 ')+i.title);b.setAttribute('aria-pressed',String(checked));
    const mark=one('span');if(checked)mark.append(icon('tick'));b.append(mark);return b;
 }
 async function toggle(i,b){
    if(b.disabled)return;
    b.disabled=true;
    try{
       if(i.personal)await changeTask(i.id,i.rev,{...tasks.find(x=>x.id===i.id),done:!i.done});
       else{
          const next=new Set(done);
          if(next.has(i.id))next.delete(i.id);else next.add(i.id);
          if(saved)await store('put','done',Array.from(next).slice(-500));
          done=next;
       }
       if(opened)closeDetail();
       render();
    }catch(e){b.disabled=false;alert(storageError(e))}
 }
 function changeMonth(delta){
    const [y,m]=month.split('-').map(Number);
    const target=new Date(Date.UTC(y,m-1+delta,1));
    if(target.getUTCFullYear()<1900||target.getUTCFullYear()>9999)return;
    month=target.toISOString().slice(0,7);selected='';render();
 }
 function calendarAddDate(){
    return selected||(month===monthOf(today())?today():month+'-01');
 }
 function typeClass(i,p){
    return completed(i)?'finished':p&&p.edge<=now()?'past':i.flag?'flagged':i.personal?'own':'campus';
 }
 function calendarTitle(i){
    // Free space for the subject in small cells. Keep the full title in the day sheet.
    if(i.personal||i.title!==i.original)return i.title;
    const short=i.title.replace(/^(?:20\d{2}年\s*)?(?:[春秋]季学期\s*)?(?:关于\s*)?(.+?)(?:的通知)?$/u,'$1');
    return short.length>=4?short:i.title;
 }
 function renderMonth(entries){
    const c=$('#calendar');c.replaceChildren();
    const [y,m]=month.split('-').map(Number);
    const monthLabel=one('label','choose-month',y+'年'+m+'月');
    const picker=one('input');picker.type='month';picker.value=month;picker.min='1900-01';picker.max='9999-12';
    picker.setAttribute('aria-label','选择月份');
    picker.onchange=()=>{if(picker.value&&picker.validity.valid){month=picker.value;selected='';render()}};
    if(picker.type==='month')monthLabel.append(icon('next'),picker);
    $('#heading').replaceChildren(monthLabel);
    $('#month-nav').replaceChildren(iconButton('cal-move','上个月','back',()=>changeMonth(-1)),
       button('cal-today','今天',()=>{month=monthOf(today());selected=today();render()}),
       iconButton('cal-move','下个月','next',()=>changeMonth(1)));
    const panel=one('div','month-panel'),grid=one('div','month-grid');
    panel.append(grid);c.append(panel);
    const days=new Map();
    for(const i of entries){
       if(!includeDone&&completed(i))continue;
       for(const p of points(i)){
         const d=day(dayOf(p));
         if(monthOf(d)!==month)continue;
         if(!days.has(d))days.set(d,[]);
         days.get(d).push({i,p});
       }
    }
    for(const rows of days.values())rows.sort((a,b)=>Number(completed(a.i))-Number(completed(b.i))||Number(a.p.edge<=now())-Number(b.p.edge<=now())||nextTime(a.p)-nextTime(b.p)||rank(b.i)-rank(a.i));
    for(const label of '一二三四五六日')grid.append(one('div','weekday',label));
    const start=monthStart(month),offset=(new Date((start+28800)*1000).getUTCDay()+6)%7;
    const count=new Date(Date.UTC(y,m,0)).getUTCDate();
    const weeks=Math.ceil((offset+count)/7);
    grid.classList.toggle('six',weeks===6);
    for(let n=1-offset;n<=weeks*7-offset;n++){
       if(n<1||n>count){grid.append(one('div','blank'));continue}
       const d=month+'-'+pad(n),rows=days.get(d)||[],picked=d===selected;
       const cell=button('cell'+(picked?' selected':'')+(d===today()?' today':''),'',()=>{
          selected=d;
          for(const prev of grid.querySelectorAll('.cell.selected'))prev.classList.remove('selected');
          cell.classList.add('selected');
          showDay(d,rows);
       });
       cell.dataset.date=d;
       cell.classList.toggle('booked',rows.some(({i,p})=>!completed(i)&&p.edge>now()));
       cell.setAttribute('aria-haspopup','dialog');
       if(d===today())cell.setAttribute('aria-current','date');
       cell.setAttribute('aria-label',chineseDay(d)+'，'+rows.length+' 项 '+rows.map(({i})=>i.personal?joined(i.title,taskInfo(i)):i.title).join('，'));
       cell.append(one('span','date-num',n));
       if(rows.length>2)cell.append(one('span','overflow-count','+'+(rows.length-2)));
       for(const {i,p} of rows.slice(0,2))cell.append(one('span','mini '+typeClass(i,p)+(rows.length===1?' solo':''),calendarTitle(i)));
       grid.append(cell);
    }
    const keyline=one('div','keyline');
    for(const [type,txt] of [['campus','群通知'],['own','自建'],['flagged','重要'],['past','往期']]){
       const l=one('span');l.append(one('i',type),document.createTextNode(txt));keyline.append(l);
    }
    const state=button('include-done',includeDone?'隐藏已处理':'显示已处理',()=>{includeDone=!includeDone;render()});
    state.setAttribute('aria-pressed',String(includeDone));keyline.append(state);panel.append(keyline);
    if($('#day-sheet').open)showDay(selected,days.get(selected)||[]);
 }
 function showDay(d,rows){
    const sheet=$('#day-sheet'),list=$('#day-items');
    $('#day-title').textContent=chineseDay(d);
    $('#day-count').textContent=rows.length+' 项';
    list.replaceChildren();
    for(const {i,p} of rows){
       const row=one('div','agenda-row '+typeClass(i,p));
       const body=button('agenda-body','',()=>{sheet.close();openItem(i.id,p.edge)});
       const meta=one('div','agenda-meta');
       meta.append(one('b','tone '+urgency(i,p),timeLabel(p)),one('span','task-tag',i.category));
       if(rank(i))meta.append(one('span','priority '+i.priority,priorityText(i)));
       if(i.flag)meta.append(icon('flag'));
       if(p.edge<=now())meta.append(one('span','',pastLabel(i)));
       if(completed(i))meta.append(one('span','','已处理'));
       body.append(meta,one('h3',completed(i)?'strike':'',i.title));
       const text=p.edge<=now()&&i.partial?p.label:summaryFor(i,p);
       if(text&&text!==i.title)body.append(one('p','snippet',text));
       row.append(body,toggleButton(i));list.append(row);
    }
    if(!rows.length)list.append(one('p','day-empty',includeDone?'当天暂无安排':'当天没有待处理的事项'));
    $('#day-add').onclick=()=>{sheet.close();edit(null,d)};
    if(!sheet.open){sheet.showModal();sheet.scrollTop=0}
 }
 function feature(i){
    const p=i.times[0],b=button('feature '+hue(i)+' '+urgency(i,p),'',()=>openItem(i.id));
    const head=one('div','featuretop'),tag=one('span','feature-tag');
    tag.append(icon('clock'),document.createTextNode(i.personal?'最近安排':p.begin?(p.begin>now()?'距开始':'进行中 · 距结束'):i.event?'距活动开始':'最近截止'));
    head.append(tag);
    const at=dayOf(p),date=day(at);
    if(date===today()||date===day(now()+86400))head.append(one('span','',dayLabel(at)));
    const numeral=one('span','feature-day');
    const month=date.slice(0,4)===today().slice(0,4)?Number(date.slice(5,7))+'月':date.slice(0,7).replace('-','.');
    numeral.setAttribute('aria-label',chineseDay(date));
    numeral.append(one('b','',Number(date.slice(-2))),one('small','',joined(month,fmt(at,{weekday:'short'}))));
    const title=one('h2','',i.title);
    const stamp=one('div','feature-date');
    if(p.precision!=='date')stamp.append(one('strong',p.begin?'range':'',timeLabel(p)));
    stamp.append(one('span','countdown',leftText(p)));
    const line=one('div','feature-note'),category=one('span','hero-cat',joined(i.personal?taskInfo(i):i.category,i.flag?'重要':''));
    const note=i.personal?summaryFor(i):i.note||(i.event||p.begin?i.action:i.partial?'部分已截止 · '+p.label:i.start>now()?'尚未开始':p.label);
    line.append(category);
    if(note&&note!==i.title)line.append(one('span','hero-note',note));
    b.append(head,title,stamp,line,numeral);
    if(i.update)b.append(one('p','update-line',i.update));
    return b;
 }
 function closeDetail(){opened=null;$('#sheet').close()}
 function openItem(id,edge=null){
   const i=active().find(x=>x.id===id);
   if(!i){closeDetail();render();return}
   opened=id;
   const d=$('#detail');d.replaceChildren();
   $('#detail-kind').textContent=joined(i.personal?'自建事项':'学校通知',i.late?pastLabel(i):i.review?'时间待核':'');
   const title=one('h2','',i.title);title.id='detail-title';d.append(title);
   if(!i.personal&&i.title!==i.original)d.append(one('p','note','原标题 · '+i.original));
   const meta=one('p','note',(i.flag?'重要 · ':'')+(i.personal?joined(taskInfo(i),i.done?'已处理':i.late?'已逾期':''):i.kind+' · '+i.category+(i.posted?'  /  发布于 '+i.posted:'')));
   d.append(meta);
   const label=(sym,text)=>{const h=one('div','label');h.append(icon(sym),document.createTextNode(text));d.append(h)};
   label('clock',i.personal?'计划时间 · 北京时间':i.event||i.times.some(p=>p.begin)?'活动安排 · 北京时间':'办理时间 · 北京时间');
   if(!i.times.length)d.append(one('p','',i.review?(i.sourceCount>1?i.sourceCount+' 个群发布了相同通知。':'')+'正文未写明截止时间，请回群核对原通知。':'未定日期'));
   for(const p of points(i)){
      const line=one('div','when tone '+urgency(i,p)+(p.edge===edge?' focus-point':''));
      line.append(one('span','',i.personal?chineseDay(i.date):joined(p.begin?'起止时间':p.label,p.edge<=now()?pastLabel(i):'')),one('b','',i.personal?timeLabel(p):p.begin?p.date.slice(0,10)+' '+timeLabel(p):p.date));d.append(line)
   }
   if(i.personal&&i.place){label('pin','地点');d.append(one('p','',i.place))}
   if(i.note){label('pencil','我的备注');d.append(one('p','',i.note))}
   if(!i.personal){
      if(i.event)d.append(one('p','note','仅注明开始时间。结束时间请以群通知为准。'));
      if(i.update){label('inbox','同群补充通知');d.append(one('p','update-line',i.update))}
      if(i.partial)d.append(one('p','note','部分批次已截止，请核对剩余时间。'));
      if(i.times.some(p=>p.precision!=='exact'))d.append(one('p','note','未写具体时刻的请尽早核对原文，中午按 12 点估算。'));
      if(i.start>now()&&!i.times.some(p=>p.begin))d.append(one('p','note',short(i.start)+' 开始办理。'));
      if(i.audience){label('people','适用对象');d.append(one('p','',i.audience))}
      if(i.action&&i.action!==i.title){label('inbox','通知要点');d.append(one('p','',i.action))}
      d.append(one('p','note','群通知摘要，最新变更和附件请回 QQ 核对。'));
   }
   const actions=one('div','actions');
   actions.append(button('secondary',i.personal?'编辑事项':'编辑标题与备注',()=>edit(i)));
   if(!i.personal){
      const p=points(i).find(t=>t.edge===edge)||(i.late?i.times.at(-1):i.times[0]);
      actions.append(button('secondary','另建事项',()=>edit(null,p?day(dayOf(p)):'',{title:i.title,note:i.note,category:'学校',time:!p||p.precision==='date'?'':clock(p.begin||p.edge)})));
   }
   const finish=button('primary',completed(i)?(i.late?'移回往期':'恢复到事项'):'标为已处理',()=>toggle(i,finish));
   d.append(actions,finish);
   if(!$('#sheet').open){$('#sheet').showModal();$('#sheet').scrollTop=0}
 }
 function fields(){
    return {title:$('#title').value,note:$('#notes').value,flag:$('#flagged').checked,
      category:$('#category').value||$('#custom-category').value,
      priority:$('#priority').value,place:$('#place').value,
      date:$('#dated').checked?$('#due').value:'',time:$('#dated').checked&&$('#timed').checked?$('#time').value:''};
 }
 function fieldState(){
    const dated=$('#dated').checked,timed=dated&&$('#timed').checked;
    const custom=!editing.linked&&!$('#category').value;
    $('#custom-row').hidden=$('#custom-category').disabled=!custom;
    $('#custom-category').required=custom;
    $('#time-row').hidden=!dated;
    for(const [k,on] of [['due',dated],['time',timed]]){
        const el=$('#'+k);el.hidden=el.disabled=!on;el.required=on;
    }
 }
 function edit(i=null,d=today(),seed={}){
    if(opened)closeDetail();
    const linked=!!i&&!i.personal;
    editing={i,linked};
    $('#editor-title').textContent=linked?'编辑学校通知':i?'编辑事项':'新建事项';
    $('#title').value=i?.title||seed.title||'';
    $('#notes').value=i?.note||seed.note||'';
    $('#flagged').checked=!!i?.flag;
    $('#task-options').hidden=$('#priority-row').hidden=linked;
    const category=$('#category');
    const choices=new Set([...categories,...tasks.map(t=>t.category).filter(Boolean)]);
    category.replaceChildren(...Array.from(choices,c=>new Option(c,c)),new Option('自定义…',''));
    category.value=(!linked&&i?.category)||seed.category||(tab==='home'&&filter.startsWith('manual:')?filter.slice(7):'个人');
    if(category.selectedIndex<0)category.value='个人';
    $('#custom-category').value='';
    $('#priority').value=priorities.includes(i?.priority)?i.priority:'none';
    $('#place').value=i?.place||'';
    $('#schedule').hidden=linked;
    $('#dated').checked=!linked&&(i?!!i.date:!!d);
    $('#due').value=i?.date||d||today();
    $('#time').value=i?.time||seed.time||'09:00';
    $('#timed').checked=!!(i?.time||seed.time);
    $('#save').textContent=i?'保存':'添加';
    $('#remove').hidden=!i||linked&&!overrides[i.id];
    $('#remove').textContent=linked?'还原学校通知':'删除事项';
    $('#edit-hint').textContent=linked?'标题、备注和重要标记仅在本设备生效。原始时间由学校通知更新。':'仅保存在当前浏览器。按北京时间安排，相同时间按优先级排序。';
    fieldState();$('#edit-error').hidden=true;initial=JSON.stringify(fields());
    $('#editor').showModal();$('#editor').scrollTop=0;
    if(!i)$('#title').focus({preventScroll:true});
 }
 function cancelEdit(){
    if(saving)return;
    if(JSON.stringify(fields())!==initial&&!confirm('放弃尚未保存的修改？'))return;
    editing=null;$('#editor').close();
 }
 async function commitEdit(remove=false){
    if(!editing||saving)return;
    const {i,linked}=editing,f=fields();
    const error=text=>{$('#edit-error').textContent=text;$('#edit-error').hidden=false};
    f.title=f.title.trim();f.note=f.note.trim();f.category=f.category.trim();f.place=f.place.trim();
    if(!remove&&!f.title){error('请填写事项标题。');$('#title').focus();return}
    if(!remove&&!linked&&!f.category){error('请填写分类名称。');$('#custom-category').focus();return}
    if(!remove&&f.date&&!Number.isFinite(taskDate(f))){error('请检查日期和时间。');return}
    if(remove&&!confirm(linked?'清除本机修改，恢复学校原标题和标记？':'确定删除这条自建事项？'))return;
    saving=true;$('#save').disabled=$('#remove').disabled=true;
    try{
       if(linked){
          const copy={...overrides},alias=f.title===i.original?'':f.title;
          if(remove||!alias&&!f.note&&!f.flag)delete copy[i.id];
          else copy[i.id]={title:alias,note:f.note,flag:f.flag};
          await store('put','edits',copy);overrides=copy;
       }else{
          const id=i?.id||'local-'+uid();
          await changeTask(id,i?.rev,remove?null:{id,...f,done:i?.done||false});
          if(!remove){
             if(tab==='calendar'&&f.date){month=monthOf(f.date);selected=f.date;if(i?.done)includeDone=true}
             else if(!i||tab==='calendar'){tab=i?.done?'done':'home';filter='全部'}
             else filter='全部';
          }
       }
       editing=null;$('#editor').close();render();
       if(!i||tab==='calendar')window.scrollTo(0,0);
    }catch(e){error(storageError(e))}
    finally{saving=false;$('#save').disabled=$('#remove').disabled=false}
 }
 function shadeTabs(){
   const bar=$('#nav'),page=tab==='settings'?$('#settings'):$('#home');
   const overlap=!bar.hidden&&tab!=='calendar'&&page.getBoundingClientRect().bottom>bar.getBoundingClientRect().top;
   document.body.classList.toggle('under-tabs',overlap);
 }
 // Keep native clicks and keyboard activation. A horizontal drag previews the tab under the finger.
 function wireTabs(){
   const bar=$('#nav'),tabs=all('#nav button');
   let held=null;
   window.addEventListener('scroll',shadeTabs,{passive:true});
   window.addEventListener('resize',shadeTabs);
   tabs.forEach(b=>b.onclick=()=>navigate(b.dataset.tab));
   const stop=()=>{
      held=null;bar.classList.remove('pressed','dragging');
      bar.style.removeProperty('--drag');bar.style.removeProperty('--reflection');
   };
   bar.addEventListener('pointerdown',e=>{
      const target=e.target.closest('button');
      if(!target||!e.isPrimary||e.button!==0)return;
      const r=tabs[0].getBoundingClientRect();
      held={id:e.pointerId,start:e.clientX,left:r.left,w:r.width,index:tabs.indexOf(target),drag:false};
      bar.style.setProperty('--drag',String(held.index));bar.classList.add('pressed');
   });
   bar.addEventListener('pointermove',e=>{
      if(!held||e.pointerId!==held.id)return;
      if(!held.drag&&Math.abs(e.clientX-held.start)<6)return;
      if(!held.drag){held.drag=true;bar.setPointerCapture(e.pointerId);bar.classList.add('dragging')}
      const value=Math.min(tabs.length-1,Math.max(0,(e.clientX-held.left)/held.w-.5));
      held.index=Math.round(value);
      bar.style.setProperty('--drag',String(value));
      bar.style.setProperty('--reflection',(10+value*16)+'%');
   });
   bar.addEventListener('pointerup',e=>{
      if(!held||e.pointerId!==held.id)return;
      const {index,drag}=held,r=bar.getBoundingClientRect();stop();
      if(drag&&e.clientY>=r.top-16&&e.clientY<=r.bottom+16&&e.clientX>=r.left-10&&e.clientX<=r.right+10)navigate(tabs[index].dataset.tab);
   });
   bar.addEventListener('pointercancel',stop);
   bar.addEventListener('lostpointercapture',e=>{if(e.target===bar)stop()});
   bar.addEventListener('pointerleave',e=>{if(!bar.hasPointerCapture(e.pointerId))stop()});
   window.addEventListener('blur',stop);
 }
 function navigate(dest){
    tab=dest;filter='全部';
    if(tab==='calendar'){selected='';month=monthOf(today())}
    render();window.scrollTo(0,0);
 }
 function showSettings(){
   const s=$('#settings');s.replaceChildren();
   const panel=(sym,title)=>{const block=one('div','panel'),h=one('h3');h.append(icon(sym),document.createTextNode(title));block.append(h);s.append(block);return block};
   const history=panel('history','近期回顾');
   const row=one('div','settingline'),duration=one('select');duration.id='retention';
   for(const days of retentionChoices)duration.add(new Option('近 '+days+' 天',String(days)));
   duration.value=String(retention);duration.setAttribute('aria-label','回顾范围');
   duration.onchange=()=>{
      retention=Number(duration.value);
      try{localStorage.setItem('campus-recent-days',String(retention))}catch{msg('本次设置已生效，浏览器未能保存。')}
      render();
   };
   row.append(one('span','','回顾范围'),duration);
   history.append(row,one('p','','已过期的通知和已开始的活动不计入待处理。加密摘要最多保留近 7 天的记录。更早的自建事项仍可在「往期」和月历查看。'));
   const personal=panel('list','自建事项');
   personal.append(one('p','',tasks.length+' 项保存在当前浏览器。学校同步不会覆盖它们。清除网站数据会删除自建事项，Safari 和主屏幕应用的数据可能分开。'));
   if(!feed){
     personal.append(button('secondary','连接学校通知',()=>{localMode=false;tab='home';render();window.scrollTo(0,0)}));return
   }
   const conn=panel('shield','学校同步');
   const notices=school();
   for(const [n,v] of [['来源','Mac · 校园信箱'],['摘要发布',short(feed.synced)],['有效通知',notices.filter(i=>!i.late&&!i.review).length+' 条'],['时间待核',notices.filter(i=>i.review).length+' 条'],['往期通知',notices.filter(i=>i.late).length+' 条'],['解密密钥',saved?'已保存在本设备':'仅本次有效']]){
     const line=one('div','settingline');line.append(one('span','',n),one('b','',v));conn.append(line)
   }
   conn.append(one('p','','近 7 天有办理要求但缺少期限的通知单列为「时间待核」，不计入有效通知。页面打开时每分钟刷新一次，摘要内容有变化时才会重新发布。'),button('secondary','立即刷新',()=>refresh()));
   const install=panel('share','添加到 iPhone 主屏幕');
   install.append(one('p','','在 Safari 点“分享”，选择“添加到主屏幕”。如果主屏幕版本要求重新配对，请在 Mac 的「校园同步」中复制配对码，在手机上粘贴。'));
   const privacy=panel('controls','设备与隐私');
   privacy.append(one('p','','密文保存在公开仓库。配对码可以解锁通知，请只在自己的设备使用。已处理的标记只保存在当前浏览器。'));
   s.append(button('danger','移除此设备的配对',async()=>{
     if(!confirm('清除本设备的配对、学校通知副本、修改和已处理标记？自建事项会保留。'))return;
     epoch++;
     try{if(db)await store('clear')}catch{msg('未能移除配对，请在 Safari 设置中清除此站点的数据。');return}
     key=feed=null;localMode=tasks.length>0;overrides={};done.clear();tab='home';filter='全部';saved=false;msg('');render();
   }));
 }
 async function request(url){
   const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),url===raw?5000:10000);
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
      // Pages and the repository can update at different times. Show the first
      // authenticated copy immediately and accept a newer copy if it arrives.
      const requests=(fromGit?[feedURL,raw]:[feedURL]).map(async url=>{
         const buf=await request(url);
         return {buf,decoded:await decode(buf,activeKey)};
      });
      let first;
      try{first=await Promise.any(requests)}
      catch(e){throw e.errors?.find(x=>x.message==='wrong')||Error('network')}
      if(ticket!==epoch)return;
      const accept=async ({buf,decoded})=>{
         if(ticket!==epoch||feed&&decoded.synced<feed.synced)return false;
         if(key!==activeKey)saved=await put('key',activeKey);
         if(ticket!==epoch)return false;
         const changed=feed?.synced!==decoded.synced;
         key=activeKey;feed=decoded;online=true;localMode=false;
         const cached=saved&&await put('box',buf);
         if(ticket!==epoch)return false;
         msg(!saved?'浏览器未能保存配对，下次打开需要重新扫码。':cached?'':'已更新，暂时无法保存离线副本。');
         if(changed&&opened){if(active().some(i=>i.id===opened))openItem(opened);else closeDetail()}
         render();
         return true;
      };
      let accepted=await accept(first);
      if(requests.length>1){
         for(const result of await Promise.allSettled(requests)){
            if(result.status==='fulfilled'&&result.value.decoded.synced>first.decoded.synced){
               accepted=await accept(result.value)||accepted;
            }
         }
      }
      if(!accepted&&ticket===epoch){online=false;msg('服务器版本较旧，暂时保留较新的本地副本。')}
   }catch(e){
      if(ticket!==epoch)return;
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
   const onScroll=()=>document.body.classList.toggle('scrolled',window.scrollY>8);
   onScroll();window.addEventListener('scroll',onScroll,{passive:true});
   $('#unlock').onsubmit=e=>{e.preventDefault();const s=$('#secret').value;$('#secret').value='';enter(s)};
   $('#day-sheet').onclose=()=>{if(!$('#day-sheet').open)$('#day-items').replaceChildren()};
   $('#day-close').onclick=()=>$('#day-sheet').close();
   $('#day-sheet').onclick=e=>{if(e.target===$('#day-sheet')&&e.clientY<e.target.getBoundingClientRect().top)e.target.close()};
   $('#local').onclick=()=>{localMode=true;msg('');navigate('home')};
   $('#add').onclick=()=>edit(null,tab==='calendar'?calendarAddDate():today());
   $('#cancel').onclick=cancelEdit;$('#editor').oncancel=e=>{e.preventDefault();cancelEdit()};
   $('#dated').onchange=$('#timed').onchange=$('#category').onchange=fieldState;
   $('#write').onsubmit=e=>{e.preventDefault();commitEdit()};
   $('#remove').onclick=()=>commitEdit(true);
   $('#refresh').onclick=()=>refresh();$('#close').onclick=closeDetail;
   $('#sheet').onclose=()=>{if(!$('#sheet').open)opened=null};$('#sheet').onclick=e=>{if(e.target===$('#sheet')&&e.clientY<$('#sheet').getBoundingClientRect().top)$('#sheet').close()};
   wireTabs();
   if(!window.isSecureContext||!crypto.subtle){msg('请用 Safari 打开 HTTPS 配对链接。');$('#loading').hidden=true;return}
   try{await initDB()}catch{}
   try{await initPlanner();await readTasks()}catch{msg('无法读取自建事项，请检查浏览器是否允许保存网站数据。')}
   overrides=await get('edits')||{};
   if('serviceWorker' in navigator&&fromGit)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
   key=await get('key');saved=!!key;done=new Set(await get('done')||[]);
   if(key){try{const b=await get('box');if(b)feed=await decode(b,key)}catch{}}
   localMode=tasks.length>0&&!feed&&!fragment.startsWith('k=');
   if(feed||localMode)render();
   if(fragment.startsWith('k='))await enter(fragment.slice(2));
   else if(key)await refresh();else render();
   window.addEventListener('hashchange',()=>{
     const frag=location.hash.slice(1);history.replaceState(null,'',location.pathname);
     if(frag.startsWith('k='))enter(frag.slice(2));
   });
   let lastIds='';
   const tick=()=>{
     if(document.hidden||!feed&&!localMode)return;
     const ids=today()+retention+active().map(x=>x.id+':'+points(x).length+':'+x.times.length+':'+x.late+':'+nextTime(x.times[0])+':'+urgency(x,x.times[0])+':'+x.rev).join('/');
     if(ids!==lastIds&&opened){if(active().some(x=>x.id===opened))openItem(opened);else $('#sheet').close()}
     if(!editing&&!opened&&(tab==='home'||ids!==lastIds))render();
     lastIds=ids;
     if(key&&Date.now()-updated>=60000)refresh();
   };
   setInterval(tick,15000);
   document.addEventListener('visibilitychange',async()=>{
     if(document.hidden)return;
     try{if(planner)await readTasks()}catch{}
     updated=0;tick();
   });
   window.addEventListener('online',()=>{if(key)refresh()});
 }
 start().catch(()=>{msg('启动失败，请在 Safari 中重新打开链接。');render()});
})();
