// ===== NEW HIRES ON SET UPS (Tim, Dec 1 2026) =====
// "A way to identify new hires more clearly on the set ups." Someone placed
// on a spot who is new wears a "New" tag on their row, with their day number
// when the hub knows their hire date ("New · Day 6"). New is the same rule
// as the new hire's card on Home (right-now.js rnNewHire): the "In training"
// tag HotSchedules puts on that day's shift (weekly-roster-import.js), or a
// hire date in Our Team inside the first 30 days.
//
// Hire dates are private (secure/teamProfiles). A Team Lead's or manager's
// phone asks /api/setups/newhires for only the names and day numbers of
// those in their first 30 days, kept in memory here and never saved, the way
// pea-ratings.js keeps peaLead. Anyone else sees "New" from the roster tag.
const NH_DAYS = 30;
let nhRecent = null;   // {asOf, people: [{name, day}]} or null

async function nhLoad(){
  const id = typeof siIdentity !== 'undefined' ? siIdentity : {};
  const manager = typeof launchManager !== 'undefined' && launchManager;
  const lead = manager || (!!id.name && id.role === 'lead');
  if(!lead){ if(nhRecent){ nhRecent = null; nhChanged(); } return; }
  try{
    const r = await fetch('/api/setups/newhires', {credentials: 'same-origin', cache: 'no-store'});
    if(!r.ok) return;
    const d = await r.json();
    nhRecent = {asOf: String(d.today || today), people: Array.isArray(d.people) ? d.people.filter(p => p && p.name && p.day > 0) : []};
    nhChanged();
  }catch(e){ /* no signal: the roster's tag still shows */ }
}
function nhChanged(){
  if(typeof stateRerender === 'function') stateRerender();
}

const nhSame = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// {day} (day may be null) when `name` is a new hire on `date`, else null.
function nhNewHireOn(section, date, name){
  if(!name) return null;
  let day = null;
  if(nhRecent){
    const p = nhRecent.people.find(x => nhSame(x.name, name));
    if(p){
      const d = p.day + suDaysBetween(nhRecent.asOf, date);
      if(d >= 1 && d <= NH_DAYS) day = d;
    }
  }
  const roster = (section === 'boh' ? bohRoster : fohRoster)[date] || [];
  const tagged = roster.some(p => p && p.training && nhSame(p.name, name));
  return tagged || day ? {day} : null;
}

// The tag on a spot's row and in the picker: "New · Day 6", or "New".
function nhTagHtml(nh){
  if(!nh) return '';
  const label = nh.day ? `New · Day ${nh.day}` : 'New';
  const es = nh.day ? esText('New · Day N', nh.day) : esText('New');
  return `<span class="su-row-new" title="${escapeHtml(nh.day ? `Day ${nh.day} of their first ${NH_DAYS}` : 'In training')}">${escapeHtml(label)}${esSpan(es, false)}</span>`;
}
