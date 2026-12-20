// The scheduled audit (Tim, Dec 19 2026: "a schedule of auditing the
// website. Without ... having to manually upload ... downloads from the
// website"). A Claude scheduled run calls this from a cloud session:
//
//   node tools/audit/audit.js [--main <sha>] [--out <dir>] [--quick]
//
// It reads Manage → Health's counts from /api/audit (the key is a Claude
// network secret for the live host, or AUDIT_TOKEN in the environment),
// asks /api/state/sync which build is live and how full today's Set Ups
// are, and loads the main pages as a phone, an iPad and a computer, signed
// out, noting page errors and server errors. It prints a short report in
// words, then FLAGS (what needs someone) and the JSON; --out also writes
// <date>.json there so the next run can compare. Read only: it never saves.
// --quick loads Home alone on each device (the daily run); the Sunday run
// loads every page. With Require sign-in on, the pages are what a
// signed-out phone gets (Home's sign-in, Our Why, Guides).

const BASE = process.env.HUB_URL || 'https://budaopshub-sxp9.onrender.com';
const PAGES = ['/', '/hub', '/setups', '/lists/zones', '/waste', '/scoreboards', '/talent', '/talent/guides', '/our-why', '/manage'];
const DEVICES = {
  phone: {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true},
  ipad: {viewport: {width: 820, height: 1180}, isMobile: true, hasTouch: true},
  computer: {viewport: {width: 1440, height: 900}},
};
const RENDER_GB_MONTH = 5, FIREBASE_GB_MONTH = 10;   // the plans' allowances
const SLOW_OPEN_MS = 4000;                           // Health's own red line

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const storeDay = (d = new Date()) => d.toLocaleDateString('en-CA', {timeZone: 'America/Chicago'});
const sum = o => Object.values(o || {}).reduce((a, b) => a + (+b || 0), 0);
const pct = (list, p) => { if(!list.length) return null; const s = [...list].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const mb = b => `${(b / 1e6).toFixed(1)} MB`;

async function readAudit(){
  const key = process.env.AUDIT_TOKEN || 'audit-network-secret';   // the proxy puts the real one in
  const r = await fetch(`${BASE}/api/audit`, {headers: {Authorization: `Bearer ${key}`}});
  if(r.status === 404) return {error: 'The audit feed answered "not found": AUDIT_TOKEN is not set on Render, or the key here does not match it.'};
  if(!r.ok) return {error: `The audit feed answered HTTP ${r.status}.`};
  return r.json();
}

async function readState(){
  const r = await fetch(`${BASE}/api/state/sync`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({versions: {}})});
  if(!r.ok) return {error: `The state sync answered HTTP ${r.status}.`};
  const d = await r.json();
  let setups = d.sections && d.sections.setups;
  if(typeof setups === 'string'){ try{ setups = JSON.parse(setups); }catch(e){ setups = {}; } }
  const today = storeDay();
  const spots = Object.entries((setups && setups.posAssignments) || {}).filter(([k, v]) => k.split('||')[1] === today && v).length;
  return {build: d.build, today, setUpsSpotsToday: spots, locked: !!d.locked};
}

async function loadPages(quick){
  let chromium;
  try{ ({chromium} = require('playwright')); }catch(e){ return {error: 'Playwright is not installed here.'}; }
  const browser = await chromium.launch();
  const out = [];
  try{
    for(const [device, opts] of Object.entries(DEVICES)){
      const ctx = await browser.newContext({...opts, timezoneId: 'America/Chicago'});
      for(const path of quick ? ['/'] : PAGES){
        const page = await ctx.newPage();
        const errors = [], bad = [];
        page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
        page.on('response', r => { if(r.status() >= 500) bad.push(`${r.status()} ${new URL(r.url()).pathname}`); });
        const t0 = Date.now();
        let loaded = true;
        try{ await page.goto(BASE + path, {waitUntil: 'networkidle', timeout: 45000}); }
        catch(e){ loaded = false; errors.push(`did not load: ${String(e.message || e).split('\n')[0]}`); }
        const styled = loaded && await page.evaluate(() => getComputedStyle(document.body).fontFamily !== '' && !!document.querySelector('link[rel=stylesheet]')).catch(() => false);
        out.push({device, path, ms: Date.now() - t0, loaded, styled, errors, serverErrors: bad});
        await page.close();
      }
      await ctx.close();
    }
  } finally { await browser.close(); }
  return {pages: out};
}

