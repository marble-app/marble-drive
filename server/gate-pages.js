// The host's own pages for getting in: the gate's sign-in, the owner's
// Passkeys page, and the iPhone app's sign-in. They are the HTML this host
// ships that is not a document, because a door has to open before there is a
// document to open, and a document anyone with the drive's tools can edit is
// no place to keep the lock's settings.
//
// Each page is one fixed script that reads what it needs from data- attributes.
// Nothing that came from a URL or the passkeys file is ever written into script;
// it is escaped into markup and read back by the script as data.
//
// The look is the drive's own tokens (Design System, "Starting an app"): paper
// and card, one sans, the dusty blue as the accent, a 2px ring for focus, and
// the danger hue only on Remove. Light and dark follow the device.

import { escapeHtml } from './http.js';

const STYLE = `
:root{color-scheme:light dark;--paper:#fafaf7;--card:#fff;--ink:#111;--muted:#5a5a5a;--faint:#8a8a8a;--line:#e6e2d8;--track:#d9d6cc;--accent:#738698;--accent-soft:#f1f5f8;--on-accent:#fafaf7;--danger:#b4533e}
@media (prefers-color-scheme:dark){:root{--paper:#16181a;--card:#1c1f22;--ink:#e8e6e1;--muted:#a3a7ab;--faint:#71767a;--line:#272c30;--track:#3a3f44;--accent:#9dc0dc;--accent-soft:#1d2932;--on-accent:#16181a;--danger:#e08a74}}
*{box-sizing:border-box}
body{font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;margin:0;background:var(--paper);color:var(--ink);-webkit-text-size-adjust:100%}
main{max-width:30rem;margin:0 auto;padding:max(48px,env(safe-area-inset-top)) 24px max(32px,env(safe-area-inset-bottom))}
h1{font-size:22px;font-weight:600;margin:0 0 4px;letter-spacing:-.01em}
h2{font-size:13px;font-weight:600;margin:28px 0 8px}
p{margin:0 0 12px;color:var(--muted)}
button,input{font:inherit;color:inherit}
button{cursor:pointer;border:1px solid var(--line);background:var(--card);border-radius:8px;padding:.55rem .9rem;min-height:40px;transition:background-color .12s,color .12s}
button:active{background:var(--accent-soft)}
button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent);font-weight:500}
.primary:active{background:var(--accent);opacity:.85}
input{font-size:16px;padding:.55rem .8rem;border:1px solid var(--line);border-radius:8px;background:var(--card);min-width:0}
.err{color:var(--danger);min-height:1.5em;margin-top:12px}
.err:empty{min-height:0;margin:0}
@media (pointer:coarse){button{min-height:44px}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;

const head = (title, icon, extra = '') => `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${escapeHtml(title)}</title>
<link rel="icon" href="${icon}">
<style>${STYLE}${extra}</style>`;

// Shared by every page's script: base64url both ways, a JSON post, and an
// error said as a sentence.
const HELPERS = `const u8=(s)=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),(c)=>c.charCodeAt(0));
const b64=(b)=>{let s='';for(const c of new Uint8Array(b))s+=String.fromCharCode(c);return btoa(s).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'')};
const post=(u,o)=>fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(o??{})});
const sentence=(s)=>{s=String(s??'').trim();return s?s[0].toUpperCase()+s.slice(1)+(/[.?!]$/.test(s)?'':'.'):''};
const why=async(r,fallback)=>{const a=await r.json().catch(()=>({}));return sentence(a.error)||fallback};`;

// --------------------------------------------------------------------- gate

const GATE_STYLE = `
body{display:grid;place-items:center;min-height:100vh;min-height:100dvh}
main{width:100%;padding-top:24px}
.stack{display:grid;gap:12px}
.pk{width:100%}
form{display:flex;gap:8px}
form input{flex:1}
.door{display:inline-block;padding:.55rem .9rem;border:1px solid var(--line);border-radius:8px;color:var(--ink);text-decoration:none;font-weight:500;background:var(--card)}
`;

/** The sign-in. `passkey`: offer a passkey (there is one for this address).
 *  `passphrase`: offer the form (false where only a passkey opens the drive
 *  from here). `enter`: the door's sign-in link, when there is a door. */
export function gatePage({ to, enter = null, passkey = false, passphrase = true, icon }) {
  const lead = enter
    ? `<p><a class="door" href="${enter}">Sign in with Marble Drive</a></p>`
    : !passkey && passphrase
      ? '<p>This drive is closed.</p>'
      : '';
  const away = !passphrase
    ? passkey
      ? '<p>Away from its PC, this drive opens with a passkey.</p>'
      : '<p>Away from its PC, this drive opens with a passkey, and none was made for this address. Open it at the address its passkeys were made for, or at the PC.</p>'
    : '';
  return `${head('Marble Drive', icon, GATE_STYLE)}
