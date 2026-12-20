'use strict';
/* =========================================================
   SGKP – SSV Kellerberg
   Eine Datei, läuft offline im Browser. Abgleich über die
   SGKP-Station (Windows) im WLAN.
   ========================================================= */
const VERSION = '1.3.0';
const PROG = {
  halb:  {name:'Halbprogramm', n:3, pT:'150"', dT:'20"', max:300, desc:'3×5 Schuss in 150 s + 3×5 Schuss in 20 s'},
  voll:  {name:'Vollprogramm', n:6, pT:'150"', dT:'20"', max:600, desc:'6×5 Schuss in 150 s + 6×5 Schuss in 20 s'},
  wende: {name:'Wende',        n:3, pT:'150"', dT:'7"',  max:300, desc:'3×5 Schuss in 150 s + 3×5 Schuss im 7-s-Intervall'}
};
const KL = ['A','S1','S2','S3','S4','F','SF1','SF2','SF3','SF4'];
const KL_NAME = {A:'Allgemeine Klasse',F:'Frauen',S1:'Senioren I (50–59)',S2:'Senioren II (60–69)',S3:'Senioren III (70–76)',S4:'Senioren IV (ab 77)',SF1:'Seniorinnen I (50–59)',SF2:'Seniorinnen II (60–69)',SF3:'Seniorinnen III (70–76)',SF4:'Seniorinnen IV (ab 77)'};
const KL_SHORT = {A:'Allgemeine Klasse',F:'Frauen',S1:'Senioren I',S2:'Senioren II',S3:'Senioren III',S4:'Senioren IV',SF1:'Seniorinnen I',SF2:'Seniorinnen II',SF3:'Seniorinnen III',SF4:'Seniorinnen IV'};
/* Vorgabe für Zusammenlegungen, wenn eine Klasse zu wenige Starter hat (nur Männer zu Männern, Frauen zu Frauen) */
const KL_MERGE_DEF = {S4:'S3',S3:'S2',S2:'S1',S1:'A',A:'',SF4:'SF3',SF3:'SF2',SF2:'SF1',SF1:'F',F:''};
const KL_MERGE_ORDER = ['S4','SF4','S3','SF3','S2','SF2','S1','SF1','A','F'];
const KL_URK_DEF = {A:'Allgemeinen Klasse',F:'Klasse Frauen',S1:'Klasse Senioren I',S2:'Klasse Senioren II',S3:'Klasse Senioren III',S4:'Klasse Senioren IV',SF1:'Klasse Seniorinnen I',SF2:'Klasse Seniorinnen II',SF3:'Klasse Seniorinnen III',SF4:'Klasse Seniorinnen IV'};
const MONATE = ['Jänner','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
const TAGE = ['Sonntag','Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag'];

/* ---------------- Speicher ---------------- */
const LS_DB = 'sgkp_db_v1', LS_LOCAL = 'sgkp_local_v1';
let DB = {recs:{}, dirty:{}, seq:0}; let DB_REV = 0;
let LOCAL = {dev:'', devName:'', station:'', cur:'', view:'bewerbe'};
function lsGet(k){ try{ return JSON.parse(localStorage.getItem(k)||'null'); }catch(e){ return null; } }
function lsSet(k,v){ try{ localStorage.setItem(k, JSON.stringify(v)); return true; }catch(e){ toast('Speichern im Browser nicht möglich: '+e.message); return false; } }
function loadAll(){
  const d = lsGet(LS_DB); if(d && d.recs) DB = Object.assign({recs:{},dirty:{},seq:0}, d);
  const l = lsGet(LS_LOCAL); if(l) Object.assign(LOCAL, l);
  if(!LOCAL.dev){ LOCAL.dev = 'd'+Math.random().toString(36).slice(2,10); saveLocal(); }
}
let saveT=null;
function saveDB(){ clearTimeout(saveT); saveT=setTimeout(()=>lsSet(LS_DB, DB), 150); }
function saveDBnow(){ clearTimeout(saveT); lsSet(LS_DB, DB); }
function saveLocal(){ lsSet(LS_LOCAL, LOCAL); }
window.addEventListener('beforeunload', saveDBnow);
document.addEventListener('visibilitychange', ()=>{ if(document.hidden) saveDBnow(); });

const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2,7);
function put(rec){ DB_REV++; rec.u = Date.now(); rec.dev = LOCAL.dev; DB.recs[rec.id] = rec; DB.dirty[rec.id] = 1; saveDB(); syncSoon(); return rec; }
function delRec(id){ const r = DB.recs[id]; if(r){ r.del = 1; put(r); } }
const get = id => { const r = DB.recs[id]; return r && !r.del ? r : null; };
const all = t => Object.values(DB.recs).filter(r => r.t === t && !r.del);
const matches = () => all('match').sort((a,b)=> (b.datum||'').localeCompare(a.datum||''));
const shootersOf = mid => all('shooter').filter(s => s.mid === mid);
const resultOf = (sid,dg) => get('r_'+sid+'_'+dg);
function settings(){
  let s = get('settings');
  if(!s){ s = {id:'settings', t:'settings', vereine:{'SSV Kellerberg':'SSVK','SSV-Kellerberg':'SSVK','SSVK':'SSVK'}, urk:Object.assign({},KL_URK_DEF), heim:'kellerberg|ssvk'}; }
  s.vereine = s.vereine||{}; s.urk = Object.assign({}, KL_URK_DEF, s.urk||{}); s.heim = s.heim||'kellerberg|ssvk';
  return s;
}
const curMatch = () => get(LOCAL.cur);