function judge(audit, state, pages, main){
  const flags = [], lines = [];
  if(audit.error) flags.push(audit.error);
  if(state.error) flags.push(state.error);
  if(main && state.build && !main.startsWith(state.build)) flags.push(`Live build ${state.build} is not main (${main.slice(0, 12)}): Render may be serving an older deploy.`);
  if(!state.error) lines.push(`Live build ${state.build}; today's Set Ups have ${state.setUpsSpotsToday} spots filled.`);
  if(!audit.error){
    const days = Object.keys(audit.days || {}).sort();
    const w = {saves: 0, refused: 0, retried: 0, visits: 0, ready: [], out: 0, outDays: 0, down: 0, downDays: 0, refusedBy: {}};
    days.forEach(day => {
      const r = audit.days[day] || {};
      w.saves += r.saves || 0; w.retried += r.retried || 0; w.visits += r.visits || 0;
      w.refused += sum(r.refused);
      Object.entries(r.refused || {}).forEach(([k, n]) => { w.refusedBy[k] = (w.refusedBy[k] || 0) + n; });
      w.ready.push(...(r.ready || []));
      const o = sum(r.webOut), d = sum(r.fbDown);
      if(o){ w.out += o; w.outDays++; }
      if(d){ w.down += d; w.downDays++; }
    });
    const mid = pct(w.ready, 0.5), slow = pct(w.ready, 0.9);
    lines.push(`The week (${days[0]} to ${days[days.length - 1]}): ${w.visits} visits, ${w.saves} saves landed, ${w.refused} refused, ${w.retried} retried.`);
    if(mid !== null) lines.push(`Time to open: typical ${(mid / 1000).toFixed(1)} s, slowest 1 in 10 ${(slow / 1000).toFixed(1)} s.`);
    if(w.refused) flags.push(`${w.refused} saves refused this week (${Object.entries(w.refusedBy).map(([c, n]) => `${n} × HTTP ${c}`).join(', ')}).`);
    if(slow !== null && slow > SLOW_OPEN_MS) flags.push(`The slowest 1 in 10 opens take ${(slow / 1000).toFixed(1)} s (over ${SLOW_OPEN_MS / 1000} s).`);
    const month = (bytes, n) => n ? bytes / n * 30 / 1e9 : 0;
    const renderGB = month(w.out, w.outDays), fbGB = month(w.down, w.downDays);
    if(w.outDays) lines.push(`Data sent to phones: ${mb(w.out / w.outDays)} a day, about ${renderGB.toFixed(1)} GB a month (plan ${RENDER_GB_MONTH} GB).`);
    if(w.downDays) lines.push(`Database downloads: ${mb(w.down / w.downDays)} a day, about ${fbGB.toFixed(1)} GB a month (plan ${FIREBASE_GB_MONTH} GB).`);
    if(renderGB > RENDER_GB_MONTH * 0.8) flags.push(`Render data is on pace for ${renderGB.toFixed(1)} GB this month, near or over the ${RENDER_GB_MONTH} GB plan.`);
    if(fbGB > FIREBASE_GB_MONTH * 0.8) flags.push(`Firebase downloads are on pace for ${fbGB.toFixed(1)} GB this month, near or over the ${FIREBASE_GB_MONTH} GB plan.`);
    if(Array.isArray(audit.stuck)){
      const dayAgo = Date.now() - 86400000;
      // Health's own rule (hhStuckReal): a "busy" note without clock 'awake' was a phone asleep on the page.
      const recent = audit.stuck.filter(s => (s.ts || 0) > dayAgo && !(s.kind === 'stall' && s.clock !== 'awake'));
      lines.push(`Frozen-page notes: ${recent.length} in the last day, ${audit.stuck.length} in the week.`);
      if(recent.length) flags.push(`${recent.length} frozen-page notes in the last day: ${recent.slice(0, 5).map(s => `${s.kind} on ${s.view || '?'} (${s.device || '?'})`).join('; ')}.`);
    }
  }
  if(pages.error) flags.push(pages.error);
  (pages.pages || []).forEach(p => {
    if(!p.loaded || p.errors.length || p.serverErrors.length || !p.styled)
      flags.push(`${p.path} on ${p.device}: ${[!p.styled && p.loaded ? 'no styles' : '', ...p.errors, ...p.serverErrors].filter(Boolean).join('; ')}`);
  });
  if(pages.pages) lines.push(`Pages loaded signed out: ${pages.pages.filter(p => p.loaded).length} of ${pages.pages.length} (${Object.keys(DEVICES).join(', ')}).`);
  return {flags, lines};
}

if(require.main !== module){ module.exports = {judge}; } else (async () => {
  const quick = process.argv.includes('--quick');
  const [audit, state] = await Promise.all([readAudit().catch(e => ({error: `Audit feed: ${e.message}`})), readState().catch(e => ({error: `State sync: ${e.message}`}))]);
  const pages = await loadPages(quick).catch(e => ({error: `Page check: ${e.message}`}));
  // With Require sign-in on, the state calls send a signed-out reader no Set Ups: the feed's count stands in.
  if(!state.error && audit.setUpsToday && (state.locked || !state.setUpsSpotsToday)) state.setUpsSpotsToday = audit.setUpsToday.spots;
  const {flags, lines} = judge(audit, state, pages, arg('--main'));
  const report = {at: new Date().toISOString(), storeDay: storeDay(), quick, flags, lines, state, pages: pages.pages || null, audit};
  console.log(`# Hub audit ${report.storeDay}${quick ? ' (daily)' : ' (weekly)'}`);
  lines.forEach(l => console.log(`- ${l}`));
  console.log(`\nFLAGS (${flags.length})`);
  flags.forEach(f => console.log(`- ${f}`));
  if(arg('--out')){
    const fs = require('fs'), path = require('path');
    fs.mkdirSync(arg('--out'), {recursive: true});
    fs.writeFileSync(path.join(arg('--out'), `${report.storeDay}.json`), JSON.stringify(report));
  }
  if(process.argv.includes('--json')) console.log('\n' + JSON.stringify(report));
})();