<main data-to="${escapeHtml(to)}">
<div class="stack">
${lead}${away}${passkey ? '<button type="button" class="primary pk">Sign in with a passkey</button>' : ''}
${passphrase && (passkey || enter) ? '<p>Or use the drive’s passphrase.</p>' : ''}
${passphrase ? `<form><input name="secret" type="password" placeholder="Passphrase" aria-label="Passphrase" autocomplete="current-password"${passkey ? '' : ' autofocus'}><button>Open</button></form>` : ''}
</div>
<p class="err" role="status" aria-live="polite"></p>
</main>
<script>${HELPERS}
const m=document.querySelector('main'),to=m.dataset.to,say=m.querySelector('.err'),f=m.querySelector('form'),k=m.querySelector('.pk');
if(f)f.addEventListener('submit',(e)=>{e.preventDefault();say.textContent='';post('/gate',{secret:f.secret.value}).then(async(r)=>{if(r.ok)return location.replace(to);say.textContent=r.status===401?'That passphrase doesn’t open this drive.':await why(r,'The drive answered '+r.status+'.');f.secret.select()},()=>{say.textContent='Can’t reach the drive.'})});
if(k&&!window.PublicKeyCredential){k.disabled=true;say.textContent='This browser can’t use passkeys.'}
else if(k){let ask;const fresh=()=>{ask=post('/gate/passkey/options').then((r)=>r.ok?r.json():why(r,'').then((w)=>Promise.reject(new Error(w))));ask.catch(()=>{})};fresh();setInterval(fresh,240000);
k.addEventListener('click',async()=>{say.textContent='';k.disabled=true;let o;try{o=await ask;fresh();const c=await navigator.credentials.get({publicKey:{challenge:u8(o.challenge),rpId:o.rpId,userVerification:'required',timeout:o.timeout}});const r=c.response;
const a=await post('/gate/passkey',{challenge:o.challenge,id:c.id,clientDataJSON:b64(r.clientDataJSON),authenticatorData:b64(r.authenticatorData),signature:b64(r.signature)});
if(a.ok)return location.replace(to);const w=await a.json().catch(()=>({}));if(w.unknown&&PublicKeyCredential.signalUnknownCredential)PublicKeyCredential.signalUnknownCredential({rpId:o.rpId,credentialId:c.id}).catch(()=>{});say.textContent=sentence(w.error)||'That passkey didn’t open the drive.'}
catch(e){fresh();if(o&&o.home&&e&&e.name==='SecurityError'){const a=document.createElement('a');a.href=o.home+'/gate?to='+encodeURIComponent(to);a.textContent=o.home.replace('https://','');say.replaceChildren('This browser can’t use the passkey at this address. Sign in at ',a,'.');return}say.textContent=e&&e.name==='NotAllowedError'?'No passkey was used.':sentence(e&&e.message)||'Passkey sign-in didn’t work here.'}finally{k.disabled=false}})}
</script>`;
}

// ----------------------------------------------------------------- passkeys

const KEYS_STYLE = `
.back{display:inline-flex;align-items:center;gap:4px;color:var(--accent);text-decoration:none;margin:0 0 20px -2px;min-height:32px}
.back svg{width:16px;height:16px}
.list{list-style:none;margin:0 0 12px;padding:0;background:var(--card);border:1px solid var(--line);border-radius:12px}
.list li{display:flex;align-items:center;gap:12px;padding:10px 12px 10px 14px}
.list li+li{border-top:1px solid var(--line)}
.list .what{flex:1;min-width:0}
.list b{display:block;font-weight:500;color:var(--ink)}
.list span{display:block;color:var(--faint);font-size:13px;overflow-wrap:anywhere}
.list button.sure{border-color:var(--danger);color:var(--danger)}
.switch{display:flex;width:100%;align-items:center;gap:12px;text-align:left;padding:10px 12px 10px 14px;border-radius:12px;min-height:52px}
.switch .lbl{flex:1;font-weight:500}
.track{flex:none;width:44px;height:26px;border-radius:13px;background:var(--track);position:relative;transition:background-color .15s}
.track::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s}
.switch[aria-checked="true"] .track{background:var(--accent)}
.switch[aria-checked="true"] .track::after{transform:translateX(18px)}
.switch:active{background:var(--card)}
.note{font-size:13px;margin-top:8px}
`;

const BACK = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5"/></svg>';

const when = (iso) => (iso ? `<time datetime="${escapeHtml(iso)}">${escapeHtml(iso.slice(0, 10))}</time>` : '');

/** The owner's page: the passkeys, the switch, and the apps signed in.
 *  `view` is passkeys.view(address); `local` is a request made at the PC. */
export function passkeysPage({ view, local, icon }) {
  const rows = view.passkeys
    .map((p) => `<li data-id="${escapeHtml(p.id)}" data-rp="${escapeHtml(p.rpId)}"><div class="what"><b>${escapeHtml(p.name)}</b><span>${escapeHtml(p.rpId)}${p.also?.length ? `, also ${p.also.map((h) => escapeHtml(h.split('.')[0])).join(' and ')}` : ''} · added ${when(p.made)}${p.used ? ` · used ${when(p.used)}` : ''}</span></div><button type="button" class="rm">Remove</button></li>`)
    .join('');
  const apps = view.apps
    .map((a) => `<li data-app="${escapeHtml(a.id)}"><div class="what"><b>${escapeHtml(a.name)}</b><span>Marble app · signed in ${when(a.made)}${a.used ? ` · used ${when(a.used)}` : ''}</span></div><button type="button" class="out">Sign out</button></li>`)
    .join('');
  const add = view.here.usable
    ? '<button type="button" class="primary add">Add a passkey</button>'
    : '<p class="note">Passkeys can’t be made at an IP address. Open the drive at its https address, or at localhost, to add one.</p>';
  const switchNote = !view.canRequire
    ? '<p class="note">Add a passkey at the drive’s https address to turn this on.</p>'
    : `<p class="note">The passphrase still opens the drive at the PC itself${local ? ', where you are now' : ''}, so a lost phone can’t lock you out. The Marble app needs signing in again with a passkey.</p>`;
  return `${head('Passkeys', icon, KEYS_STYLE)}