/* ---------------- Hilfen ---------------- */
const $ = s => document.querySelector(s);
const esc = s => String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(msg, ms){ document.querySelectorAll('.toast').forEach(x=>x.remove()); const t=document.createElement('div'); t.className='toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>t.remove(), ms||2600); }
const norm = s => String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/\s+/g,' ').trim();
const coll = new Intl.Collator('de', {sensitivity:'base'});
function nameCase(s){
  s = String(s||'').trim().replace(/\s+/g,' ');
  return s.split(' ').map(w => (w.length>1 && w === w.toUpperCase() && /[A-ZÄÖÜ]/.test(w)) ? w.split('-').map(p=>p.charAt(0)+p.slice(1).toLowerCase()).join('-') : w).join(' ');
}
function isoFromDe(s){ const m = String(s||'').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}` : ''; }
function deDate(iso){ if(!iso) return ''; const [y,m,d]=iso.split('-'); return `${d}.${m}.${y}`; }
function longDate(iso,withDay){ if(!iso) return ''; const d=new Date(iso+'T12:00:00'); return (withDay?TAGE[d.getDay()]+', ':'')+d.getDate()+'. '+MONATE[d.getMonth()]+' '+d.getFullYear(); }
const yearOf = iso => (iso||'').slice(0,4);
const LOGO_OPTS = [['icon','Programm-Icon SGKP_RWE'],['std','Vereinslogo (bisher)'],['vorstand','Vorstandslogo'],['custom','Eigenes Bild']];
const LOGO_DEF = {app:'icon', list:'std', urk:'std'};
function logoChoice(k){ const st = get('settings'); return (st && st['logo_'+k]) || LOGO_DEF[k]; }
function logoCustom(){ const r = get('logoimg'); return r && r.data || ''; }
function logoSrc(k){ const c = logoChoice(k); if(c === 'custom' && logoCustom()) return logoCustom(); return IMG[c === 'custom' ? LOGO_DEF[k] : c] || IMG.logo; }
function applyAppIcon(){ const src = logoSrc('app'); const im = document.querySelector('header.top img'); if(im && im.getAttribute('src') !== src) im.src = src;
  const l = document.querySelector('link[rel="icon"]'); if(l && l.getAttribute('href') !== src) l.href = src; }
function scaleImage(file, max){ return new Promise((res, rej) => { const fr = new FileReader(); fr.onerror = rej; fr.onload = () => { const im = new Image(); im.onerror = () => rej(new Error('Bild konnte nicht gelesen werden'));
  im.onload = () => { const f = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width*f); c.height = Math.round(im.height*f);
   const x = c.getContext('2d'); x.drawImage(im, 0, 0, c.width, c.height); const png = c.toDataURL('image/png'); res(png.length < 400000 ? png : (x.globalCompositeOperation='destination-over', x.fillStyle='#fff', x.fillRect(0,0,c.width,c.height), c.toDataURL('image/jpeg', .9))); }; im.src = fr.result; }; fr.readAsDataURL(file); }); }
function clubShort(v){ const s=settings(); if(!v) return ''; if(s.vereine[v]!=null && s.vereine[v]!=='') return s.vereine[v]; return v; }
function isHomeShooter(s){ const mm = memberOf(s); return !!(mm && mm.m) || isHome(s.verein); }
/* Start zählt für den Verein: für SSVK angetreten, oder ohne Vereinsangabe und Mitglied */
function isHomeStart(s){ if(isHome(s.verein)) return true; if(String(s.verein||'').trim()) return false; const mm = memberOf(s); return !!(mm && mm.m); }
function isHome(v){ try{ return new RegExp(settings().heim,'i').test(v||''); }catch(e){ return /kellerberg/i.test(v||''); } }
const sum = a => (a||[]).reduce((x,y)=>x+(+y||0),0);
const filled = a => (a||[]).filter(v=>v!==null && v!=='' && v!==undefined).length;

/* ---------------- Klassen ---------------- */
function klFromCompsign(k){
  k = norm(k);
  if(!k) return '';
  if(/seniorin(nen)?\s*(iv|4)\b/.test(k)) return 'SF4';
  if(/seniorin(nen)?\s*(iii|3)\b/.test(k)) return 'SF3';
  if(/seniorin(nen)?\s*(ii|2)\b/.test(k)) return 'SF2';
  if(/seniorin(nen)?\s*(i|1)\b/.test(k)) return 'SF1';
  if(/frau|dame/.test(k)) return 'F';
  if(/senior(en)?\s*(iv|4)\b|s4/.test(k)) return 'S4';
  if(/senior(en)?\s*(iii|3)\b|s3/.test(k)) return 'S3';
  if(/senior(en)?\s*(ii|2)\b|s2/.test(k)) return 'S2';
  if(/senior(en)?\s*(i|1)\b|s1/.test(k)) return 'S1';
  if(/allg|junior|offen|herren/.test(k)) return 'A';
  return '';
}
function klFromAge(jg, gs, iso, geb){
  const y = +yearOf(iso) || new Date().getFullYear(); jg = +jg;
  if(!jg) return gs === 'w' ? 'F' : '';
  let a = y - jg;
  if(geb && stich() !== 'jahr' && iso && geb.slice(5) > iso.slice(5)) a--;
  const w = gs === 'w' ? 'SF' : 'S';
  if(a >= 77) return w+'4'; if(a >= 70) return w+'3'; if(a >= 60) return w+'2'; if(a >= 50) return w+'1'; return gs === 'w' ? 'F' : 'A';
}
/* ---------------- Mitglieder ---------------- */
let MEMC = null, MEMU = -1;
function members(){ const r = get('members'); return r && r.list ? r.list : []; }
function lev(a,b){ if(Math.abs(a.length-b.length)>1) return 9; const d=[]; for(let i=0;i<=a.length;i++){ d[i]=[i]; } for(let j=0;j<=b.length;j++) d[0][j]=j;
  for(let i=1;i<=a.length;i++) for(let j=1;j<=b.length;j++) d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1)); return d[a.length][b.length]; }
function memberIndex(){
  const r = get('members'); const u = r ? r.u : 0;
  if(MEMC && MEMU === u) return MEMC;
  const by = {}; members().forEach(x => { const k = norm(x.nach)+'|'+norm(x.vor); (by[k] = by[k] || []).push(x); });
  MEMC = {by, list: members()}; MEMU = u; return MEMC;
}
const memCache = {};
function memberOf(s){
  if(!s || !s.nach) return null;
  if(s.memNo === '-') return null;
  const I = memberIndex(); if(!I.list.length) return null;
  if(s.memNo){ const x = I.list.find(y => String(y.nr) === String(s.memNo)); if(x) return {m:x, how:'fest'}; }
  const key = norm(s.nach)+'|'+norm(s.vor)+'|'+MEMU; if(key in memCache) return memCache[key];
  const n = norm(s.nach), v = norm(s.vor), v1 = v.split(/[\s-]/)[0];
  let hit = I.by[n+'|'+v], how = 'Name';
  if(!hit || !hit.length) hit = I.list.filter(x => norm(x.nach) === n && norm(x.vor).split(/[\s-]/)[0] === v1);
  if(!hit.length){ hit = I.list.filter(x => { const a = lev(norm(x.nach), n), b = lev(norm(x.vor).split(/[\s-]/)[0], v1); return a <= 1 && b <= 1 && a+b <= 2; }); how = 'ähnlich'; }
  return memCache[key] = (hit.length === 1 ? {m:hit[0], how} : (hit.length > 1 ? {multi:hit} : null));
}
function parseMembers(rows){
  const out = []; let skip = 0;
  rows.forEach(r => {
    const nach = nameCase(col(r,'Name','Nachname')).trim(), vor = nameCase(col(r,'Vorname')).trim();
    const gs = (col(r,'Geschlecht')||'').toLowerCase().slice(0,1); const geb = col(r,'Geburtstag','Geburtsdatum');
    let iso = ''; let mt;
    if((mt = geb.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) iso = mt[1]+'-'+mt[2].padStart(2,'0')+'-'+mt[3].padStart(2,'0');
    else if((mt = geb.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/))) iso = mt[3]+'-'+mt[2].padStart(2,'0')+'-'+mt[1].padStart(2,'0');
    const jg = iso ? iso.slice(0,4) : ((geb.match(/(19|20)\d\d/)||[])[0] || '');
    if(!nach || !vor || /^(mieter|dienstleister)$/i.test(vor) || (!gs && !jg)){ skip++; return; }
    out.push({nr: col(r,'Mitgliedsnummer SSVK','Mitgliedsnummer','Nr'), nach, vor, gs: gs==='w'?'w':(gs==='m'?'m':''), jg, geb: iso});
  });
  return {list: out, skip};
}
function stich(){ return settings().stichtag || 'jahr'; }
function refDate(m){
  const d = m && m.datum; if(!d) return d;
  if(stich() !== 'erster') return d;
  const y = yearOf(d); let first = d;
  matches().forEach(x => { if(x.datum && yearOf(x.datum) === y && x.datum < first) first = x.datum; });
  return first;
}
function autoKl(s, m){
  const d = refDate(m);
  if(s.jg || s.gs) { const k = klFromAge(s.jg, s.gs, d); if(k) return k; }
  const mm = memberOf(s);
  if(mm && mm.m){ const k = klFromAge(s.jg || mm.m.jg, s.gs || mm.m.gs, d, s.jg ? '' : mm.m.geb); if(k) return k; }
  return klFromCompsign(s.klCS) || 'A';
}
function klOf(s, m){ return s.klMan && s.kl ? s.kl : autoKl(s, m || get(s.mid)); }
/* ---------------- Zusammenlegen von Klassen ---------------- */
function klMin(){ const st = get('settings'); return st && st.klMin != null ? +st.klMin : 3; }
function klMergeDef(k){ const st = get('settings'); const d = st && st.klMerge || {}; return k in d ? d[k] : (KL_MERGE_DEF[k]||''); }
/* counts: {Klasse: Anzahl}, over: {Klasse: Ziel oder '-'} → {Klasse: Wertungsklasse} */
function klMapFrom(counts, over){
  const c = Object.assign({}, counts), map = {}, min = klMin(); KL.forEach(k => map[k] = k);
  if(min > 1) KL_MERGE_ORDER.forEach(k => { const n = c[k]||0; if(!n || n >= min) return;
    const o = over && over[k]; const t = o === '-' ? '' : (o || klMergeDef(k)); if(!t || t === k) return;
    map[k] = t; c[t] = (c[t]||0) + n; c[k] = 0; });
  const fin = k => { let x = k, g = 0; while(map[x] !== x && g++ < 12) x = map[x]; return x; };
  const out = {}; KL.forEach(k => out[k] = fin(k)); return out;
}
function klCounts(m){ const c = {}; shootersOf(m.id).filter(s => !s.ak).forEach(s => { const k = klOf(s,m); c[k] = (c[k]||0)+1; }); return c; }
let _kmC = {};
function klMap(m){ const key = m.id + '|' + (DB_REV||0); if(_kmC.key !== key){ _kmC = {key, map:klMapFrom(klCounts(m), m.merge)}; } return _kmC.map; }
function wKl(s, m){ m = m || get(s.mid); const k = klOf(s,m); return klMap(m)[k] || k; }
function klMergedInto(m, kl){ const mp = klMap(m); return KL.filter(k => k !== kl && mp[k] === kl && (klCounts(m)[k]||0)); }
function klTitle(m, kl){ const inc = klMergedInto(m, kl); return KL_SHORT[kl] + (inc.length ? ' (inkl. ' + inc.map(k=>KL_SHORT[k]).join(', ') + ')' : ''); }

/* ---------------- Squads ---------------- */
function sqKey(s){ return (isoFromDe(s.sqDatum)||'9999') + ' ' + (s.sqStart||'99:99') + ' ' + (s.squad||''); }
function sqLabel(s){
  const lab = String(s.squad||'').replace(/^\s*\d{1,2}:\d{2}h?\s*-\s*\d{1,2}:\d{2}h?\s*/,'').trim();
  const t = (s.sqStart ? s.sqStart + (s.sqEnde?'–'+s.sqEnde:'') : '');
  return [s.sqDatum ? s.sqDatum.slice(0,6) : '', t, lab].filter(Boolean).join('  ');
}
function squadsOf(mid){
  const m = {}; shootersOf(mid).forEach(s => { const k = sqKey(s); (m[k] = m[k] || {key:k, label:sqLabel(s), list:[]}).list.push(s); });
  return Object.values(m).sort((a,b)=>a.key.localeCompare(b.key));
}

/* ---------------- Wertung ---------------- */
function evalShooter(s, m){
  const P = PROG[m.prog]; const dgs = [];
  for(let dg=1; dg<=(m.maxDg||2); dg++){
    const r = resultOf(s.id, dg);
    if(r && (filled(r.p) || filled(r.d))){
      const p = sum(r.p), d = sum(r.d);
      dgs.push({dg, p, d, tot:p+d, ps:(r.p||[]).map(v=>+v||0), ds:Array.from({length:P.n},(_,i)=>+((r.d||[])[i])||0), complete: filled(r.p)===P.n && filled(r.d)===P.n});
    }
  }
  let best = null;
  dgs.forEach(x => { if(!best || cmpDg(x,best) < 0) best = x; });
  return {s, dgs, best, tot: best ? best.tot : null};
}
function tieMode(){ const st = get('settings'); return (st && st.tie) || 'serie'; }
function tieDigits(dgObj){ return (dgObj.ds||[]).slice(-3).reverse().join(' '); }
function cmpDg(a,b){
  if(b.tot !== a.tot) return b.tot - a.tot;
  if(tieMode() === 'serie'){ for(let i=a.ds.length-1; i>=0; i--){ const x=a.ds[i]||0, y=b.ds[i]||0; if(x!==y) return y-x; } return 0; }
  for(let i=a.ds.length; i>0; i-=2){ const sa=(a.ds[i-1]||0)+(i>=2?(a.ds[i-2]||0):0), sb=(b.ds[i-1]||0)+(i>=2?(b.ds[i-2]||0):0); if(sa!==sb) return sb-sa; }
  return 0;
}
function cmpEval(a,b){
  if(!a.best && !b.best) return coll.compare(a.s.nach+a.s.vor, b.s.nach+b.s.vor);
  if(!a.best) return 1; if(!b.best) return -1;
  const c = cmpDg(a.best,b.best); if(c) return c;
  const ra = a.dgs.filter(x=>x!==a.best).sort(cmpDg), rb = b.dgs.filter(x=>x!==b.best).sort(cmpDg);
  for(let i=0;i<Math.max(ra.length,rb.length);i++){ if(!ra[i]) return 1; if(!rb[i]) return -1; const c2 = cmpDg(ra[i],rb[i]); if(c2) return c2; }
  return coll.compare(a.s.nach+' '+a.s.vor, b.s.nach+' '+b.s.vor);
}
function ranking(m, kl){
  const list = shootersOf(m.id).filter(s => !s.ak && !s.status).map(s => Object.assign(evalShooter(s,m), {kl: wKl(s,m)}))
    .filter(e => e.best && (!kl || e.kl === kl)).sort(cmpEval);
  list.forEach((e,i) => e.rank = i+1);
  return list;
}
const STATUS = {DQ:'disqualifiziert', DNF:'aufgegeben'};
function outList(m, kl){ return shootersOf(m.id).filter(s => !s.ak && s.status && (!kl || wKl(s,m) === kl)).map(s => Object.assign(evalShooter(s,m), {kl: klOf(s,m), rank: s.status, out: true}))
  .sort((a,b)=> a.s.status.localeCompare(b.s.status) || coll.compare(a.s.nach+a.s.vor, b.s.nach+b.s.vor)); }
function rankingFull(m, kl){ return ranking(m, kl).concat(outList(m, kl)); }
function tiedTotals(m){ const c={}; shootersOf(m.id).filter(s=>!s.ak && !s.status).forEach(s=>{ const e=evalShooter(s,m); if(e.best) c[e.tot]=(c[e.tot]||0)+1; }); return c; }

/* ---------------- Sync ---------------- */
let syncState = 'off', syncTimer = null, syncBusy = false, stationInfo = null, lastSyncOk = 0;
function stationURL(){ return (LOCAL.station||'').replace(/\/+$/,''); }
async function detectStation(){
  if(/^https?:/.test(location.protocol) && !LOCAL.stationManual){
    try{ const r = await fetch(location.origin + '/api/ping', {cache:'no-store'}); if(r.ok){ const j = await r.json(); if(j && j.app === 'sgkp-station'){ LOCAL.station = location.origin; stationInfo = j; saveLocal(); } } }catch(e){}
  }
}
function syncSoon(){ clearTimeout(syncTimer); syncTimer = setTimeout(doSync, 1200); }
async function doSync(manual){
  const base = stationURL();
  if(!base){ setSync('off'); if(manual) toast('Keine Station eingestellt (Seite „Abgleich“).'); return; }
  if(syncBusy){ syncSoon(); return; }
  syncBusy = true; setSync('busy');
  const ids = Object.keys(DB.dirty); const sent = {};
  const records = ids.map(id => { const r = DB.recs[id]; if(r) sent[id] = r.u; return r; }).filter(Boolean);
  try{
    const ctl = new AbortController(); const to = setTimeout(()=>ctl.abort(), 15000);
    const res = await fetch(base + '/api/sync', {method:'POST', headers:{'Content-Type':'text/plain'}, body: JSON.stringify({dev:LOCAL.dev, name:LOCAL.devName||'', since:DB.seq||0, records}), signal:ctl.signal});
    clearTimeout(to);
    if(!res.ok) throw new Error('HTTP '+res.status);
    const j = await res.json();
    Object.keys(sent).forEach(id => { if(DB.recs[id] && DB.recs[id].u === sent[id]) delete DB.dirty[id]; });
    let changed = 0;
    (j.records||[]).forEach(r => {
      const l = DB.recs[r.id];
      if(!l || r.u > l.u || (r.u === l.u && String(r.dev) > String(l.dev))){ DB.recs[r.id] = r; delete DB.dirty[r.id]; changed++; DB_REV++; }
    });
    DB.seq = j.seq || DB.seq; stationInfo = j.info || stationInfo; lastSyncOk = Date.now();
    saveDBnow(); setSync('on');
    if(changed) softRender();
    if(manual) toast('Abgeglichen: '+records.length+' gesendet, '+changed+' empfangen');
  }catch(e){ setSync('err'); if(manual) toast('Station nicht erreichbar ('+e.message+')'); }
  finally{ syncBusy = false; }
}
function setSync(st){ syncState = st; const d = $('#syncDot'); if(d){ d.className = 'dot ' + ({on:'on',err:'err',busy:'busy'}[st]||''); } const t=$('#syncTxt'); if(t) t.textContent = ({on:'verbunden',err:'offline',busy:'…',off:'lokal'}[st]); }
setInterval(()=>{ if(stationURL() && !document.hidden) doSync(); }, 6000);

/* ---------------- Render-Gerüst ---------------- */
const VIEWS = [
  ['bewerbe','Bewerbe'],['kassa','Kassa'],['teilnehmer','Teilnehmer & Einteilung'],['listen','Teilnehmerlisten'],['kommando','Kommando'],['halle','Eingabe'],
  ['ergebnisse','Ergebnisse'],['urkunden','Urkunden'],['jahr','Jahreswertung'],['verteiler','Verteiler'],['regeln','Regeln'],['abgleich','Abgleich & Einstellungen']
];
const NEED_MATCH = ['verteiler','kassa','teilnehmer','listen','halle','ergebnisse','urkunden'];
function render(){
  const m = curMatch(); applyAppIcon();
  if(NEED_MATCH.includes(LOCAL.view) && !m) LOCAL.view = 'bewerbe';
  $('#matchName').textContent = m ? (m.name + ' · ' + deDate(m.datum) + ' · ' + PROG[m.prog].name) : 'kein Bewerb gewählt';
  $('#tabs').innerHTML = VIEWS.map(([k,t]) => `<button data-view="${k}" class="${LOCAL.view===k?'act':''}" ${NEED_MATCH.includes(k)&&!m?'disabled':''}>${t}</button>`).join('');
  const fn = {bewerbe:vBewerbe, kassa:vKassa, teilnehmer:vTeilnehmer, listen:vListen, halle:vHalle, kommando:vKommando, ergebnisse:vErgebnisse, urkunden:vUrkunden, jahr:vJahr, verteiler:vVerteiler, regeln:vRegeln, abgleich:vAbgleich}[LOCAL.view];
  $('#main').innerHTML = fn(m);
  if(LOCAL.view === 'abgleich') drawQR();
  if(LOCAL.view === 'halle') fitSlots();
  setSync(syncState);
}
function softRender(){
  const a = document.activeElement;
  if(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') && $('#app').contains(a)){ pendingRender = true; return; }
  if($('.modal')){ pendingRender = true; return; }
  render();
}
let pendingRender = false;
document.addEventListener('focusout', () => setTimeout(()=>{ if(pendingRender && !(document.activeElement && ['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)) && !$('.modal')){ pendingRender=false; render(); } }, 300));
function go(v){ LOCAL.view = v; saveLocal(); render(); window.scrollTo(0,0); }

/* ---------------- Ansicht: Bewerbe ---------------- */
function vBewerbe(){
  const ms = matches();
  return `<div class="card"><h2>Bewerbe</h2>
  <div class="row" style="margin-bottom:10px">
    <button class="btn" data-act="newMatch">+ Neuer Bewerb</button>
    <label class="btn sec" style="display:inline-flex;align-items:center">+ Neuer Bewerb aus Compsign-Datei<input type="file" accept=".xlsx,.xls,.csv" data-act="importNew" style="display:none"></label>
  </div>
  ${ms.length ? `<table class="t"><tr><th>Datum</th><th>Bewerb</th><th>Programm</th><th class="n">Teilnehmer</th><th class="n">mit Ergebnis</th><th class="c">Jahreswertung</th><th></th></tr>
  ${ms.map(m => { const sh = shootersOf(m.id); const n = sh.filter(s=>evalShooter(s,m).best).length; return `<tr ${m.id===LOCAL.cur?'style="background:#fff8dc"':''}>
    <td>${deDate(m.datum)}</td><td><span class="link" data-act="openMatch" data-id="${m.id}">${esc(m.name)}</span></td><td>${PROG[m.prog].name}</td>
    <td class="n">${sh.length}</td><td class="n">${n}</td><td class="c"><label class="chk jwchk" title="zählt zur Jahreswertung"><input type="checkbox" data-act="setJw" data-id="${m.id}" ${m.jw===false?'':'checked'}> ${m.jw===false?'nein':'ja'}</label></td>
    <td class="n"><button class="btn sm sec" data-act="editMatch" data-id="${m.id}">Bearbeiten</button> <button class="btn sm" data-act="openMatch" data-id="${m.id}">Öffnen</button></td></tr>`; }).join('')}</table>`
  : `<div class="empty">Noch kein Bewerb angelegt. Am schnellsten: „Neuer Bewerb aus Compsign-Datei“ und die Datei „Bewerbs-Anmeldungen.xlsx“ wählen.</div>`}
  </div>`;
}
function matchForm(m){
  const P = Object.entries(PROG).map(([k,p]) => `<option value="${k}" ${m.prog===k?'selected':''}>${p.name} – ${p.desc}</option>`).join('');
  return `<div class="modal"><div class="box"><h2>${m.id?'Bewerb bearbeiten':'Neuer Bewerb'}</h2>
  <div class="row"><label class="f grow">Bewerbsname<input id="fName" value="${esc(m.name)}"></label><label class="f">Datum<input type="date" id="fDatum" value="${esc(m.datum)}"></label></div>
  <div class="row" style="margin-top:8px"><label class="f grow">Bewerb / Programm<select id="fProg">${P}</select></label>
    <label class="f">Starts je Schütze (1. Start + Nachkauf)<select id="fDg">${[1,2,3,4,5].map(n=>`<option ${ (m.maxDg||2)==n?'selected':''}>${n}</option>`).join('')}</select></label></div>
  <div class="row" style="margin-top:8px"><label class="f grow">Bewerbskürzel (Deckblatt/Listen)<input id="fKurz" value="${esc(m.kurz)}"></label><label class="f grow">Kaliber (Deckblatt)<input id="fKal" value="${esc(m.kaliber)}"></label>
    <label class="chk" style="margin-top:14px"><input type="checkbox" id="fJw" ${m.jw===false?'':'checked'}> zählt zur Jahreswertung</label></div>
  <h3 style="margin-top:12px">Funktionäre (Seite 2 der Ergebnisliste)</h3>
  <div class="row"><label class="f">Wettkampfleiter Funktion<input id="fLf" value="${esc(m.leiterF)}"></label><label class="f grow">Wettkampfleiter Name<input id="fLn" value="${esc(m.leiterN)}"></label><label class="f grow">EDV-Auswertung<input id="fEdv" value="${esc(m.edv)}"></label></div>
  <label class="f" style="margin-top:8px">Kampfrichter (ein Name je Zeile)<textarea id="fKr">${esc(m.richter)}</textarea></label>
  <div class="row" style="margin-top:12px">${m.id?`<button class="btn red" data-act="delMatch" data-id="${m.id}">Bewerb löschen</button>`:''}<span class="grow"></span>
    <button class="btn sec" data-act="closeModal">Abbrechen</button><button class="btn" data-act="saveMatch" data-id="${m.id||''}">Speichern</button></div>
  </div></div>`;
}
function defaultMatch(){
  return {name:'', datum:new Date().toISOString().slice(0,10), prog:'halb', maxDg:2, kurz:'FFWGK-SGKP', kaliber:'9mm Para bis .45 ACP', jw:true,
    leiterF:'Obmann', leiterN:'Benno Kopinits', edv:'Frieder Schuschnig',
    richter:'Bernd Traub\nJohann Voboril\nHeinz Pribitzer\nSteffi Schuschnig\nErnst Koglbauer\nRoland Weiss\nGerhard Fuchs\nBernd Lukschu'};
}
function lastMatchDefaults(){ const ms = matches(); const d = defaultMatch(); if(ms[0]){ ['kurz','kaliber','leiterF','leiterN','edv','richter'].forEach(k=>{ if(ms[0][k]) d[k]=ms[0][k]; }); } return d; }

/* ---------------- Compsign-Import ---------------- */
async function readSheet(file){
  const buf = await file.arrayBuffer();
  if(/\.csv$/i.test(file.name)){
    let txt = new TextDecoder('utf-8').decode(buf); if(txt.indexOf('�')>=0) txt = new TextDecoder('windows-1252').decode(buf);
    const wb = XLSX.read(txt, {type:'string', raw:true, FS: (txt.split('\n')[0].split(';').length > txt.split('\n')[0].split(',').length ? ';' : ',')});
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {raw:false, defval:''});
  }
  const wb = XLSX.read(buf, {type:'array', cellDates:true});
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {raw:false, defval:'', dateNF:'dd.mm.yyyy'});
}
function col(r, ...names){ for(const n of names){ for(const k of Object.keys(r)){ if(norm(k) === norm(n)) return String(r[k]==null?'':r[k]).trim(); } } return ''; }
function parseCompsign(rows){
  const out = [], ab = [];
  rows.forEach(r => {
    const nach = nameCase(col(r,'Nachname','Last Name','Name')), vor = nameCase(col(r,'Vorname','First Name'));
    if(!nach && !vor) return;
    const status = col(r,'Anmeldestatus'), abm = col(r,'Abmeldedatum');
    const x = {cid: col(r,'ID').replace(/\.0$/,''), nach, vor, email: col(r,'eMail','Email','E-Mail'), verein: col(r,'Ausgewählter Verein','Verein','Team'),
      klCS: col(r,'Klasse','Class'), squad: col(r,'SquadNr','Squad'), sqDatum: col(r,'SquadDatum'), sqStart: col(r,'SquadStartZeit'), sqEnde: col(r,'SquadEndZeit'),
      bewerb: col(r,'BewerbsName'), bewDatum: col(r,'BewerbsDatum'), bezahlt: col(r,'Bezahldatum')};
    if(abm || (status && !/angemeldet/i.test(status)) || /abgemeldet|storniert/i.test(status)) ab.push(x); else out.push(x);
  });
  return {list: out, ab};
}
function guessProg(name){ name = norm(name); if(/voll/.test(name)) return 'voll'; if(/wende/.test(name)) return 'wende'; return 'halb'; }
function importInto(m, parsed){
  const ex = shootersOf(m.id); const byCid = {}, byName = {};
  ex.forEach(s => { if(s.cid) byCid[s.cid] = s; byName[norm(s.nach+'|'+s.vor)] = s; });
  let neu = 0, upd = 0; const seen = new Set();
  parsed.list.forEach(x => {
    let s = (x.cid && byCid[x.cid]) || byName[norm(x.nach+'|'+x.vor)];
    if(s){
      seen.add(s.id);
      const c = Object.assign({}, s); let ch = false;
      ['cid','email','verein','klCS','squad','sqDatum','sqStart','sqEnde'].forEach(k => { if(x[k] && c[k] !== x[k]){ c[k] = x[k]; ch = true; } });
      if(c.ak){ delete c.ak; ch = true; }
      if(ch){ put(c); upd++; }
    } else {
      const ns = put(Object.assign({id: uid('s_'), t:'shooter', mid: m.id, halle:'', stand:'', klMan:false, kl:''}, x));
      seen.add(ns.id); neu++;
    }
  });
  const weg = ex.filter(s => s.cid && !seen.has(s.id));
  return {neu, upd, weg, ab: parsed.ab};
}
function showImportResult(m, r){
  openModal(`<div class="modal"><div class="box"><h2>Import aus Compsign</h2>
  <div class="kpi"><div><b>${r.neu}</b>neu</div><div><b>${r.upd}</b>aktualisiert</div><div><b>${r.ab.length}</b>abgemeldet (übersprungen)</div><div><b>${r.weg.length}</b>nicht mehr in der Datei</div></div>
  ${r.weg.length ? `<p>Diese Schützen sind nicht mehr in der Compsign-Liste:</p><ul>${r.weg.map(s=>`<li>${esc(s.nach)} ${esc(s.vor)} ${evalShooter(s,m).best?'<span class="badge warn">hat Ergebnisse</span>':''}</li>`).join('')}</ul>
   <button class="btn red sm" data-act="delWeg" data-ids="${r.weg.map(s=>s.id).join(',')}">Diese entfernen</button>` : ''}
  <p class="mut">Klassen wurden aus der Compsign-Klasse übernommen. Bitte in „Teilnehmer &amp; Einteilung“ prüfen und bei Bedarf ausbessern.</p>
  <div class="row"><span class="grow"></span><button class="btn" data-act="closeModal">OK</button></div></div></div>`);
}

/* ---------------- Ansicht: Kassa ---------------- */
let kaFilter = '', kaOnlyOpen = false;
function hallCount(m, s, h){ return shootersOf(m.id).filter(o => sqKey(o) === sqKey(s) && o.halle === h).length; }
function kaByTime(){ return LOCAL.kaSort === 'zeit'; }
function vKassa(m){
  const sh = shootersOf(m.id).filter(s => !s.ak || true);
  const f = norm(kaFilter);
  const list = sh.filter(s => (!f || norm(s.nach+' '+s.vor+' '+s.verein).includes(f)) && (!kaOnlyOpen || !s.paid))
    .sort((a,b)=>(kaByTime() ? sqKey(a).localeCompare(sqKey(b)) : 0) || coll.compare(a.nach,b.nach)||coll.compare(a.vor,b.vor));
  const paid = sh.filter(s=>s.paid), starts = paid.reduce((x,s)=>x+(+s.starts||1),0);
  const fee = +m.startgeld || 0;
  return `<div class="card"><div class="row"><h2 class="grow">Kassa</h2>
     <label class="f">Startgeld je Start (€)<input type="number" step="0.5" data-act="setFee" value="${fee||''}" style="width:110px" placeholder="optional"></label></div>
   <div class="kpi" style="margin:4px 0 10px"><div><b>${paid.length} / ${sh.length}</b>bezahlt</div><div><b>${starts}</b>Starts bezahlt</div>${fee?`<div><b>${(starts*fee).toLocaleString('de-AT',{style:'currency',currency:'EUR'})}</b>Summe</div>`:''}</div>
   <div class="row"><input id="kaSearch" placeholder="Schützen suchen (Name tippen)…" value="${esc(kaFilter)}" data-act="kaFilter" class="grow" style="font-size:20px;min-height:48px">
     <span class="seg" title="Reihung"><button class="btn ${kaByTime()?'sec':''}" data-act="kaSort" data-v="alpha">A–Z</button><button class="btn ${kaByTime()?'':'sec'}" data-act="kaSort" data-v="zeit">nach Startzeit</button></span>
     <label class="chk"><input type="checkbox" data-act="kaOpen" ${kaOnlyOpen?'checked':''}> nur offene</label>
     <button class="btn sec" data-act="addShooter">+ Nachmeldung</button></div></div>
  <div class="card" style="padding:4px"><div class="scroll" style="max-height:none"><table class="t ka">
   <tr><th>Name</th><th>Kl.</th><th>Startzeit</th><th class="c">Starts</th><th class="c">bezahlt</th><th class="c">Halle</th></tr>
   ${list.map((s,i) => { const n = +s.starts || 1; const q = sqKey(s);
     const grp = kaByTime() && (i===0 || sqKey(list[i-1]) !== q) ? `<tr class="grp"><td colspan="6">${esc(sqLabel(s))} · ${list.filter(o=>sqKey(o)===q).length} Schützen</td></tr>` : '';
     const h3 = hallCount(m,s,'3'), h4 = hallCount(m,s,'4');
     const alt = i % 2 === 1;
     return grp + `<tr style="background:${s.paid ? (alt?'#cfeedb':'#eaf7ef') : (alt?'#eceef4':'#ffffff')}">
      <td><span class="link" data-act="openShooter" data-id="${s.id}" style="font-size:17px"><b>${esc(s.nach)}</b> ${esc(s.vor)}</span><div class="mut">${esc(clubShort(s.verein))}</div></td>
      <td>${klOf(s,m)}</td><td class="mut">${esc(sqShort(s))}</td>
      <td class="c"><span class="seg">${[1,2].map(k=>`<button class="btn sm ${n===k?'':'sec'}" data-act="setStarts" data-id="${s.id}" data-n="${k}">${k}</button>`).join('')}</span></td>
      <td class="c"><input type="checkbox" class="big" data-act="setPaid" data-id="${s.id}" ${s.paid?'checked':''}></td>
      <td class="c"><span class="seg">${['3','4'].map(h=>`<button class="btn sm ${s.halle===h?'':'sec'}" data-act="setHalleBtn" data-id="${s.id}" data-h="${h}" title="${h==='3'?h3:h4}/6 belegt">${h}<small style="opacity:.7"> ${h==='3'?h3:h4}/6</small></button>`).join('')}</span></td></tr>`; }).join('') || `<tr><td colspan="6" class="empty">Kein Treffer – „+ Nachmeldung“ legt den Schützen neu an.</td></tr>`}
  </table></div></div>`;
}
function freeStand(m, s, h){ const used = new Set(shootersOf(m.id).filter(o=>o.id!==s.id && sqKey(o)===sqKey(s) && o.halle===h).map(o=>+o.stand).filter(Boolean)); for(let i=1;i<=6;i++) if(!used.has(i)) return String(i); return ''; }

/* ---------------- Ansicht: Teilnehmer & Einteilung ---------------- */
let tnFilter = '';
function vTeilnehmer(m){
  const sh = shootersOf(m.id); const sqs = squadsOf(m.id); const s0 = settings();
  const klCount = {}; sh.filter(s=>!s.ak).forEach(s => { const k = klOf(s,m); klCount[k] = (klCount[k]||0)+1; });
  const f = norm(tnFilter);
  const vereine = [...new Set(sh.map(s=>s.verein).filter(Boolean))].sort(coll.compare);
  const rows = sqs.map(q => {
    const list = q.list.filter(s => !f || norm(s.nach+' '+s.vor+' '+s.verein).includes(f))
      .sort((a,b)=> (a.halle||'9').localeCompare(b.halle||'9') || ((+a.stand||99)-(+b.stand||99)) || coll.compare(a.nach+a.vor,b.nach+b.vor));
    if(!list.length) return '';
    const c3 = q.list.filter(s=>s.halle==='3').length, c4 = q.list.filter(s=>s.halle==='4').length, c0 = q.list.length-c3-c4;
    return `<tr class="grp"><td colspan="9">${esc(q.label)} · ${q.list.length} Schützen ·
      Halle 3: <span class="cnt ${c3>6?'over':''}">${c3}/6</span> · Halle 4: <span class="cnt ${c4>6?'over':''}">${c4}/6</span>${c0?` · <span class="badge warn">${c0} ohne Halle</span>`:''}
      <button class="btn sm sec" style="float:right" data-act="autoHalle" data-key="${esc(q.key)}">freie Plätze automatisch verteilen</button></td></tr>` +
      list.map(s => { const kl = klOf(s,m), ev = evalShooter(s,m); const auto = autoKl(s,m);
        return `<tr ${s.ak?'style="opacity:.45"':''}>
        <td><span class="link" data-act="openShooter" data-id="${s.id}">${esc(s.nach)} ${esc(s.vor)}</span>${s.ak?' <span class="badge warn">außer Konkurrenz</span>':''}${s.status?` <span class="badge warn">${s.status}</span>`:''}</td>
        <td>${esc(clubShort(s.verein))}</td>
        <td><select data-act="setKl" data-id="${s.id}">${KL.map(k=>`<option ${k===kl?'selected':''}>${k}</option>`).join('')}</select>
          ${s.klMan && s.kl !== auto ? `<span class="badge man" title="automatisch wäre ${auto}">manuell</span> <span class="link" data-act="klAuto" data-id="${s.id}" title="auf automatisch zurücksetzen">↺</span>` : `<span class="badge">auto</span>`}</td>
        <td class="mut">${memCell(s,m)}</td>
        <td><select data-act="setHalle" data-id="${s.id}"><option value="">–</option><option ${s.halle==='3'?'selected':''}>3</option><option ${s.halle==='4'?'selected':''}>4</option></select></td>
        <td><select data-act="setStand" data-id="${s.id}"><option value="">–</option>${[1,2,3,4,5,6].map(n=>`<option ${String(s.stand)===String(n)?'selected':''}>${n}</option>`).join('')}</select></td>
        <td><select data-act="setSquad" data-id="${s.id}" style="max-width:190px">${sqs.map(o=>`<option value="${esc(o.key)}" ${o.key===q.key?'selected':''}>${esc(o.label)}</option>`).join('')}</select></td>
        <td class="n"><b>${ev.best?ev.tot:''}</b></td></tr>`; }).join('');
  }).join('');
  return `<div class="card"><div class="row"><h2 class="grow">Teilnehmer &amp; Halleneinteilung</h2>
    <label class="btn sec" style="display:inline-flex;align-items:center">Compsign-Datei laden / aktualisieren<input type="file" accept=".xlsx,.xls,.csv" data-act="importCur" style="display:none"></label>
    <button class="btn sec" data-act="addShooter">+ Schütze</button></div>
  <div class="kpi" style="margin:6px 0 10px"><div><b>${sh.filter(s=>!s.ak).length}</b>Teilnehmer</div>${KL.map(k=>`<div><b>${klCount[k]||0}</b>${k}</div>`).join('')}<div><b>${sh.filter(s=>!s.halle).length}</b>ohne Halle</div></div>
  <div class="row" style="margin-bottom:8px"><input placeholder="Suchen (Name, Verein)…" value="${esc(tnFilter)}" data-act="tnFilter" class="grow"></div>
  ${sh.length ? `<div class="scroll"><table class="t"><tr><th>Name</th><th>Verein</th><th>Klasse</th><th>Compsign</th><th>Halle</th><th>Stand</th><th>Squad / Startzeit</th><th class="n">Ergebnis</th></tr>${rows}</table></div>`
   : `<div class="empty">Noch keine Teilnehmer. Compsign-Datei laden oder Schützen von Hand anlegen.</div>`}
  </div>
  ${vereine.length ? `<div class="card"><h3>Vereinskürzel für Listen und Urkunden</h3><div class="row">${vereine.map(v=>`<label class="f">${esc(v)}<input data-act="setVerein" data-v="${esc(v)}" value="${esc(s0.vereine[v]!=null?s0.vereine[v]:'')}" placeholder="${esc(v)}" style="width:150px"></label>`).join('')}</div>
  <p class="mut">Leer lassen = voller Vereinsname. Vereine, die zu „${esc(s0.heim)}“ passen, zählen in der Jahreswertung als Heimverein.</p></div>` : ''}`;
}
function memCell(s, m){
  const mm = memberOf(s); const cs = klFromCompsign(s.klCS); const kl = autoKl(s,m);
  let t = '';
  if(mm && mm.m) t = `Mitgl. ${esc(mm.m.nr)} · Jg. ${esc(s.jg||mm.m.jg)}${mm.how==='ähnlich'?` <span class="badge warn" title="Name in der Mitgliederliste: ${esc(mm.m.nach+' '+mm.m.vor)}">ähnlich: ${esc(mm.m.nach)} ${esc(mm.m.vor)}</span>`:''}`;
  else if(mm && mm.multi) t = `<span class="badge warn">${mm.multi.length} Mitglieder gleichen Namens</span>`;
  else t = s.jg ? 'Jg. '+esc(s.jg) : (members().length && isHome(s.verein) ? '<span class="badge warn">nicht in Mitgliederliste</span>' : '');
  if(cs && cs !== kl) t += ` <span class="badge warn" title="Compsign: ${esc(s.klCS)}">Compsign ${cs}</span>`;
  return t;
}
function shooterForm(s, m){
  const sqs = squadsOf(m.id);
  const ms = members(); const mm = memberOf(s);
  return `${ms.length?`<div class="row" style="margin-bottom:6px"><label class="f grow">Mitglied (SSVK)<input id="sMem" list="memList" placeholder="Name tippen und Mitglied wählen…" value="${mm&&mm.m?esc(mm.m.nach+' '+mm.m.vor+' ('+mm.m.nr+')'):''}"></label>
   <datalist id="memList">${ms.map(x=>`<option value="${esc(x.nach+' '+x.vor+' ('+x.nr+')')}">`).join('')}</datalist></div>`:''}
  <div class="row"><label class="f grow">Nachname<input id="sNach" value="${esc(s.nach)}"></label><label class="f grow">Vorname<input id="sVor" value="${esc(s.vor)}"></label><label class="f grow">Verein<input id="sVer" value="${esc(s.verein)}"></label><label class="f grow">E-Mail<input id="sMail" type="email" value="${esc(s.email)}"></label></div>
  <div class="row" style="margin-top:6px"><label class="f">Jahrgang<input id="sJg" type="number" value="${esc(s.jg)}" style="width:100px"></label>
  <label class="f">Geschlecht<select id="sGs"><option value="">–</option><option value="m" ${s.gs==='m'?'selected':''}>männlich</option><option value="w" ${s.gs==='w'?'selected':''}>weiblich</option></select></label>
  <label class="f">Klasse<select id="sKl"><option value="">automatisch (${autoKl(s,m)})</option>${KL.map(k=>`<option ${s.klMan&&s.kl===k?'selected':''}>${k}</option>`).join('')}</select></label>
  <label class="f">Halle<select id="sHa"><option value="">–</option><option ${s.halle==='3'?'selected':''}>3</option><option ${s.halle==='4'?'selected':''}>4</option></select></label>
  <label class="f">Stand<select id="sSt"><option value="">–</option>${[1,2,3,4,5,6].map(n=>`<option ${String(s.stand)===String(n)?'selected':''}>${n}</option>`).join('')}</select></label>
  ${sqs.length?`<label class="f">Squad<select id="sSq">${sqs.map(o=>`<option value="${esc(o.key)}" ${o.key===sqKey(s)?'selected':''}>${esc(o.label)}</option>`).join('')}</select></label>`:''}
  <label class="chk" style="margin-top:14px"><input type="checkbox" id="sAk" ${s.ak?'checked':''}> außer Konkurrenz</label>
  <label class="f">Status<select id="sStat"><option value="">gewertet</option><option value="DQ" ${s.status==='DQ'?'selected':''}>DQ – disqualifiziert</option><option value="DNF" ${s.status==='DNF'?'selected':''}>DNF – aufgegeben</option></select></label>
  <label class="f grow">Grund (z. B. Regel 11.3.1)<input id="sStatN" value="${esc(s.statusNote)}"></label></div>
  ${!sqs.length || !s.id ? `<div class="row" style="margin-top:6px"><label class="f">Squad-Datum<input id="sSqD" value="${esc(s.sqDatum)}" placeholder="24.10.2026"></label><label class="f">Start<input id="sSqS" value="${esc(s.sqStart)}" placeholder="09:00"></label><label class="f">Ende<input id="sSqE" value="${esc(s.sqEnde)}" placeholder="10:20"></label></div>`:''}`;
}
function readShooterForm(s, m){
  const c = Object.assign({}, s);
  c.nach = $('#sNach').value.trim(); c.vor = $('#sVor').value.trim(); c.verein = $('#sVer').value.trim(); c.email = $('#sMail').value.trim();
  c.jg = $('#sJg').value.trim(); c.gs = $('#sGs').value; const k = $('#sKl').value; c.klMan = !!k; c.kl = k;
  c.halle = $('#sHa').value; c.stand = $('#sSt').value; c.ak = $('#sAk').checked; c.status = $('#sStat').value; c.statusNote = c.status ? $('#sStatN').value.trim() : '';
  if($('#sMem')){ const v = $('#sMem').value.trim(); const mt = v.match(/\(([^)]+)\)\s*$/); if(!v) c.memNo = '-'; else if(mt){ c.memNo = mt[1]; } }
  if($('#sSq')){ const q = squadsOf(m.id).find(o=>o.key===$('#sSq').value); if(q && q.key !== sqKey(s)){ const r=q.list[0]; Object.assign(c,{squad:r.squad,sqDatum:r.sqDatum,sqStart:r.sqStart,sqEnde:r.sqEnde}); } }
  if($('#sSqD')){ c.sqDatum = $('#sSqD').value.trim(); c.sqStart = $('#sSqS').value.trim(); c.sqEnde = $('#sSqE').value.trim(); if(!c.squad) c.squad = c.sqStart && c.sqEnde ? c.sqStart+'h-'+c.sqEnde+'h' : ''; }
  return c;
}

/* ---------------- Eingabetabelle ---------------- */
function entryTable(s, m, compact){
  const P = PROG[m.prog]; const ev = evalShooter(s, m);
  const shown = Math.min(Math.max(m.maxDg||2, +s.starts||1), Math.max(+s.starts||1, ev.dgs.length ? Math.max(...ev.dgs.map(d=>d.dg)) : 1) + (MORE[s.id]||0));
  let h = `<table class="ent"><tr><th></th>${Array.from({length:P.n},(_,i)=>`<th>${i+1}</th>`).join('')}<th>Σ</th><th>DG</th></tr>`;
  for(let dg=1; dg<=shown; dg++){
    const r = resultOf(s.id, dg) || {}; const e = ev.dgs.find(x=>x.dg===dg);
    const isBest = ev.best && e && ev.best.dg === dg && ev.dgs.length > 1;
    ['p','d'].forEach((kind,ki) => {
      const arr = r[kind] || [];
      const sh = r[kind==='p'?'ps':'dsh'] || [];
      h += `<tr class="${isBest?'best':''} ${dg%2===0?'dg2':''}"><td class="lb">${kind==='p'?P.pT:P.dT}</td>` +
        Array.from({length:P.n},(_,i)=>{ const v = arr[i]; const fromShots = sh[i] && filled(sh[i]); return `<td><input inputmode="numeric" pattern="[0-9]*" maxlength="2" data-sid="${s.id}" data-dg="${dg}" data-k="${kind}" data-i="${i}" value="${v==null?'':v}" class="${v!=null&&v!==''&&(+v>50||+v<0)?'bad':''} ${fromShots?'shots':''}" ${fromShots?'title="aus Einzelschüssen"':''}></td>`; }).join('') +
        `<td class="sum" data-sum="${s.id}_${dg}_${kind}">${filled(arr)?sum(arr):''}</td>` +
        (ki===0 ? `<td class="dgt" rowspan="2" data-dgt="${s.id}_${dg}">${e?e.tot:''}</td>` : '') + `</tr>`;
    });
    if(dg < shown) h += `<tr class="sep"><td colspan="${P.n+3}"></td></tr>`;
  }
  h += `</table>`;
  if(shown < (m.maxDg||2)) h += `<button class="btn sm sec" style="margin-top:4px" data-act="moreDg" data-id="${s.id}">+ ${shown+1}. Start (Nachkauf)</button>`;
  return h;
}
function onScoreInput(inp){
  const sid = inp.dataset.sid, dg = +inp.dataset.dg, k = inp.dataset.k, i = +inp.dataset.i;
  const s = get(sid); const m = get(s.mid); const P = PROG[m.prog];
  let v = inp.value.replace(/[^0-9]/g,''); if(v !== inp.value) inp.value = v;
  const id = 'r_'+sid+'_'+dg;
  const r = Object.assign({id, t:'result', sid, mid:m.id, dg, p:Array(P.n).fill(null), d:Array(P.n).fill(null)}, get(id)||{});
  r.p = (r.p||[]).slice(); r.d = (r.d||[]).slice();
  r[k][i] = v === '' ? null : +v;
  const sk = k==='p'?'ps':'dsh'; if(r[sk] && r[sk][i]){ r[sk] = r[sk].slice(); r[sk][i] = null; inp.classList.remove('shots'); }
  inp.classList.toggle('bad', v !== '' && +v > 50);
  put(r);
  const arr = r[k]; const sc = document.querySelector(`[data-sum="${sid}_${dg}_${k}"]`); if(sc) sc.textContent = filled(arr) ? sum(arr) : '';
  const dt = document.querySelector(`[data-dgt="${sid}_${dg}"]`); if(dt) dt.textContent = (filled(r.p)||filled(r.d)) ? sum(r.p)+sum(r.d) : '';
  const ev = evalShooter(s, m); document.querySelectorAll(`[data-tot="${sid}"]`).forEach(e => e.textContent = ev.best ? ev.tot : '–');
  if(v.length === 2 || (v === '0' && false)){ focusNext(inp); }
}
function focusNext(inp){
  const ins = [...document.querySelectorAll(`input[data-sid="${inp.dataset.sid}"]`)]; const i = ins.indexOf(inp);
  if(i >= 0 && i < ins.length-1){ ins[i+1].focus(); ins[i+1].select && ins[i+1].select(); }
}

/* ---------------- Ansicht: Halle ---------------- */
let hSel = {sq:'', h:'3'};
function vHalle(m){
  const sqs = squadsOf(m.id);
  if(!sqs.length) return `<div class="card empty">Noch keine Teilnehmer.</div>`;
  if(!sqs.find(q=>q.key===hSel.sq)){ const n = sqs.find(q => q.list.some(s => !evalShooter(s,m).best)) || sqs[0]; hSel.sq = n.key; }
  const q = sqs.find(x=>x.key===hSel.sq);
  const list = q.list.filter(s => hSel.h === '-' ? !s.halle : s.halle === hSel.h).sort((a,b)=>((+a.stand||99)-(+b.stand||99)) || coll.compare(a.nach,b.nach));
  const ohne = q.list.filter(s=>!s.halle).length;
  return `<div class="card"><div class="row">
    <label class="f">Squad / Startzeit<select data-act="hSq">${sqs.map(o=>{ const done = o.list.filter(s=>evalShooter(s,m).best).length; return `<option value="${esc(o.key)}" ${o.key===hSel.sq?'selected':''}>${esc(o.label)} (${done}/${o.list.length})</option>`; }).join('')}</select></label>
    <label class="f">Halle<select data-act="hH"><option value="3" ${hSel.h==='3'?'selected':''}>Halle 3</option><option value="4" ${hSel.h==='4'?'selected':''}>Halle 4</option><option value="-" ${hSel.h==='-'?'selected':''}>ohne Halle (${ohne})</option></select></label>
    <span class="grow"></span>
    <button class="btn sec" data-act="printHalle">Hallenblatt drucken</button>
    <button class="btn sec" data-act="go" data-v="teilnehmer">Einteilung ändern</button></div>
    ${list.length>6?`<p class="badge warn" style="margin-top:8px">Achtung: ${list.length} Schützen in dieser Halle – maximal 6 Stände.</p>`:''}
    ${ohne && hSel.h!=='-' ?`<p class="mut">${ohne} Schütze(n) dieses Squads sind noch keiner Halle zugeteilt.</p>`:''}
  </div>
  ${hSel.h === '-' ? (list.length ? `<div class="grid6">${list.map(s=>shooterCard(s,m,sqs)).join('')}</div>` : `<div class="card empty">Alle Schützen dieses Squads sind einer Halle zugeteilt.</div>`)
    : `<div class="grid6">${hallSlots(list).map(x => x.s ? shooterCard(x.s,m,sqs) : emptySlot(x.st)).join('')}</div>`}`;
}
function fitSlots(){ const c = document.querySelector('.grid6 .sc:not(.slot)'); const h = c ? c.offsetHeight : 0; if(h > 120) document.querySelectorAll('.grid6 .sc.slot').forEach(e => e.style.minHeight = h + 'px'); }
window.addEventListener('resize', () => { if(LOCAL.view === 'halle') fitSlots(); });
/* Belegung 1–6: Schützen mit Standnummer an ihren Platz, ohne Nummer in die Lücken, Rest = freie Felder */
function hallSlots(list){
  if(list.length >= 6) return list.map(s=>({s}));
  const pos = Array(6).fill(null); const rest = [];
  list.forEach(s => { const k = +s.stand; if(k>=1 && k<=6 && !pos[k-1]) pos[k-1] = s; else rest.push(s); });
  for(let i=0;i<6 && rest.length;i++) if(!pos[i]) pos[i] = rest.shift();
  return pos.map((s,i) => s ? {s} : {st:i+1});
}
function emptySlot(st){
  return `<div class="sc slot"><button class="slotbtn" data-act="slotAdd" data-st="${st}" title="Schützen auf Stand ${st} setzen"><span class="plus">+</span><span>Stand ${st} frei – Schützen auswählen</span></button></div>`;
}
let slotPick = {st:'', f:''};
function openSlotPicker(st){ slotPick = {st:String(st), f:''}; drawSlotPicker(); if(!TOUCH_PICKER) setTimeout(()=>{ const i=$("#slotSearch"); if(i) i.focus(); },50); }
function slotRows(){
  const m = curMatch(); const f = norm(slotPick.f);
  const all = shootersOf(m.id).slice().sort((a,b)=>coll.compare(a.nach,b.nach)||coll.compare(a.vor,b.vor))
    .filter(s => !f || norm(s.nach+' '+s.vor+' '+s.verein).includes(f));
  const rows = all.map(s => { const here = sqKey(s)===hSel.sq && s.halle===hSel.h;
    return `<tr class="${here?'mut':''}"><td><b>${esc(s.nach)}</b> ${esc(s.vor)}</td><td>${esc(clubShort(s.verein))}</td><td>${esc(sqShort(s))}</td><td class="c">${s.halle?'H'+esc(s.halle):'–'}${s.stand?' / '+esc(s.stand):''}</td>
      <td class="c">${here?'<span class="mut">schon hier</span>':`<button class="btn sm" data-act="slotTake" data-id="${s.id}">auswählen</button>`}</td></tr>`; }).join('');
  return `<tr><th>Name</th><th>Verein</th><th>Startzeit</th><th class="c">Halle / Stand</th><th></th></tr>${rows || '<tr><td colspan="5" class="mut">Kein Treffer.</td></tr>'}`;
}
function drawSlotPicker(){
  const m = curMatch(); const cur = squadsOf(m.id).find(q=>q.key===hSel.sq);
  const html = `<div class="box" style="max-width:820px"><div class="row"><h2 class="grow">Teilnehmerliste – Schütze für Halle ${esc(hSel.h)}, Stand ${esc(slotPick.st)}</h2><button class="btn sec" data-act="closeModal">Schließen</button></div>
    <p class="mut">Startzeit: ${esc(cur?cur.label:'')}. Der gewählte Schütze wird zu dieser Startzeit, in diese Halle und auf diesen Stand verschoben.</p>
    <input id="slotSearch" data-act="slotSearch" placeholder="Name oder Verein suchen…" value="${esc(slotPick.f)}" style="width:100%;box-sizing:border-box;margin-bottom:8px">
    <div class="scroll" style="max-height:60vh"><table class="t" id="slotRows">${slotRows()}</table></div></div>`;
  openModal(`<div class="modal slotpick">${html}</div>`);
}
function moveToSquad(sh, key, h, st){
  const m = curMatch(); const q = squadsOf(m.id).find(o=>o.key===key); if(!q) return;
  const r = q.list.find(o=>o.id!==sh.id) || q.list[0];
  const n = Object.assign({}, sh, {squad:r.squad, sqDatum:r.sqDatum, sqStart:r.sqStart, sqEnde:r.sqEnde});
  if(h !== undefined){ n.halle = h; n.stand = st || ''; }
  else { // gleiche Halle behalten, wenn dort ein Stand frei ist, sonst andere Halle, sonst ohne Halle
    const tryH = [sh.halle, sh.halle==='3'?'4':'3'].filter(Boolean);
    n.halle = ''; n.stand = '';
    for(const hh of tryH){ const fs = freeStand(m, n, hh); if(fs){ n.halle = hh; n.stand = fs; break; } }
  }
  put(n); return n;
}
function shooterCard(s, m, sqs){
  const ev = evalShooter(s,m);
  return `<div class="sc"><div class="hd"><select class="st" data-act="setStand" data-id="${s.id}" title="Stand">${['',1,2,3,4,5,6].map(k=>`<option value="${k}" ${String(s.stand||'')===String(k)?'selected':''}>${k?'Stand '+k:'Stand –'}</option>`).join('')}</select>
    <button class="btn sm sec" data-act="mvStand" data-id="${s.id}" data-d="-1" title="nach vorne">▲</button><button class="btn sm sec" data-act="mvStand" data-id="${s.id}" data-d="1" title="nach hinten">▼</button><span class="nm" data-act="openShooter" data-id="${s.id}">${esc(s.nach)} ${esc(s.vor)}</span>
    <span class="badge">${klOf(s,m)}</span>${s.paid?'':'<span class="badge warn">nicht bezahlt</span>'}<select data-act="setStatus" data-id="${s.id}" title="DQ / DNF" style="min-height:28px;padding:1px 2px;${s.status?'background:#ffd9d9;font-weight:700;border-color:#a11':''}"><option value="">✓</option><option ${s.status==='DQ'?'selected':''}>DQ</option><option ${s.status==='DNF'?'selected':''}>DNF</option></select><span class="mut">${esc(clubShort(s.verein))}</span><span class="tot" data-tot="${s.id}">${ev.best?ev.tot:'–'}</span></div>
    ${entryTable(s,m,true)}
    ${sqs && sqs.length>1 ? `<div class="mvrow"><span>Verschieben nach</span><select data-act="moveSq" data-id="${s.id}" title="Verschieben nach"><option value="">– Startzeit wählen –</option>${sqs.filter(o=>o.key!==sqKey(s)).map(o=>`<option value="${esc(o.key)}">${esc(o.label)} (${o.list.length})</option>`).join('')}</select></div>` : ''}</div>`;
}
function shotTable(s, m){
  const P = PROG[m.prog]; const ev = evalShooter(s, m);
  const shown = Math.min(Math.max(m.maxDg||2, +s.starts||1), Math.max(+s.starts||1, ev.dgs.length ? Math.max(...ev.dgs.map(d=>d.dg)) : 1) + (MORE[s.id]||0));
  let h = `<table class="shot"><tr><th></th>${[1,2,3,4,5].map(j=>`<th>${j}. Schuss</th>`).join('')}<th>Serie</th></tr>`;
  for(let dg=1; dg<=shown; dg++){
    const r = resultOf(s.id, dg) || {}; const e = ev.dgs.find(x=>x.dg===dg);
    h += `<tr class="st ${dg%2===0?'dg2':''}"><td colspan="6">${dg}. Start${ev.best && e && ev.best.dg===dg && ev.dgs.length>1?' ★ zählt':''}</td><td class="tot" data-sdt="${s.id}_${dg}">${e?e.tot:''}</td></tr>`;
    ['p','d'].forEach(kind => {
      const sh = r[kind==='p'?'ps':'dsh'] || []; const arr = r[kind] || [];
      for(let i=0;i<P.n;i++){
        const row = sh[i] || [];
        h += `<tr class="${dg%2===0?'dg2':''}"><td class="lb">${kind==='p'?P.pT:P.dT} · ${i+1}. Serie</td>` +
          [0,1,2,3,4].map(j=>{ const v = row[j]; return `<td><input inputmode="numeric" pattern="[0-9]*" maxlength="2" data-shot="${s.id}" data-dg="${dg}" data-k="${kind}" data-i="${i}" data-j="${j}" value="${v==null?'':v}" class="${v!=null&&v!==''&&+v>10?'bad':''}"></td>`; }).join('') +
          `<td class="sum" data-ss="${s.id}_${dg}_${kind}_${i}">${arr[i]==null?'':arr[i]}</td></tr>`;
      }
      h += `<tr class="sub ${dg%2===0?'dg2':''}"><td class="lb">${kind==='p'?P.pT:P.dT} gesamt</td><td colspan="5"></td><td class="sum" data-sk="${s.id}_${dg}_${kind}">${filled(arr)?sum(arr):''}</td></tr>`;
    });
  }
  h += `</table>`;
  if(shown < (m.maxDg||2)) h += `<button class="btn sm sec" style="margin-top:6px" data-act="moreDgShot" data-id="${s.id}">+ ${shown+1}. Start (Nachkauf)</button>`;
  return h;
}
function onShotInput(inp){
  const sid = inp.dataset.shot, dg = +inp.dataset.dg, k = inp.dataset.k, i = +inp.dataset.i, j = +inp.dataset.j;
  const s = get(sid); const m = get(s.mid); const P = PROG[m.prog];
  let v = inp.value.replace(/[^0-9]/g,''); if(v !== inp.value) inp.value = v;
  const id = 'r_'+sid+'_'+dg; const sk = k==='p'?'ps':'dsh';
  const r = Object.assign({id, t:'result', sid, mid:m.id, dg, p:Array(P.n).fill(null), d:Array(P.n).fill(null)}, get(id)||{});
  r.p = (r.p||[]).slice(); r.d = (r.d||[]).slice();
  const shots = (r[sk]||[]).map(x=>x?x.slice():x); while(shots.length < P.n) shots.push(null);
  const row = shots[i] ? shots[i] : [null,null,null,null,null]; row[j] = v === '' ? null : +v; shots[i] = row; r[sk] = shots;
  r[k][i] = filled(row) ? sum(row) : null;
  inp.classList.toggle('bad', v !== '' && +v > 10);
  put(r);
  const q = sel => document.querySelector(sel);
  const c1 = q(`[data-ss="${sid}_${dg}_${k}_${i}"]`); if(c1) c1.textContent = r[k][i]==null ? '' : r[k][i];
  const c2 = q(`[data-sk="${sid}_${dg}_${k}"]`); if(c2) c2.textContent = filled(r[k]) ? sum(r[k]) : '';
  const c3 = q(`[data-sdt="${sid}_${dg}"]`); if(c3) c3.textContent = (filled(r.p)||filled(r.d)) ? sum(r.p)+sum(r.d) : '';
  const ev = evalShooter(s, m); document.querySelectorAll(`[data-tot="${sid}"]`).forEach(e => e.textContent = ev.best ? ev.tot : '–');
  if(v === '10' || (v.length === 1 && v !== '1')) focusNextShot(inp);
}
function focusNextShot(inp){
  const ins = [...document.querySelectorAll(`input[data-shot="${inp.dataset.shot}"]`)]; const i = ins.indexOf(inp);
  if(i >= 0 && i < ins.length-1){ ins[i+1].focus(); ins[i+1].select && ins[i+1].select(); }
}
function openShooter(id){
  const s = get(id); const m = get(s.mid); const ev = evalShooter(s,m);
  const rk = ranking(m, wKl(s,m)).find(e=>e.s.id===id);
  openModal(`<div class="modal"><div class="box" data-shooter="${id}">
   <div class="row"><h2 class="grow">${esc(s.nach)} ${esc(s.vor)} <span class="badge">${klOf(s,m)}</span></h2><div style="font-size:26px;font-weight:800;color:var(--navy)" data-tot="${id}">${ev.best?ev.tot:'–'}</div></div>
   <p class="mut">${esc(s.verein)} · ${esc(sqLabel(s))}${s.halle?' · Halle '+esc(s.halle):''}${s.stand?' · Stand '+esc(s.stand):''}${rk?` · derzeit ${rk.rank}. Rang in ${wKl(s,m)}`:''}${s.email?' · '+esc(s.email):''}</p>
   <div class="row"><h3 class="grow" style="margin:0">Einzelschüsse</h3><span class="mut">Ringe 0–10 je Schuss · nach jedem Schuss springt die Eingabe weiter (bei „1“ erst nach der nächsten Ziffer bzw. Enter)</span></div>
   <div class="card" style="padding:6px;overflow-x:auto">${shotTable(s,m)}</div>
   <details><summary style="cursor:pointer;font-weight:600;color:var(--navy);margin:6px 0">Stammdaten bearbeiten</summary>${shooterForm(s,m)}</details>
   <div class="row" style="margin-top:12px"><button class="btn red" data-act="delShooter" data-id="${id}">Schütze löschen</button><span class="grow"></span>
   <button class="btn sec" data-act="closeModal">Schließen</button><button class="btn" data-act="saveShooter" data-id="${id}">Stammdaten speichern</button></div></div></div>`);
}

/* ---------------- Ansicht: Ergebnisse ---------------- */
let erTab = 'G';
function mergeBox(m){
  const c = klCounts(m), min = klMin(), mp = klMap(m); if(min < 2) return '';
  const small = KL.filter(k => c[k] && c[k] < min); if(!small.length) return '';
  const fam = k => /^(S\d|A)$/.test(k) ? ['A','S1','S2','S3','S4'] : ['F','SF1','SF2','SF3','SF4'];
  const rows = small.map(k => { const cur = (m.merge||{})[k] || ''; const def = klMergeDef(k);
    const opts = `<option value="" ${cur===''?'selected':''}>Vorgabe: ${def?'mit '+KL_SHORT[def]:'eigene Klasse'}</option><option value="-" ${cur==='-'?'selected':''}>eigene Klasse behalten</option>` +
      fam(k).concat(KL.filter(x=>!fam(k).includes(x))).filter(x => x !== k).map(x => `<option value="${x}" ${cur===x?'selected':''}>mit ${KL_SHORT[x]} zusammenlegen${fam(k).includes(x)?'':' (andere Gruppe)'}</option>`).join('');
    return `<tr><td><b>${KL_SHORT[k]}</b></td><td class="c">${c[k]}</td><td><select data-act="setMerge" data-k="${k}">${opts}</select></td><td>${mp[k]!==k?`→ gewertet in <b>${KL_SHORT[mp[k]]}</b>`:'eigene Wertung'}</td></tr>`; }).join('');
  return `<div class="card" style="background:#fffbe8;border-color:#e8d48a;margin:6px 0"><b>Klassen mit weniger als ${min} Startern</b> (Mindestanzahl unter „Abgleich &amp; Einstellungen“)
    <table class="t" style="margin-top:6px"><tr><th>Klasse</th><th class="c">Starter</th><th>Zusammenlegen</th><th>Ergebnis</th></tr>${rows}</table></div>`;
}
function vErgebnisse(m){
  const P = PROG[m.prog]; const dg = m.maxDg||2; const ties = tiedTotals(m);
  const avail = KL.filter(k => ranking(m,k).length);
  const list = erTab === 'G' ? rankingFull(m) : rankingFull(m, erTab);
  const missing = shootersOf(m.id).filter(s => !s.ak && !s.status && !evalShooter(s,m).best).length;
  return `<div class="card"><div class="row"><h2 class="grow">Ergebnisse – ${P.name}</h2>
    <button class="btn" data-act="printErg">Ergebnislisten drucken…</button></div>
  <div class="row" style="margin:6px 0 10px">${['G',...KL].map(k=>`<button class="btn sm ${erTab===k?'':'sec'}" data-act="erTab" data-k="${k}" ${k!=='G'&&!avail.includes(k)?'disabled':''}>${k==='G'?'Gesamt':k} (${(k==='G'?ranking(m):ranking(m,k)).length})</button>`).join('')}</div>
  ${mergeBox(m)}
  ${missing?`<p class="mut">${missing} Teilnehmer ohne Ergebnis werden nicht gereiht.</p>`:''}
  <div class="scroll"><table class="t"><tr><th class="c">Rang</th><th>Name</th><th>Vorname</th><th>Verein</th><th class="c">Klasse</th>${Array.from({length:dg},()=>`<th class="n">${P.pT}</th><th class="n">${P.dT}</th>`).join('')}<th>Max</th></tr>
  ${list.map(e => `<tr ${e.out?'style="color:#a11"':''}><td class="c"><b>${e.rank}</b></td><td><span class="link" data-act="openShooter" data-id="${e.s.id}">${esc(e.s.nach)}</span></td><td>${esc(e.s.vor)}</td><td>${esc(clubShort(e.s.verein))}</td><td class="c">${e.kl}</td>
    ${Array.from({length:dg},(_,i)=>{ const d = e.dgs.find(x=>x.dg===i+1); return `<td class="n">${d?d.p:0}</td><td class="n">${d?d.d:0}</td>`; }).join('')}
    <td>${e.out ? `<b>${e.s.status}</b> <small>${esc(e.s.statusNote||STATUS[e.s.status])}</small>` : `<b>${e.tot}</b> ${ties[e.tot]>1?`<small class="mut">${tieDigits(e.best)}</small>`:''}`}</td></tr>`).join('')}
  </table></div>
  <p class="mut">Ringgleichheit: ${tieMode()==='serie' ? `im besten Durchgang entscheidet die letzte ${P.dT}-Serie, dann die vorletzte usw. (wie die bisherigen Ergebnislisten)` : `im besten Durchgang entscheidet die Summe der beiden letzten ${P.dT}-Serien, dann die beiden davor usw. (ÖSB 8.2.1)`}, danach der nächstbeste Durchgang. Die kleinen Zahlen zeigen die letzten ${P.dT}-Serien, die letzte zuerst. Einstellbar unter „Abgleich &amp; Einstellungen“.</p></div>`;
}

/* ---------------- Ansicht: Urkunden ---------------- */
let ukN = 6, ukSel = null; const MORE = {};
function vUrkunden(m){
  const s0 = settings();
  if(!ukSel || ukSel._m !== m.id){ ukSel = {_m:m.id, kl:{}, x:{}}; KL.forEach(k=>ukSel.kl[k]=true); }
  const blocks = KL.map(k => { const r = ranking(m,k).slice(0,6); if(!r.length) return '';
    return `<div class="card"><div class="row"><label class="chk grow"><input type="checkbox" data-act="ukKl" data-k="${k}" ${ukSel.kl[k]?'checked':''}><h3 style="margin:0">${esc(klTitle(m,k))}</h3></label><span class="mut">Urkundentext: „…Bewerb der ${esc(s0.urk[k])}“</span></div>
    <table class="t">${r.map(e=>{ const on = ukSel.x[e.s.id] != null ? ukSel.x[e.s.id] : e.rank <= ukN; return `<tr><td style="width:40px"><input type="checkbox" data-act="ukX" data-id="${e.s.id}" ${on?'checked':''} style="width:20px;height:20px"></td><td class="c" style="width:50px"><b>${e.rank}.</b></td><td>${esc(e.s.nach)} ${esc(e.s.vor)}</td><td>${esc(clubShort(e.s.verein))}</td><td class="n"><b>${e.tot}</b> Ringe</td></tr>`; }).join('')}</table></div>`; }).join('');
  return `<div class="card"><div class="row"><h2 class="grow">Urkunden</h2>
    <label class="f">Plätze je Klasse<select data-act="ukN">${[1,2,3,4,5,6].map(n=>`<option ${n===ukN?'selected':''}>${n}</option>`).join('')}</select></label>
    <button class="btn" data-act="printUrk">Ausgewählte Urkunden drucken</button></div>
    <p class="mut">Gedruckt wird je Klasse höchstens Platz 1–6. Einzelne Schützen lassen sich ab- oder dazuhaken. Die Texte je Klasse stehen unter „Abgleich &amp; Einstellungen“.</p></div>${blocks || '<div class="card empty">Noch keine Ergebnisse.</div>'}`;
}

/* ---------------- Ansicht: Teilnehmerlisten ---------------- */
function vListen(m){
  const sh = shootersOf(m.id);
  const alpha = sh.slice().sort((a,b)=>coll.compare(a.nach,b.nach)||coll.compare(a.vor,b.vor));
  return `<div class="card"><div class="row"><h2 class="grow">Teilnehmerlisten</h2>
    <button class="btn" data-act="printTL" data-k="alpha">Liste nach Alphabet drucken</button>
    <button class="btn" data-act="printTL" data-k="zeit">Liste nach Startzeit drucken</button></div>
    <p class="mut">Die Listen nehmen die aktuelle Klassen- und Halleneinteilung. Zum Speichern als PDF im Druckdialog „Als PDF speichern“ wählen.</p></div>
  <div class="card"><h3>Nach Alphabet (${alpha.length})</h3><div class="scroll"><table class="t"><tr><th>Nr.</th><th>Name</th><th>Vorname</th><th>Verein</th><th>Klasse</th><th>Startzeit</th><th>Halle</th><th>Stand</th></tr>
  ${alpha.map((s,i)=>`<tr><td>${i+1}</td><td>${esc(s.nach)}</td><td>${esc(s.vor)}</td><td>${esc(clubShort(s.verein))}</td><td>${klOf(s,m)}</td><td>${esc(sqLabel(s))}</td><td>${esc(s.halle)}</td><td>${esc(s.stand)}</td></tr>`).join('')}</table></div></div>`;
}

/* ---------------- Ansicht: Jahreswertung ---------------- */
let jw = {year:'', home:true};
function personKey(s){ const mm = memberOf(s); if(mm && mm.m && mm.m.nr) return 'M'+mm.m.nr; return norm(s.nach)+'|'+norm(s.vor); }
function jwData(){
  const years = [...new Set(matches().map(m=>yearOf(m.datum)).filter(Boolean))].sort().reverse();
  if(!jw.year || !years.includes(jw.year)) jw.year = years[0] || String(new Date().getFullYear());
  const msY = matches().filter(m => yearOf(m.datum) === jw.year && m.jw !== false);
  const ex = matches().filter(m => yearOf(m.datum) === jw.year && m.jw === false);
  const cnt = {}; Object.keys(PROG).forEach(k => cnt[k] = msY.filter(m=>m.prog===k).length);
  const selId = 'y_'+jw.year; const sel = get(selId) || {id:selId, t:'yearsel', sel:{}, kl:{}, n:null};
  if(!sel.sel) sel.sel = {}; if(!sel.kl) sel.kl = {};
  let nP = sel.n && typeof sel.n === 'object' ? Object.assign({}, sel.n) : null;
  if(!nP){ // Vorgabe: häufigster Bewerb des Jahres mit den besten 3, die anderen nicht
    nP = {}; Object.keys(PROG).forEach(k => nP[k] = 0);
    const top = Object.keys(cnt).sort((x,y)=>cnt[y]-cnt[x])[0]; if(top && cnt[top]) nP[top] = 3;
  }
  Object.keys(PROG).forEach(k => { nP[k] = Math.max(0, Math.min(9, +nP[k] || 0)); });
  const ms = msY.slice().sort((a,b)=>a.datum.localeCompare(b.datum));
  const people = {}; const dgMax = {};
  ms.forEach(m => { dgMax[m.id] = 1; shootersOf(m.id).forEach(s => {
    if(s.ak || s.status) return; if(jw.home && !isHomeStart(s)) return;
    const ev = evalShooter(s,m); const k = personKey(s);
    const p = people[k] = people[k] || {k, nach:s.nach, vor:s.vor, verein:s.verein, res:{}, klLast:'', dLast:'9999'};
    if(m.datum < p.dLast){ p.klLast = klOf(s,m); p.dLast = m.datum; p.nach = s.nach; p.vor = s.vor; }
    ev.dgs.forEach(x => { p.res[m.id+':'+x.dg] = x.tot; if(x.dg > dgMax[m.id]) dgMax[m.id] = x.dg; });
  }); });
  const cols = []; ms.forEach(m => { for(let dg=1; dg<=dgMax[m.id]; dg++) cols.push({key:m.id+':'+dg, m, dg, n:dgMax[m.id]}); });
  const progOf = {}; cols.forEach(c => progOf[c.key] = c.m.prog);
  Object.values(people).forEach(p => {
    p.kl = sel.kl[p.k] || p.klLast;
    const ids = Object.keys(p.res);
    const auto = []; Object.keys(PROG).forEach(pk => { auto.push(...ids.filter(id=>progOf[id]===pk).sort((a,b)=>p.res[b]-p.res[a]).slice(0, nP[pk])); });
    p.sel = sel.sel[p.k] ? sel.sel[p.k].filter(id => ids.includes(id)) : auto;
    p.man = !!sel.sel[p.k];
    p.sum = p.sel.reduce((x,id)=>x+p.res[id],0); p.cnt = ids.length;
    p.sorted = p.sel.map(id=>p.res[id]).sort((a,b)=>b-a);
    p.full = Object.keys(PROG).every(pk => ids.filter(id=>progOf[id]===pk).length >= nP[pk]) && Object.keys(PROG).some(pk=>nP[pk]>0);
  });
  const full = !!sel.full; const view = sel.view || 'kl';
  let pl = Object.values(people); if(full) pl = pl.filter(p => p.full);
  const kc = {}; pl.forEach(p => kc[p.kl] = (kc[p.kl]||0)+1); const kmap = klMapFrom(kc, sel.merge);
  pl.forEach(p => p.klW = kmap[p.kl] || p.kl);
  const jwTitle = kl => kl==='G' ? 'Gesamtwertung' : KL_SHORT[kl] + (()=>{ const inc = KL.filter(k=>k!==kl && kmap[k]===kl && kc[k]); return inc.length ? ' (inkl. '+inc.map(k=>KL_SHORT[k]).join(', ')+')' : ''; })();
  return {years, ms, cols, people:pl, all:Object.values(people).length, sel, nP, cnt, full, view, ex, jwTitle};
}
function jwHead(d){
  const r1 = d.ms.map(m=>{ const n = d.cols.filter(c=>c.m.id===m.id).length; return `<th class="c jm" colspan="${n}" title="${esc(m.name)}">${deDate(m.datum).slice(0,6)}<br><span class="mut">${PROG[m.prog].name}${d.nP[m.prog]?'':' (zählt nicht)'}</span></th>`; }).join('');
  const r2 = d.cols.map(c=>`<th class="c jd ${c.dg===1?"jm":""}">${c.dg}. Start</th>`).join('');
  return {r1, r2};
}
function jwRule(d){ const l = Object.keys(PROG).filter(k=>d.nP[k]>0).map(k=>`${PROG[k].name}: beste ${d.nP[k]}`); return l.length ? l.join(' · ') : 'kein Bewerb gewählt'; }
function jwRank(people, kl){
  const l = people.filter(p => (kl === 'G' || (p.klW||p.kl) === kl) && p.sel.length).sort((a,b)=> b.sum-a.sum || coll.compare(a.nach,b.nach) || coll.compare(a.vor,b.vor));
  l.forEach((p,i)=>p.rank = (i && l[i-1].sum === p.sum) ? l[i-1].rank : i+1); return l;
}
function cmpArr(a,b){ for(let i=0;i<Math.max(a.length,b.length);i++){ if((b[i]||0)!==(a[i]||0)) return (b[i]||0)-(a[i]||0); } return 0; }
function vJahr(){
  const d = jwData();
  const hh = jwHead(d);
  const head = `<tr><th class="c" rowspan="2">Rang</th><th rowspan="2">Name</th><th rowspan="2">Vorname</th><th rowspan="2">Klasse</th>${hh.r1}<th class="c" rowspan="2">gezählt</th><th class="n" rowspan="2">Summe</th></tr><tr>${hh.r2}</tr>`;
  const blocks = (d.view==='ges' ? ['G'] : d.view==='beide' ? ['G',...KL] : KL).map(kl => { const l = jwRank(d.people, kl); const noSel = d.people.filter(p=>(kl==='G'||(p.klW||p.kl)===kl) && !p.sel.length);
    if(!l.length && !noSel.length) return '';
    return `<div class="card"><h3>${esc(d.jwTitle(kl))}</h3><div class="scroll"><table class="t jwt">${head}
    ${l.concat(noSel).map((p,ri)=>`<tr class="${ri%2?'zb':''}"><td class="c"><b>${p.rank&&p.sel.length?p.rank:''}</b></td><td>${esc(p.nach)}</td><td>${esc(p.vor)}</td>
      <td><select data-act="jwKl" data-k="${esc(p.k)}">${KL.map(k=>`<option ${k===p.kl?'selected':''}>${k}</option>`).join('')}</select></td>
      ${d.cols.map(c=>{ const v = p.res[c.key]; const cl = (c.dg===1?'ys ':'') + (c.dg>1?'y2 ':''); return v==null?`<td class="yc none ${cl}">–</td>`:`<td class="yc ${cl}${p.sel.includes(c.key)?'sel':''}" data-act="jwT" data-k="${esc(p.k)}" data-m="${c.key}">${v}</td>`; }).join('')}
      <td class="c">${p.sel.length}/${p.cnt}${p.man?` <span class="link" data-act="jwReset" data-k="${esc(p.k)}" title="wieder automatisch (${esc(jwRule(d))})">↺</span>`:''}</td><td class="n"><b>${p.sum}</b></td></tr>`).join('')}
    </table></div></div>`; }).join('');
  const progRows = Object.entries(PROG).map(([k,P]) => `<tr><td><b>${P.name}</b></td><td class="mut">${d.cnt[k]} Bewerb${d.cnt[k]===1?'':'e'} in ${esc(jw.year)}</td>
     <td><select data-act="jwN" data-p="${k}" title="${P.name} – gezählte Ergebnisse">${[0,1,2,3,4,5,6,7,8,9].map(n=>`<option value="${n}" ${n===d.nP[k]?'selected':''}>${n===0?'0 – nicht zählen':n===1?'1 Ergebnis':n+' Ergebnisse'}</option>`).join('')}</select></td></tr>`).join('');
  return `<div class="card"><div class="row"><h2 class="grow">Jahreswertung</h2>
   <label class="f">Wertung<select data-act="jwView"><option value="kl" ${d.view==='kl'?'selected':''}>nach Klassen</option><option value="ges" ${d.view==='ges'?'selected':''}>Gesamt</option><option value="beide" ${d.view==='beide'?'selected':''}>Gesamt + Klassen</option></select></label>
   <label class="chk"><input type="checkbox" data-act="jwFull" ${d.full?'checked':''}> nur vollständige Wertungen</label>
   <label class="chk" title="nur Starts, bei denen für den SSV Kellerberg angetreten wurde"><input type="checkbox" data-act="jwHome" ${jw.home?'checked':''}> nur SSV Kellerberg</label>
   <button class="btn" data-act="printJw">Jahreswertung drucken</button></div>
   <div class="jwsel"><label class="f">Jahr<select data-act="jwYear">${(d.years.length?d.years:[jw.year]).map(y=>`<option ${y===jw.year?'selected':''}>${y}</option>`).join('')}</select></label>
   <table class="jwp"><tr><th>Bewerb</th><th></th><th>gezählte Ergebnisse</th></tr>${progRows}</table></div>
   <p class="mut">Gezählt werden je Bewerbsart die besten Ergebnisse laut Auswahl (${esc(jwRule(d))}); die Summe ergibt die Jahreswertung. „nur vollständige Wertungen“ zeigt nur Schützen, die von jeder Bewerbsart genug Ergebnisse haben${d.full?` (${d.people.length} von ${d.all})`:''}. Gleiche Summe = gleicher Rang. Grün = zählt. Ein Tipp auf ein Ergebnis nimmt es dazu oder heraus; ↺ setzt wieder auf die automatische Auswahl. Die Klasse ist die aus dem ersten Bewerb des Jahres und lässt sich hier ändern.${d.ex.length?` <b>Nicht in der Jahreswertung</b> (unter „Bewerbe“ umstellbar): ${d.ex.map(m=>esc(deDate(m.datum).slice(0,6)+' '+m.name)).join(', ')}.`:''}</p></div>
   ${blocks || '<div class="card empty">Für diese Auswahl gibt es noch keine Ergebnisse.</div>'}`;
}
function jwSave(fn){ const d = jwData(); const s = JSON.parse(JSON.stringify(d.sel)); fn(s, d); put(s); render(); }

/* ---------------- Ansicht: Verteiler ---------------- */
let vt = {mode:'alle', sel:{}, subj:'', intro:'', cfg:null, hasPass:false, cfgErr:'', busy:false, log:[]};
const validMail = e => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(e||'').trim());
function vtParticipants(m){ return shootersOf(m.id).filter(s => !s.ak && (s.status || evalShooter(s,m).best)).sort((a,b)=>coll.compare(a.nach,b.nach)||coll.compare(a.vor,b.vor)); }
async function vtLoadCfg(){
  const base = stationURL(); if(!base){ vt.cfgErr = 'nostation'; return; }
  try{ const r = await fetch(base + '/api/mailconfig', {cache:'no-store'}); const j = await r.json(); vt.cfg = j.cfg; vt.hasPass = j.hasPass; vt.cfgErr = ''; }
  catch(e){ vt.cfgErr = 'offline'; }
}
function vVerteiler(m){
  if(vt._m !== m.id){ vt._m = m.id; vt.sel = {}; vt.log = []; vt.subj = `Ergebnisse ${m.name} vom ${deDate(m.datum)}`; vt.intro = `anbei deine Ergebnisse vom ${m.name} am ${deDate(m.datum)} sowie die Klassen- und Gesamtwertung.\n\nVielen Dank für deine Teilnahme!\nSSV Kellerberg`; }
  if(!vt.cfg && !vt.cfgErr && stationURL()){ vtLoadCfg().then(()=>{ if(LOCAL.view==='verteiler') softRender(); }); }
  const list = vtParticipants(m); const withMail = list.filter(s=>validMail(s.email));
  const c = vt.cfg || {};
  const chosen = vt.mode === 'alle' ? withMail : withMail.filter(s=>vt.sel[s.id]);
  const st = stationURL();
  return `<div class="card"><h2>Verteiler – Ergebnisse per E-Mail</h2>
   <div class="row"><label class="chk"><input type="radio" name="vtm" data-act="vtMode" value="alle" ${vt.mode==='alle'?'checked':''}> an alle Teilnehmer (${withMail.length} mit E-Mail-Adresse)</label>
   <label class="chk"><input type="radio" name="vtm" data-act="vtMode" value="einzeln" ${vt.mode==='einzeln'?'checked':''}> nur an ausgewählte Schützen</label></div>
   <div class="row" style="margin-top:8px"><label class="f grow">Betreff<input id="vtSubj" value="${esc(vt.subj)}" data-act="vtSubj"></label></div>
   <label class="f" style="margin-top:6px">Text (nach „Hallo Vorname,“)<textarea id="vtIntro" data-act="vtIntro">${esc(vt.intro)}</textarea></label>
   <p class="mut">Jede Mail enthält: die eigenen Serien und Durchgänge, den Rang in der Klasse und gesamt, die Wertung der eigenen Klasse und die Gesamtwertung.</p>
   <div class="row"><button class="btn sec" data-act="vtPreview" ${chosen.length?'':'disabled'}>Vorschau</button>
    <button class="btn" data-act="vtSend" ${chosen.length && !vt.busy?'':'disabled'}>${vt.busy?'wird gesendet…':`An ${chosen.length} Schützen senden`}</button>
    ${!st?'<span class="badge warn">Ohne SGKP-PC wird jede Mail einzeln im Mailprogramm geöffnet</span>':''}</div>
   ${vt.log.length?`<div style="margin-top:8px;max-height:160px;overflow:auto;font-size:13px">${vt.log.map(l=>`<div style="color:${l.ok?'var(--ok)':'#a11'}">${l.ok?'✓':'✗'} ${esc(l.t)}</div>`).join('')}</div>`:''}</div>
  <div class="card"><div class="row"><h3 class="grow">Teilnehmer</h3>${vt.mode==='einzeln'?`<button class="btn sm sec" data-act="vtAll" data-v="1">alle markieren</button><button class="btn sm sec" data-act="vtAll" data-v="0">keine</button>`:''}</div>
   <div class="scroll"><table class="t"><tr>${vt.mode==='einzeln'?'<th></th>':''}<th>Name</th><th>Klasse</th><th>Ergebnis</th><th>E-Mail</th><th>gesendet</th></tr>
   ${list.map(s=>{ const ok = validMail(s.email); const ev = evalShooter(s,m);
     return `<tr style="${ok?'':'opacity:.55'}">${vt.mode==='einzeln'?`<td><input type="checkbox" data-act="vtSel" data-id="${s.id}" ${vt.sel[s.id]?'checked':''} ${ok?'':'disabled'} style="width:22px;height:22px"></td>`:''}
      <td><span class="link" data-act="openShooter" data-id="${s.id}">${esc(s.nach)} ${esc(s.vor)}</span></td><td>${klOf(s,m)}</td><td>${s.status||(ev.best?ev.tot:'')}</td>
      <td>${ok?esc(s.email):'<span class="badge warn">keine Adresse</span>'}</td><td class="mut">${s.mailedAt?new Date(s.mailedAt).toLocaleString('de-AT',{dateStyle:'short',timeStyle:'short'}):''}</td></tr>`; }).join('')}
   </table></div><p class="mut">Fehlende Adressen im Schützenblatt (Tipp auf den Namen) ergänzen.</p></div>
  <div class="card"><h3>Mailversand (am SGKP-PC eingerichtet)</h3>
   ${!st ? `<p class="mut">Kein SGKP-PC verbunden. Mit verbundenem PC versendet SGKP die Mails selbstständig über das hier eingetragene Postfach.</p>` :
     vt.cfgErr==='offline' ? `<p class="badge warn">SGKP-PC nicht erreichbar</p>` : `
   <div class="row"><label class="f grow">Absender-Adresse<input id="mcFrom" value="${esc(c.from)}" placeholder="z. B. ergebnisse@ssv-kellerberg.at"></label><label class="f grow">Absender-Name<input id="mcName" value="${esc(c.fromName||'SSV Kellerberg')}"></label></div>
   <div class="row" style="margin-top:6px"><label class="f grow">Postausgangsserver (SMTP)<input id="mcHost" value="${esc(c.host)}" placeholder="z. B. smtp.gmail.com"></label>
    <label class="f">Port<input id="mcPort" type="number" value="${esc(c.port||587)}" style="width:90px"></label>
    <label class="f">Verschlüsselung<select id="mcSec"><option value="starttls" ${c.sec!=='ssl'?'selected':''}>STARTTLS (587)</option><option value="ssl" ${c.sec==='ssl'?'selected':''}>SSL/TLS (465)</option></select></label></div>
   <div class="row" style="margin-top:6px"><label class="f grow">Benutzername<input id="mcUser" value="${esc(c.user)}" autocomplete="off"></label>
    <label class="f grow">Passwort ${vt.hasPass?'(gespeichert – leer lassen = unverändert)':''}<input id="mcPass" type="password" autocomplete="new-password"></label></div>
   <div class="row" style="margin-top:8px"><button class="btn" data-act="mcSave">Speichern</button><button class="btn sec" data-act="mcTest">Testmail an Absender</button></div>
   <p class="mut">Das Passwort bleibt nur am SGKP-PC (Datei SGKP-Daten\\mail.json) und wird nicht an Tablets übertragen. Bei Gmail/Outlook.com ein „App-Passwort“ verwenden.</p>`}</div>`;
}
function mailFor(s, m){
  const P = PROG[m.prog]; const ev = evalShooter(s,m); const kl = wKl(s,m);
  const rk = ranking(m, kl), rg = ranking(m); const myK = rk.find(e=>e.s.id===s.id), myG = rg.find(e=>e.s.id===s.id);
  const td = 'style="padding:3px 6px;border-bottom:1px solid #ddd"', th = 'style="padding:4px 6px;background:#26246e;color:#fff;text-align:left"';
  const ser = ev.dgs.map(d=>`<tr><td ${td}>${d.dg}. Start</td><td ${td}>${P.pT}: ${d.ps.join(' · ')} = <b>${d.p}</b></td><td ${td}>${P.dT}: ${d.ds.join(' · ')} = <b>${d.d}</b></td><td ${td}><b>${d.tot}</b>${ev.best && ev.best.dg===d.dg && ev.dgs.length>1?' ★':''}</td></tr>`).join('');
  const tbl = (l, me) => `<table style="border-collapse:collapse;font-size:13px"><tr><th ${th}>Rang</th><th ${th}>Name</th><th ${th}>Verein</th><th ${th}>Kl.</th><th ${th}>Ringe</th></tr>${l.map(e=>`<tr style="${e.s.id===me?'background:#fff3c4;font-weight:bold':''}"><td ${td}>${e.rank}</td><td ${td}>${esc(e.s.nach)} ${esc(e.s.vor)}</td><td ${td}>${esc(clubShort(e.s.verein))}</td><td ${td}>${e.kl}</td><td ${td}>${e.out?e.s.status:e.tot}</td></tr>`).join('')}</table>`;
  const head = s.status ? `<p><b>Status: ${s.status} (${esc(s.statusNote||STATUS[s.status])})</b></p>` : `<p style="font-size:16px"><b>Dein Ergebnis: ${ev.best?ev.tot:'–'} Ringe</b> · ${myK?myK.rank+'. Rang in Klasse '+kl:''}${myG?' · '+myG.rank+'. Rang gesamt (von '+rg.length+')':''}</p>`;
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;color:#111;max-width:720px">
   <h2 style="color:#26246e;margin:0">${esc(m.name)}</h2><div style="color:#555">${longDate(m.datum,true)} · ${P.name}</div>
   <p>Hallo ${esc(s.vor)},</p><p>${esc(vt.intro).replace(/\n/g,'<br>')}</p>${head}
   ${ser?`<table style="border-collapse:collapse;font-size:13px">${ser}</table>`:''}
   <h3 style="color:#26246e">${esc(klTitle(m,kl))}</h3>${tbl(rankingFull(m,kl), s.id)}
   <h3 style="color:#26246e">Gesamtwertung</h3>${tbl(rankingFull(m), s.id)}
   <p style="color:#777;font-size:11px">Irrtum vorbehalten. SSV Kellerberg · 1230 Wien Halauskagasse 1/1 · www.ssv-kellerberg.at</p></div>`;
  const text = `Hallo ${s.vor},\n\n${vt.intro}\n\n${m.name} – ${longDate(m.datum,true)} – ${P.name}\n` +
    (s.status ? `Status: ${s.status}\n` : `Dein Ergebnis: ${ev.best?ev.tot:'-'} Ringe${myK?`, ${myK.rank}. Rang in Klasse ${kl}`:''}${myG?`, ${myG.rank}. Rang gesamt`:''}\n`) +
    ev.dgs.map(d=>`${d.dg}. Start: ${P.pT} ${d.ps.join('/')} = ${d.p}, ${P.dT} ${d.ds.join('/')} = ${d.d}, gesamt ${d.tot}`).join('\n') +
    `\n\n${klTitle(m,kl)}:\n` + rankingFull(m,kl).map(e=>`${e.rank}. ${e.s.nach} ${e.s.vor} (${clubShort(e.s.verein)}) ${e.out?e.s.status:e.tot}`).join('\n') +
    `\n\nGesamtwertung:\n` + rankingFull(m).map(e=>`${e.rank}. ${e.s.nach} ${e.s.vor} (${clubShort(e.s.verein)}) ${e.kl} ${e.out?e.s.status:e.tot}`).join('\n') + '\n\nIrrtum vorbehalten.\nSSV Kellerberg';
  return {html, text};
}
async function vtSendAll(m){
  const list = vtParticipants(m).filter(s=>validMail(s.email)); const chosen = vt.mode==='alle' ? list : list.filter(s=>vt.sel[s.id]);
  if(!chosen.length) return;
  const base = stationURL();
  if(!base){ // ohne PC: Mailprogramm öffnen (eine Mail)
    const s = chosen[0]; const mm = mailFor(s,m);
    location.href = 'mailto:' + encodeURIComponent(s.email) + '?subject=' + encodeURIComponent(vt.subj) + '&body=' + encodeURIComponent(mm.text.slice(0,1800));
    put(Object.assign({}, s, {mailedAt: new Date().toISOString()})); toast('Mailprogramm geöffnet für ' + s.nach + (chosen.length>1?' – für die nächsten erneut „Senden“ tippen':''), 5000); return;
  }
  if(!confirm(`Ergebnis-Mail jetzt an ${chosen.length} Schütze(n) senden?`)) return;
  vt.busy = true; vt.log = []; render();
  for(const s of chosen){
    const mm = mailFor(s,m);
    try{ const r = await fetch(base + '/api/mail', {method:'POST', headers:{'Content-Type':'text/plain'}, body: JSON.stringify({to:s.email.trim(), subject:vt.subj, html:mm.html, text:mm.text})});
      const j = await r.json(); if(j.ok){ put(Object.assign({}, get(s.id), {mailedAt: new Date().toISOString()})); vt.log.push({ok:true, t:`${s.nach} ${s.vor} – ${s.email}`}); }
      else vt.log.push({ok:false, t:`${s.nach} ${s.vor}: ${j.error||r.status}`});
    }catch(e){ vt.log.push({ok:false, t:`${s.nach} ${s.vor}: ${e.message}`}); }
    if(LOCAL.view==='verteiler') render();
  }
  vt.busy = false; render(); const ok = vt.log.filter(l=>l.ok).length; toast(`${ok} von ${chosen.length} Mails gesendet`, 4000);
}

