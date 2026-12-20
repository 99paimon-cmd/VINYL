'use strict';
const $=id=>document.getElementById(id);
const defaults=()=>({records:[],settings:{theme:'dark',currency:'RUB',view:'grid'}});
let state=defaults(),db=null,tab='collection',editing=null,cover='',installPrompt=null,toastTimer,ready=false,coverToken=0;
const symbols={RUB:'₽',EUR:'€',USD:'$',GBP:'£',KZT:'₸'};
const fields=['artist','title','year','genre','format','speed','label','catalog','country','condition','sleeve','price','date','status','notes'];
const dateString=()=>new Date().toISOString();
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const norm=s=>String(s??'').trim();
const safeCover=s=>typeof s==='string'&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s)?s:'';
function cleanRecord(r){
 if(!r||typeof r!=='object'||!norm(r.artist)||!norm(r.title))throw Error('В записи отсутствует исполнитель или альбом.');
 const out={id:norm(r.id)||uid(),createdAt:norm(r.createdAt)||dateString(),updatedAt:norm(r.updatedAt)||dateString(),cover:safeCover(r.cover)};
 for(const f of fields)out[f]=norm(r[f]).slice(0,f==='notes'?3000:180);
 if(!['collection','wishlist'].includes(out.status))out.status='collection';
 if(out.price!==''&&(!Number.isFinite(Number(out.price))||Number(out.price)<0||Number(out.price)>999999999))out.price='';
 return out;
}
function cleanState(data){
 if(!data||!Array.isArray(data.records))throw Error('Неверный формат резервной копии.');
 const s=defaults(),seen=new Set();s.records=data.records.map(r=>{let v=cleanRecord(r);if(seen.has(v.id))v.id=uid();seen.add(v.id);return v;});
 const config=data.settings||{};
 if(['light','dark','system'].includes(config.theme))s.settings.theme=config.theme;
 if(Object.hasOwn(symbols,config.currency))s.settings.currency=config.currency;
 if(['grid','list'].includes(config.view))s.settings.view=config.view;
 return s;
}
async function initialize(){
 try{
  db=await new Promise((resolve,reject)=>{const rq=indexedDB.open('vinyl-catalog-v1',1);rq.onupgradeneeded=()=>rq.result.createObjectStore('state');rq.onsuccess=()=>resolve(rq.result);rq.onerror=()=>reject(rq.error);rq.onblocked=()=>reject(Error('База данных занята'));});
  const data=await new Promise((resolve,reject)=>{const rq=db.transaction('state').objectStore('state').get('app');rq.onsuccess=()=>resolve(rq.result);rq.onerror=()=>reject(rq.error);});
  if(data)state=cleanState(data);
 }catch(e){db=null;try{const raw=localStorage.getItem('vinyl-state-v1');if(raw)state=cleanState(JSON.parse(raw));}catch(e){toast('Не удалось прочитать локальные данные.');}}
 ready=true;applySettings();render();
}
async function persist(next){
 if(!ready)throw Error('Хранилище ещё загружается.');
 if(db)await new Promise((resolve,reject)=>{const t=db.transaction('state','readwrite');t.objectStore('state').put(next,'app');t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);});
 else localStorage.setItem('vinyl-state-v1',JSON.stringify(next));
 state=next;
}
function toast(msg){$('toast').textContent=msg;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3500);}
function currency(v){return new Intl.NumberFormat('ru-RU',{style:'currency',currency:state.settings.currency,maximumFractionDigits:2}).format(v);}
function element(name,cls,str){const e=document.createElement(name);if(cls)e.className=cls;if(str!==undefined)e.textContent=str;return e;}
function recordArt(){const disc=element('div','record');disc.append(element('div','record-label'));return disc;}
function setCover(target,value){target.replaceChildren();if(value){const img=element('img');img.src=value;img.alt='Обложка пластинки';target.append(img);}else target.append(recordArt());}
function applySettings(){const s=state.settings;document.documentElement.dataset.theme=s.theme==='system'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):s.theme;$('theme').value=s.theme;$('currency').value=s.currency;$('currencyLabel').textContent=symbols[s.currency];$('viewBtn').classList.toggle('list',s.view==='list');$('viewBtn').setAttribute('aria-pressed',String(s.view==='list'));$('records').classList.toggle('list',s.view==='list');document.querySelector('meta[name=theme-color]').content=document.documentElement.dataset.theme==='light'?'#f0ede6':'#262622';}
function render(){
 const collection=state.records.filter(r=>r.status==='collection'),wish=state.records.filter(r=>r.status==='wishlist');
 $('count').textContent=collection.length;$('artists').textContent=new Set(collection.map(r=>r.artist.toLocaleLowerCase())).size;
 const priced=collection.filter(r=>r.price!==''&&Number.isFinite(Number(r.price)));
 $('value').textContent=priced.length?currency(priced.reduce((a,r)=>a+Number(r.price),0)):'—';$('valueHint').textContent=priced.length?'Цены '+priced.length+' из '+collection.length:'По указанным ценам';
 $('collectionBadge').textContent=collection.length;$('wishBadge').textContent=wish.length;
 document.querySelectorAll('.tab').forEach(b=>{b.classList.toggle('selected',b.dataset.tab===tab);b.setAttribute('aria-pressed',String(b.dataset.tab===tab));});
 const pool=tab==='collection'?collection:wish;
 const filter=$('genreFilter'),last=filter.value;filter.replaceChildren(new Option('Все жанры',''));[...new Set(pool.map(r=>r.genre).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru')).forEach(g=>filter.add(new Option(g,g)));if([...filter.options].some(o=>o.value===last))filter.value=last;
 const q=$('search').value.toLocaleLowerCase().trim(),genre=filter.value;
 const filtered=pool.filter(r=>(!genre||r.genre===genre)&&(!q||fields.some(f=>r[f].toLocaleLowerCase().includes(q))));
 const compare=(a,b)=>a.localeCompare(b,'ru',{numeric:true,sensitivity:'base'});
 filtered.sort((a,b)=>{switch($('sort').value){case'artist':return compare(a.artist,b.artist)||compare(a.title,b.title);case'title':return compare(a.title,b.title);case'year':return Number(b.year||0)-Number(a.year||0);case'price':return Number(b.price||0)-Number(a.price||0);default:return compare(b.createdAt,a.createdAt);}});
 $('resultInfo').textContent=pool.length?'Показано '+filtered.length+' из '+pool.length:'';
 $('records').replaceChildren();for(const r of filtered){
  const button=element('button','album');button.type='button';button.setAttribute('aria-label',r.artist+' — '+r.title+', редактировать');
  const art=element('div','album-art');setCover(art,r.cover);
  const details=element('div','album-details');details.append(element('strong','',r.title),element('span','',r.artist+(r.year?' · '+r.year:'')));
  const meta=element('div','album-meta');meta.append(element('span','',r.format||'Винил'),element('span','',r.price!==''?currency(Number(r.price)):(r.condition?r.condition.split(' — ')[0]:'—')));details.append(meta);
  button.append(art,details);button.addEventListener('click',()=>openForm(r));$('records').append(button);
 }
 $('empty').hidden=filtered.length>0;
 if(!filtered.length){const has=pool.length>0;$('emptyTitle').textContent=has?'Ничего не найдено':tab==='collection'?'Начните свою коллекцию':'Список желаний пуст';$('emptyText').textContent=has?'Попробуйте изменить запрос или фильтр.':tab==='collection'?'Добавьте первую пластинку — обложку, исполнителя, альбом и другие детали.':'Сохраните пластинки, которые мечтаете найти.';$('emptyAdd').textContent=has?'Сбросить фильтры':'+ Добавить пластинку';}
}
function switchTab(t){tab=t;$('search').value='';$('genreFilter').value='';render();}
function openForm(r=null){if(!ready)return;editing=r?.id||null;cover=r?.cover||'';coverToken++;const form=$('recordForm');form.reset();$('coverInput').value='';$('formTitle').textContent=r?'Карточка пластинки':'Новая пластинка';$('deleteBtn').hidden=!r;for(const f of fields){if(r)form.elements[f].value=r[f]??'';}if(!r)form.elements.status.value=tab;setCover($('coverPreview'),cover);$('removeCover').hidden=!cover;$('recordDialog').showModal();form.elements.artist.focus();}
async function imageData(file){
 if(!file.type.startsWith('image/'))throw Error('Выберите изображение.');
 if(file.size>35*1024*1024)throw Error('Изображение слишком большое (максимум 35 МБ).');
 const url=URL.createObjectURL(file);try{
 const img=await new Promise((resolve,reject)=>{let i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Не удалось открыть изображение.'));i.src=url;});
 const ratio=Math.min(1,850/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*ratio));c.height=Math.max(1,Math.round(img.naturalHeight*ratio));const ctx=c.getContext('2d');ctx.fillStyle='#eee';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.84);
 }finally{URL.revokeObjectURL(url);}
}
$('coverInput').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;const token=++coverToken;try{const img=await imageData(f);if(token!==coverToken)return;cover=img;setCover($('coverPreview'),cover);$('removeCover').hidden=false;}catch(e){toast(e.message);}e.target.value='';});
$('removeCover').onclick=()=>{coverToken++;cover='';setCover($('coverPreview'),cover);$('removeCover').hidden=true;};
$('recordForm').addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.target),old=state.records.find(r=>r.id===editing),r={...Object.fromEntries(fd),id:editing||uid(),createdAt:old?.createdAt||dateString(),updatedAt:dateString(),cover};const save=e.submitter;save.disabled=true;try{const cleaned=cleanRecord(r);await persist({...state,records:editing?state.records.map(x=>x.id===editing?cleaned:x):[cleaned,...state.records]});$('recordDialog').close();switchTab(cleaned.status);toast('Пластинка сохранена');}catch(e){toast('Не удалось сохранить: '+e.message);}finally{save.disabled=false;}});
$('deleteBtn').onclick=async()=>{if(!confirm('Удалить эту пластинку?'))return;try{await persist({...state,records:state.records.filter(r=>r.id!==editing)});$('recordDialog').close();render();toast('Пластинка удалена');}catch(e){toast('Не удалось удалить запись.');}};
$('addBtn').onclick=()=>openForm();$('emptyAdd').onclick=()=>{if($('search').value||$('genreFilter').value){$('search').value='';$('genreFilter').value='';render();}else openForm();};
document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));$('search').oninput=render;$('genreFilter').onchange=render;$('sort').onchange=render;
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
$('settingsBtn').onclick=()=>{if(ready)$('settingsDialog').showModal();};
async function setting(key,value){try{await persist({...state,settings:{...state.settings,[key]:value}});applySettings();render();}catch(e){applySettings();toast('Не удалось сохранить настройки.');}}
$('theme').onchange=e=>setting('theme',e.target.value);$('currency').onchange=e=>setting('currency',e.target.value);$('viewBtn').onclick=()=>setting('view',state.settings.view==='grid'?'list':'grid');matchMedia('(prefers-color-scheme: light)').addEventListener('change',()=>{if(state.settings.theme==='system')applySettings();});
function download(filename,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function today(){return new Date().toISOString().slice(0,10);}
$('exportBtn').onclick=()=>{download('VINYL-backup-'+today()+'.json',JSON.stringify({app:'VINYL',version:1,exportedAt:dateString(),...state},null,2),'application/json');toast('Резервная копия подготовлена');};
$('csvBtn').onclick=()=>{const cols=['Исполнитель','Альбом','Год','Жанр','Формат','Скорость','Лейбл','Каталожный номер','Страна','Состояние пластинки','Состояние обложки','Цена','Дата покупки','Раздел','Заметки'];const escapeCSV=v=>'"'+String(v??'').replace(/^[\t\r\n ]*[=+\-@]/,"'$&").replaceAll('"','""')+'"';const lines=[cols.map(escapeCSV).join(';'),...state.records.map(r=>fields.map(k=>escapeCSV(k==='status'?(r[k]==='collection'?'Коллекция':'Хочу'):r[k])).join(';'))];download('VINYL-'+today()+'.csv','\uFEFF'+lines.join('\r\n'),'text/csv;charset=utf-8');toast('CSV подготовлен');};
$('importFile').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>150*1024*1024)throw Error('Размер файла превышает 150 МБ.');const imported=cleanState(JSON.parse(await f.text()));if(!confirm('Заменить текущую коллекцию? В файле записей: '+imported.records.length+'.'))return;await persist(imported);applySettings();switchTab('collection');toast('Коллекция восстановлена');}catch(e){toast('Ошибка импорта: '+e.message);}finally{e.target.value='';}};
$('clearBtn').onclick=async()=>{if(!confirm('Удалить все записи коллекции и списка желаний? Это действие нельзя отменить.'))return;try{await persist({...state,records:[]});render();toast('Коллекция очищена');}catch(e){toast('Не удалось очистить коллекцию.');}};
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('installBtn').hidden=false;});$('installBtn').onclick=async()=>{if(!installPrompt)return;await installPrompt.prompt();installPrompt=null;$('installBtn').hidden=true;};window.addEventListener('appinstalled',()=>{$('installBtn').hidden=true;toast('VINYL установлен');});
if('serviceWorker'in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
initialize();