<main data-rp="${escapeHtml(view.here.rpId ?? '')}">
<a class="back" href="/">${BACK}Drive</a>
<h1>Passkeys</h1>
<p>${view.passkeys.length ? `Sign in with Face ID, Touch ID or a security key instead of the passphrase.` : 'No passkeys yet. Add one and this drive opens with Face ID, Touch ID or a security key instead of the passphrase.'}</p>
${rows ? `<ul class="list">${rows}</ul>` : ''}
${add}
<h2>Away from this PC</h2>
<button type="button" class="switch req" role="switch" aria-checked="${view.required}"${view.canRequire || view.required ? '' : ' disabled'}><span class="lbl">Only a passkey opens the drive</span><span class="track" aria-hidden="true"></span></button>
${switchNote}
${apps ? `<h2>Signed-in apps</h2><ul class="list">${apps}</ul>` : ''}
<p class="err" role="status" aria-live="polite"></p>
</main>
<script>${HELPERS}
const m=document.querySelector('main'),say=m.querySelector('.err');
const day=(t)=>{const d=new Date(t.dateTime),n=new Date(),a=new Date(n.getFullYear(),n.getMonth(),n.getDate()),b=new Date(d.getFullYear(),d.getMonth(),d.getDate()),k=Math.round((a-b)/864e5);return k===0?'today':k===1?'yesterday':d.toLocaleDateString(undefined,{day:'numeric',month:'short',year:d.getFullYear()===n.getFullYear()?undefined:'numeric'})};
for(const t of m.querySelectorAll('time'))t.textContent=day(t);
const act=async(u,o,b)=>{say.textContent='';if(b)b.disabled=true;try{const r=await post(u,o);if(r.ok)return location.reload();say.textContent=await why(r,'The drive answered '+r.status+'.')}catch{say.textContent='Can’t reach the drive.'}if(b)b.disabled=false};
const add=m.querySelector('.add');
if(add&&!window.PublicKeyCredential){add.disabled=true;say.textContent='This browser can’t make passkeys.'}
else if(add){let ask;const fresh=()=>{ask=post('/gate/passkeys/options').then((r)=>r.ok?r.json():why(r,'').then((w)=>Promise.reject(new Error(w))));ask.catch(()=>{})};fresh();setInterval(fresh,240000);
add.addEventListener('click',async()=>{say.textContent='';add.disabled=true;try{const o=await ask;fresh();
const c=await navigator.credentials.create({publicKey:{...o,challenge:u8(o.challenge),user:{...o.user,id:u8(o.user.id)},excludeCredentials:o.excludeCredentials.map((x)=>({...x,id:u8(x.id)}))}});
const r=c.response;const a=await post('/gate/passkeys',{challenge:o.challenge,clientDataJSON:b64(r.clientDataJSON),attestationObject:b64(r.attestationObject)});
if(a.ok)return location.reload();say.textContent=await why(a,'The passkey wasn’t added.')}
catch(e){fresh();say.textContent=e&&e.name==='InvalidStateError'?'This device already has a passkey for this drive.':e&&e.name==='NotAllowedError'?'No passkey was made.':sentence(e&&e.message)||'A passkey can’t be made here.'}add.disabled=false})}
for(const b of m.querySelectorAll('.rm'))b.addEventListener('click',()=>{if(!b.classList.contains('sure')){b.classList.add('sure');b.textContent='Remove it';setTimeout(()=>{b.classList.remove('sure');b.textContent='Remove'},4000);return}
const li=b.closest('li');if(window.PublicKeyCredential&&PublicKeyCredential.signalUnknownCredential&&li.dataset.rp===m.dataset.rp)PublicKeyCredential.signalUnknownCredential({rpId:li.dataset.rp,credentialId:li.dataset.id}).catch(()=>{});act('/gate/passkeys/remove',{id:li.dataset.id},b)});
for(const b of m.querySelectorAll('.out'))b.addEventListener('click',()=>act('/gate/apps/remove',{id:b.closest('li').dataset.app},b));
const s=m.querySelector('.req');s.addEventListener('click',()=>act('/gate/passkeys/require',{on:s.getAttribute('aria-checked')!=='true'},s));
</script>`;
}

// -------------------------------------------------------------- the app

/** The iPhone app's sign-in, shown in the system's web sheet once the owner is
 *  in. `challenge` is the app's PKCE challenge, already checked. */
export function appPage({ challenge, name, icon }) {
  if (!challenge) {
    return `${head('Marble Drive', icon)}<main><h1>Open this from the Marble app</h1><p>This page signs the Marble app in to your drive. Start from the app’s sign-in, with Sign in with a passkey.</p></main>`;
  }
  return `${head('Sign in the Marble app', icon, '.go{display:grid;gap:10px;margin-top:20px}')}
<main data-challenge="${escapeHtml(challenge)}" data-name="${escapeHtml(name)}">
<h1>Sign in the Marble app?</h1>
<p>The app on ${escapeHtml(name)} will open this drive until you sign it out on the Passkeys page.</p>
<div class="go"><button type="button" class="primary allow">Sign in the app</button><button type="button" class="cancel">Cancel</button></div>
<p class="err" role="status" aria-live="polite"></p>
</main>
<script>${HELPERS}
const m=document.querySelector('main'),say=m.querySelector('.err'),back='marble-drive://signed-in';
m.querySelector('.allow').addEventListener('click',async(e)=>{const b=e.currentTarget;b.disabled=true;say.textContent='';try{const r=await post('/gate/app',{challenge:m.dataset.challenge,name:m.dataset.name});if(!r.ok){say.textContent=await why(r,'The drive answered '+r.status+'.');b.disabled=false;return}
const {code}=await r.json();location.href=back+'?code='+encodeURIComponent(code)}catch{say.textContent='Can’t reach the drive.';b.disabled=false}});
m.querySelector('.cancel').addEventListener('click',()=>{location.href=back+'?error=cancelled'});
</script>`;
}