/* ---------------- Ansicht: Regeln ---------------- */
/* ---------------- Ansicht: Kommando (Ablaufkommandos nach ÖSB-Regelwerk SGKP/FFWGK, Regel 7) ---------------- */
let kmd = {prog:'', probe:true, run:false, i:0, t:null, tEnd:0, tLen:0};
function kmdProg(){ const m = curMatch(); return kmd.prog || (m && m.prog) || 'halb'; }
/* Kommandos einer 5-Schuss-Serie */
function kmdSerie(label, sec, probe, wende){
  return [
    {c:`Zur ${label} 5 Patronen laden`, r:'7.3.1', i:'Sportgerät aufnehmen und mit 5 Patronen laden – Richtzeit max. 1 Minute. Abzugsfinger außerhalb des Abzugsbügels. Visierkorrektur nur am entladenen Sportgerät, Lauf Richtung Kugelfang.', ser:label},
    {c:'Sind Sie bereit?', r:'7.3.2 / 7.3.3', i:'Erst wenn alle fertig geladen haben. Startposition einnehmen (Arme ca. 45° nach vorne unten). Ruft jemand innerhalb von ca. 3 s „Nicht bereit“: ca. 15 s warten, noch einmal fragen – danach jedenfalls weiter.'},
    {c:'Achtung', r:'7.3.4', i:'Ca. 3 s nach „Sind Sie bereit?“. Ab jetzt Startposition nicht mehr verändern.' + (wende || sec ? ' Wendescheiben werden weggedreht.' : ''), tm:7, tmL:'Richtzeit bis zum Startsignal'},
    {c:'Startsignal', sig:true, r:'7.3.5', i:(wende ? 'Wendescheiben drehen her (Intervall).' : 'Ca. 7 s nach „Achtung“ – Wendescheiben drehen her bzw. optisches/akustisches Signal.') + (sec ? ` Die Serie dauert max. ${sec} Sekunden.` : '') + (probe ? ' Probeserie: Trefferbeobachtung und Visierkorrektur zwischen den Schüssen erlaubt.' : ' Wertungsserie: Trefferbeobachtung erlaubt, Visierkorrektur NICHT.'), tm:sec||0, tmL:'Serienzeit'},
    {c:'Stoppsignal', sig:true, r:'7.3.7', i:'Alle haben abgeschossen oder die Zeit ist abgelaufen – Scheiben werden weggedreht bzw. Signal. Wer vorher fertig ist, entlädt, legt sicher ab und tritt 1 Schritt zurück (7.3.6).'},
    {c:'Sicherheit herstellen', r:'7.3.8', i:'Alle Sportgeräte entladen und sicher ablegen: Magazin entfernt, Verschluss offen bzw. Trommel ausgeschwenkt, Lauf Richtung Ziel (6.4).'},
    {c:'Trefferaufnahme', r:'7.3.9', i:'Kein Hantieren mehr mit Sportgerät oder Munition. Standpersonal nimmt die Treffer auf' + (probe ? ' (Probe – wird nicht gewertet)' : ' – Ergebnis im Reiter „Eingabe“ eintragen') + ' und bereitet die Scheiben für die nächste Serie vor.'}
  ];
}
function kmdSteps(prog, probe){
  const P = PROG[prog], n = P.n, w = prog === 'wende'; const st = [];
  st.push({c:'Stände beziehen', r:'7.2.1', i:'Zugewiesene Stände beziehen und Ausrüstung vorbereiten. Anschlagsübungen mit dem leeren Sportgerät erlaubt, keine Trockenschüsse. Patronen sichtbar und geordnet auflegen (7.5.3).', blk:'Beginn'});
  const parts = [{sec:150, name:'150-Sekunden-Serie', probeName:'150-Sekunden-Probeserie', t:'150 Sekunden'}, w ? {sec:0, name:'Intervall-Serie', probeName:'Intervall-Probeserie', t:'Wende (7-s-Intervall)', wende:true} : {sec:20, name:'20-Sekunden-Serie', probeName:'20-Sekunden-Probeserie', t:'20 Sekunden'}];
  parts.forEach(pt => {
    if(probe) kmdSerie(pt.probeName, pt.sec, true, pt.wende).forEach((x,k) => st.push(Object.assign(x, k===0?{blk:'Probe '+pt.t}:{})));
    for(let i=1;i<=n;i++) kmdSerie(`${i}. ${pt.name}`, pt.sec, false, pt.wende).forEach((x,k) => st.push(Object.assign(x, k===0?{blk:`${i}. Wertungsserie ${pt.t}`}:{})));
  });
  st.push({c:'Stände räumen', r:'7.3.10', i:'Erst jetzt dürfen die entladenen Sportgeräte eingepackt und die Ausrüstung weggeräumt werden. Hülsen erst einsammeln, wenn alle Sportgeräte weggepackt sind (7.5.4).', blk:'Ende'});
  return st;
}
const KMD_NOT = {c:'Feuer einstellen', r:'7.3.11', i:'Sofort das Schießen einstellen, Sportgeräte entladen und sicher ablegen. Die unterbrochene 5-Schuss-Wertungsserie wird für die Betroffenen wiederholt (Re-Shoot, 7.4.8).'};
function kmdSerieTable(label, sec, probe, wende){ return kmdSerie(label, sec, probe, wende).map((x,k) => `<tr><td class="c">${k+1}</td><td><b class="${x.sig?'ksig':'kcmd'}">${x.sig?'['+esc(x.c)+']':'„'+esc(x.c)+'“'}</b></td><td>${esc(x.i)}</td><td class="c mut">${x.r}</td></tr>`).join(''); }
function vKommando(m){
  const prog = kmdProg(), P = PROG[prog], w = prog === 'wende'; const steps = kmdSteps(prog, kmd.probe);
  if(kmd.i >= steps.length) kmd.i = steps.length - 1;
  const order = [];
  [[150,'150-Sekunden'], w ? [0,'Intervall'] : [20,'20-Sekunden']].forEach(([sec,nm]) => { if(kmd.probe) order.push(`${nm}-Probeserie`); for(let i=1;i<=P.n;i++) order.push(`${i}. ${nm}-Serie`); });
  const head = `<div class="card"><div class="row"><h2 class="grow">Kommandos – ${esc(P.name)}</h2>
    <label class="f">Programm<select data-act="kmdProg">${Object.entries(PROG).map(([k,x])=>`<option value="${k}" ${k===prog?'selected':''}>${x.name}</option>`).join('')}</select></label>
    <label class="chk"><input type="checkbox" data-act="kmdProbe" ${kmd.probe?'checked':''}> mit Probeserien</label>
    <button class="btn" data-act="kmdRun">${kmd.run?'Ablauf beenden':'▶ Ablauf führen'}</button>
    <button class="btn sec" data-act="kmdPrint">Kommandos drucken</button></div>
    <p class="mut">Ablaufkommandos nach ÖSB-Regelwerk SGKP/FFWGK (Regel 7.2–7.4), damit alle Durchgangsleiter (RO) dieselben Kommandos geben. Kommandos stehen in „…“, Signale in [ ].${w?' <b>Wende:</b> Das Regelwerk SGKP/FFWGK kennt nur 150- und 20-Sekunden-Serien – für die Intervall-Serien gelten die Kommandos sinngemäß.':''}</p></div>`;
  let run = '';
  if(kmd.run){ const x = steps[kmd.i]; const blk = (()=>{ for(let k=kmd.i;k>=0;k--) if(steps[k].blk) return steps[k].blk; return ''; })();
    run = `<div class="card kmdrun"><div class="row"><span class="kblk">${esc(blk)}</span><span class="grow"></span><span class="mut">Schritt ${kmd.i+1} von ${steps.length}</span></div>
      <div class="kbig ${x.sig?'sig':''}">${x.sig?'['+esc(x.c)+']':'„'+esc(x.c)+'“'}</div>
      <div class="kinfo">${esc(x.i)} <span class="mut">(Regel ${x.r})</span></div>
      ${x.tm ? `<div class="ktimer"><span id="kmdT">${kmd.t ? Math.max(0, Math.ceil((kmd.tEnd-Date.now())/1000)) : x.tm}</span> s <span class="mut">${esc(x.tmL)}</span> <button class="btn sec" data-act="kmdTimer">${kmd.t?'Zeit stoppen':'Zeit starten'}</button></div>` : ''}
      <div class="row knav"><button class="btn sec big" data-act="kmdBack" ${kmd.i?'':'disabled'}>◀ zurück</button><button class="btn big grow" data-act="kmdNext" ${kmd.i<steps.length-1?'':'disabled'}>weiter ▶ ${kmd.i<steps.length-1?'<small>'+(steps[kmd.i+1].sig?'['+esc(steps[kmd.i+1].c)+']':'„'+esc(steps[kmd.i+1].c)+'“')+'</small>':''}</button>
      <button class="btn danger big" data-act="kmdStop">Feuer einstellen</button></div>
      ${kmd.stop?`<div class="knot"><b>„Feuer einstellen“</b> – ${esc(KMD_NOT.i)} <span class="mut">(Regel ${KMD_NOT.r})</span> <button class="btn sec" data-act="kmdStop">schließen</button></div>`:''}</div>`; }
  return head + run + `<div class="card"><h3>Ablauf einer Serie</h3><p class="mut">Gilt für jede 5-Schuss-Serie – Probe und Wertung, ${w?'150-Sekunden und Intervall':'150 und 20 Sekunden'}.</p>
    <table class="t kmdt"><tr><th class="c">#</th><th>Kommando / Signal</th><th>Was passiert</th><th class="c">Regel</th></tr>
    <tr><td class="c">–</td><td><b class="kcmd">„Stände beziehen“</b></td><td>${esc(steps[0].i)}</td><td class="c mut">7.2.1</td></tr>
    ${kmdSerieTable('1. 20-Sekunden-Serie'.replace('20-Sekunden',w?'150-Sekunden':'20-Sekunden'), w?150:20, false, false)}
    <tr><td class="c">–</td><td><b class="kcmd">„Stände räumen“</b></td><td>${esc(steps[steps.length-1].i)}</td><td class="c mut">7.3.10</td></tr></table>
    <p class="mut">Beispiel oben für die ${w?'1. 150-Sekunden-Serie':'1. 20-Sekunden-Serie'}; beim Laden immer die richtige Serie ansagen.</p></div>
   <div class="card"><h3>Reihenfolge der Serien – ${esc(P.name)}</h3><ol class="kord">${order.map(o=>`<li>„Zur ${esc(o)} 5 Patronen laden“ …</li>`).join('')}</ol><p class="mut">Nach der letzten Serie: „Stände räumen“. Beim 2. Start (Nachkauf) beginnt der Ablauf von vorne.</p></div>
   <div class="card"><h3>Besondere Fälle</h3><table class="t kmdt"><tr><th>Fall</th><th>Kommando / Vorgehen</th><th class="c">Regel</th></tr>
    <tr><td>Abbruch nötig (Gefahr, Störung der Anlage …)</td><td><b class="kcmd">„Feuer einstellen“</b> – ${esc(KMD_NOT.i)}</td><td class="c mut">7.3.11</td></tr>
    <tr><td>„Nicht bereit“</td><td>Ca. 15 s warten, dann noch einmal <b class="kcmd">„Sind Sie bereit?“</b> – danach jedenfalls weiter mit „Achtung“.</td><td class="c mut">7.3.3</td></tr>
    <tr><td>Störung / Hemmung</td><td>Schütze hält das Sportgerät Richtung Kugelfang und hebt den anderen Arm – nicht selbst beheben. Der RO geht erst hin, wenn alle anderen die Serie beendet haben, und überwacht das Herstellen der Sicherheit. Anzahl der abgegebenen Schüsse notieren; die Serie wird am Ende der 150- bzw. 20-Sekunden-Serien nachgeschossen (5 Schuss, gewertet die 5 schlechtesten Treffer). Zwei Störungen sind erlaubt, ab der dritten zählen nur die Treffer auf der Scheibe.</td><td class="c mut">7.4.1–7.4.6</td></tr>
    <tr><td>Re-Shoot</td><td>Letzte 5er-Serie streichen und wiederholen – nur bei Versagen der Standeinrichtung, Irrtum des RO oder nach „Feuer einstellen“.</td><td class="c mut">7.4.8</td></tr>
    <tr><td>Hülsen / gefallene Patronen</td><td>Keine Hülsen aufheben; gefallene Patronen nur nach Herstellen der Sicherheit und mit Erlaubnis des RO.</td><td class="c mut">7.5.4</td></tr></table>
    <p class="mut">Wortlaut der Regeln im Reiter „Regeln“.</p></div>`;
}
function kmdPrintHtml(){
  const prog = kmdProg(), P = PROG[prog], w = prog === 'wende'; const ser = kmdSerie(w?'1. 150-Sekunden-Serie':'1. 20-Sekunden-Serie', w?150:20, false, false);
  const order = []; [w?'150-Sekunden':'150-Sekunden', w?'Intervall':'20-Sekunden'].forEach(nm => { if(kmd.probe) order.push(nm+'-Probeserie'); for(let i=1;i<=P.n;i++) order.push(`${i}. ${nm}-Serie`); });
  return pg(`<div style="display:flex;align-items:center;gap:5mm"><img src="${logoSrc('list')}" style="height:18mm"><div><div style="font-size:18pt;font-weight:700;color:#26246e">Kommandos ${esc(P.name)}</div><div style="font-size:10pt">ÖSB-Regelwerk SGKP/FFWGK, Regel 7 – SSV Kellerberg</div></div></div>
   <table class="el kp" style="margin-top:5mm"><tr><th style="width:8mm">#</th><th style="width:60mm">Kommando / Signal</th><th>Was passiert</th><th style="width:14mm">Regel</th></tr>
   <tr><td>–</td><td><b>„Stände beziehen“</b></td><td>${esc(kmdSteps(prog,false)[0].i)}</td><td>7.2.1</td></tr>
   ${ser.map((x,k)=>`<tr><td>${k+1}</td><td><b style="font-size:11.5pt">${x.sig?'['+esc(x.c)+']':'„'+esc(x.c)+'“'}</b></td><td>${esc(x.i)}</td><td>${x.r}</td></tr>`).join('')}
   <tr><td>–</td><td><b>„Stände räumen“</b></td><td>${esc(kmdSteps(prog,false).slice(-1)[0].i)}</td><td>7.3.10</td></tr>
   <tr><td>!</td><td><b style="color:#b00">„Feuer einstellen“</b></td><td>${esc(KMD_NOT.i)}</td><td>7.3.11</td></tr></table>
   <div style="display:flex;gap:8mm;margin-top:4mm;font-size:9.5pt"><div style="flex:1"><b>Reihenfolge der Serien</b><ol style="margin:2mm 0 0 5mm;padding:0">${order.map(o=>`<li>„Zur ${esc(o)} 5 Patronen laden“</li>`).join('')}</ol></div>
   <div style="flex:1"><b>„Nicht bereit“</b> (7.3.3): ca. 15 s warten, nochmals „Sind Sie bereit?“, dann jedenfalls weiter.<br><br><b>Störung</b> (7.4): Arm heben, nicht selbst beheben; RO kommt nach Serienende aller anderen; Schusszahl notieren, Serie am Ende nachschießen (5 schlechteste Treffer zählen); max. 2 Störungen.${w?'<br><br><b>Wende:</b> im Regelwerk SGKP/FFWGK nicht enthalten – Kommandos sinngemäß.':''}</div></div>
   <div class="el-foot"><span>Beispiel: 1. Wertungsserie – beim Laden immer die richtige Serie ansagen.</span><span class="r">SGKP · Kommandos</span></div>`);
}
function kmdTick(){ const el = document.getElementById('kmdT'); const left = Math.max(0, Math.ceil((kmd.tEnd - Date.now())/1000)); if(el) el.textContent = left;
  if(left <= 0){ clearInterval(kmd.t); kmd.t = null; kmdBeep(); if(LOCAL.view === 'kommando') render(); } }
function kmdBeep(){ try{ const A = new (window.AudioContext||window.webkitAudioContext)(); [0,0.35,0.7].forEach(d=>{ const o = A.createOscillator(), g = A.createGain(); o.frequency.value = 880; o.connect(g); g.connect(A.destination); g.gain.value = 0.25; o.start(A.currentTime+d); o.stop(A.currentTime+d+0.2); }); }catch(e){} }
function kmdGo(d){ const st = kmdSteps(kmdProg(), kmd.probe); if(kmd.t){ clearInterval(kmd.t); kmd.t = null; } kmd.i = Math.max(0, Math.min(st.length-1, kmd.i + d)); kmd.stop = false; render(); }
document.addEventListener('keydown', e => { if(LOCAL.view !== 'kommando' || !kmd.run) return; const tg = e.target && e.target.tagName; if(tg === 'INPUT' || tg === 'SELECT' || tg === 'TEXTAREA') return;
  if(e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight' || e.key === 'PageDown'){ e.preventDefault(); kmdGo(1); } else if(e.key === 'ArrowLeft' || e.key === 'PageUp'){ e.preventDefault(); kmdGo(-1); } });

function vRegeln(){
  const R0 = (typeof RULES !== 'undefined') ? RULES : null;
  return `<div class="card"><div class="row"><h2 class="grow">Regeln – ÖSB Sportliches Großkaliber Pistole (SGKP / FFWGK)</h2>
    ${R0 && R0.pages.length ? `<button class="btn sec" data-act="printRules">Regelwerk drucken</button>` : ''}</div>
   <p class="mut">${R0 ? esc(R0.title) : 'Regelwerk SGKP/FFWGK'} · Quelle: Österreichischer Schützenbund, <span class="link" data-act="openRulesSrc">zielsport.at</span>. Bei Abweichungen gilt die jeweils aktuelle Fassung des ÖSB.</p>
   <h3>So rechnet SGKP danach</h3>
   <table class="t" style="max-width:820px">
    <tr><td><b>Klassen</b></td><td>Alter, das im Kalenderjahr erreicht wird – gilt das ganze Jahr. A bis 49, S1 50–59, S2 60–69, S3 70–76, S4 ab 77 (Regel 2.1). Frauen: Vereinsklasse F.</td></tr>
    <tr><td><b>Höhere Klasse</b></td><td>Senioren dürfen auf eigenen Wunsch in einer jüngeren Klasse starten (Regel 2.1.7) – in „Teilnehmer &amp; Einteilung“ von Hand umstellen.</td></tr>
    <tr><td><b>Ringgleichheit</b></td><td>ÖSB 8.2.1: Summe der beiden letzten 20"-Serien, dann der beiden davor usw. In SGKP einstellbar; Vorgabe ist „Serie für Serie ab der letzten“ wie in den bisherigen Ergebnislisten.</td></tr>
    <tr><td><b>Programme</b></td><td>Halbprogramm 3×5 Schuss 150 s + 3×5 Schuss 20 s · Vollprogramm 6×5 + 6×5 · Wende 3×5 Schuss 150 s + 3×5 Schuss im 7-s-Intervall (Vereinsbewerb).</td></tr>
   </table></div>
   ${R0 && R0.pages.length ? `<div class="card" style="padding:6px">${R0.pages.map((src,i)=>`<img src="${src}" alt="Seite ${i+1}" style="width:100%;max-width:900px;display:block;margin:0 auto 8px;border:1px solid var(--line)">`).join('')}</div>`
     : `<div class="card empty">Das Regelwerk ist in dieser Version nicht enthalten.</div>`}`;
}

/* ---------------- Ansicht: Abgleich & Einstellungen ---------------- */
function vAbgleich(){
  const s0 = settings(); const nDirty = Object.keys(DB.dirty).length;
  const ips = stationInfo && stationInfo.urls ? stationInfo.urls : [];
  return `<div class="card"><h2>Abgleich zwischen Geräten</h2>
  <div class="row"><label class="f grow">Adresse des SGKP-PCs (Station)<input id="stUrl" value="${esc(LOCAL.station)}" placeholder="http://192.168.0.10:8160"></label>
   <label class="f">Name dieses Geräts<input id="devName" value="${esc(LOCAL.devName)}" placeholder="z. B. Tablet Halle 3"></label>
   <button class="btn" data-act="saveStation" style="margin-top:14px">Übernehmen</button><button class="btn sec" data-act="syncNow" style="margin-top:14px">Jetzt abgleichen</button></div>
  <div class="kpi" style="margin-top:10px"><div><b><span class="dot ${syncState==='on'?'on':syncState==='err'?'err':''}"></span> ${({on:'verbunden',err:'nicht erreichbar',busy:'gleicht ab',off:'nur lokal'})[syncState]}</b>Status</div>
   <div><b>${nDirty}</b>noch nicht übertragen</div><div><b>${lastSyncOk?new Date(lastSyncOk).toLocaleTimeString('de-AT'):'–'}</b>letzter Abgleich</div></div>
  ${stationInfo ? `<div class="row" style="margin-top:12px;align-items:flex-start"><div id="qr" style="width:170px"></div><div class="grow">
     <p><b>Weitere Geräte verbinden:</b> ins selbe WLAN, dann diese Adresse im Browser öffnen (oder QR-Code scannen):</p>
     ${ips.map(u=>`<div style="font-size:20px;font-weight:700">${esc(u)}</div>`).join('')}
     ${stationInfo.devices?`<p class="mut" style="margin-top:8px">Zuletzt gesehen: ${stationInfo.devices.map(d=>esc(d.name||d.dev)+' ('+new Date(d.t).toLocaleTimeString('de-AT')+')').join(', ')}</p>`:''}</div></div>`
   : `<p class="mut" style="margin-top:10px">${window.Android?'<b>Android-App:</b> Adresse der Station (steht im schwarzen Fenster am PC, z. B. http://192.168.1.20:8160) oben eintragen und „Übernehmen“. ':''}Auf dem Windows-PC <b>SGKP.exe</b> starten. Sie zeigt ihre Adresse an. Tablets und Handys öffnen diese Adresse im Browser – dann gleichen sich alle Geräte alle paar Sekunden automatisch ab. Ohne Station arbeitet jedes Gerät für sich; Datensicherung geht dann über Export/Import.</p>`}
  </div>
  <div class="card"><h2>Mitglieder SSV Kellerberg (${members().length})</h2>
   <div class="row"><label class="btn sec" style="display:inline-flex;align-items:center">Mitgliederliste laden (.csv / .xlsx)<input type="file" accept=".csv,.xlsx,.xls" data-act="importMembers" style="display:none"></label>
   ${get('members')?`<span class="mut">Stand ${new Date(get('members').u).toLocaleDateString('de-AT')}</span>`:''}</div>
   <label class="f" style="margin-top:8px;max-width:420px">Alter für die Klasse<select data-act="setStichtag"><option value="jahr" ${stich()==='jahr'?'selected':''}>ÖSB: Alter, das im Kalenderjahr erreicht wird (gilt das ganze Jahr)</option><option value="erster" ${stich()==='erster'?'selected':''}>Alter am ersten Bewerb des Jahres</option><option value="tag" ${stich()==='tag'?'selected':''}>Alter am jeweiligen Bewerbstag</option></select></label>
   <label class="f" style="margin-top:8px;max-width:420px">Reihung bei Ringgleichheit<select data-act="setTie"><option value="serie" ${tieMode()==='serie'?'selected':''}>Serie für Serie ab der letzten 20"-Serie (wie die bisherigen Ergebnislisten)</option><option value="oesb" ${tieMode()==='oesb'?'selected':''}>ÖSB 8.2.1: Summe der beiden letzten 20"-Serien, dann die beiden davor</option></select></label>
   <h3 style="margin-top:14px">Klassen zusammenlegen</h3>
   <div class="row"><label class="f">Mindestanzahl Starter je Klasse<input type="number" min="0" max="20" data-act="setKlMin" value="${klMin()}" style="width:110px"></label>
    <p class="mut grow" style="margin:14px 0 0">Hat eine Klasse in einem Bewerb weniger Starter, wird sie mit der gewählten Klasse gemeinsam gewertet (Ergebnislisten, Urkunden, Verteiler, Jahreswertung). 0 oder 1 = nie zusammenlegen. Im Reiter „Ergebnisse“ lässt sich das je Bewerb ändern.</p></div>
   <table class="t" style="max-width:720px;margin-top:6px"><tr><th>Klasse</th><th>bei zu wenigen Startern zusammenlegen mit</th></tr>
   ${KL_MERGE_ORDER.map(k => `<tr><td><b>${k}</b> – ${KL_SHORT[k]}</td><td><select data-act="setKlMerge" data-k="${k}"><option value="" ${klMergeDef(k)===''?'selected':''}>nicht zusammenlegen</option>${KL.filter(x=>x!==k).map(x=>`<option value="${x}" ${klMergeDef(k)===x?'selected':''}>${x} – ${KL_SHORT[x]}</option>`).join('')}</select></td></tr>`).join('')}</table>
   <p class="mut">Gespeichert werden nur Mitgliedsnummer, Name, Geschlecht und Geburtsdatum (keine E-Mail, kein Telefon). Damit wird die Klasse nach ÖSB-Regelwerk automatisch bestimmt (Alter im Kalenderjahr, gilt das ganze Jahr): Männer: A bis 49, S1 50–59, S2 60–69, S3 70–76, S4 ab 77; Frauen: F bis 49, SF1 50–59, SF2 60–69, SF3 70–76, SF4 ab 77 (Seniorinnen I–IV). Die Jahreswertung erkennt so auch die Vereinsmitglieder. Wer freiwillig in einer anderen Klasse startet, wird in der Teilnehmerliste von Hand umgestellt.</p></div>
  <div class="card"><h2>Icon &amp; Logos</h2>
   <div class="logosel">${[['app','Programm-Icon (Kopfzeile, Browser-Tab)'],['list','Logo auf Listen &amp; Aushängen'],['urk','Logo auf Urkunden']].map(([k,t]) => `<label class="f">${t}<select data-act="setLogo" data-k="${k}">${LOGO_OPTS.map(([v,n]) => `<option value="${v}" ${logoChoice(k)===v?'selected':''} ${v==='custom'&&!logoCustom()?'disabled':''}>${n}</option>`).join('')}</select><img src="${logoSrc(k)}" alt=""></label>`).join('')}</div>
   <div class="row" style="margin-top:10px"><label class="btn sec" style="display:inline-flex;align-items:center">Eigenes Bild laden (.png / .jpg)<input type="file" accept="image/*" data-act="loadLogo" style="display:none"></label>
   ${logoCustom() ? `<img src="${logoCustom()}" alt="" style="height:44px;border:1px solid #dde;border-radius:6px;background:#fff;padding:2px"><button class="btn sec" data-act="delLogo">Eigenes Bild entfernen</button>` : ''}</div>
   <p class="mut">Die Auswahl gilt für alle verbundenen Geräte. Das eigene Bild wird auf höchstens 600 Pixel verkleinert. Das Symbol am Tablet-Startbildschirm bzw. der Desktop-Verknüpfung bleibt SGKP_RWE.</p></div>
  <div class="card"><h2>Datensicherung</h2><div class="row">
   <button class="btn sec" data-act="export">Alle Daten exportieren (.json)</button>
   <button class="btn sec" data-act="exportXlsx">Alle Tabellen als Excel (.xlsx)</button>
   <label class="f" style="margin:0">CSV-Tabelle<select id="csvTab"><option value="*">alle Tabellen (je eine Datei)</option>${EXPORT_TABS.map(t=>`<option>${t}</option>`).join('')}</select></label>
   <button class="btn sec" data-act="exportCsv">Als CSV exportieren</button>
   <label class="btn sec" style="display:inline-flex;align-items:center">Daten importieren / zusammenführen<input type="file" accept=".json" data-act="importJson" style="display:none"></label></div>
   <p class="mut">Beim Import gewinnt bei jedem Eintrag der neuere Stand – es wird nichts blind überschrieben. Die Excel- bzw. CSV-Dateien enthalten die Tabellen Bewerbe, Teilnehmer, Ergebnisse, Einzelschüsse, Mitglieder und Jahreswertung (Jahr und Auswahl wie im Reiter „Jahreswertung“); CSV mit Strichpunkt getrennt, öffnet direkt in Excel. Zum Wiedereinlesen dient die .json-Datei.</p></div>
  <div class="card"><h2>Urkundentexte je Klasse</h2><p class="mut">Erscheint als „… Bewerb der <i>Text</i>“.</p>
   <div class="row">${KL.map(k=>`<label class="f">${k}<input data-act="setUrk" data-k="${k}" value="${esc(s0.urk[k])}" style="width:190px"></label>`).join('')}</div>
   <label class="f" style="margin-top:8px">Heimverein für die Jahreswertung (Suchmuster, | = oder)<input data-act="setHeim" value="${esc(s0.heim)}"></label></div>
  <p class="mut">SGKP ${VERSION} · Geräte-ID ${esc(LOCAL.dev)}</p>`;
}
function drawQR(){
  const el = $('#qr'); if(!el || !stationInfo || !stationInfo.urls || !stationInfo.urls[0] || typeof qrcode === 'undefined') return;
  try{ const q = qrcode(0,'M'); q.addData(stationInfo.urls[0]); q.make(); el.innerHTML = q.createSvgTag({cellSize:5, margin:2}); }catch(e){}
}

/* ---------------- Export als Tabellen ---------------- */
const EXPORT_TABS = ['Bewerbe','Teilnehmer','Ergebnisse','Einzelschuesse','Mitglieder','Jahreswertung'];
function exportTables(){
  const ms = matches().slice().sort((a,b)=>a.datum.localeCompare(b.datum)); const T = {};
  T.Bewerbe = [['Datum','Bewerb','Programm','Starts je Schütze','Jahreswertung','Kürzel','Kaliber','Wettkampfleiter','EDV-Auswertung','Kampfrichter','Teilnehmer','mit Ergebnis']]
    .concat(ms.map(m => [deDate(m.datum), m.name, PROG[m.prog].name, m.maxDg||2, m.jw===false?'nein':'ja', m.kurz||'', m.kaliber||'', ((m.leiterF||'')+' '+(m.leiterN||'')).trim(), m.edv||'', String(m.richter||'').split('\n').filter(Boolean).join(', '), shootersOf(m.id).length, ranking(m).length]));
  T.Teilnehmer = [['Datum','Bewerb','Nachname','Vorname','Verein','Klasse','Wertungsklasse','Mitglied-Nr','Startzeit','Halle','Stand','Starts','bezahlt','Status','außer Konkurrenz','E-Mail']];
  T.Ergebnisse = [['Datum','Bewerb','Rang gesamt','Rang Klasse','Nachname','Vorname','Verein','Wertungsklasse','Start','zählt','150" S1','150" S2','150" S3','150" S4','150" S5','150" S6','150" Summe','20"/7" S1','20"/7" S2','20"/7" S3','20"/7" S4','20"/7" S5','20"/7" S6','20"/7" Summe','Gesamt','Max','Status']];
  T.Einzelschuesse = [['Datum','Bewerb','Nachname','Vorname','Start','Teil','Serie','Schuss 1','Schuss 2','Schuss 3','Schuss 4','Schuss 5','Serie gesamt']];
  ms.forEach(m => { const P = PROG[m.prog]; const rk = {}; ranking(m).forEach(e => rk[e.s.id] = e.rank); const rkk = {}; KL.forEach(k => ranking(m,k).forEach(e => rkk[e.s.id] = e.rank));
    shootersOf(m.id).slice().sort((a,b)=>coll.compare(a.nach,b.nach)||coll.compare(a.vor,b.vor)).forEach(s => { const mm = memberOf(s);
      T.Teilnehmer.push([deDate(m.datum), m.name, s.nach, s.vor, s.verein||'', klOf(s,m), wKl(s,m), mm&&mm.m?mm.m.nr:'', sqLabel(s), s.halle||'', s.stand||'', +s.starts||1, s.paid?'ja':'nein', s.status||'', s.ak?'ja':'', s.email||'']);
      const ev = evalShooter(s,m);
      ev.dgs.forEach(x => { const six = a => Array.from({length:6},(_,i)=> i < P.n && a[i] != null ? a[i] : '');
        T.Ergebnisse.push([deDate(m.datum), m.name, rk[s.id]||'', rkk[s.id]||'', s.nach, s.vor, s.verein||'', wKl(s,m), x.dg, ev.best && ev.best.dg===x.dg ? 'ja' : '', ...six(x.ps), x.p, ...six(x.ds), x.d, x.tot, ev.best?ev.tot:'', s.status||'']);
        const r = resultOf(s.id, x.dg) || {};
        [['p','ps',P.pT],['d','dsh',P.dT]].forEach(([k,sk,lab]) => (r[k]||[]).forEach((v,i) => { if(v==null) return; const sh = (r[sk]||[])[i] || [];
          T.Einzelschuesse.push([deDate(m.datum), m.name, s.nach, s.vor, x.dg, lab, i+1, ...[0,1,2,3,4].map(j=>sh[j]==null?'':sh[j]), v]); })); });
    }); });
  T.Mitglieder = [['Mitglied-Nr','Nachname','Vorname','Geschlecht','Jahrgang','Geburtsdatum']].concat(members().map(x => [x.nr||'', x.nach, x.vor, x.gs||'', x.jg||'', x.geb?deDate(x.geb):'']));
  const d = jwData(); const l = jwRank(d.people,'G');
  T.Jahreswertung = [['Jahr '+jw.year+' – '+jwRule(d)], ['Rang','Nachname','Vorname','Klasse','Wertungsklasse',...d.cols.map(c=>deDate(c.m.datum).slice(0,6)+' '+PROG[c.m.prog].name+' '+c.dg+'. Start'),'gezählt','Summe']]
    .concat(l.map(p => [p.rank, p.nach, p.vor, p.kl, p.klW||p.kl, ...d.cols.map(c => p.res[c.key]==null ? '' : p.res[c.key] + (p.sel.includes(c.key)?' *':'')), p.sel.length, p.sum]));
  return T;
}
function saveBlob(fn, data, mime){
  if(window.Android){ let r = '';
    if(typeof data === 'string' && Android.saveFile) r = Android.saveFile(fn, data);
    else if(Android.saveFileB64) r = Android.saveFileB64(fn, data.b64);
    toast(r ? 'Gespeichert unter: ' + r : 'Speichern fehlgeschlagen', 5000); return; }
  const blob = typeof data === 'string' ? new Blob([data], {type:mime}) : new Blob([Uint8Array.from(atob(data.b64), c=>c.charCodeAt(0))], {type:mime});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fn; document.body.appendChild(a); a.click(); a.remove();
}
const stamp = () => new Date().toISOString().slice(0,16).replace(/[:T]/g,'-');
function csvOf(rows){ return '\ufeff' + rows.map(r => r.map(v => { v = v == null ? '' : String(v); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g,'""') + '"' : v; }).join(';')).join('\r\n'); }

/* ---------------- Modal ---------------- */
function openModal(html){ closeModal(); const d = document.createElement('div'); d.id='modalHost'; d.innerHTML = html; document.body.appendChild(d); }
function closeModal(){ const d = $('#modalHost'); const hadShots = d && d.querySelector('table.shot'); if(d) d.remove(); if(pendingRender || hadShots){ pendingRender=false; render(); } }

/* ---------------- Drucken ---------------- */
function doPrint(html){
  $('#print').innerHTML = html;
  const imgs = [...$('#print').querySelectorAll('img')];
  Promise.all(imgs.map(i => i.complete ? 1 : new Promise(r => { i.onload = i.onerror = r; }))).then(() => setTimeout(()=>{ if(window.Android && Android.print) Android.print(); else window.print(); }, 250));
}
const pg = inner => `<div class="pg">${inner}</div>`;
function deckblatt(m){
  return pg(`<div class="db-head"><img src="${logoSrc('list')}"><div class="db-word">SSV - Kellerberg</div></div>
   <div class="db-adr"><span>mail@ssv-kellerberg.at &nbsp;&nbsp;&nbsp; <b>ZVR-Zahl 554882883</b></span><span class="a">1230 Wien Halauskagasse 1/1</span></div>
   <div class="db-t">${esc(m.kurz||'')}<br>Bewerb am<br>${deDate(m.datum)}</div>
   <div class="db-k">${esc(m.kaliber||'')}</div><img class="db-img" src="${IMG.pist1}">`);
}
function funktionaere(m){
  const kr = String(m.richter||'').split('\n').map(x=>x.trim()).filter(Boolean);
  return pg(`<div class="fp"><div class="h">SSV-Kellerberg</div><div class="ad">1230 Wien Halauskagasse 1/1<br><a>www.ssv-kellerberg.at</a><br><a>mail@ssv-kellerberg.at</a><br>ZVR-Zahl 554882883</div>
   <div class="t1">Faustfeuerwaffenbewerb<br>${esc(m.kurz||'')} Bewerb (${PROG[m.prog].name}) am</div>
   <div class="dt">${longDate(m.datum)}</div>
   <div class="lh">Wettkampfleiter:</div><div class="cols"><span>${esc(m.leiterF||'')}</span><span>${esc(m.leiterN||'')}</span></div>
   <div class="lh" style="margin-top:6mm">Kampfrichter:</div><div class="cols">${kr.map(k=>`<span>${esc(k)}</span>`).join('')}</div>
   <div class="lh" style="margin-top:12mm">EDV-Auswertung:</div><div style="font-size:12pt">${esc(m.edv||'')}</div>
   <div class="sm">Irrtum vorbehalten.</div><img class="sig" src="${IMG.sig}" style="width:178mm"></div>`);
}
function ergListe(m, kl){
  const P = PROG[m.prog]; const dg = m.maxDg||2; const ties = tiedTotals(m);
  const list = kl === 'G' ? rankingFull(m) : rankingFull(m, kl);
  const P1 = 40, PN = 46; const chunks = []; let i0 = 0;
  while(i0 < list.length || !chunks.length){ const n = chunks.length ? PN : P1; chunks.push(list.slice(i0, i0+n)); i0 += n; if(i0 >= list.length) break; }
  const pages = chunks.length; const lastCap = pages === 1 ? P1 : PN; const sigOwn = chunks[pages-1].length > lastCap - 7;
  const total = pages + (sigOwn ? 1 : 0); let out = '';
  const head = n => `${n===0?`<div class="el-band">SSVK Sportschützenverein Kellerberg<span class="z">ZVR: 554882883</span></div>
    <div class="el-sub"><span>Faustfeuerwaffen - Großkaliberbewerb 25m</span><span class="r">${longDate(m.datum,true)}</span></div>
    <div class="el-prog">${P.name} ${esc(m.kurz||'')}${kl!=='G' && klMergedInto(m,kl).length ? ' – '+esc(klTitle(m,kl)) : ''}</div>`:''}`;
  const th = `<tr><th style="text-align:center">Rang</th><th>Name</th><th>Vorname</th><th>Verein</th><th class="c">Klasse</th>${Array.from({length:dg},()=>`<th class="n">${P.pT}</th><th class="n">${P.dT}</th>`).join('')}<th style="padding-left:3mm">Max</th></tr>`;
  const foot = n => `<div class="el-foot"><span>${longDate(m.datum,true)}</span><span class="r">Seite ${n+1} von ${total}</span></div>`;
  for(let p=0; p<pages; p++){
    const rows = chunks[p];
    out += pg(`${head(p)}<table class="el">${th}${rows.map(e=>`<tr><td class="rk">${e.rank}</td><td style="max-width:32mm">${esc(e.s.nach)}</td><td style="max-width:26mm">${esc(e.s.vor)}</td><td style="max-width:24mm">${esc(clubShort(e.s.verein))}</td><td class="c">${e.kl}</td>
      ${Array.from({length:dg},(_,i)=>{ const d=e.dgs.find(x=>x.dg===i+1); return `<td class="n">${d?d.p:0}</td><td class="n">${d?d.d:0}</td>`; }).join('')}
      <td class="mx">${e.out ? e.s.status : e.tot + (ties[e.tot]>1?`<small>${tieDigits(e.best)}</small>`:'')}</td></tr>`).join('')}</table>
      ${p===pages-1 && !sigOwn ? `<img class="sig" src="${IMG.sig}">` : ''}${foot(p)}`);
  }
  if(sigOwn) out += pg(`<img class="sig" src="${IMG.sig}">${foot(pages)}`);
  return out;
}
function printErgDialog(m){
  const avail = KL.filter(k=>ranking(m,k).length);
  openModal(`<div class="modal"><div class="box"><h2>Ergebnislisten drucken</h2>
   <div class="row">${['G',...avail].map(k=>`<label class="chk"><input type="checkbox" class="pe" value="${k}" checked> ${k==='G'?'Gesamtliste':esc(klTitle(m,k))}</label>`).join('')}</div>
   <label class="chk" style="margin-top:10px"><input type="checkbox" id="peDeck" checked> vor jeder Liste Deckblatt und Funktionärsseite (wie in den Vorlagen)</label>
   <p class="mut">Tipp: Im Druckdialog „Als PDF speichern“ wählen, Ränder „Keine“, Kopf- und Fußzeilen aus.</p>
   <div class="row"><span class="grow"></span><button class="btn sec" data-act="closeModal">Abbrechen</button><button class="btn" data-act="doPrintErg">Drucken</button></div></div></div>`);
}
function urkunde(m, e){
  const s0 = settings();
  return pg(`<div class="uk"><div class="hd"><img src="${logoSrc('urk')}"><span class="u">URKUNDE</span><img src="${logoSrc('urk')}"></div>
    <div class="nm">${esc(e.s.nach)} ${esc(e.s.vor)}</div>
    <div class="l1">belegte beim 25m ${PROG[m.prog].name} FFWGK<br>Bewerb der ${esc(s0.urk[e.kl]||e.kl)}</div>
    <div class="l2">am ${deDate(m.datum)} des SSV-KELLERBERG den</div>
    <div class="pic"><img src="${IMG.pist2}"><div class="ov"><div class="rk">${e.rank}. Rang</div><div class="rg">mit ${e.tot} Ringen</div></div></div>
    <div class="sg"><img src="${IMG.sig}"></div></div>`);
}
function sqShort(s){ const v = /vorschie/i.test(s.squad||'') ? ' Vorsch.' : ''; return (s.sqDatum ? s.sqDatum.slice(0,6)+' ' : '') + (s.sqStart||'') + (s.sqEnde?'–'+s.sqEnde:'') + v; }
function teilnehmerListe(m, kind){
  const sh = shootersOf(m.id);
  const head = (t) => `<div class="ll-h"><img src="${logoSrc('list')}"><div>${esc(m.name)}<div style="font-size:11pt;font-weight:400">${t}</div></div><div class="s">${longDate(m.datum,true)}<br>${PROG[m.prog].name}</div></div>`;
  let pages = [], cur = [], lines = 0; const cap = 44;
  if(kind === 'alpha'){
    const l = sh.slice().sort((a,b)=>coll.compare(a.nach,b.nach)||coll.compare(a.vor,b.vor));
    for(let i=0;i<l.length;i+=cap) pages.push(l.slice(i,i+cap));
    if(!pages.length) pages.push([]);
    return pages.map((rows,pi)=>pg(`${head('Teilnehmerliste nach Alphabet ('+sh.length+')')}<table class="ll" style="table-layout:fixed"><colgroup><col style="width:9mm"><col style="width:32mm"><col style="width:26mm"><col style="width:27mm"><col style="width:13mm"><col style="width:38mm"><col style="width:11mm"><col style="width:11mm"><col style="width:15mm"></colgroup><tr><th>Nr.</th><th>Name</th><th>Vorname</th><th>Verein</th><th class="c">Klasse</th><th>Startzeit</th><th class="c">Halle</th><th class="c">Stand</th><th class="c">bezahlt</th></tr>
     ${rows.map((s,i)=>`<tr><td>${pi*cap+i+1}</td><td><b>${esc(s.nach)}</b></td><td>${esc(s.vor)}</td><td>${esc(clubShort(s.verein))}</td><td class="c">${klOf(s,m)}</td><td>${esc(sqShort(s))}</td><td class="c">${esc(s.halle)}</td><td class="c">${esc(s.stand)}</td><td class="c">${s.paid?"✓ "+(+s.starts||1):""}</td></tr>`).join('')}</table>
     <div class="el-foot"><span>${esc(m.name)}</span><span class="r">Seite ${pi+1} von ${pages.length}</span></div>`)).join('');
  }
  squadsOf(m.id).forEach(q => {
    const rows = q.list.slice().sort((a,b)=>(a.halle||'9').localeCompare(b.halle||'9')||((+a.stand||99)-(+b.stand||99))||coll.compare(a.nach,b.nach));
    const need = rows.length + 2;
    if(lines + need > cap && cur.length){ pages.push(cur); cur = []; lines = 0; }
    cur.push({q, rows}); lines += need;
  });
  if(cur.length) pages.push(cur); if(!pages.length) pages.push([]);
  return pages.map((gs,pi)=>pg(`${head('Teilnehmerliste nach Startzeit')}<table class="ll" style="table-layout:fixed"><colgroup><col style="width:17mm"><col style="width:12mm"><col style="width:12mm"><col style="width:36mm"><col style="width:30mm"><col style="width:35mm"><col style="width:15mm"><col style="width:18mm"></colgroup><tr><th>Startzeit</th><th>Halle</th><th>Stand</th><th>Name</th><th>Vorname</th><th>Verein</th><th class="c">Klasse</th><th class="c">bezahlt</th></tr>
    ${gs.map(g=>`<tr class="g"><td colspan="8">${esc(g.q.label)} – ${g.rows.length} Schützen</td></tr>`+g.rows.map(s=>`<tr><td>${esc(s.sqStart||'')}</td><td>${esc(s.halle)}</td><td>${esc(s.stand)}</td><td><b>${esc(s.nach)}</b></td><td>${esc(s.vor)}</td><td>${esc(clubShort(s.verein))}</td><td class="c">${klOf(s,m)}</td><td class="c">${s.paid?"✓ "+(+s.starts||1):""}</td></tr>`).join('')).join('')}</table>
    <div class="el-foot"><span>${esc(m.name)}</span><span class="r">Seite ${pi+1} von ${pages.length}</span></div>`)).join('');
}
function hallenblatt(m){
  const q = squadsOf(m.id).find(x=>x.key===hSel.sq); if(!q) return '';
  const P = PROG[m.prog]; const dgN = m.maxDg||2;
  const list = q.list.filter(s => hSel.h === '-' ? !s.halle : s.halle === hSel.h).sort((a,b)=>((+a.stand||99)-(+b.stand||99)));
  const card = s => { const ev = evalShooter(s,m); let t = `<table><tr><th></th>${Array.from({length:P.n},(_,i)=>`<th>${i+1}</th>`).join('')}<th>Σ</th><th>DG</th></tr>`;
    for(let dg=1; dg<=dgN; dg++){ const r = resultOf(s.id,dg)||{}; const e = ev.dgs.find(x=>x.dg===dg);
      ['p','d'].forEach((k,ki)=>{ const a = r[k]||[]; t += `<tr ${dg%2===0?'style="background:#e8e8e8"':''}><td class="l">${k==='p'?P.pT:P.dT}</td>${Array.from({length:P.n},(_,i)=>`<td>${a[i]==null?'':a[i]}</td>`).join('')}<td>${filled(a)?sum(a):''}</td>${ki===0?`<td rowspan="2"><b>${e?e.tot:''}</b></td>`:''}</tr>`; }); }
    return `<div class="hb"><div class="h"><span>Stand ${esc(s.stand||'–')}</span><span>${esc(s.nach)} ${esc(s.vor)}</span><span>${klOf(s,m)}</span><span class="s">${ev.best?'Max '+ev.tot:''}</span></div><div style="font-size:8pt">${esc(s.verein)}</div>${t}</table></div>`; };
  return pg(`<div class="ll-h"><img src="${logoSrc('list')}"><div>${esc(m.name)}<div style="font-size:11pt;font-weight:400">${hSel.h==='-'?'ohne Halle':'Halle '+hSel.h} · ${esc(q.label)}</div></div><div class="s">${longDate(m.datum,true)}<br>${P.name}</div></div>
    <div class="hb-grid">${list.map(card).join('')}</div><div class="el-foot"><span>Standaufsicht: ______________________</span><span class="r">Unterschrift</span></div>`);
}
function jwPrint(){
  const d = jwData(); let out = '';
  (d.view==='ges' ? ['G'] : d.view==='beide' ? ['G',...KL] : KL).forEach(kl => { const lAll = jwRank(d.people, kl); if(!lAll.length) return;
    const PER = 38; for(let o=0; o<lAll.length; o+=PER){ const l = lAll.slice(o, o+PER); const last = o+PER >= lAll.length;
    out += pg(`<div class="el-band">SSVK Sportschützenverein Kellerberg<span class="z">ZVR: 554882883</span></div>
      <div class="el-sub"><span>Jahreswertung ${jw.year}</span><span class="r">${esc(jwRule(d))}</span></div>
      <div class="el-prog">${esc(d.jwTitle(kl))}</div>
      <table class="el"><tr><th style="text-align:center" rowspan="2">Rang</th><th rowspan="2">Name</th><th rowspan="2">Vorname</th>${d.ms.map(m=>`<th class="c" style="text-align:center;font-size:7.5pt" colspan="${d.cols.filter(c=>c.m.id===m.id).length}">${deDate(m.datum).slice(0,6)} ${PROG[m.prog].name.slice(0,5)}.</th>`).join('')}<th class="c" rowspan="2">Anz.</th><th class="n" rowspan="2">Summe</th></tr>
      <tr>${d.cols.map(c=>`<th class="c" style="text-align:center;font-size:7pt">${c.dg}.</th>`).join('')}</tr>
      ${l.map((p,ri)=>`<tr style="${ri%2?'background:#ececec':''}"><td class="rk">${p.rank}</td><td>${esc(p.nach)}</td><td>${esc(p.vor)}</td>${d.cols.map(c=>{ const v=p.res[c.key]; const on = p.sel.includes(c.key); return `<td class="n" style="text-align:center;${on?'font-weight:700;background:#d9f2e2':'color:#888'}">${v==null?'':v}</td>`; }).join('')}<td class="c">${p.sel.length}</td><td class="n" style="font-weight:700;font-size:10.5pt">${p.sum}</td></tr>`).join('')}</table>
      ${last?`<p style="font-size:8pt;margin-top:3mm">Grün/fett = gewertetes Ergebnis; je Bewerb alle Starts. Gleiche Summe = gleicher Rang.</p><img class="sig" src="${IMG.sig}">`:''}
      <div class="el-foot"><span>Stand ${new Date().toLocaleDateString('de-AT')}</span><span class="r">${esc(d.jwTitle(kl))}${lAll.length>PER?` · Seite ${o/PER+1} von ${Math.ceil(lAll.length/PER)}`:''}</span></div>`); }
  });
  return out;
}

/* ---------------- Ereignisse ---------------- */
document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-act],[data-view]'); if(!el) return;
  if(el.dataset.view){ go(el.dataset.view); return; }
  const a = el.dataset.act, m = curMatch();
  switch(a){
    case 'go': go(el.dataset.v); break;
    case 'newMatch': openModal(matchForm(lastMatchDefaults())); break;
    case 'editMatch': openModal(matchForm(get(el.dataset.id))); break;
    case 'openMatch': LOCAL.cur = el.dataset.id; saveLocal(); go('teilnehmer'); break;
    case 'closeModal': closeModal(); break;
    case 'delLogo': { if(!confirm('Eigenes Bild entfernen?')) break; put({id:'logoimg', t:'cfg', data:''}); const s0 = settings(); ['app','list','urk'].forEach(k => { if(s0['logo_'+k] === 'custom') delete s0['logo_'+k]; }); put(s0); render(); break; }
    case 'kmdRun': kmd.run = !kmd.run; kmd.i = 0; kmd.stop = false; if(kmd.t){ clearInterval(kmd.t); kmd.t = null; } render(); break;
    case 'kmdNext': kmdGo(1); break;
    case 'kmdBack': kmdGo(-1); break;
    case 'kmdStop': kmd.stop = !kmd.stop; render(); break;
    case 'kmdTimer': { if(kmd.t){ clearInterval(kmd.t); kmd.t = null; render(); break; } const x = kmdSteps(kmdProg(), kmd.probe)[kmd.i]; kmd.tLen = x.tm; kmd.tEnd = Date.now() + x.tm*1000; kmd.t = setInterval(kmdTick, 250); render(); break; }
    case 'kmdPrint': doPrint(kmdPrintHtml()); break;
    case 'kaSort': LOCAL.kaSort = el.dataset.v; saveLocal(); render(); break;
    case 'slotAdd': openSlotPicker(el.dataset.st); break;
    case 'slotTake': { const sh2 = get(el.dataset.id); const m2 = curMatch();
      const clash = shootersOf(m2.id).find(o=>o.id!==sh2.id && sqKey(o)===hSel.sq && o.halle===hSel.h && String(o.stand)===slotPick.st);
      if(clash) put(Object.assign({}, clash, {stand:''}));
      const before = sqLabel(sh2) + (sh2.halle?' · Halle '+sh2.halle:'');
      moveToSquad(sh2, hSel.sq, hSel.h, slotPick.st); closeModal(); render();
      toast(`${sh2.nach} ${sh2.vor} auf Stand ${slotPick.st} gesetzt (vorher: ${before})`, 4000); break; }
    case 'saveMatch': {
      const id = el.dataset.id; const base = id ? Object.assign({}, get(id)) : Object.assign({id:uid('m_'), t:'match'}, lastMatchDefaults());
      Object.assign(base, {name:$('#fName').value.trim()||'Bewerb', datum:$('#fDatum').value, prog:$('#fProg').value, maxDg:+$('#fDg').value, kurz:$('#fKurz').value.trim(), kaliber:$('#fKal').value.trim(), jw:$('#fJw').checked,
        leiterF:$('#fLf').value.trim(), leiterN:$('#fLn').value.trim(), edv:$('#fEdv').value.trim(), richter:$('#fKr').value});
      put(base); if(!id){ LOCAL.cur = base.id; saveLocal(); } closeModal(); render(); break; }
    case 'delMatch': {
      const id = el.dataset.id; const n = shootersOf(id).length;
      if(!confirm(`Bewerb mit ${n} Teilnehmern und allen Ergebnissen löschen? Das betrifft auch die Jahreswertung.`)) return;
      shootersOf(id).forEach(s => { for(let d=1; d<=5; d++){ if(get('r_'+s.id+'_'+d)) delRec('r_'+s.id+'_'+d); } delRec(s.id); });
      delRec(id); if(LOCAL.cur === id) LOCAL.cur = ''; saveLocal(); closeModal(); render(); break; }
    case 'delWeg': el.dataset.ids.split(',').forEach(id => delRec(id)); closeModal(); render(); toast('Entfernt'); break;
    case 'autoHalle': {
      const q = squadsOf(m.id).find(x=>x.key===el.dataset.key); if(!q) return;
      const used = {'3':new Set(),'4':new Set()}; q.list.forEach(s=>{ if(s.halle && s.stand) used[s.halle].add(+s.stand); });
      let n = 0;
      q.list.filter(s=>!s.halle || !s.stand).sort((a,b)=>coll.compare(a.nach,b.nach)).forEach(s => {
        for(const h of (s.halle ? [s.halle] : ['3','4'])){ for(let st=1; st<=6; st++){ if(!used[h].has(st)){ used[h].add(st); put(Object.assign({}, s, {halle:h, stand:String(st)})); n++; return; } } }
      });
      toast(n ? n+' Schützen eingeteilt' : 'Keine freien Plätze mehr'); render(); break; }
    case 'addShooter': {
      const s = {id:'', t:'shooter', mid:m.id, nach:'', vor:'', verein:'SSV Kellerberg', klCS:'', halle:'', stand:''};
      openModal(`<div class="modal"><div class="box"><h2>Schütze hinzufügen</h2>${shooterForm(s,m)}<div class="row" style="margin-top:12px"><span class="grow"></span><button class="btn sec" data-act="closeModal">Abbrechen</button><button class="btn" data-act="saveShooter" data-id="">Speichern</button></div></div></div>`); break; }
    case 'saveShooter': {
      const id = el.dataset.id; const s = id ? get(id) : {id:uid('s_'), t:'shooter', mid:m.id, klCS:''};
      const c = readShooterForm(s, m); if(!c.nach){ toast('Nachname fehlt'); return; }
      put(c); closeModal(); render(); toast('Gespeichert'); break; }
    case 'delShooter': {
      const s = get(el.dataset.id); if(!confirm(`${s.nach} ${s.vor} mit allen Ergebnissen löschen?`)) return;
      for(let d=1; d<=5; d++){ if(get('r_'+s.id+'_'+d)) delRec('r_'+s.id+'_'+d); } delRec(s.id); closeModal(); render(); break; }
    case 'openShooter': openShooter(el.dataset.id); break;
    case 'klAuto': { const s = get(el.dataset.id); put(Object.assign({}, s, {klMan:false, kl:''})); render(); break; }
    case 'moreDgShot': { const s0 = get(el.dataset.id); MORE[s0.id] = (MORE[s0.id]||0) + 1; openShooter(s0.id); break; }
    case 'moreDg': {
      const s = get(el.dataset.id); MORE[s.id] = (MORE[s.id]||0) + 1;
      const box = el.closest('.sc') || el.closest('.box'); if(box && box.classList.contains('sc')) box.outerHTML = shooterCard(s, m); else openShooter(s.id); break; }
    case 'erTab': erTab = el.dataset.k; render(); break;
    case 'printErg': printErgDialog(m); break;
    case 'doPrintErg': {
      const ks = [...document.querySelectorAll('.pe:checked')].map(x=>x.value); const deck = $('#peDeck').checked; closeModal();
      doPrint(ks.map(k => (deck ? deckblatt(m) + funktionaere(m) : '') + ergListe(m, k)).join('')); break; }
    case 'printUrk': {
      let out = '';
      KL.forEach(k => { if(!ukSel.kl[k]) return; ranking(m,k).slice(0,6).forEach(e => { const on = ukSel.x[e.s.id] != null ? ukSel.x[e.s.id] : e.rank <= ukN; if(on) out += urkunde(m, e); }); });
      if(!out){ toast('Keine Urkunde ausgewählt'); return; } doPrint(out); break; }
    case 'printTL': doPrint(teilnehmerListe(m, el.dataset.k)); break;
    case 'printHalle': doPrint(hallenblatt(m)); break;
    case 'printRules': doPrint(RULES.pages.map(src => pg(`<img src="${src}" style="width:100%;height:100%;object-fit:contain">`)).join('')); break;
    case 'openRulesSrc': { const u = (typeof RULES!=='undefined' && RULES.src) || 'https://www.zielsport.at'; if(window.Android){ location.href = u; } else { try{ window.open(u, '_blank'); }catch(e){} } break; }
    case 'setStarts': { const sh = get(el.dataset.id); put(Object.assign({}, sh, {starts:+el.dataset.n})); render(); break; }
    case 'setHalleBtn': { const sh = get(el.dataset.id); const h = sh.halle === el.dataset.h ? '' : el.dataset.h;
      if(h && hallCount(m, sh, h) >= 6) toast('Halle '+h+' ist für diese Startzeit schon voll (6/6)', 4000);
      put(Object.assign({}, sh, {halle:h, stand: h ? (sh.halle===h && sh.stand ? sh.stand : freeStand(m, sh, h)) : ''})); render(); break; }
    case 'mvStand': {
      const sh = get(el.dataset.id); if(!sh.halle){ toast('Zuerst eine Halle zuteilen'); return; }
      const list = shootersOf(m.id).filter(o => sqKey(o)===sqKey(sh) && o.halle===sh.halle).sort((a,b)=>((+a.stand||99)-(+b.stand||99))||coll.compare(a.nach,b.nach));
      const i = list.findIndex(o=>o.id===sh.id), j = i + (+el.dataset.d); if(j<0 || j>=list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      list.forEach((o,k)=>{ const st = String(k+1); if(String(o.stand) !== st) put(Object.assign({}, o, {stand:st})); });
      render(); break; }
    case 'vtAll': vtParticipants(m).forEach(s=>{ if(validMail(s.email)) vt.sel[s.id] = el.dataset.v==='1'; }); render(); break;
    case 'vtPreview': {
      const list = vtParticipants(m).filter(s=>validMail(s.email)); const c = vt.mode==='alle' ? list : list.filter(s=>vt.sel[s.id]); if(!c.length) return;
      const mm = mailFor(c[0], m);
      openModal(`<div class="modal"><div class="box"><div class="row"><h2 class="grow">Vorschau – an ${esc(c[0].email)}</h2><button class="btn sec" data-act="closeModal">Schließen</button></div><p><b>Betreff:</b> ${esc(vt.subj)}</p><div style="border:1px solid var(--line);padding:10px;border-radius:8px">${mm.html}</div></div></div>`); break; }
    case 'vtSend': vtSendAll(m); break;
    case 'mcSave': case 'mcTest': {
      const base = stationURL(); if(!base) return;
      const cfg = {from:$('#mcFrom').value.trim(), fromName:$('#mcName').value.trim(), host:$('#mcHost').value.trim(), port:+$('#mcPort').value||587, sec:$('#mcSec').value, user:$('#mcUser').value.trim(), pass:$('#mcPass').value};
      try{ const r = await fetch(base + '/api/mailconfig', {method:'POST', headers:{'Content-Type':'text/plain'}, body:JSON.stringify(cfg)}); const j = await r.json(); vt.cfg = j.cfg; vt.hasPass = j.hasPass; }
      catch(e){ toast('Speichern fehlgeschlagen: ' + e.message); return; }
      if(a === 'mcSave'){ toast('Mail-Einstellungen gespeichert'); render(); break; }
      try{ const r = await fetch(base + '/api/mail', {method:'POST', headers:{'Content-Type':'text/plain'}, body:JSON.stringify({to:cfg.from, subject:'SGKP Testmail', html:'<p>Der Mailversand aus SGKP funktioniert.</p>', text:'Der Mailversand aus SGKP funktioniert.'})}); const j = await r.json();
        toast(j.ok ? 'Testmail gesendet an ' + cfg.from : 'Fehler: ' + j.error, 7000); }catch(e){ toast('Fehler: ' + e.message, 6000); }
      render(); break; }
    case 'printJw': { const h = jwPrint(); if(!h){ toast('Nichts zu drucken'); return; } doPrint(h); break; }
    case 'jwT': jwSave((s,d) => { const p = d.people.find(x=>x.k===el.dataset.k); let l = p.sel.slice(); const mi = el.dataset.m; l = l.includes(mi) ? l.filter(x=>x!==mi) : l.concat(mi); s.sel[p.k] = l; }); break;
    case 'jwReset': jwSave(s => { delete s.sel[el.dataset.k]; }); break;
    case 'saveStation': {
      LOCAL.station = $('#stUrl').value.trim().replace(/\/+$/,''); if(LOCAL.station && !/^https?:\/\//.test(LOCAL.station)) LOCAL.station = 'http://' + LOCAL.station;
      LOCAL.stationManual = !!LOCAL.station && LOCAL.station !== location.origin; LOCAL.devName = $('#devName').value.trim(); saveLocal(); await doSync(true); render(); break; }
    case 'syncNow': await doSync(true); render(); break;
    case 'exportXlsx': { const T = exportTables(); const wb = XLSX.utils.book_new();
      EXPORT_TABS.forEach(t => { const ws = XLSX.utils.aoa_to_sheet(T[t]); ws['!cols'] = (T[t][1]||T[t][0]).map(()=>({wch:14})); XLSX.utils.book_append_sheet(wb, ws, t); });
      saveBlob('SGKP-Tabellen_' + stamp() + '.xlsx', {b64: XLSX.write(wb, {type:'base64', bookType:'xlsx'})}, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); break; }
    case 'exportCsv': { const T = exportTables(); const w = $('#csvTab').value; const tabs = w === '*' ? EXPORT_TABS : [w];
      tabs.forEach((t,i) => setTimeout(() => saveBlob('SGKP-' + t + '_' + stamp() + '.csv', csvOf(T[t]), 'text/csv;charset=utf-8'), i*400)); break; }
    case 'export': {
      const txt = JSON.stringify({app:'sgkp', v:VERSION, exported:new Date().toISOString(), recs:DB.recs}, null, 1);
      const fn = 'SGKP-Daten_' + new Date().toISOString().slice(0,16).replace(/[:T]/g,'-') + '.json';
      if(window.Android && Android.saveFile){ const r = Android.saveFile(fn, txt); toast(r ? 'Gespeichert unter: ' + r : 'Speichern fehlgeschlagen', 5000); break; }
      const blob = new Blob([txt], {type:'application/json'});
      const aa = document.createElement('a'); aa.href = URL.createObjectURL(blob); aa.download = fn; document.body.appendChild(aa); aa.click(); aa.remove(); break; }
  }
});
document.addEventListener('change', async ev => {
  const el = ev.target; const a = el.dataset.act; const m = curMatch();
  if(!a) return;
  const sh = el.dataset.id ? get(el.dataset.id) : null;
  switch(a){
    case 'setKl': { const auto = autoKl(sh, m); put(Object.assign({}, sh, el.value === auto ? {klMan:false, kl:''} : {klMan:true, kl:el.value})); render(); break; }
    case 'setHalle': put(Object.assign({}, sh, {halle:el.value, stand: el.value ? freeStand(m, sh, el.value) : ''})); render(); break;
    case 'setPaid': put(Object.assign({}, sh, {paid:el.checked, starts: +sh.starts || 1, paidAt: el.checked ? new Date().toISOString() : ''})); render(); setTimeout(()=>{ const i=$('#kaSearch'); if(i && kaFilter){ i.focus(); i.select(); } },50); break;
    case 'setStatus': {
      let note = sh.statusNote || '';
      if(el.value){ const g = prompt(el.value === 'DQ' ? 'Disqualifikation – Grund (z. B. Regel 11.3.1), optional:' : 'Aufgabe – Grund, optional:', note); if(g === null){ el.value = sh.status || ''; break; } note = g.trim(); }
      put(Object.assign({}, sh, {status: el.value, statusNote: el.value ? note : ''})); render(); break; }
    case 'vtMode': vt.mode = el.value; render(); break;
    case 'vtSel': vt.sel[el.dataset.id] = el.checked; render(); break;
    case 'kaOpen': kaOnlyOpen = el.checked; render(); break;
    case 'setFee': put(Object.assign({}, m, {startgeld: el.value})); render(); break;
    case 'setStand': {
      const st = el.value; const clash = st && sh.halle ? squadsOf(m.id).find(q=>q.key===sqKey(sh)).list.find(o=>o.id!==sh.id && o.halle===sh.halle && String(o.stand)===st) : null;
      if(clash){ put(Object.assign({}, clash, {stand: sh.stand || ''})); toast(`Stand getauscht mit ${clash.nach} ${clash.vor}`, 3000); }
      put(Object.assign({}, sh, {stand:st})); render(); break; }
    case 'setSquad': { const q = squadsOf(m.id).find(o=>o.key===el.value); const r = q.list[0]; put(Object.assign({}, sh, {squad:r.squad, sqDatum:r.sqDatum, sqStart:r.sqStart, sqEnde:r.sqEnde, halle:'', stand:''})); render(); break; }
    case 'setVerein': { const s0 = settings(); s0.vereine[el.dataset.v] = el.value.trim(); put(s0); break; }
    case 'setUrk': { const s0 = settings(); s0.urk[el.dataset.k] = el.value.trim() || KL_URK_DEF[el.dataset.k]; put(s0); break; }
    case 'setStichtag': { const s0 = settings(); s0.stichtag = el.value; put(s0); render(); break; }
    case 'kmdProg': kmd.prog = el.value; kmd.i = 0; render(); break;
    case 'kmdProbe': kmd.probe = el.checked; kmd.i = 0; render(); break;
    case 'setMerge': { const mm = curMatch(); const mg = Object.assign({}, mm.merge||{}); if(el.value) mg[el.dataset.k] = el.value; else delete mg[el.dataset.k]; put(Object.assign({}, mm, {merge:mg})); render(); break; }
    case 'setKlMin': { const s0 = settings(); s0.klMin = Math.max(0, Math.min(20, +el.value||0)); put(s0); render(); break; }
    case 'setKlMerge': { const s0 = settings(); s0.klMerge = Object.assign({}, s0.klMerge||{}, {[el.dataset.k]: el.value}); put(s0); render(); break; }
    case 'setJw': { const mm = get(el.dataset.id); put(Object.assign({}, mm, {jw: el.checked})); toast(el.checked ? `„${mm.name}“ zählt zur Jahreswertung` : `„${mm.name}“ zählt nicht zur Jahreswertung`, 3000); render(); break; }
    case 'setTie': { const s0 = settings(); s0.tie = el.value; put(s0); render(); break; }
    case 'setLogo': { const s0 = settings(); s0['logo_'+el.dataset.k] = el.value; put(s0); render(); break; }
    case 'loadLogo': { const f = el.files && el.files[0]; if(!f) break;
      try{ const data = await scaleImage(f, 600); put({id:'logoimg', t:'cfg', data}); toast('Eigenes Bild gespeichert – jetzt oben auswählen'); render(); }catch(e){ toast('Fehler: ' + e.message, 6000); } break; }
    case 'setHeim': { const s0 = settings(); s0.heim = el.value.trim() || 'kellerberg|ssvk'; put(s0); break; }
    case 'moveSq': { if(!el.value) break; const q = squadsOf(m.id).find(o=>o.key===el.value);
      const n = moveToSquad(sh, el.value);
      toast(`${sh.nach} ${sh.vor} → ${q?q.label:''}${n&&n.halle?` · Halle ${n.halle}, Stand ${n.stand}`:' · noch ohne Halle'}`, 4000); render(); break; }
    case 'hSq': hSel.sq = el.value; render(); break;
    case 'hH': hSel.h = el.value; render(); break;
    case 'ukN': ukN = +el.value; ukSel.x = {}; render(); break;
    case 'ukKl': ukSel.kl[el.dataset.k] = el.checked; break;
    case 'ukX': ukSel.x[el.dataset.id] = el.checked; break;
    case 'jwYear': jw.year = el.value; render(); break;
    case 'jwN': jwSave((s,d) => { s.n = Object.assign({}, d.nP, {[el.dataset.p]: +el.value}); s.sel = {}; }); break;
    case 'jwHome': jw.home = el.checked; render(); break;
    case 'jwFull': jwSave(s => { s.full = el.checked; }); break;
    case 'jwView': jwSave(s => { s.view = el.value; }); break;
    case 'jwKl': jwSave(s => { s.kl[el.dataset.k] = el.value; }); break;
    case 'importNew': case 'importCur': {
      const f = el.files[0]; if(!f) return;
      try{
        const rows = await readSheet(f); const parsed = parseCompsign(rows);
        if(!parsed.list.length && !parsed.ab.length){ toast('In der Datei wurden keine Teilnehmer gefunden'); return; }
        let mm = m;
        if(a === 'importNew'){
          const x = parsed.list[0] || parsed.ab[0];
          mm = put(Object.assign({id:uid('m_'), t:'match'}, lastMatchDefaults(), {name: x.bewerb || f.name.replace(/\.[^.]+$/,''), datum: isoFromDe(x.bewDatum) || new Date().toISOString().slice(0,10), prog: guessProg(x.bewerb)}));
          LOCAL.cur = mm.id; LOCAL.view = 'teilnehmer'; saveLocal();
        }
        const r = importInto(mm, parsed); render(); showImportResult(mm, r);
        if(a === 'importNew') toast('Bewerb angelegt: ' + mm.name + ' (' + PROG[mm.prog].name + ') – bei Bedarf unter „Bewerbe → Bearbeiten“ anpassen', 5000);
      }catch(e){ console.error(e); toast('Datei konnte nicht gelesen werden: ' + e.message, 5000); }
      el.value = ''; break; }
    case 'importMembers': {
      const f = el.files[0]; if(!f) return;
      try{ const pm = parseMembers(await readSheet(f)); if(!pm.list.length){ toast('Keine Mitglieder in der Datei gefunden'); return; }
        put({id:'members', t:'members', list:pm.list}); render(); toast(pm.list.length + ' Mitglieder übernommen' + (pm.skip ? ', ' + pm.skip + ' Einträge ohne Person übersprungen' : ''), 4000);
      }catch(e){ toast('Datei konnte nicht gelesen werden: ' + e.message, 5000); }
      el.value = ''; break; }
    case 'importJson': {
      const f = el.files[0]; if(!f) return;
      try{ const j = JSON.parse(await f.text()); let n = 0;
        Object.values(j.recs||{}).forEach(r => { const l = DB.recs[r.id]; if(!l || r.u > l.u){ DB.recs[r.id] = r; DB.dirty[r.id] = 1; n++; DB_REV++; } });
        saveDBnow(); syncSoon(); render(); toast(n + ' Einträge übernommen'); }catch(e){ toast('Import fehlgeschlagen: ' + e.message); }
      el.value = ''; break; }
  }
});
document.addEventListener('input', ev => {
  const el = ev.target;
  if(el.dataset.shot){ onShotInput(el); return; }
  if(el.dataset.sid){ onScoreInput(el); return; }
  if(el.dataset.act === 'slotSearch'){ slotPick.f = el.value; const t = $('#slotRows'); if(t) t.innerHTML = slotRows(); return; }
  if(el.dataset.act === 'vtSubj'){ vt.subj = el.value; return; }
  if(el.dataset.act === 'vtIntro'){ vt.intro = el.value; return; }
  if(el.dataset.act === 'kaFilter'){ kaFilter = el.value; clearTimeout(window._kf); window._kf = setTimeout(()=>{ render(); const i = $('#kaSearch'); if(i){ i.focus(); i.setSelectionRange(i.value.length,i.value.length); } }, 200); return; }
  if(el.dataset.act === 'tnFilter'){ tnFilter = el.value; clearTimeout(window._tf); window._tf = setTimeout(()=>{ render(); const i = document.querySelector('[data-act=tnFilter]'); if(i){ i.focus(); i.setSelectionRange(i.value.length,i.value.length); } }, 250); }
});
document.addEventListener('keydown', ev => {
  const el = ev.target; if(!el.dataset) return;
  if(el.dataset.shot && ev.key === 'Enter'){ ev.preventDefault(); focusNextShot(el); return; }
  if(!el.dataset.sid) return;
  if(ev.key === 'Enter'){ ev.preventDefault(); focusNext(el); }
});
document.addEventListener('focusin', ev => { const el = ev.target; if(el.dataset && (el.dataset.sid || el.dataset.shot) && el.select){ const v0 = el.value; if(v0) setTimeout(()=>{ if(document.activeElement === el && el.value === v0) el.select(); }, 0); } });

/* ---------------- Gut lesbare Auswahl (Tablet/Handy) ---------------- */
const TOUCH_PICKER = !!window.Android || (window.matchMedia && matchMedia('(pointer:coarse)').matches);
function openPicker(sel){
  const opts = [...sel.options];
  const lab = sel.closest('label') ? (sel.closest('label').childNodes[0].textContent||'').trim() : (sel.title || 'Auswahl');
  const host = document.createElement('div'); host.id = 'pickerHost';
  host.innerHTML = `<div class="modal" style="align-items:center"><div class="box picker"><div class="ph">${esc(lab)}</div>
    ${opts.map((o,i)=>`<button class="po ${o.selected?'sel':''}" data-i="${i}" ${o.disabled?'disabled':''}>${esc(o.textContent)}</button>`).join('')}
    <button class="po cancel" data-i="-1">Abbrechen</button></div></div>`;
  host.addEventListener('click', e => {
    const b = e.target.closest('button.po'); if(!b){ if(e.target.classList.contains('modal')) host.remove(); return; }
    e.stopPropagation(); const i = +b.dataset.i; host.remove();
    if(i >= 0 && sel.selectedIndex !== i){ sel.selectedIndex = i; sel.dispatchEvent(new Event('change', {bubbles:true})); }
  });
  document.body.appendChild(host);
  const cur = host.querySelector('.po.sel'); if(cur) cur.scrollIntoView({block:'center'});
}
if(TOUCH_PICKER){
  const open = e => { const sel = e.target.closest && e.target.closest('select'); if(!sel || sel.disabled || sel.multiple) return; e.preventDefault(); e.stopPropagation(); if(e.type !== 'mousedown' || !document.getElementById('pickerHost')) { if(!document.getElementById('pickerHost')) openPicker(sel); } };
  document.addEventListener('touchend', open, {capture:true, passive:false});
  document.addEventListener('mousedown', open, true);
  document.addEventListener('keydown', e => { if(e.target.tagName === 'SELECT' && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); openPicker(e.target); } }, true);
}

/* ---------------- Start ---------------- */
(async function start(){
  loadAll();
  await detectStation();
  render();
  if(stationURL()) doSync();
})();
