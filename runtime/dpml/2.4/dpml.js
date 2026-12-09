/* DPML 2 kit, web half. Source; build.mjs inlines the vocabulary, fitFor,
   expr.mjs, tree.mjs's deriving part and the kit/23 modules into dpml.js, so
   a document carries one script and links nothing.

   What it does: reads pattern elements and records, draws each pattern in the
   form its room allows (page-only data-dp-fit), and turns every gesture into
   a Marble op with its inverse recorded. Everything it draws is transient;
   everything a person changes is filed. It keeps no state of its own: every
   paint starts from the attributes and words in the file. */
(() => {
  if (window.__dpmlKit) return;
  window.__dpmlKit = true;
  const VOCAB = {"VERSION":"2.4","COMPACT_BELOW":600,"PATTERNS":{"app":{"atlas":"app-shell","tag":"dp-app","dims":{"nav":{"values":["sidebar","tabs","none"],"default":"sidebar","names":{"sidebar":"Sidebar","tabs":"Tabs","none":"None"},"fits":{"sidebar":[{"as":"sidebar","needs":760},{"as":"tab-bar","needs":0}],"tabs":[{"as":"tabs","needs":600},{"as":"tab-bar","needs":0}],"none":[{"as":"none","needs":0}]}}},"state":{"current":"look"},"swift":{"sidebar":"NavigationSplitView","tab-bar":"TabView","tabs":"TabView (.sidebarAdaptable)"}},"overview-detail":{"atlas":"overview-detail","tag":"dp-overview-detail","dims":{"open-in":{"values":["side-by-side","push","pop-up","in-place"],"default":"side-by-side","names":{"side-by-side":"Side by side","push":"Push","pop-up":"Pop-up","in-place":"In place"},"fits":{"side-by-side":[{"as":"side-by-side","needs":"overview"},{"as":"dialog","needs":600},{"as":"push","needs":0}],"push":[{"as":"push","needs":0}],"pop-up":[{"as":"dialog","needs":600},{"as":"sheet","needs":0}],"in-place":[{"as":"in-place","needs":0}]}}},"state":{"open":"look"},"swift":{"side-by-side":"NavigationSplitView","push":"NavigationStack + navigationDestination","dialog":".sheet (form sheet)","sheet":".sheet with detents","in-place":"DisclosureGroup"}},"detail":{"atlas":"property-inspector","tag":"dp-detail","dims":{},"attrs":["fields"]},"tabs":{"atlas":"tabs","tag":"dp-tabs","dims":{"style":{"values":["segmented","underline"],"default":"segmented","names":{"segmented":"Segmented","underline":"Underline"},"fits":{"segmented":[{"as":"segmented","needs":"labels"},{"as":"menu","needs":0}],"underline":[{"as":"underline","needs":"labels"},{"as":"menu","needs":0}]}}},"state":{"current":"look"},"swift":{"segmented":"Picker(.segmented)","underline":"Picker(.segmented)","menu":"Picker(.menu)"}},"dashboard":{"atlas":"dashboard","tag":"dp-dashboard","dims":{"arrangement":{"values":["grid","column"],"default":"grid","names":{"grid":"Grid","column":"Column"},"fits":{"grid":[{"as":"grid","needs":600},{"as":"column","needs":0}],"column":[{"as":"column","needs":0}]}}},"swift":{"grid":"LazyVGrid(.adaptive(minimum: 260))","column":"VStack"}},"form":{"atlas":"form","tag":"dp-form","dims":{"labels":{"values":["top","left"],"default":"top","names":{"top":"Above the field","left":"Beside the field"},"fits":{"top":[{"as":"top","needs":0}],"left":[{"as":"left","needs":560},{"as":"top","needs":0}]}},"commit":{"values":["instant"],"default":"instant","names":{"instant":"As you go"},"fits":{"instant":[{"as":"instant","needs":0}]}}},"swift":{"top":"Form","left":"Form + LabeledContent"}},"collection":{"atlas":"browse-collections","tag":"dp-collection","dims":{"view":{"values":["list","task-list","cards","kanban-board","data-table","calendar","timeline","chart","tree","thread","focus","matrix","canvas","pivot","compare","graph","slots","map","player"],"default":"list","names":{"list":"List","task-list":"Checklist","cards":"Cards","kanban-board":"Board","data-table":"Table","calendar":"Calendar","timeline":"Timeline","chart":"Chart","tree":"Tree","thread":"Thread","focus":"One at a time","matrix":"Grid","canvas":"Plan","pivot":"Grid by two","compare":"Compare","graph":"Graph","slots":"Times","map":"Map","player":"Player"},"atlas":{"list":"feed","task-list":"task-list","cards":"card","kanban-board":"kanban-board","data-table":"data-table","calendar":"calendar","timeline":"gantt-timeline","chart":"chart","tree":"tree-view","thread":"chat-thread","focus":"carousel","matrix":"task-list","canvas":"zoomable-canvas","pivot":"pivot-table","compare":"comparison-table","graph":"node-editor","slots":"availability-picker","map":"map-explorer","player":"media-player"},"fits":{"list":[{"as":"list","needs":0}],"task-list":[{"as":"task-list","needs":0}],"cards":[{"as":"cards","needs":0}],"kanban-board":[{"as":"columns","needs":"groups"},{"as":"paged","needs":0}],"data-table":[{"as":"table","needs":"columns"},{"as":"stacked","needs":0}],"calendar":[{"as":"calendar","needs":0}],"timeline":[{"as":"timeline","needs":480},{"as":"lanes","needs":0}],"chart":[{"as":"chart","needs":0}],"tree":[{"as":"tree","needs":0}],"thread":[{"as":"thread","needs":0}],"focus":[{"as":"focus","needs":0}],"matrix":[{"as":"matrix","needs":"days"},{"as":"matrix-week","needs":0}],"canvas":[{"as":"canvas","needs":420},{"as":"placed-list","needs":0}],"pivot":[{"as":"pivot","needs":"cells"},{"as":"pivot-list","needs":0}],"compare":[{"as":"compare","needs":"compare"},{"as":"compare-one","needs":0}],"graph":[{"as":"graph","needs":480},{"as":"graph-list","needs":0}],"slots":[{"as":"slots","needs":512},{"as":"slots-agenda","needs":0}],"map":[{"as":"map","needs":300},{"as":"map-list","needs":0}],"player":[{"as":"player-wide","needs":720},{"as":"player","needs":0}]}},"span":{"values":["month","week","agenda"],"default":"month","names":{"month":"Month","week":"Week","agenda":"Agenda"},"fits":{"month":[{"as":"month","needs":448},{"as":"agenda","needs":0}],"week":[{"as":"week","needs":600},{"as":"agenda","needs":0}],"agenda":[{"as":"agenda","needs":0}]}},"scale":{"values":["day","week","month","all"],"default":"all","names":{"day":"Day","week":"Week","month":"Month","all":"Whole"},"fits":{"day":[{"as":"day","needs":0}],"week":[{"as":"week","needs":0}],"month":[{"as":"month","needs":0}],"all":[{"as":"all","needs":0}]}},"mark":{"values":["bar","line","table"],"default":"bar","names":{"bar":"Bars","line":"Lines","table":"Table"},"fits":{"bar":[{"as":"bar","needs":0}],"line":[{"as":"line","needs":0}],"table":[{"as":"table","needs":0}]}},"density":{"values":["compact","standard","comfortable"],"default":"standard","names":{"compact":"Compact","standard":"Standard","comfortable":"Comfortable"},"fits":{"compact":[{"as":"compact","needs":0}],"standard":[{"as":"standard","needs":0}],"comfortable":[{"as":"comfortable","needs":0}]}},"reorder":{"values":["manual","none"],"default":"manual","names":{"manual":"By hand","none":"Fixed"},"fits":{"manual":[{"as":"manual","needs":0}],"none":[{"as":"none","needs":0}]}}},"attrs":["group-by","sort-by","show","add","removable","empty","field","where","filter","filtered","search","highlight","cover","numbered","date-by","end-by","color-by","start-by","bucket","parent-by","author-by","time-by","me","days","x-by","y-by","w-by","h-by","unit","width","height","background","rows-by","cols-by","summary","unique","derive","log","limit","page-size","page","picked","links-by","context","window","advance","reply-by","resolve-by","on-by","run","at-by","tiles","credit","center","zoom","src-by","now-by","measure","value-by"],"state":{"filtered":"look","page":"look","picked":"look","window":"look","center":"look","zoom":"look"},"viewAttrs":{"calendar":["date-by"],"timeline":["start-by"],"chart":["x"],"tree":["parent-by"],"matrix":["by"],"canvas":["x-by","y-by"],"pivot":["rows-by","cols-by"],"graph":["links-by"],"slots":["start-by"],"map":["at-by"],"player":["src-by"]},"fieldChoices":["group-by","sort-by"],"room":{"boardColumn":236,"boardGap":10,"tableTitle":220,"tableField":120,"tablePad":24,"matrixName":160,"matrixDay":30,"pivotRow":140,"pivotCell":64,"compareRow":140,"compareCol":170},"swift":{"list":"List","task-list":"List + Toggle rows","cards":"LazyVGrid(.adaptive(minimum: 220))","columns":"ScrollView { HStack of column Lists }","paged":"Picker(.segmented) over one column","table":"Table","stacked":"List of cards","calendar":"LazyVGrid of 7 days / agenda List","timeline":"Canvas or GeometryReader bars by lane","lanes":"List by lane","chart":"Swift Charts (BarMark, LineMark)","tree":"OutlineGroup / List(children:)","thread":"ScrollView of bubbles + composer","focus":"one record + toolbar keys","matrix":"Grid of day cells","canvas":"ZStack positioned by fields","compare":"Grid: a label column and a column per record","compare-one":"TabView(.page) of records, differences marked","graph":"Canvas edges under positioned nodes","graph-list":"List with linked chips","slots":"Grid of days by times","slots-agenda":"List by day","map":"MapKit Map with Annotation per record","map-list":"List with coordinates","player":"AVPlayer stage over a reorderable List","player-wide":"HStack: stage and queue"}},"stat":{"atlas":"stat-tile","tag":"dp-stat","dims":{"as":{"values":["tile","bar","ring"],"default":"tile","names":{"tile":"Number","bar":"Bar","ring":"Ring"},"fits":{"tile":[{"as":"tile","needs":0}],"bar":[{"as":"bar","needs":0}],"ring":[{"as":"ring","needs":0}]}}},"attrs":["of","measure","where","format","label","max"],"swift":{"stat":"LabeledContent / Gauge","bar":"ProgressView(value:total:)","ring":"Gauge(.accessoryCircularCapacity)"}},"value":{"atlas":"stat-tile","tag":"dp-value","dims":{},"attrs":["of","measure","where","format"]},"island":{"atlas":null,"tag":"dp-island","dims":{},"attrs":["alt"],"swift":{"island":"WKWebView, or the alt text"}},"view":{"atlas":"coordinated-views","tag":"dp-view","dims":{},"attrs":["of"],"borrows":"collection"},"action":{"atlas":"bulk-actions","tag":"dp-action","dims":{},"attrs":["label","set","remove","confirm","shortcut","for","where","run","of","add","with","says"]},"steps":{"atlas":"wizard","tag":"dp-steps","dims":{"style":{"values":["numbered","bar"],"default":"numbered","names":{"numbered":"Numbered","bar":"Bar"},"fits":{"numbered":[{"as":"numbered","needs":480},{"as":"bar","needs":0}],"bar":[{"as":"bar","needs":0}]}}},"state":{"current":"file"},"swift":{"numbered":"step header + NavigationStack","bar":"ProgressView + title"}},"document":{"atlas":"document-editor","tag":"dp-document","dims":{"size":{"values":["small","standard","large"],"default":"standard","names":{"small":"Small","standard":"Standard","large":"Large"},"fits":{"small":[{"as":"small","needs":0}],"standard":[{"as":"standard","needs":0}],"large":[{"as":"large","needs":0}]}},"line":{"values":["narrow","standard","wide"],"default":"standard","names":{"narrow":"Narrow","standard":"Standard","wide":"Wide"},"fits":{"narrow":[{"as":"narrow","needs":0}],"standard":[{"as":"standard","needs":0}],"wide":[{"as":"wide","needs":640},{"as":"standard","needs":0}]}}},"attrs":["read","at"],"state":{"at":"look"},"swift":{"document":"TextEditor per block (AttributedString)","read":"ScrollView of Text, scrollPosition kept"}},"contents":{"atlas":"contextual-help","tag":"dp-contents","dims":{},"attrs":["for"],"swift":{"contents":"List of headings, scrollTo on press"}},"picture":{"atlas":"card","tag":"dp-picture","dims":{},"attrs":[],"swift":{"picture":"Canvas drawing the SVG subset"}},"sheet":{"atlas":"spreadsheet","tag":"dp-sheet","dims":{},"attrs":["cols","rows","head","widths"],"swift":{"sheet":"ScrollView([.horizontal, .vertical]) { Grid }"}},"cell":{"atlas":"spreadsheet","tag":"dp-cell","dims":{},"attrs":["at","calc"]},"banner":{"atlas":"banner","tag":"dp-banner","dims":{"tone":{"values":["note","good","warn","bad"],"default":"note","names":{"note":"Note","good":"Good","warn":"Warning","bad":"Problem"},"fits":{"note":[{"as":"note","needs":0}],"good":[{"as":"good","needs":0}],"warn":[{"as":"warn","needs":0}],"bad":[{"as":"bad","needs":0}]}}},"attrs":["dismiss","dismissed"],"state":{"dismissed":"look"},"swift":{"banner":"a tinted row with its words and actions"}},"tour":{"atlas":"onboarding-tour","tag":"dp-tour","dims":{},"attrs":["seen"],"state":{"seen":"look"},"swift":{"tour":".popoverTip (TipKit-like) in order"}},"tip":{"atlas":"onboarding-tour","tag":"dp-tip","dims":{},"attrs":["for","label"]},"suggest":{"atlas":"suggestion-chips","tag":"dp-suggest","dims":{},"attrs":["for","send"],"swift":{"suggest":"ScrollView(.horizontal) of Buttons"}},"rule":{"atlas":"form","tag":"dp-rule","dims":{},"attrs":["test","says","for","refuse"]}},"FIELD_TYPES":["text","long-text","choice","toggle","person","date","number","money","url","image","datetime","time","email","tags","color","range","rating","dates","ref","refs","records","month","referrers","place","code","file","audio","video","reactions","anchor"],"GROUPABLE":["choice","person","ref","date","datetime","toggle"],"ALIASES":{"dp-collection":{"x":"x-by","y":"measure","by":"date-by","value":"value-by"},"dp-view":{"x":"x-by","y":"measure","by":"date-by","value":"value-by"},"dp-action":{"key":"shortcut"},"dp-document":{"measure":"line"}}};
  const PATTERNS = VOCAB.PATTERNS;
function fitFor(patternKey, dim, value, width, ctx = {}) {
  const p = PATTERNS[patternKey];
  const d = p?.dims?.[dim];
  const fits = d?.fits?.[value];
  if (!fits) return value;
  for (const f of fits) {
    let need = f.needs;
    if (need === 'groups') need = (ctx.groups || 1) * (p.room.boardColumn + p.room.boardGap);
    if (need === 'columns') need = p.room.tableTitle + (ctx.columns || 0) * p.room.tableField + p.room.tablePad;
    if (need === 'labels') need = ctx.labels || 0;
    if (need === 'overview') need = Math.max(720, (ctx.overview || 0) + 376);
    if (need === 'days') need = p.room.matrixName + (ctx.days || 14) * p.room.matrixDay;
    if (need === 'cells') need = p.room.pivotRow + (ctx.cols || 1) * p.room.pivotCell;
    if (need === 'compare') need = p.room.compareRow + (ctx.picked || 3) * p.room.compareCol;
    if (width >= need) return f.as;
  }
  return fits[fits.length - 1].as;
}
// DPML expressions: the one small language behind `calc` (a value worked out
// from a record or the page), `when` (show a part only while it holds) and
// `where` (which records count). Both kits run this same grammar; the web kit
// inlines this file, and the Swift kit ports it and is checked against it.
//
//   status = done and owner != "Ada Kim"        comparisons, and / or / not, !field
//   qty * price                                 arithmetic on a record's numbers
//   sum(options.price where picked)             sum count avg min max over nested records
//   count(#buy where !got) = 0                  …or over a collection on the page
//   contacted < today - 14                      dates: today, date ± days, date - date = days
//   amount * parent.servings / parent.base      a nested record reads its parent's fields
//   streak(done)   round(x, 2)   if(c, a, b)    a few functions
//   who = me   opened < now                     2.3: the person using the app; the time now
//   overlap(tags, #recipes.open.tags)           2.3: likeness; contains, distance, minutes
//   sum(B2:B9) * C1                             2.3: in a dp-sheet, cells and ranges by A1
//
// A bare word that is not a field is a literal, so the old where spelling
// (`status=done !got`, terms joined by spaces) is still an expression.

const DAY = 86400000;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}(T[\d:]+)?$/.test(s);
const dayOf = (s) => Math.floor(Date.parse(s.slice(0, 10) + 'T00:00:00Z') / DAY);
const isoOf = (d) => new Date(d * DAY).toISOString().slice(0, 10);
const todayDay = () => { const n = new Date(); return Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / DAY); };
// 2.3: a datetime also knows its minute (minutes since 1970-01-01T00:00, read
// as written, with no zone), so two times on one day compare by the clock.
const minOf = (s) => { const m = String(s).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/); return m ? dayOf(m[1]) * 1440 + +m[2] * 60 + +m[3] : null; };
const pad2 = (n) => String(n).padStart(2, '0');
// Tests pin the clock with globalThis.__dpNow = 'YYYY-MM-DDTHH:MM'.
const nowIso = () => { if (globalThis.__dpNow) return globalThis.__dpNow; const n = new Date(); return `${n.getFullYear()}-${pad2(n.getMonth() + 1)}-${pad2(n.getDate())}T${pad2(n.getHours())}:${pad2(n.getMinutes())}`; };
const dateVal = (iso) => { const v = { day: dayOf(iso), iso }; const t = minOf(iso); if (t !== null) v.t = t; return v; };
const CELL = /^[A-Z]{1,3}\d+$/;
const RANGE = /^[A-Z]{1,3}\d+:[A-Z]{1,3}\d+$/;

class ExprError extends Error {}

// ---------------------------------------------------------------- reading
function lex(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const two = src.slice(i, i + 2);
    if (['!=', '<=', '>=', '=='].includes(two)) { out.push({ t: 'op', v: two === '==' ? '=' : two }); i += 2; continue; }
    if ('=<>+-*/%(),!'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j++;
      if (j >= src.length) throw new ExprError('a quote is not closed');
      out.push({ t: 'str', v: src.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    // A date written plainly is one word, not a subtraction.
    const d = src.slice(i).match(/^\d{4}-\d{2}-\d{2}(T[\d:]+)?/);
    if (d) { out.push({ t: 'str', v: d[0] }); i += d[0].length; continue; }
    // A range of cells (B2:B9) is one word.
    const rg = src.slice(i).match(/^[A-Za-z]{1,3}\d+:[A-Za-z]{1,3}\d+/);
    if (rg) { out.push({ t: 'word', v: rg[0].toUpperCase() }); i += rg[0].length; continue; }
    // A cell before a minus is a cell, not the start of a hyphenated word: B2-C2.
    const cl = src.slice(i).match(/^[A-Z]{1,3}\d+(?=-)/);
    if (cl) { out.push({ t: 'word', v: cl[0] }); i += cl[0].length; continue; }
    const n = src.slice(i).match(/^\d+(\.\d+)?/);
    if (n) { out.push({ t: 'num', v: parseFloat(n[0]) }); i += n[0].length; continue; }
    const w = src.slice(i).match(/^#?[A-Za-z_][\w-]*(\.[A-Za-z_][\w-]*)*/);
    if (w) { out.push({ t: 'word', v: w[0] }); i += w[0].length; continue; }
    throw new ExprError(`"${c}" cannot start a word here`);
  }
  return out;
}

const AGG = new Set(['sum', 'count', 'avg', 'min', 'max', 'share']);
const FN = new Set(['round', 'abs', 'if', 'streak', 'len', 'days', 'floor', 'ceil', 'has', 'month',
  // 2.3
  'overlap', 'contains', 'distance', 'minutes', 'initials', 'upper', 'lower']);

function parse(src) {
  const toks = lex(String(src ?? ''));
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v) => peek()?.t === 'op' && peek().v === v;
  const isWord = (v) => peek()?.t === 'word' && peek().v === v;
  const take = () => toks[p++];
  const expect = (v) => { if (!isOp(v)) throw new ExprError(`expected "${v}"`); p++; };
  // Terms side by side with no operator between them are joined by and, so
  // `status=done !got` reads as it always did.
  const startsTerm = () => { const t = peek(); return t && (t.t !== 'op' || t.v === '(' || t.v === '!' || t.v === '-') && !(t.t === 'word' && ['and', 'or', 'where'].includes(t.v)); };
  function or() { let l = and(); while (isWord('or')) { take(); l = { k: 'or', l, r: and() }; } return l; }
  function and() {
    let l = not();
    for (;;) {
      if (isWord('and')) { take(); l = { k: 'and', l, r: not() }; continue; }
      if (startsTerm()) { l = { k: 'and', l, r: not() }; continue; }
      return l;
    }
  }
  function not() { if (isWord('not') || isOp('!')) { take(); return { k: 'not', e: not() }; } return cmp(); }
  function cmp() {
    const l = add();
    const t = peek();
    if (t?.t === 'op' && ['=', '!=', '<', '>', '<=', '>='].includes(t.v)) { take(); return { k: 'cmp', op: t.v, l, r: add() }; }
    return l;
  }
  function add() { let l = mul(); while (isOp('+') || isOp('-')) { const op = take().v; l = { k: 'bin', op, l, r: mul() }; } return l; }
  function mul() { let l = unary(); while (isOp('*') || isOp('/') || isOp('%')) { const op = take().v; l = { k: 'bin', op, l, r: unary() }; } return l; }
  function unary() { if (isOp('-')) { take(); return { k: 'neg', e: unary() }; } return primary(); }
  function primary() {
    const t = take();
    if (!t) throw new ExprError('the expression ends too soon');
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'str') return { k: 'str', v: t.v };
    if (t.t === 'op' && t.v === '(') { const e = or(); expect(')'); return e; }
    if (t.t === 'word') {
      if (t.v === 'today') return { k: 'today' };
      if (t.v === 'now') return { k: 'now' };
      if (t.v === 'me') return { k: 'me' };
      if (t.v === 'true' || t.v === 'false') return { k: 'bool', v: t.v === 'true' };
      if (isOp('(') && !AGG.has(t.v) && !FN.has(t.v)) throw new ExprError(`there is no function called ${t.v}`);
      if (isOp('(') && (AGG.has(t.v) || FN.has(t.v))) {
        take();
        if (AGG.has(t.v)) {
          const path = take();
          if (!path || path.t !== 'word') throw new ExprError(`${t.v}( needs a collection or nested records`);
          let where = null;
          if (isWord('where')) { take(); where = or(); }
          expect(')');
          return { k: 'agg', fn: t.v, path: path.v, where };
        }
        const args = [];
        if (!isOp(')')) { args.push(or()); while (isOp(',')) { take(); args.push(or()); } }
        expect(')');
        return { k: 'fn', fn: t.v, args };
      }
      return { k: 'name', v: t.v };
    }
    throw new ExprError(`"${t.v}" is out of place`);
  }
  const e = or();
  if (p < toks.length) throw new ExprError(`"${toks[p].v}" is out of place`);
  return e;
}

// ---------------------------------------------------------------- working out
// A scope answers names. `rec` is a record ({ a, t, sub, fields }); `parent`
// its parent's scope; `page(id)` finds a collection ({ items, fields }) or a
// form value by id; `fields(rec)` gives a record's schema.
const num = (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'object' && 'day' in v ? v.day : typeof v === 'boolean' ? (v ? 1 : 0) : isNaN(+v) ? null : +v);
const asVal = (raw, type) => {
  if (raw === undefined) return null;
  // An attribute that is present and empty, with no type to say otherwise,
  // is a flag that is on.
  if (raw === '' && type === undefined) return true;
  if (type === 'toggle') return raw !== null;
  if (raw === null) return null;
  if (type === 'date' || type === 'datetime' || (typeof raw === 'string' && isDate(raw) && type !== 'text')) return dateVal(raw);
  if (['number', 'money', 'range', 'rating'].includes(type)) return raw === '' ? null : +raw;
  return raw;
};

function scopeOf(rec, { parent = null, page = () => null, calcs = null } = {}) {
  return { rec, parent, page, calcs };
}

function lookup(scope, name) {
  // In a dp-sheet, B2 is a cell's value.
  if (scope.sheet && /^[A-Za-z]{1,3}\d+$/.test(name)) return scope.sheet.cell(name.toUpperCase());
  if (name.startsWith('#')) {
    const [id, ...rest] = name.slice(1).split('.');
    const target = scope.page(id);
    if (!target) return null;
    if (target.value !== undefined && !rest.length) return asVal(target.value, target.type);
    // #budget.B9 is a cell of the sheet with that id.
    if (target.sheet) return rest.length && CELL.test(rest[0]) ? target.sheet.cell(rest[0]) : null;
    // #files.open is the record open in that collection's detail; its fields
    // read as #files.open.key, #files.open.title.
    if (rest[0] === 'open') {
      const rec = (target.items || []).find((r) => r.id && r.id === target.open) || null;
      if (!rec) return null;
      const s2 = { rec: withTypes(rec, target.fields), parent: null, page: scope.page, calcs: target.calcs || null };
      return rest.length > 1 ? lookup(s2, rest.slice(1).join('.')) : (rec.key ?? rec.id);
    }
    return { collection: target, path: rest };
  }
  const parts = name.split('.');
  let s = scope;
  // parent.x reads the parent record; a field may itself be called parent.
  while (parts[0] === 'parent' && parts.length > 1 && s) { s = s.parent; parts.shift(); }
  if (!s || !s.rec) return { literal: name };
  const rec = s.rec;
  const f = parts[0];
  // 2.3: a ref reads the record it names: payer.title, book.author.
  if (parts.length > 1 && rec.refOf && rec.refOf[f] && rec.a && rec.a[f]) {
    const target = s.page(rec.refOf[f]);
    const k = String(rec.a[f]).trim().split(/\s+/)[0];
    const r2 = (target?.items || []).find((r) => r.key === k || r.id === k);
    if (!r2) return null;
    return lookup({ rec: withTypes(r2, target.fields), parent: null, page: s.page, calcs: target.calcs || null }, parts.slice(1).join('.'));
  }
  if (f === 'key' && parts.length === 1 && !(rec.types && 'key' in rec.types)) return rec.key ?? rec.id ?? null;
  const type = rec.types?.[f];
  if (rec.sub && f in rec.sub) return { collection: rec.sub[f], path: parts.slice(1), scope: s };
  if (s.calcs && s.calcs[f]) return s.calcs[f](s);
  if (type !== undefined || f in (rec.a || {}) || f in (rec.t || {})) {
    if (type === 'toggle') return f in (rec.a || {});
    if (f in (rec.a || {})) return asVal(rec.a[f], type);
    if (rec.t && f in rec.t) return rec.t[f].text;
    return null;
  }
  return { literal: name };
}

function value(scope, node) {
  switch (node.k) {
    case 'num': return node.v;
    case 'bool': return node.v;
    case 'str': return isDate(node.v) ? dateVal(node.v) : node.v;
    case 'today': { if (globalThis.__dpNow) return { day: dayOf(globalThis.__dpNow), iso: globalThis.__dpNow.slice(0, 10) }; const d = todayDay(); return { day: d, iso: isoOf(d) }; }
    case 'now': return dateVal(nowIso());
    case 'me': { const m = scope.page ? scope.page('@me') : null; return m && m.value ? m.value : null; }
    case 'name': {
      const v = lookup(scope, node.v);
      if (v && typeof v === 'object' && 'literal' in v) return v.literal;
      if (v && typeof v === 'object' && 'collection' in v) return v;
      return v;
    }
    case 'neg': { const v = num(value(scope, node.e)); return v === null ? null : -v; }
    case 'not': return !truthy(value(scope, node.e));
    case 'and': return truthy(value(scope, node.l)) && truthy(value(scope, node.r));
    case 'or': return truthy(value(scope, node.l)) || truthy(value(scope, node.r));
    case 'bin': {
      const L = value(scope, node.l), R = value(scope, node.r);
      const ld = L && typeof L === 'object' && 'day' in L, rd = R && typeof R === 'object' && 'day' in R;
      if (ld && rd && node.op === '-') return L.day - R.day;
      if (ld && !rd && (node.op === '+' || node.op === '-')) {
        const n = (node.op === '+' ? 1 : -1) * (num(R) || 0);
        const d = L.day + n;
        // A datetime keeps its time of day; whole days only move the date.
        if (L.t !== undefined && Number.isInteger(n)) { const iso = isoOf(d) + L.iso.slice(10); return { day: d, iso, t: L.t + n * 1440 }; }
        return { day: d, iso: isoOf(d) };
      }
      // 2.3: + joins words when either side is words.
      if (node.op === '+' && ((typeof L === 'string' && L !== '' && isNaN(+L)) || (typeof R === 'string' && R !== '' && isNaN(+R)))) {
        const w = (x) => (x === null || x === undefined ? '' : typeof x === 'object' && 'iso' in x ? x.iso : String(x));
        return w(L) + w(R);
      }
      const a = num(L), b = num(R);
      if (a === null || b === null) return null;
      if (node.op === '+') return a + b;
      if (node.op === '-') return a - b;
      if (node.op === '*') return a * b;
      if (node.op === '/') return b === 0 ? null : a / b;
      if (node.op === '%') return b === 0 ? null : a % b;
      return null;
    }
    case 'cmp': {
      const L = value(scope, node.l), R = value(scope, node.r);
      // 2.3: while nobody has said who they are, nothing is theirs.
      if ((node.l.k === 'me' && L === null) || (node.r.k === 'me' && R === null)) return node.op === '!=';
      const ld = L && typeof L === 'object' && 'day' in L, rd = R && typeof R === 'object' && 'day' in R;
      let a = L, b = R;
      if (ld && rd && L.t !== undefined && R.t !== undefined) { a = L.t; b = R.t; }
      else if (ld || rd) { a = ld ? L.day : num(L); b = rd ? R.day : num(R); }
      else if (typeof L === 'number' || typeof R === 'number') { a = num(L); b = num(R); }
      else if (typeof L === 'boolean' || typeof R === 'boolean') { a = truthy(L); b = truthy(R); }
      else { a = L === null || L === undefined ? '' : String(L); b = R === null || R === undefined ? '' : String(R); }
      if (node.op === '=') return a === b;
      if (node.op === '!=') return a !== b;
      if (a === null || b === null) return false;
      if (node.op === '<') return a < b;
      if (node.op === '>') return a > b;
      if (node.op === '<=') return a <= b;
      if (node.op === '>=') return a >= b;
      return false;
    }
    case 'agg': {
      // In a dp-sheet, an aggregate takes a cell or a range.
      if (scope.sheet && (RANGE.test(node.path) || /^[A-Za-z]{1,3}\d+$/.test(node.path))) {
        const vals = scope.sheet.range(node.path.toUpperCase());
        const nums = vals.map(num).filter((n) => n !== null);
        if (node.fn === 'count') return vals.filter((v) => v !== null && v !== '').length;
        if (node.fn === 'sum') return nums.reduce((t, n) => t + n, 0);
        if (!nums.length) return null;
        if (node.fn === 'avg') return nums.reduce((t, n) => t + n, 0) / nums.length;
        if (node.fn === 'min') return Math.min(...nums);
        if (node.fn === 'max') return Math.max(...nums);
        return null;
      }
      const target = lookup(scope, node.path);
      if (!target || typeof target !== 'object' || !('collection' in target)) return node.fn === 'count' || node.fn === 'sum' ? 0 : null;
      const col = target.collection;
      const field = target.path[0];
      const owner = target.scope || scope;
      // Inside the aggregate, parent is the record the value is worked out for
      // (the one holding nested records, or the row asking about a collection).
      const rows = (col.items || []).map((r) => ({ r, s: { rec: withTypes(r, col.fields), parent: owner.rec ? owner : null, page: scope.page, calcs: col.calcs || null } }));
      const hit = node.where ? rows.filter(({ s }) => truthy(value(s, node.where))) : rows;
      if (node.fn === 'count') return field ? hit.filter(({ s }) => truthy(lookup(s, field))).length : hit.length;
      if (node.fn === 'share') return rows.length ? (hit.length / rows.length) * 100 : 0;
      const nums = hit.map(({ s }) => num(field ? lookup(s, field) : null)).filter((n) => n !== null);
      if (node.fn === 'sum') return nums.reduce((t, n) => t + n, 0);
      if (!nums.length) return null;
      if (node.fn === 'avg') return nums.reduce((t, n) => t + n, 0) / nums.length;
      if (node.fn === 'min') return Math.min(...nums);
      if (node.fn === 'max') return Math.max(...nums);
      return null;
    }
    case 'fn': {
      const args = node.args.map((a) => value(scope, a));
      if (node.fn === 'if') return truthy(args[0]) ? args[1] : args[2];
      if (node.fn === 'round') { const x = num(args[0]); const n = num(args[1]) || 0; return x === null ? null : Math.round(x * 10 ** n) / 10 ** n; }
      if (node.fn === 'floor') { const x = num(args[0]); return x === null ? null : Math.floor(x); }
      if (node.fn === 'ceil') { const x = num(args[0]); return x === null ? null : Math.ceil(x); }
      if (node.fn === 'abs') { const x = num(args[0]); return x === null ? null : Math.abs(x); }
      if (node.fn === 'len') return args[0] === null || args[0] === undefined ? 0 : String(args[0]).trim().split(/\s+/).filter(Boolean).length;
      // has(tags, value): a tags, refs or dates field holds that value.
      if (node.fn === 'has') { const raw = node.args[0].k === 'name' ? rawOf(scope, node.args[0].v) : args[0]; const want = args[1] && typeof args[1] === 'object' && 'iso' in args[1] ? args[1].iso : args[1]; return String(raw ?? '').split(/\s+/).includes(String(want ?? '')); }
      // month(date): the date's month as YYYY-MM, to compare with a month field.
      if (node.fn === 'month') { const v = args[0]; const iso = v && typeof v === 'object' && 'iso' in v ? v.iso : String(v ?? ''); return iso.slice(0, 7) || null; }
      if (node.fn === 'days') { const v = args[0]; const today = globalThis.__dpNow ? dayOf(globalThis.__dpNow) : todayDay(); return v && typeof v === 'object' && 'day' in v ? v.day - today : null; }
      // 2.3
      if (node.fn === 'overlap') {
        const list = (i) => { const raw = node.args[i].k === 'name' && !node.args[i].v.startsWith('#') ? rawOf(scope, node.args[i].v) ?? args[i] : args[i]; const v = raw && typeof raw === 'object' && 'iso' in raw ? raw.iso : raw; return String(v ?? '').toLowerCase().split(/\s+/).filter(Boolean); };
        const b = new Set(list(1));
        return [...new Set(list(0))].filter((x) => b.has(x)).length;
      }
      if (node.fn === 'contains') return String(args[0] ?? '').toLowerCase().includes(String(args[1] ?? '').toLowerCase());
      if (node.fn === 'distance') {
        const pt = (v) => { const m = String(v ?? '').split(',').map((x) => +x); return m.length === 2 && m.every((x) => !isNaN(x)) ? m : null; };
        const a = pt(args[0]), b = pt(args[1]);
        if (!a || !b) return null;
        const r = Math.PI / 180;
        const h = Math.sin(((b[0] - a[0]) * r) / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(((b[1] - a[1]) * r) / 2) ** 2;
        return Math.round(2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h))) * 1000) / 1000;
      }
      if (node.fn === 'minutes') {
        const v = args[0];
        if (v && typeof v === 'object' && 't' in v) return v.t;
        const m = String(v && typeof v === 'object' && 'iso' in v ? v.iso : v ?? '').match(/^(\d{2}):(\d{2})/);
        return m ? +m[1] * 60 + +m[2] : null;
      }
      if (node.fn === 'initials') return String(args[0] ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('');
      if (node.fn === 'upper') return String(args[0] ?? '').toUpperCase();
      if (node.fn === 'lower') return String(args[0] ?? '').toLowerCase();
      if (node.fn === 'streak') {
        // A dates field: the run of consecutive days ending today (or
        // yesterday, so a streak is not lost before today is ticked).
        const set = new Set(String((node.args[0].k === 'name' ? rawOf(scope, node.args[0].v) : args[0]) || '').split(/\s+/).filter(isDate).map(dayOf));
        let d = todayDay(); if (!set.has(d)) d -= 1;
        let n = 0; while (set.has(d)) { n++; d--; }
        return n;
      }
      return null;
    }
  }
  return null;
}
function rawOf(scope, name) { return scope.rec?.a?.[name] ?? null; }
function withTypes(r, fields) {
  if (r.types || !fields) return r;
  const types = {};
  const refOf = {};
  for (const f of fields) { types[f.name] = f.type; if (f.type === 'ref' || f.type === 'refs') refOf[f.name] = String(f.a?.of || '').replace(/^#/, ''); }
  return { ...r, types, refOf };
}
const truthy = (v) => v !== null && v !== undefined && v !== false && v !== 0 && v !== '' && !(typeof v === 'object' && 'collection' in v && !(v.collection.items || []).length);

function evaluate(src, scope) {
  const ast = typeof src === 'string' ? parse(src) : src;
  return value(scope, ast);
}
const display = (v) => (v && typeof v === 'object' && 'day' in v ? v.iso : v);


const parseExpr = parse;
// ---------------------------------------------------------------- deriving

// A collection as the expression engine reads it: each record knows its
// fields' types, its nested records (with theirs), and how to work out its
// calc fields. Built the same way for a top-level collection and a nested one.
const calcsOf = (fields) => {
  const out = {};
  for (const f of fields || []) if (f.a?.calc) { try { const ast = parseExpr(f.a.calc); out[f.name] = (s) => evaluate(ast, s); } catch { /* the validator says why */ } }
  return out;
};
function modelOf(fields = [], items = [], nested = false) {
  const types = Object.fromEntries(fields.map((f) => [f.name, f.type]));
  // Where each ref field points, so payer.title can read the record it names.
  const refOf = Object.fromEntries(fields.filter((f) => f.type === 'ref' || f.type === 'refs').map((f) => [f.name, String(f.a?.of || '').replace(/^#/, '')]));
  const recs = fields.filter((f) => f.type === 'records');
  return {
    nested, fields, calcs: calcsOf(fields),
    items: items.map((it) => {
      const sub = Object.fromEntries(recs.map((f) => [f.name, modelOf(f.fields || [], it.sub?.[f.name]?.items || [], true)]));
      // A group's records (derive="group(…)") answer to `records`.
      if (it.__records) sub.records = modelOf(it.__records.fields || [], it.__records.items || []);
      return { ...it, types, refOf, sub };
    }),
  };
}
// The page's collections and form values by id, for `#id` in an expression.
function pageOf(tree) {
  const byId = new Map();
  const derived = [];
  const sheets = [];
  const page = (id) => (id === '@me' ? { value: tree.root?.a?.me ?? (typeof globalThis !== 'undefined' ? globalThis.__dpMe ?? null : null) } : byId.get(id) || null);
  const walk = (n) => {
    if (!n) return;
    if (n.k === 'collection' && n.a?.id && n.a.derive) derived.push(n);
    else if (n.k === 'collection' && n.a?.id) byId.set(n.a.id, { ...modelOf(n.fields, n.items), open: n.__open || null });
    if (n.k === 'sheet' && n.a?.id) sheets.push(n);
    if (n.k === 'overview-detail' && n.a?.open) for (const c of n.c || []) if (c.k === 'collection') c.__open = n.a.open;
    // A form field answers to its id, or to its name when no element has that id.
    if (n.k === 'field' && (n.a?.id || n.a?.name)) {
      const v = { value: n.a.type === 'toggle' ? (n.a.value !== undefined ? '' : null) : n.a.value, type: n.a.type };
      if (n.a.id) byId.set(n.a.id, v);
      if (n.a.name && !byId.has(n.a.name)) byId.set(n.a.name, v);
    }
    (n.c || []).forEach(walk);
  };
  walk(tree.root);
  // Derived collections come after the ones they read, in the file's order.
  for (const n of derived) byId.set(n.a.id, { ...modelOf(n.fields, deriveItems(n.a.derive, n.fields, page)), open: null, derived: true });
  for (const n of sheets) byId.set(n.a.id, { sheet: sheetOf(n.cells, page) });
  return page;
}

// ------------------------------------------------ 2.3: records worked out from records
// derive="group(#col, field)", "settle(#col, field)", "slots(#col, start, end, from, to, minutes, days)".
// Each gives records in readItem's shape ({ key, a, t, img, sub }), never written.
function parseDerive(src) {
  const m = String(src || '').trim().match(/^(group|settle|slots)\((.*)\)$/s);
  if (!m) return null;
  const args = m[2].split(',').map((x) => x.trim().replace(/^["']|["']$/g, ''));
  return { fn: m[1], args };
}
const rawField = (it, name) => (it.a && name in it.a ? it.a[name] : it.t?.[name]?.text ?? null);
const fieldNum = (src, it, name) => {
  const s = scopeOf({ ...it, types: Object.fromEntries((src.fields || []).map((f) => [f.name, f.type])) }, { page: src.__page, calcs: src.calcs });
  const v = evaluate(name, s);
  return v === null || v === undefined || v === '' || isNaN(+v) ? 0 : +v;
};
function deriveItems(src, fields, page) {
  const d = parseDerive(src);
  if (!d) return [];
  const col = page(String(d.args[0] || '').replace(/^#/, ''));
  if (!col || !col.items) return [];
  col.__page = page;
  if (d.fn === 'group') {
    const field = d.args[1];
    const f = (col.fields || []).find((x) => x.name === field);
    const multi = f && ['tags', 'refs', 'dates'].includes(f.type);
    const groups = new Map();
    if (f?.options) for (const o of f.options) groups.set(o.value, []);
    for (const it of col.items) {
      const raw = rawField(it, field);
      const vals = raw === null || raw === undefined ? [''] : multi ? String(raw).split(/\s+/).filter(Boolean) : [f?.type === 'toggle' ? 'on' : String(raw)];
      for (const v of vals) { if (!groups.has(v)) groups.set(v, []); groups.get(v).push(it); }
    }
    return [...groups].filter(([v, its]) => v !== '' || its.length).map(([v, its]) => ({
      key: v || 'none', a: { value: v, count: String(its.length) }, t: {}, img: {},
      sub: { records: { items: its } }, __records: { fields: col.fields, items: its },
    }));
  }
  if (d.fn === 'settle') {
    const field = d.args[1];
    const bal = col.items.map((it) => ({ k: it.key ?? it.id, v: Math.round(fieldNum(col, it, field) * 100) }));
    const owed = bal.filter((b) => b.v > 0).sort((a, b) => b.v - a.v);
    const owes = bal.filter((b) => b.v < 0).map((b) => ({ ...b, v: -b.v })).sort((a, b) => b.v - a.v);
    const out = [];
    let i = 0, j = 0;
    while (i < owes.length && j < owed.length) {
      const x = Math.min(owes[i].v, owed[j].v);
      if (x > 0) out.push({ key: `${owes[i].k}-${owed[j].k}`, a: { from: owes[i].k, to: owed[j].k, amount: String(x / 100) }, t: {}, img: {} });
      owes[i].v -= x; owed[j].v -= x;
      if (owes[i].v === 0) i++;
      if (owed[j].v === 0) j++;
    }
    return out;
  }
  if (d.fn === 'slots') {
    const [, sf, ef, from = '09:00', to = '17:00', step = '30', days = '7'] = d.args;
    const mins = (hm) => { const m = String(hm).match(/^(\d{1,2}):(\d{2})$/); return m ? +m[1] * 60 + +m[2] : null; };
    const a0 = mins(from), a1 = mins(to), st = Math.max(5, +step || 30), n = Math.max(1, Math.min(31, +days || 7));
    const nowT = minOf(nowIso());
    const taken = col.items.map((it) => { const s = minOf(rawField(it, sf) || ''); const e = minOf(rawField(it, ef) || '') ?? (s === null ? null : s + st); return [s, e]; }).filter(([s]) => s !== null);
    const day0 = dayOf(nowIso());
    const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const out = [];
    for (let k = 0; k < n; k++) {
      const day = day0 + k;
      for (let m = a0; m !== null && a1 !== null && m + st <= a1; m += st) {
        const s = day * 1440 + m, e = s + st;
        if (s < nowT) continue;
        if (taken.some(([ts, te]) => ts < e && te > s)) continue;
        const iso = isoOf(day);
        out.push({ key: `${iso}T${hm(m)}`, a: { start: `${iso}T${hm(m)}`, end: `${iso}T${hm(m + st)}` }, t: {}, img: {} });
      }
    }
    return out;
  }
  return [];
}

// ------------------------------------------------ 2.3: a dp-sheet's cells
// Cells by A1: words (a number when they read as one) or a calc over cells and
// ranges. A cell that reads itself, through any path, is an error, not a loop.
const colNum = (s) => [...s].reduce((t, ch) => t * 26 + ch.charCodeAt(0) - 64, 0);
const colName = (n) => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const splitA1 = (a1) => { const m = String(a1).match(/^([A-Z]{1,3})(\d+)$/); return m ? [colNum(m[1]), +m[2]] : null; };
function sheetOf(cells, page = () => null) {
  // Two cells at one address (two writers typed into an empty cell at once):
  // the first in the file is the cell, on every kit.
  const byAt = new Map();
  for (const c of cells) if (!byAt.has(c.at)) byAt.set(c.at, c);
  const memo = new Map();
  const busy = new Set();
  const sheet = {
    cell(at) {
      if (memo.has(at)) return memo.get(at);
      const c = byAt.get(at);
      let v = null;
      if (c && c.calc !== undefined) {
        if (busy.has(at)) return null;
        busy.add(at);
        try { const r = evaluate(c.calc, { rec: null, parent: null, page, calcs: null, sheet }); v = r && typeof r === 'object' && 'iso' in r ? r.iso : r; } catch { v = null; }
        busy.delete(at);
      } else if (c) v = c.text === '' ? null : !isNaN(+c.text.replace(/[$,]/g, '')) && /\d/.test(c.text) ? +c.text.replace(/[$,]/g, '') : c.text;
      memo.set(at, v);
      return v;
    },
    range(r) {
      const [a, b] = String(r).split(':');
      const p = splitA1(a), q = splitA1(b || a);
      if (!p || !q) return [];
      const out = [];
      for (let col = Math.min(p[0], q[0]); col <= Math.max(p[0], q[0]); col++) for (let row = Math.min(p[1], q[1]); row <= Math.max(p[1], q[1]); row++) out.push(sheet.cell(colName(col) + row));
      return out;
    },
  };
  return sheet;
}
const toNum = (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'object' && 'day' in v ? v.day : typeof v === 'boolean' ? (v ? 1 : 0) : isNaN(+v) ? null : +v);

// Does a record match a where? Kept for 2.0 callers; it is an expression now.
function matches(item, where, fields = []) {
  if (!where) return true;
  const m = modelOf(fields, [item]);
  return truthy(evaluate(where, scopeOf(m.items[0], { calcs: m.calcs })));
}

// One derived number: a dp-stat or dp-value over a collection node, or a calc.
function derive(collection, { measure = 'count', where = '', calc = '' } = {}, page = () => null) {
  if (calc) return evaluate(calc, scopeOf(null, { page }));
  const m = collection?.calcs ? collection : modelOf(collection?.fields || [], collection?.items || []);
  const ast = where ? parseExpr(where) : null;
  const scopes = m.items.map((r) => scopeOf(r, { page, calcs: m.calcs }));
  const hit = ast ? scopes.filter((s) => truthy(evaluate(ast, s))) : scopes;
  const [kind, field] = measure.split(':');
  if (kind === 'share') return scopes.length ? (hit.length / scopes.length) * 100 : 0;
  if (kind === 'count') return hit.length;
  const nums = hit.map((s) => toNum(evaluate(field, s))).filter((n) => n !== null);
  if (kind === 'sum') return nums.reduce((t, n) => t + n, 0);
  if (!nums.length) return kind === 'avg' ? 0 : null;
  if (kind === 'avg') return nums.reduce((t, n) => t + n, 0) / nums.length;
  if (kind === 'min') return Math.min(...nums);
  if (kind === 'max') return Math.max(...nums);
  return null;
}

function formatValue(v, format = 'number', currency = 'USD') {
  if (v === null || v === undefined || (typeof v === 'number' && isNaN(v))) return '–';
  if (v && typeof v === 'object' && 'iso' in v) v = v.iso;
  if (format === 'percent') return `${Math.round(v)}%`;
  if (format === 'money') return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: v % 1 ? 2 : 0 }).format(v);
  if (format === 'date') { const d = new Date(String(v).length > 10 ? v : v + 'T12:00:00'); return isNaN(d) ? String(v) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  if (format === 'days') return `${Math.round(v)} ${Math.abs(Math.round(v)) === 1 ? 'day' : 'days'}`;
  if (format === 'ago') {
    const t = Date.parse(String(v).length > 10 ? v : v + 'T12:00:00');
    if (isNaN(t)) return String(v);
    const m = Math.round(((globalThis.__dpNow ? Date.parse(globalThis.__dpNow) : Date.now()) - t) / 60000);
    if (m < 1) return 'now';
    if (m < 60) return `${m} min ago`;
    if (m < 1440) return `${Math.round(m / 60)} h ago`;
    const d = Math.round(m / 1440);
    return d < 30 ? `${d} ${d === 1 ? 'day' : 'days'} ago` : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  if (typeof v !== 'number') return String(v);
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(v);
}


  const P = VOCAB.PATTERNS;
  const M = () => window.marble || null;
  const PAGE_ONLY = ['data-dp-fit', 'data-dp-room', 'data-dp-r', 'data-dp-show', 'data-dp-ph', 'data-dp-span', 'data-dp-key',
    'data-dp-page', 'data-dp-done', 'data-dp-narrow', 'data-dp-density', 'data-dp-has-open', 'data-dp-tmp', 'contenteditable', 'tabindex', 'spellcheck',
    // 2.1
    'data-dp-off', 'data-dp-out', 'data-dp-numbered', 'data-dp-hl', 'data-dp-g', 'data-dp-depth', 'data-dp-me', 'data-dp-cover', 'data-dp-cur', 'data-dp-open-kids', 'data-dp-fit-detail', 'data-dp-bad'];
  const declare = () => { try { M()?.pageOnly?.(...PAGE_ONLY); } catch (e) { /* an older carrier */ } };
  declare();
  // 2.3: where the parts in kit/23/*.js plug in. Each module is inlined into
  // this closure by build.mjs, so it uses the same helpers as the core.
  const pageOnlyAdd = (...names) => { PAGE_ONLY.push(...names); declare(); };
  const PAINTERS = [];        // { sel, paint(el) }: an element kind the core does not draw
  const FIELD_KINDS = {};     // type -> { html(f, v, item), control(f, id, lab, bad), sync(el, f, item, ctx) }
  const FIELD_AS = {};        // as -> the same, for a field's drawn form (stages, bar, ring)
  const COLLECTION_HOOKS = []; // fn(ctx) after a collection is painted
  const GUARDS = [];          // fn(ops, opts) -> words when the change must not be made
  const AFTER = [];           // { before(ops), after(ops, saved, opts) } around a change a person made
  const EXTEND = [];          // fn(ops) -> more ops filed in the same step (a log entry)
  const PRE_HOOKS = [];       // fn(col) before a collection is painted (derived records)
  const PAGE_KINDS = {};      // 2.3 hook: tag -> fn(el, page) answering #id in an expression (a sheet: { sheet })
  const WATCH = ['dp-app', 'dp-tabs', 'dp-dashboard', 'dp-collection', 'dp-overview-detail', 'dp-form', 'dp-stat', 'dp-value', 'dp-steps', 'dp-document', 'dp-view', 'dp-contents', '[when]'];
  window.addEventListener('marble:ready', declare);

  const ICON = {
    back: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 4.5 7 10l5.5 5.5"/></svg>',
    close: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>',
    trash: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h12M8 6V4.5h4V6M6 6l.7 9.5h6.6L14 6"/></svg>',
    check: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.3 6.6 11.3 12.5 4.8"/></svg>',
    move: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h12M12 6l4 4-4 4"/></svg>',
    place: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3.5" y="3.5" width="13" height="13" rx="3"/></svg>',
    // Stars are drawn, not typed: one shape in currentColor.
    star: '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M10 1.9l2.4 5.1 5.6.7-4.1 3.9 1 5.5L10 14.4l-4.9 2.7 1-5.5L2 7.7l5.6-.7z"/></svg>',
  };

  // ------------------------------------------------------------ ops
  // Every change is an op, applied to the page and filed, with its inverse
  // captured first so Mod+Z gives it back. With no host the page still works
  // for the session and forgets on reload, as a Marble document should.
  let tmp = 0;
  const idOf = (el) => {
    if (!el) return null;
    const m = M();
    let id = m?.id?.(el);
    if (!id && m?.address) { m.address([el]); id = m.id(el); }
    if (id) return id;
    if (!el.dataset.dpTmp) el.dataset.dpTmp = 't' + (++tmp);
    return el.dataset.dpTmp;
  };
  const byId = (id) => M()?.byId?.(id) || document.querySelector(`[data-marble-id="${CSS.escape(id)}"],[data-dp-tmp="${CSS.escape(id)}"]`);
  const newId = () => M()?.newId?.() || 't' + (++tmp);
  function applyLocal(op) {
    const el = op.id ? byId(op.id) : null;
    if (op.type === 'setAttr') { if (op.value === null || op.value === undefined) el.removeAttribute(op.name); else el.setAttribute(op.name, op.value); }
    else if (op.type === 'setText') el.textContent = op.text;
    else if (op.type === 'remove') el.remove();
    else if (op.type === 'move') { const p = byId(op.parentId); p.insertBefore(el, op.beforeId ? byId(op.beforeId) : null); }
    else if (op.type === 'insert') {
      const t = document.createElement('template'); t.innerHTML = op.html;
      const p = byId(op.parentId); const node = t.content.firstElementChild;
      if (node && !node.hasAttribute('data-marble-id')) node.dataset.dpTmp = 't' + (++tmp);
      p.insertBefore(t.content, op.beforeId ? byId(op.beforeId) : null);
    }
  }
  function commit(ops, opts = {}) {
    // undo: the inverse, when the caller knows it better than invert does.
    // applied: the page already shows these ops (a person typed them), so
    // they are filed, not applied again.
    const { look = false, undo = null, applied = false } = opts;
    ops = ops.filter(Boolean);
    if (!ops.length) return;
    // A rule that holds while people edit refuses the change, and says why.
    if (!look && !opts.unguarded) for (const g of GUARDS) { const why = g(ops, opts); if (why) { toast(why); schedule(); return false; } }
    // What is logged is described before the change lands, so "from" is still there.
    const before = !look ? AFTER.map((h) => h.before?.(ops)) : null;
    const more = !look && !opts.unlogged ? EXTEND.flatMap((h) => { try { return h(ops) || []; } catch (e) { console.error('[dpml]', e); return []; } }) : [];
    const all = more.length ? [...ops, ...more] : ops;
    const m = M();
    const inverse = [];
    for (const op of all) {
      const mine = !more.includes(op);
      if (m && (!undo || !mine)) { try { inverse.unshift(m.invert(op)); } catch (e) { /* nothing to invert */ } }
      if (applied && mine) continue;
      if (m) m.apply(op); else applyLocal(op);
    }
    if (m) {
      for (const op of all) m.op(op, look ? { look: true } : undefined);
      const back = undo ? [...inverse, ...undo] : inverse;
      if (!look && back.length) m.record({ redo: all, undo: back });
    }
    if (before) AFTER.forEach((h, i) => { try { h.after?.(all, before[i], opts); } catch (e) { console.error('[dpml]', e); } });
    schedule();
    return true;
  }
  const setAttr = (el, name, value, opts) => commit([{ type: 'setAttr', id: idOf(el), name, value }], opts);

  // ------------------------------------------------------------ reading
  const kids = (el, tag) => [...el.children].filter((c) => c.localName === tag);
  const isTransient = (el) => !!el.closest?.('[data-marble-transient]');
  // A field as both kits read it. A records field carries its own fields;
  // a nested collection takes its shape from the field that names it.
  function fieldOf(f) {
    const a = {};
    for (const { name, value } of f.attributes) a[name] = value;
    const out = {
      el: f, a, name: a.name, type: a.type || 'text', label: a.label || a.name,
      role: a.role || (a.name === 'title' ? 'title' : ''), currency: a.currency || 'USD',
      options: kids(f, 'option').map((o) => ({ value: o.getAttribute('value') ?? o.textContent.trim(), label: o.textContent.trim(),
        limit: o.hasAttribute('limit') ? +o.getAttribute('limit') : undefined, to: o.hasAttribute('to') ? o.getAttribute('to').trim().split(/\s+/) : undefined,
        when: o.getAttribute('when') ?? undefined })),
    };
    if (out.type === 'records') out.fields = kids(f, 'dp-field').map(fieldOf);
    return out;
  }
  function schema(col) {
    const fname = col.getAttribute('field');
    if (fname) {
      // A nested collection: its fields are its records field's, found on the
      // collection that holds the record it sits in.
      const outer = col.closest('dp-item')?.parentElement;
      const f = outer && schema(outer).find((x) => x.name === fname);
      return f?.fields || [];
    }
    return kids(col, 'dp-field').map(fieldOf);
  }
  // A records field's view settings live on its dp-field; a nested collection
  // reads them from there unless it says otherwise.
  function attrOf(col, name) {
    if (col.hasAttribute(name)) return col.getAttribute(name);
    const older = olderOf(col, name);
    if (older && col.hasAttribute(older)) return col.getAttribute(older);
    const fname = col.getAttribute('field');
    if (!fname) return null;
    const outer = col.closest('dp-item')?.parentElement;
    const f = outer && kids(outer, 'dp-field').find((x) => x.getAttribute('name') === fname);
    return f && f.hasAttribute(name) ? f.getAttribute(name) : null;
  }
  const hasAttr = (col, name) => attrOf(col, name) !== null;
  // 2.4: an element may still carry a 2.3 name (VOCAB.ALIASES). The kit reads
  // the new name, else the old one; a change it files writes the new name and
  // takes the old one off in the same step.
  const olderOf = (el, name) => { const a = VOCAB.ALIASES[el.localName]; if (a) for (const [o, n] of Object.entries(a)) if (n === name) return o; return null; };
  const attrNow = (el, name) => { if (el.hasAttribute(name)) return el.getAttribute(name); const o = olderOf(el, name); return o && el.hasAttribute(o) ? el.getAttribute(o) : null; };
  const canon = (el, name) => VOCAB.ALIASES[el.localName]?.[name] || name;
  const shortcutOf = (a) => attrNow(a, 'shortcut') || '';
  function setNamed(el, name, value, opts) {
    const o = olderOf(el, name);
    const ops = [{ type: 'setAttr', id: idOf(el), name, value }];
    if (o && el.hasAttribute(o)) ops.push({ type: 'setAttr', id: idOf(el), name: o, value: null });
    return commit(ops, opts);
  }
  const isWord = (t) => t === 'text' || t === 'long-text' || t === 'code';
  const MEDIA = new Set(['image', 'file', 'audio', 'video']);
  // A record's own field elements: not a nested record's, and not the nested
  // collection that carries field= itself.
  // A record worked out by derive is itself transient; only transient parts
  // inside a record are the kit's own drawing.
  const transientIn = (e, item) => { const t = e.closest('[data-marble-transient]'); return !!t && t !== item && item.contains(t); };
  const ownFields = (item) => [...item.querySelectorAll('[field]')].filter((e) => e.localName !== 'dp-collection' && e.closest('dp-item') === item && !transientIn(e, item));
  const fieldEl = (item, name) => ownFields(item).find((e) => e.getAttribute('field') === name);
  const nestedOf = (item, name) => [...item.children].find((c) => c.localName === 'dp-collection' && c.getAttribute('field') === name) || null;
  const text = (el) => (M()?.text ? M().text(el) : el.textContent).replace(/\s+/g, ' ').trim();
  // The record as tree.mjs reads it, for derive() and matches().
  function record(item, fields = []) {
    const a = {}; const t = {}; const sub = {};
    let key = null;
    for (const { name, value } of item.attributes) {
      if (name === 'key') { key = value; continue; }
      if (!name.startsWith('data-') && name !== 'class' && name !== 'id' && name !== 'contenteditable' && name !== 'tabindex') a[name] = value;
    }
    for (const e of ownFields(item)) t[e.getAttribute('field')] = { text: text(e) };
    for (const f of fields) if (f.type === 'records') {
      const n = nestedOf(item, f.name);
      sub[f.name] = { items: n ? kids(n, 'dp-item').map((x) => record(x, f.fields || [])) : [] };
    }
    const out = { a, t, key, id: M()?.id?.(item) || item.dataset.dpTmp || null, el: item, sub };
    // A group worked out by derive carries its records, for sum(records.x).
    if (item.__rec?.__records) out.__records = item.__rec.__records;
    return out;
  }
  // The page as an expression reads it: collections by id (with their
  // records and calc fields), and form fields by id or by name.
  function pageLookup() {
    const cache = new Map();
    const look = (id) => {
      if (cache.has(id)) return cache.get(id);
      let out = null;
      if (id === '@me') { out = { value: meName() }; cache.set(id, out); return out; }
      const el = document.getElementById(id);
      if (el && el.localName === 'dp-collection' && el.hasAttribute('derive')) {
        // Worked out fresh from the page, not from what was last drawn.
        const fs = schema(el);
        cache.set(id, { items: [], fields: fs });
        let recs = []; try { recs = deriveItems(el.getAttribute('derive'), fs, look); } catch (e) { recs = []; }
        out = { ...modelOf(fs, recs), open: null, derived: true };
      } else if (el && el.localName === 'dp-collection') {
        const fs = schema(el);
        const od = el.parentElement?.localName === 'dp-overview-detail' ? el.parentElement : null;
        out = { ...modelOf(fs, items(el).map((i) => record(i, fs))), open: od?.getAttribute('open') || null };
      }
      else if (el && PAGE_KINDS[el.localName]) { cache.set(id, null); out = PAGE_KINDS[el.localName](el, look); } // 2.3 hook: #sheet.B2 (kit/23/parts.js)
      else {
        const f = (el && el.localName === 'dp-field') ? el : [...document.querySelectorAll('dp-form dp-field')].find((x) => x.getAttribute('name') === id && !x.closest('dp-collection'));
        if (f) out = { value: (f.getAttribute('type') === 'toggle') ? (f.hasAttribute('value') ? '' : null) : f.getAttribute('value'), type: f.getAttribute('type') || 'text' };
      }
      cache.set(id, out);
      return out;
    };
    return look;
  }
  let PAGE = pageLookup();
  // The scope an element's expressions read: its record (and that record's
  // parents), else its form's fields, else the page.
  function scopeFor(el) {
    const item = el.localName === 'dp-item' ? el : el.closest('dp-item');
    if (item && item.parentElement?.localName === 'dp-collection') {
      const col = item.parentElement;
      const fs = schema(col);
      const m = modelOf(fs, [record(item, fs)], !!col.getAttribute('field'));
      const outerItem = col.closest('dp-item');
      return scopeOf(m.items[0], { page: PAGE, calcs: m.calcs, parent: outerItem ? scopeFor(outerItem) : null });
    }
    const form = el.closest('dp-form');
    if (form) {
      const a = {}; const types = {};
      for (const f of form.querySelectorAll('dp-field')) {
        if (f.closest('dp-collection')) continue;
        const n = f.getAttribute('name'); const ty = f.getAttribute('type') || 'text';
        types[n] = ty;
        if (ty === 'toggle') { if (f.hasAttribute('value')) a[n] = ''; } else if (f.hasAttribute('value')) a[n] = f.getAttribute('value');
      }
      return scopeOf({ a, t: {}, types }, { page: PAGE });
    }
    return scopeOf(null, { page: PAGE });
  }
  const evalIn = (el, src) => { try { return evaluate(src, scopeFor(el)); } catch (e) { return null; } };
  // A field's value on a record as both kits show it: worked out if it is a
  // calc field, read from the record otherwise.
  function fieldValue(item, f) {
    if (f.a?.calc) return evalIn(item, f.a.calc);
    if (f.type === 'toggle') return item.hasAttribute(f.name);
    return item.getAttribute(f.name);
  }
  // A ref's target: its collection and the record a key names there.
  const refCol = (f) => { const id = (f.a?.of || '').replace(/^#/, ''); const c = id && document.getElementById(id); return c && c.localName === 'dp-collection' ? c : null; };
  const findByKey = (col, k) => items(col).find((i) => i.getAttribute('key') === k || M()?.id?.(i) === k || i.dataset.dpTmp === k) || null;
  const keyOf = (item) => item.getAttribute('key') || M()?.id?.(item) || idOf(item);
  // What to call a record in a chip: its title, or else its first shown field
  // (a loan is called by its book).
  const labelOf = (item) => {
    const t = titleOf(item); if (t) return t;
    const col = item.parentElement; const fs = schema(col);
    for (const n of (attrOf(col, 'show') || '').split(/\s+/)) {
      const f = fs.find((x) => x.name === n); if (!f) continue;
      const v = item.getAttribute(n); if (!v) continue;
      if (f.type === 'ref') { const c = refCol(f); const r = c && findByKey(c, v); if (r) return titleOf(r); }
      return v;
    }
    return '';
  };
  const titleOf = (item) => { const fs = schema(item.parentElement); const tf = titleField(fs); const e = tf && fieldEl(item, tf.name); return e ? text(e) : ''; };
  const items = (col) => kids(col, 'dp-item');
  const titleField = (fields) => fields.find((f) => f.role === 'title') || fields.find((f) => isWord(f.type)) || fields[0];

  // ------------------------------------------------------------ drawing helpers
  // Transient chrome is found again by its key, so a paint updates it in place
  // and never tears down something a person is typing into.
  function ensure(parent, key, tag = 'div', cls = '', before = undefined) {
    let el = [...parent.children].find((c) => c.dataset?.dpK === key);
    // The same part can change kind with the room (a segmented control
    // becomes a menu); a different tag is a new element, not a reused one.
    if (el && el.localName !== tag) { el.remove(); el = null; }
    if (!el) {
      el = document.createElement(tag);
      el.setAttribute('data-marble-transient', '');
      el.dataset.dpK = key;
      if (cls) el.className = cls;
      parent.insertBefore(el, before === undefined ? parent.firstChild : before);
    } else if (before !== undefined && el.nextSibling !== before && el !== before) {
      // At the end means after the records: a part already standing among
      // the kit's own trailing parts stays where it is, so two of them never
      // swap places on every paint (and a composer keeps its focus).
      let tail = true;
      if (before === null) for (let n = el.nextElementSibling; n; n = n.nextElementSibling) if (!n.hasAttribute('data-marble-transient')) { tail = false; break; }
      if (before !== null || !tail) parent.insertBefore(el, before);
    }
    return el;
  }
  const html = (el, s) => { if (el.__h !== s) { el.innerHTML = s; el.__h = s; } return el; };
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const setA = (el, name, value) => { if (value === null || value === undefined || value === false) { if (el.hasAttribute(name)) el.removeAttribute(name); } else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, value); };
  const initials = (n) => String(n || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const fmtDate = (v) => { const d = new Date(v + 'T12:00:00'); return isNaN(d) ? v : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); };
  const MONTHS_S = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtTime = (v) => { const m = String(v).match(/(\d{2}):(\d{2})/); if (!m) return v; const h = +m[1]; return `${h % 12 || 12}:${m[2]}${h < 12 ? ' am' : ' pm'}`; };
  const stars = (n, max) => { const k = Math.max(0, Math.min(max, Math.round(+n || 0))); return `<span class="dp-stars" role="img" aria-label="${k} of ${max}">${ICON.star.repeat(k)}<span class="dp-star-off">${ICON.star.repeat(max - k)}</span></span>`; };
  function scalarHTML(f, v, item) {
    const kk = (f.a?.as && FIELD_AS[f.a.as]) || FIELD_KINDS[f.type];
    if (kk?.html) { const r = kk.html(f, v, item); if (r !== undefined) return r; }
    if (f.a?.calc) {
      const r = evalIn(item, f.a.calc);
      if (r === null || r === undefined || r === '') return '';
      const val = r && typeof r === 'object' && 'iso' in r ? r.iso : r;
      if (f.type === 'money') return `<span class="dp-num">${esc(formatValue(+val, 'money', f.currency))}</span>`;
      if (f.type === 'date' || f.type === 'datetime') return `<span class="dp-num">${esc(fmtDate(String(val).slice(0, 10)))}</span>`;
      return `<span class="dp-num"><span class="dp-flab">${esc(f.label)}</span>${esc(typeof val === 'number' ? formatValue(val, 'number') : String(val))}</span>`;
    }
    if (f.type === 'toggle') return item.hasAttribute(f.name) ? `<span class="dp-chip">${esc(f.label)}</span>` : '';
    if (f.type === 'referrers') {
      const src = refCol(f); const k = keyOf(item);
      const hits = src ? items(src).filter((r) => (r.getAttribute(f.a?.by) || '').split(/\s+/).includes(k) && (!f.a?.where || truthy(evalIn(r, f.a.where)))) : [];
      return hits.map((r) => `<span class="dp-chip dp-ref">${esc(labelOf(r) || '—')}</span>`).join('');
    }
    if (f.type === 'month' && v) { const [y, m] = String(v).split('-'); return `<span class="dp-num">${esc((MONTHS_S[+m - 1] || m) + ' ' + y)}</span>`; }
    if (f.type === 'records') { const n = nestedOf(item, f.name); const c = n ? kids(n, 'dp-item').length : 0; return c ? `<span class="dp-num"><span class="dp-flab">${esc(f.label)}</span>${c}</span>` : ''; }
    if (v === null || v === undefined || v === '') return '';
    if (f.type === 'datetime') return `<span class="dp-num">${esc(f.a?.format === 'ago' ? formatValue(v, 'ago') : fmtDate(v.slice(0, 10)) + ', ' + fmtTime(v.slice(11, 16)))}</span>`;
    if (f.type === 'time') return `<span class="dp-num">${esc(fmtTime(v))}</span>`;
    if (f.type === 'email') return `<a href="mailto:${esc(v)}">${esc(v)}</a>`;
    if (f.type === 'tags') return v.split(/\s+/).filter(Boolean).map((t) => `<span class="dp-chip">${esc(f.options?.find((o) => o.value === t)?.label ?? t)}</span>`).join('');
    if (f.type === 'color') return `<span class="dp-swatch" style="--sw:${esc(v)}"></span>`;
    if (f.type === 'rating') return stars(v, +(f.a?.max || 5));
    if (f.type === 'range') return `<span class="dp-num"><span class="dp-flab">${esc(f.label)}</span>${esc(v)}</span>`;
    if (f.type === 'dates') { const n = v.split(/\s+/).filter(Boolean).length; return `<span class="dp-num">${n} ${n === 1 ? 'day' : 'days'}</span>`; }
    if (f.type === 'ref' || f.type === 'refs') {
      // A reference says what it is ("Paid by Ada"), so two of them in one
      // row do not read as one list. A table's header says it instead.
      const c = refCol(f);
      return `<span class="dp-refset"><span class="dp-flab">${esc(f.label)}</span>${v.split(/\s+/).filter(Boolean).map((k) => { const r = c && findByKey(c, k); return `<span class="dp-chip dp-ref">${esc(r ? labelOf(r) : k)}</span>`; }).join('')}</span>`;
    }
    if (f.type === 'choice') { const i = f.options.findIndex((o) => o.value === v); return `<span class="dp-chip"${i > 0 ? ' data-tone="2"' : ''}>${esc(f.options[i]?.label ?? v)}</span>`; }
    if (f.type === 'person') return `<span class="dp-who"><span class="dp-av" aria-hidden="true">${esc(initials(v))}</span>${esc(v)}</span>`;
    if (f.type === 'date') return `<span class="dp-num">${esc(fmtDate(v))}</span>`;
    if (f.type === 'money') return `<span class="dp-num">${esc(formatValue(+v, 'money', f.currency))}</span>`;
    if (f.type === 'number') return `<span class="dp-num"><span class="dp-flab">${esc(f.label)}</span>${esc(formatValue(+v, 'number'))}</span>`;
    if (f.type === 'url') return `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(f.label)}</a>`;
    return esc(v);
  }

  // ------------------------------------------------------------ room
  // Each pattern measures itself; the drawn form follows from vocab's needs.
  const widths = new WeakMap();
  const ro = new ResizeObserver((entries) => {
    let changed = false;
    for (const e of entries) { const w = Math.round(e.contentRect.width); if (widths.get(e.target) !== w) { widths.set(e.target, w); changed = true; } }
    if (changed) schedule();
  });
  const watched = new WeakSet();
  const widthOf = (el) => { if (!watched.has(el)) { watched.add(el); ro.observe(el); widths.set(el, Math.round(el.getBoundingClientRect().width)); } return widths.get(el) || 0; };
  // The value of a dimension: the file's, or the compact override when the
  // pattern's own room is compact.
  function valueOf(el, key, dim) {
    const d = P[key].dims[dim];
    let v = (key === 'collection' ? attrOf(el, dim) : attrNow(el, dim)) || d.default;
    const over = el.getAttribute('compact');
    if (over && widthOf(el) < VOCAB.COMPACT_BELOW) for (const term of over.split(/\s+/)) { const [k, val] = term.split(':'); if (canon(el, k) === dim && val) v = val; }
    return d.values.includes(v) ? v : d.default;
  }
  const roomOf = (w) => (w < VOCAB.COMPACT_BELOW ? 'compact' : w > 1100 ? 'wide' : 'regular');

  // ------------------------------------------------------------ the bar's open dimensions
  function chooseControls(el, key, bar, fields = []) {
    const spec = ((key === 'collection' ? attrOf(el, 'choose') : el.getAttribute('choose')) || '').trim();
    const out = [];
    if (!spec) return out;
    for (const term of spec.split(/\s+/)) {
      const [dim0, vals] = term.split(':');
      const dim = canon(el, dim0);
      // group-by and sort-by offer fields, by their labels.
      if (dim === 'group-by' || dim === 'sort-by') {
        const names = vals ? vals.split(',') : fields.map((f) => f.name);
        const opts = names.map((n) => { const [fn, dir] = n.split(':'); const f = fields.find((x) => x.name === fn); return f ? [n, (dim === 'group-by' ? 'By ' : 'Sort by ') + f.label.toLowerCase() + (dir === 'desc' ? ', newest' : '')] : null; }).filter(Boolean);
        if (dim === 'group-by') opts.unshift(['', 'No groups']);
        const sel = ensure(bar, 'ch-' + dim, 'select', 'dp-pick', null);
        sel.setAttribute('aria-label', dim === 'group-by' ? 'Group by' : 'Sort by');
        html(sel, opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join(''));
        const cur = el.getAttribute(dim) || '';
        if (document.activeElement !== sel) sel.value = opts.some(([v]) => v === cur) ? cur : (opts.find(([v]) => v.split(':')[0] === cur.split(':')[0])?.[0] ?? '');
        sel.onchange = () => setAttr(el, dim, sel.value || null);
        out.push(sel);
        continue;
      }
      const d = P[key]?.dims?.[dim];
      if (!d) continue;
      const values = vals ? vals.split(',').filter((v) => d.values.includes(v)) : d.values;
      const cur = attrNow(el, dim) || d.default;
      const k = 'ch-' + dim;
      if (values.length <= 4 && widthOf(el) >= 420) {
        const seg = ensure(bar, k, 'div', 'dp-seg', null);
        seg.setAttribute('role', 'group');
        seg.setAttribute('aria-label', dim);
        html(seg, values.map((v) => `<button type="button" data-v="${esc(v)}" aria-pressed="${v === cur}">${esc(d.names[v] || v)}</button>`).join(''));
        seg.onclick = (e) => { const b = e.target.closest('button'); if (b && b.dataset.v !== (attrNow(el, dim) || d.default)) setNamed(el, dim, b.dataset.v); };
        out.push(seg);
      } else {
        const sel = ensure(bar, k, 'select', 'dp-pick', null);
        sel.setAttribute('aria-label', dim);
        html(sel, values.map((v) => `<option value="${esc(v)}">${esc(d.names[v] || v)}</option>`).join(''));
        if (document.activeElement !== sel) sel.value = cur;
        sel.onchange = () => setNamed(el, dim, sel.value);
        out.push(sel);
      }
    }
    return out;
  }

  // ------------------------------------------------------------ groups
  // What a collection groups into: a choice's options, a ref's records, a
  // person's names, a date's days, a toggle's on and off.
  const dayKey = (v) => String(v || '').slice(0, 10);
  function dayLabel(d) {
    if (!d) return 'No date';
    const t = globalThis.__dpNow ? new Date(globalThis.__dpNow) : new Date(); const iso = (x) => x.toISOString().slice(0, 10);
    const today = iso(new Date(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())));
    const y = new Date(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate() - 1));
    if (d === today) return 'Today';
    if (d === iso(y)) return 'Yesterday';
    return fmtDate(d);
  }
  function groupsFor(f, all, sortBy) {
    if (f.type === 'choice') return f.options.map((o) => ({ value: o.value, label: o.label, limit: o.limit, to: o.to }));
    if (f.type === 'ref') {
      const c = refCol(f);
      const gs = c ? items(c).map((r) => ({ value: keyOf(r), label: titleOf(r) || '—' })) : [];
      if (all.some((i) => !i.getAttribute(f.name))) gs.push({ value: '', label: 'None' });
      return gs;
    }
    if (f.type === 'toggle') return [{ value: 'on', label: f.label }, { value: 'off', label: 'Not ' + f.label.toLowerCase() }];
    if (f.type === 'date' || f.type === 'datetime') {
      const days = [...new Set(all.map((i) => dayKey(i.getAttribute(f.name))))].sort();
      if ((sortBy || '').startsWith(f.name) && (sortBy || '').endsWith(':desc')) days.reverse();
      return days.map((d) => ({ value: d, label: dayLabel(d) }));
    }
    return [...new Set(all.map((i) => i.getAttribute(f.name) || ''))].map((v) => ({ value: v, label: v || '—' }));
  }
  function groupKey(f, item, groups) {
    if (f.type === 'toggle') return item.hasAttribute(f.name) ? 'on' : 'off';
    if (f.type === 'date' || f.type === 'datetime') return dayKey(item.getAttribute(f.name));
    const v = item.getAttribute(f.name);
    if (v === null || v === '') return f.type === 'ref' ? '' : groups[0]?.value;
    return v;
  }
  // The op that puts a record into a group.
  function groupOps(f, item, value) {
    const id = idOf(item);
    if (f.type === 'toggle') return [{ type: 'setAttr', id, name: f.name, value: value === 'on' ? '' : null }];
    if (f.type === 'date' || f.type === 'datetime') { const old = item.getAttribute(f.name) || ''; return [{ type: 'setAttr', id, name: f.name, value: f.type === 'datetime' ? value + (old.slice(10) || 'T09:00') : value }]; }
    return [{ type: 'setAttr', id, name: f.name, value: value === '' ? null : value }];
  }
  // A move a board allows: the option's `to` list, and room under its limit.
  function moveAllowed(f, groups, from, to, col) {
    if (from === to) return { ok: true };
    const g = groups.find((x) => x.value === from);
    if (g?.to && !g.to.includes(to)) return { ok: false, why: `${g.label} moves only to ${g.to.map((t) => groups.find((x) => x.value === t)?.label || t).join(' or ')}` };
    const dest = groups.find((x) => x.value === to);
    if (dest?.limit !== undefined && items(col).filter((i) => groupKey(f, i, groups) === to).length >= dest.limit) return { ok: false, why: `${dest.label} holds at most ${dest.limit}` };
    return { ok: true };
  }

  // ------------------------------------------------------------ actions
  function actionsOf(col) {
    const fname = col.getAttribute('field');
    const own = kids(col, 'dp-action');
    if (!fname) return own;
    const outer = col.closest('dp-item')?.parentElement;
    const f = outer && kids(outer, 'dp-field').find((x) => x.getAttribute('name') === fname);
    return [...own, ...(f ? kids(f, 'dp-action') : [])];
  }

  // set="a=1 b !c d=(today + 3)": terms split on spaces outside parentheses.
  const setTerms = (src) => { const out = []; let cur = '', depth = 0, q = false; for (const ch of String(src || '').trim()) { if (ch === '"') q = !q; if (ch === '(' && !q) depth++; if (ch === ')' && !q) depth--; if (/\s/.test(ch) && depth === 0 && !q) { if (cur) out.push(cur); cur = ''; } else cur += ch; } if (cur) out.push(cur); return out; };
  function setOps(item, set) {
    const ops = [];
    const id = idOf(item);
    for (const term of setTerms(set)) {
      const m = term.match(/^(!?)([\w-]+)(?:=(.+))?$/);
      if (!m) continue;
      let v = m[1] ? null : m[3] === undefined ? '' : m[3];
      if (v && v.length > 1 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
      // A value in parentheses is worked out on the record: due=(today + 3).
      if (v && v.startsWith('(')) { let r = evalIn(item, v); if (r && typeof r === 'object' && 'iso' in r) r = r.iso; v = r === null || r === undefined || r === false ? null : r === true ? '' : typeof r === 'number' ? String(Math.round(r * 1000) / 1000) : String(r); }
      if (v === 'today') v = nowIso().slice(0, 10);
      if (v === 'now') v = nowIso();
      if ((item.getAttribute(m[2]) ?? null) !== v) ops.push({ type: 'setAttr', id, name: m[2], value: v });
    }
    return ops;
  }
  function confirmBox(words, yes) {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'dp-confirm';
      box.setAttribute('data-marble-transient', '');
      box.setAttribute('role', 'alertdialog');
      box.innerHTML = `<div class="dp-confirm-card"><p>${esc(words)}</p><div class="dp-confirm-row"><button type="button" data-no>Cancel</button><button type="button" data-yes class="dp-danger">${esc(yes)}</button></div></div>`;
      const done = (v) => { box.remove(); resolve(v); };
      box.addEventListener('click', (e) => { if (e.target.closest('[data-yes]')) done(true); else if (e.target.closest('[data-no]') || e.target === box) done(false); });
      box.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(false); });
      document.body.appendChild(box);
      box.querySelector('[data-no]').focus();
    });
  }
  // ------------------------------------------------------------ 2.3: the person
  // `me` is the host's name for the person when it says one, else what the
  // person said once, kept as a look on <body> so each visitor keeps their own.
  const meName = () => M()?.who || document.body.getAttribute('me') || null;
  function knownPeople() {
    const names = new Set();
    for (const f of document.querySelectorAll('dp-field[type="person"]')) {
      const col = f.closest('dp-collection'); const n = f.getAttribute('name');
      if (col) for (const i of col.querySelectorAll('dp-item')) if (i.getAttribute(n)) names.add(i.getAttribute(n));
    }
    for (const t of document.querySelectorAll('dp-collection[me]')) names.add(t.getAttribute('me'));
    return [...names].filter(Boolean).sort();
  }
  function askMe() {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'dp-confirm';
      box.setAttribute('data-marble-transient', '');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Who are you?');
      const people = knownPeople();
      box.innerHTML = `<form class="dp-confirm-card dp-me"><p>Who are you? Your name goes on what you add and change here.</p>`
        + (people.length ? `<div class="dp-me-pick">${people.map((n) => `<button type="button" class="dp-chip" data-name="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : '')
        + `<input class="dp-in" name="me" placeholder="Your name" autocomplete="name" enterkeyhint="done"><div class="dp-confirm-row"><button type="button" data-no>Not now</button><button type="submit" data-yes>That's me</button></div></form>`;
      const done = (name) => { box.remove(); if (name) setAttr(document.body, 'me', name, { look: true }); resolve(name || null); };
      box.addEventListener('click', (e) => { const b = e.target.closest('[data-name]'); if (b) done(b.dataset.name); else if (e.target.closest('[data-no]') || e.target === box) done(null); });
      box.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); done(box.querySelector('input').value.trim()); });
      box.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
      document.body.appendChild(box);
      box.querySelector('input').focus();
    });
  }
  // The person's name, asking once if no one has said it.
  const needMe = async () => meName() || (await askMe());

  async function runAction(action, targets) {
    const label = action.getAttribute('label') || 'Do it';
    if (action.hasAttribute('confirm') && !(await confirmBox(action.getAttribute('confirm'), label))) return false;
    // 2.3: an action that names the person asks who they are first, once.
    if (/\bme\b/.test((action.getAttribute('set') || '') + ' ' + (action.getAttribute('with') || '') + ' ' + (action.getAttribute('where') || ''))) {
      const had = meName();
      if (!(await needMe())) return false;
      // The name was just given: expressions must read it, not the page as it was.
      if (!had) PAGE = pageLookup();
    }
    if (action.hasAttribute('data-marble-run') && !action.hasAttribute('add') && !action.hasAttribute('set') && !action.hasAttribute('remove')) { if (window.marbleRun?.run) window.marbleRun.run(action); else toast(`${label} starts an agent in Marble`); return true; }
    const says = action.getAttribute('says');
    // set, add and remove together are one step: the new records are made
    // from the acted ones before those are removed (moving a record).
    const removing = action.hasAttribute('remove');
    if (removing && !action.hasAttribute('add') && !action.hasAttribute('set')) { const ok = commit(targets.map((t) => ({ type: 'remove', id: idOf(t) }))); if (ok !== false) toast(says || `${label}: ${targets.length}`, { undo: true }); return ok !== false; }
    const ops = removing ? [] : targets.flatMap((t) => setOps(t, action.getAttribute('set')));
    // add="#col" or add="field": one new record for each record acted on (or
    // one for a loose action), with its values worked out on that record.
    if (action.hasAttribute('add')) {
      const to = action.getAttribute('add');
      const from = targets.length ? targets : [action];
      for (const t of from) {
        let col = null; let fields = [];
        if (to.startsWith('#')) { col = document.getElementById(to.slice(1)); if (col?.localName !== 'dp-collection') col = null; fields = col ? schema(col) : []; }
        else if (t.localName === 'dp-item') {
          const rf = schema(t.parentElement).find((f) => f.name === to && f.type === 'records');
          fields = rf?.fields || [];
          col = nestedOf(t, to);
          if (!col && rf) {
            // The record has no nested collection yet: insert one holding the new record.
            const made = newItemOp(null, fields, withValues(t, action.getAttribute('with'), fields));
            ops.push({ type: 'insert', parentId: idOf(t), beforeId: null, html: `<dp-collection data-marble-id="${newId()}" field="${esc(to)}">${made.html}</dp-collection>` });
            continue;
          }
        }
        if (!col) continue;
        ops.push(newItemOp(col, fields, withValues(t, action.getAttribute('with'), fields)).op);
      }
    }
    if (removing) for (const t of targets) ops.push({ type: 'remove', id: idOf(t) });
    if (ops.length) {
      const ok = commit(ops);
      if (ok !== false && (says || removing)) toast(says || `${label}: ${targets.length}`, { undo: true });
      if (action.hasAttribute('data-marble-run')) { if (window.marbleRun?.run) window.marbleRun.run(action); else toast(`${label} starts an agent in Marble`); }
      return ok !== false;
    }
    return true;
  }
  // with="field=value field=(expression) flag": a new record's values, worked
  // out on the record the action acts on (the page, for a loose action).
  function withValues(on, src, fields) {
    const out = {};
    for (const term of setTerms(src || '')) {
      const m = term.match(/^(!?)([\w-]+)(?:=(.+))?$/);
      if (!m || m[1]) continue;
      let v = m[3] === undefined ? '' : m[3];
      if (v.length > 1 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
      if (v.startsWith('(')) { let r = on.localName === 'dp-item' ? evalIn(on, v) : (() => { try { return evaluate(v, scopeOf(null, { page: PAGE })); } catch (e) { return null; } })(); if (r && typeof r === 'object' && 'iso' in r) r = r.iso; v = r === null || r === undefined || r === false ? null : r === true ? '' : typeof r === 'number' ? String(Math.round(r * 1000) / 1000) : String(r); }
      else if (v === 'today' || v === 'now') v = v === 'today' ? nowIso().slice(0, 10) : nowIso();
      if (v !== null) out[m[2]] = v;
    }
    return out;
  }
  // The op that adds one record: a key, the values given (words as their
  // field's element), each choice at its first option, and the where's equalities.
  // A key no other record of the collection holds. Random, so two writers
  // adding at once do not mint the same one.
  function mintKey(col) {
    const have = new Set(col ? items(col).map((i) => i.getAttribute('key')).filter(Boolean) : []);
    for (;;) { const k = 'r' + Math.random().toString(36).slice(2, 7).padEnd(5, '0'); if (!have.has(k)) return k; }
  }
  function newItemOp(col, fields, extra = {}) {
    const title = titleField(fields);
    const attrs = [`key="${mintKey(col)}"`];
    const words = [];
    const where = col ? attrOf(col, 'where') : null;
    if (where) for (const m of where.matchAll(/([\w-]+)\s*=\s*([#\w.-]+)/g)) {
      const f = fields.find((x) => x.name === m[1]);
      if (!f || m[1] in extra || f.type === 'toggle') continue;
      let v = null; try { v = evaluate(m[2], scopeOf(null, { page: PAGE })); } catch (e) { v = null; }
      if (v && typeof v === 'object' && 'iso' in v) v = v.iso;
      if (v !== null && v !== undefined && typeof v !== 'object' && typeof v !== 'boolean') extra = { ...extra, [m[1]]: String(v) };
    }
    for (const [k, v] of Object.entries(extra)) {
      const f = fields.find((x) => x.name === k);
      if (f && isWord(f.type)) words.push([f, v]);
      else attrs.push(v === '' ? k : `${k}="${esc(v)}"`);
    }
    for (const f of fields) if (!(f.name in extra) && f.type === 'choice' && f.options.length && f.a?.calc === undefined) attrs.push(`${f.name}="${esc(f.options[0].value)}"`);
    if (title && !words.some(([f]) => f === title)) words.unshift([title, '']);
    const id = newId();
    const html_ = `<dp-item data-marble-id="${id}" ${attrs.join(' ')}>${words.map(([f, v]) => `<${f === title && f.type !== 'long-text' ? 'span' : f.type === 'long-text' ? 'p' : 'span'} data-marble-id="${newId()}" field="${esc(f.name)}">${esc(v)}</${f.type === 'long-text' ? 'p' : 'span'}>`).join('')}</dp-item>`;
    return { op: col ? { type: 'insert', parentId: idOf(col), beforeId: null, html: html_ } : null, html: html_, id };
  }
  const actionOffered = (a, item) => !a.hasAttribute('where') || !!evalIn(item, a.getAttribute('where'));

  // A one toggle: turning it on turns the record that had it off, in one step.
  // 2.3: an option with when is offered only while it holds on the record (or form).
  function optionOffered(f, value, el) {
    const o = (f.options || []).find((x) => x.value === value);
    return !o || !o.when || truthy(evalIn(el, o.when));
  }
  function toggleOps(item, f) {
    const on = item.hasAttribute(f.name);
    const ops = [{ type: 'setAttr', id: idOf(item), name: f.name, value: on ? null : '' }];
    if (!on && f.a?.one !== undefined) for (const s of items(item.parentElement)) if (s !== item && s.hasAttribute(f.name)) ops.push({ type: 'setAttr', id: idOf(s), name: f.name, value: null });
    return ops;
  }

  // ------------------------------------------------------------ collections
  let keySeq = 0;
  const VIEW_FITS = new Set(['calendar', 'agenda', 'month', 'week', 'timeline', 'lanes', 'chart', 'tree', 'thread', 'focus', 'matrix', 'matrix-week', 'canvas', 'placed-list', 'pivot', 'pivot-list']);
  function paintCollection(col) {
    for (const h of PRE_HOOKS) { try { h(col); } catch (e) { console.error('[dpml]', e); } }
    const derived = col.hasAttribute('derive');
    const fields = schema(col);
    const byName = new Map(fields.map((f) => [f.name, f]));
    const title = titleField(fields);
    const all = items(col);
    const A = (n) => attrOf(col, n);
    const sortBy = A('sort-by');
    const groupBy = byName.get(A('group-by') || '');
    const groups = groupBy ? groupsFor(groupBy, all, sortBy) : null;
    const groupOf = (i) => (groupBy ? groupKey(groupBy, i, groups) : null);
    const show = (A('show') || '').split(/\s+/).filter((n) => byName.has(n));
    const view = valueOf(col, 'collection', 'view');
    const w = widthOf(col);
    const shownScalars = show.map((n) => byName.get(n)).filter((f) => !isWord(f.type));
    const days = +(A('days') || 14);
    // A pivot's room counts its columns and the summary column beside them.
    const pcols = view === 'pivot' && byName.get(A('cols-by')) ? axisOf(byName.get(A('cols-by')), all).length + (A('summary') ? 1 : 0) : 0;
    const pickedN = view === 'compare' ? ((col.getAttribute('picked') || '').split(/\s+/).filter(Boolean).length || Math.min(+(A('limit') || 3), all.length) || 1) : 0;
    let fit = fitFor('collection', 'view', view, w, { groups: groups?.length || 1, columns: show.length, days, cols: pcols, picked: pickedN });
    if (fit === 'calendar') fit = fitFor('collection', 'span', valueOf(col, 'collection', 'span'), w);
    const density = valueOf(col, 'collection', 'density');
    if (!col.dataset.dpKey) col.dataset.dpKey = 'c' + (++keySeq);
    const K = `dp-collection[data-dp-key="${col.dataset.dpKey}"]`;
    setA(col, 'data-dp-fit', fit);
    setA(col, 'data-dp-density', density);
    setA(col, 'data-dp-room', roomOf(w));
    setA(col, 'data-dp-narrow', fit !== 'table' && w < 520 ? '' : null);
    setA(col, 'data-dp-numbered', hasAttr(col, 'numbered') ? '' : null);
    const od = col.parentElement?.localName === 'dp-overview-detail' ? col.parentElement : null;
    const editableInline = !od && !derived;
    // The toggle a task-list ticks: one that is not a pick-one (`one`), else any; never a worked-out one.
    const toggle = fields.find((f) => f.type === 'toggle' && f.a?.calc === undefined && f.a?.one === undefined) || fields.find((f) => f.type === 'toggle' && f.a?.calc === undefined);
    const removable = hasAttr(col, 'removable') && !derived;
    const reorder = (A('reorder') || 'manual') === 'manual' && !sortBy && !derived;
    const acts = actionsOf(col);
    const rowActs = acts.filter((a) => a.getAttribute('for') === 'item');
    const bulkActs = acts.filter((a) => a.getAttribute('for') !== 'item');

    // Which records show: the where, the person's filter, the search.
    const where = A('where');
    const filterFields = (A('filter') || '').split(/\s+/).map((n) => byName.get(n)).filter(Boolean);
    const filtered = Object.fromEntries((col.getAttribute('filtered') || '').split(/\s+/).filter(Boolean).map((t) => t.split('=')));
    let filteredNow = filtered;
    const searchFields = (A('search') || '').split(/\s+/).filter((n) => byName.has(n));
    const q = (col.__q || '').trim().toLowerCase();
    const qWords = q.split(/\s+/).filter(Boolean);
    const hl = A('highlight');
    const passes = (i) => {
      if (where && !truthy(evalIn(i, where))) return false;
      for (const [k, v] of Object.entries(filteredNow)) {
        const f = byName.get(k); if (!f || v === undefined) continue;
        const have = f.type === 'tags' || f.type === 'refs' ? (i.getAttribute(k) || '').split(/\s+/) : [f.type === 'toggle' ? (i.hasAttribute(k) ? 'on' : 'off') : (i.getAttribute(k) || '')];
        if (!have.includes(v)) return false;
      }
      if (q) {
        // 2.3: search ranks. Every word typed that the record holds counts;
        // a record holding none is left out, the rest are drawn best first.
        const hay = searchFields.map((n) => { const f = byName.get(n); return isWord(f.type) ? text(fieldEl(i, n) || document.createElement('i')) : i.getAttribute(n) || ''; }).join(' ').toLowerCase();
        const hit = qWords.filter((w) => hay.includes(w)).length;
        i.__rank = hit + (hay.includes(q) ? 0.5 : 0);
        if (!hit) return false;
      }
      return true;
    };
    const passesWith = (i, fl) => { const keep = filtered; filteredNow = fl; try { return passes(i); } finally { filteredNow = keep; } };
    let shown = [];
    for (const i of all) { const ok = passes(i); setA(i, 'data-dp-out', ok ? null : ''); if (ok) shown.push(i); }

    // sort-by draws in another order without touching the file's.
    let ordered = all;
    if (sortBy) {
      const [sf, dir] = sortBy.split(':');
      const f = byName.get(sf);
      const val = (i) => (f && isWord(f.type) ? text(fieldEl(i, sf) || i) : f?.a?.calc ? fieldValue(i, f) : i.getAttribute(sf) ?? '');
      const vnum = (x) => (x && typeof x === 'object' && 'iso' in x ? x.iso : x);
      ordered = [...all].sort((a, b) => { const x = vnum(val(a)), y = vnum(val(b)); const n = typeof x === 'number' && typeof y === 'number' ? x - y : !isNaN(+x) && !isNaN(+y) && x !== '' && y !== '' ? +x - +y : String(x ?? '').localeCompare(String(y ?? '')); return dir === 'desc' ? -n : n; });
      ordered.forEach((it, i) => { it.__ord = i; });
    }
    // 2.3: while a search is typed, what it found best comes first; the sort
    // (or the file's order) breaks ties.
    if (q) {
      const base = ordered;
      ordered = [...base].sort((a, b) => (b.__rank || 0) - (a.__rank || 0) || base.indexOf(a) - base.indexOf(b));
      ordered.forEach((it, i) => { it.__ord = i; });
    }
    // 2.3: limit and page-size act on what is shown, in the order it is drawn.
    const limit = +(A('limit') || 0);
    const pageSize = +(A('page-size') || 0);
    let pageInfo = null;
    if (limit || pageSize) {
      let list = ordered.filter((i) => shown.includes(i));
      if (limit) list = list.slice(0, limit);
      if (pageSize) {
        const pages = Math.max(1, Math.ceil(list.length / pageSize));
        const pg = Math.min(pages, Math.max(1, +(col.getAttribute('page') || 1)));
        const more = matchMedia('(pointer: coarse)').matches;
        pageInfo = { pages, pg, total: list.length, size: pageSize, more };
        list = more ? list.slice(0, pg * pageSize) : list.slice((pg - 1) * pageSize, pg * pageSize);
      }
      const keepSet = new Set(list);
      for (const i of shown) if (!keepSet.has(i)) setA(i, 'data-dp-out', '');
      shown = shown.filter((i) => keepSet.has(i));
    }
    col.__pageInfo = pageInfo;

    // The bar: open dimensions, filters, search, bulk actions, the page
    // switcher of a narrow board, and add.
    const bar = ensure(col, 'bar', 'div', 'dp-bar', col.firstChild);
    const keep = new Set();
    for (const c of chooseControls(col, 'collection', bar, fields)) keep.add(c);
    for (const f of filterFields) {
      const opts = f.type === 'choice' || f.type === 'tags' ? (f.options || []).map((o) => [o.value, o.label])
        : f.type === 'ref' || f.type === 'refs' ? (refCol(f) ? items(refCol(f)).map((r) => [keyOf(r), titleOf(r)]) : [])
        : f.type === 'toggle' ? [['on', f.label], ['off', 'Not ' + f.label.toLowerCase()]]
        : [...new Set(all.map((i) => i.getAttribute(f.name)).filter(Boolean))].map((v) => [v, v]);
      const sel = ensure(bar, 'filter-' + f.name, 'select', 'dp-pick', null);
      sel.setAttribute('aria-label', 'Filter by ' + f.label);
      // 2.3: each value says how many records it would leave, given the
      // other filters and the search (faceted search).
      const others = { ...filtered }; delete others[f.name];
      const base = all.filter((i) => passesWith(i, others));
      const has = (i, v) => (f.type === 'tags' || f.type === 'refs' ? (i.getAttribute(f.name) || '').split(/\s+/) : [f.type === 'toggle' ? (i.hasAttribute(f.name) ? 'on' : 'off') : (i.getAttribute(f.name) || '')]).includes(v);
      html(sel, `<option value="">${esc('Any ' + (f.label || '').toLowerCase())} (${base.length})</option>` + opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)} (${base.filter((i) => has(i, v)).length})</option>`).join(''));
      if (document.activeElement !== sel) sel.value = filtered[f.name] || '';
      sel.onchange = () => {
        const next = { ...filtered };
        if (sel.value) next[f.name] = sel.value; else delete next[f.name];
        const v = Object.entries(next).map(([k, x]) => `${k}=${x}`).join(' ');
        setAttr(col, 'filtered', v || null, { look: true });
      };
      keep.add(sel);
    }
    if (searchFields.length) {
      const box = ensure(bar, 'search', 'input', 'dp-in dp-search', null);
      box.type = 'search';
      box.placeholder = 'Search';
      box.setAttribute('aria-label', 'Search ' + searchFields.map((n) => byName.get(n).label.toLowerCase()).join(', '));
      box.setAttribute('enterkeyhint', 'search');
      if (box.value !== (col.__q || '') && document.activeElement !== box) box.value = col.__q || '';
      box.oninput = () => { col.__q = box.value; schedule(); };
      keep.add(box);
    }
    let page = null;
    if (fit === 'paged' && groups) {
      page = col.dataset.dpPage && groups.some((g) => g.value === col.dataset.dpPage) ? col.dataset.dpPage : groups[0].value;
      col.dataset.dpPage = page;
      // The column switcher: a segmented control while its labels fit, a
      // menu after that. Never sideways.
      const count = (g) => `${shown.filter((i) => groupOf(i) === g.value).length}${g.limit !== undefined ? ' of ' + g.limit : ''}`;
      const need = groups.reduce((t, g) => t + (g.label.length + count(g).length + 1) * 7.6 + 26, 8);
      if (need <= w) {
        ensure(bar, 'pages-menu', 'select', 'dp-pick dp-pages', null).remove();
        const seg = ensure(bar, 'pages', 'div', 'dp-seg dp-pages', null);
        seg.setAttribute('role', 'group');
        html(seg, groups.map((g) => `<button type="button" data-v="${esc(g.value)}" aria-pressed="${g.value === page}">${esc(g.label)} <span class="dp-n">${count(g)}</span></button>`).join(''));
        seg.onclick = (e) => { const b = e.target.closest('button'); if (b) { col.dataset.dpPage = b.dataset.v; schedule(); } };
        keep.add(seg);
      } else {
        ensure(bar, 'pages', 'div', 'dp-seg dp-pages', null).remove();
        const sel = ensure(bar, 'pages-menu', 'select', 'dp-pick dp-pages', null);
        sel.setAttribute('aria-label', 'Column');
        html(sel, groups.map((g) => `<option value="${esc(g.value)}">${esc(g.label)} (${esc(count(g))})</option>`).join(''));
        if (document.activeElement !== sel) sel.value = page;
        sel.onchange = () => { col.dataset.dpPage = sel.value; schedule(); };
        keep.add(sel);
      }
    }
    const grow = ensure(bar, 'grow', 'span', 'dp-grow', null); keep.add(grow);
    for (const a of bulkActs) {
      const b = ensure(bar, 'bulk-' + (M()?.id?.(a) || a.getAttribute('label')), 'button', 'dp-btn', null);
      b.type = 'button';
      if (b.textContent !== a.getAttribute('label')) b.textContent = a.getAttribute('label');
      const targets = shown.filter((i) => actionOffered(a, i));
      b.disabled = !targets.length && !a.hasAttribute('data-marble-run');
      b.classList.toggle('marble-dp-danger', a.hasAttribute('remove') || a.hasAttribute('confirm'));
      b.onclick = () => runAction(a, shown.filter((i) => actionOffered(a, i)));
      keep.add(b);
    }
    const addWords = derived ? null : A('add');
    if (addWords !== null && fit !== 'thread') {
      const add = ensure(bar, 'add', 'button', 'dp-add', null);
      add.type = 'button';
      if (add.textContent !== addWords) add.textContent = addWords;
      add.onclick = () => addItem(col, fields, groupBy, page);
      keep.add(add);
    }
    for (const c of [...bar.children]) if (!keep.has(c)) c.remove();
    setA(bar, 'hidden', bar.children.length <= 1 ? '' : null);

    // Group heads and column backgrounds.
    const heads = new Set();
    const listish = ['list', 'task-list', 'stacked'].includes(fit);
    if (groups && (fit === 'columns' || listish)) {
      let anchor = bar.nextSibling;
      groups.forEach((g) => {
        const n = shown.filter((i) => groupOf(i) === g.value).length;
        if (fit !== 'columns' && !n) return;
        const h = ensure(col, 'g-' + g.value, 'h3', fit === 'columns' ? 'dp-group dp-colhead' : 'dp-group', anchor);
        h.className = fit === 'columns' ? 'dp-group dp-colhead' : 'dp-group';
        h.dataset.dpG = g.value;
        const full = g.limit !== undefined && n >= g.limit;
        html(h, `${esc(g.label)} <span class="dp-n${full ? ' dp-full' : ''}">${n}${g.limit !== undefined ? ' of ' + g.limit : ''}</span>${addWords !== null && !full && groupBy.type !== 'date' && groupBy.type !== 'datetime' ? `<button type="button" class="dp-gadd" data-g="${esc(g.value)}" aria-label="${esc(addWords + ' in ' + g.label)}">+</button>` : ''}`);
        h.onclick = (e) => { const b = e.target.closest('.dp-gadd'); if (b) addItem(col, fields, groupBy, b.dataset.g); };
        anchor = h.nextSibling;
        heads.add(h);
        if (fit === 'columns') { const bg = ensure(col, 'bg-' + g.value, 'div', 'dp-colbg', col.firstChild); bg.dataset.dpG = g.value; heads.add(bg); }
      });
    }
    for (const c of [...col.children]) if (c.dataset?.dpK && /^(g|bg)-/.test(c.dataset.dpK) && !heads.has(c)) c.remove();

    // Empty.
    const emptyWords = A('empty');
    if (!shown.length && (emptyWords || (all.length && (q || Object.keys(filtered).length)))) html(ensure(col, 'empty', 'p', 'dp-empty', null), esc(all.length ? 'Nothing matches.' : emptyWords));
    else ensure(col, 'empty', 'p', 'dp-empty', null).remove();

    // Items.
    const openId = od?.getAttribute('open');
    const cover = A('cover');
    for (const item of all) {
      const done = toggle && item.hasAttribute(toggle.name);
      setA(item, 'data-dp-done', done ? '' : null);
      setA(item, 'data-dp-g', groupBy ? groupOf(item) : null);
      setA(item, 'data-dp-hl', hl && truthy(evalIn(item, hl)) ? '' : null);
      item.classList.toggle('marble-open', !!openId && idOf(item) === openId);
      if (od) setA(item, 'tabindex', '0');
      for (const fe of ownFields(item)) {
        const f = byName.get(fe.getAttribute('field'));
        if (fe.localName === 'img') { setA(fe, 'data-dp-cover', cover && f?.name === cover ? '' : null); setA(fe, 'data-dp-show', (cover && f?.name === cover) || show.includes(f?.name) ? null : '0'); continue; }
        if (MEDIA.has(f?.type)) { setA(fe, 'data-dp-r', 'media'); setA(fe, 'data-dp-show', show.includes(f.name) ? null : '0'); continue; }
        const isTitle = f === title;
        setA(fe, 'data-dp-r', isTitle ? 'title' : 'word');
        const shownF = isTitle || show.includes(f?.name);
        setA(fe, 'data-dp-show', shownF ? null : '0');
        if (isTitle) setA(fe, 'data-dp-ph', f?.a?.placeholder ?? f?.label ?? '');
        const edit = editableInline && f && isWord(f.type) && shownF && fit !== 'thread';
        setA(fe, 'contenteditable', edit ? 'plaintext-only' : null);
        if (edit) wireText(fe);
      }
      // Nested collections show in place, under their record, when the
      // record is not opened in a detail.
      for (const n of [...item.children].filter((c) => c.localName === 'dp-collection' && c.getAttribute('field'))) setA(n, 'data-dp-off', od || !show.includes(n.getAttribute('field')) ? '' : null);
      // Tick.
      if (toggle && (fit === 'task-list')) {
        const ck = ensure(item, 'check', 'button', 'dp-check', item.firstChild);
        ck.type = 'button';
        ck.setAttribute('role', 'checkbox');
        ck.setAttribute('aria-checked', String(done));
        ck.setAttribute('aria-label', toggle.label);
        html(ck, ICON.check);
        ck.onclick = (e) => { e.stopPropagation(); commit(toggleOps(item, toggle)); };
      } else ensure(item, 'check', 'button', 'dp-check', item.firstChild).remove();
      // A one toggle shows as a radio on each record.
      const oneF = fields.find((f) => f.type === 'toggle' && f.a?.one !== undefined);
      if (oneF && !(fit === 'task-list' && oneF === toggle)) {
        const r = ensure(item, 'one', 'button', 'dp-radio', item.firstChild);
        r.type = 'button';
        r.setAttribute('role', 'radio');
        r.setAttribute('aria-checked', String(item.hasAttribute(oneF.name)));
        r.setAttribute('aria-label', oneF.label);
        r.onclick = (e) => { e.stopPropagation(); commit(toggleOps(item, oneF)); };
      } else ensure(item, 'one', 'button', 'dp-radio', item.firstChild).remove();
      // Meta: the scalar fields `show` names. A board's and a grouped list's
      // group field is the column or section already.
      // A date group keeps its field in the row: the day is the section, the time is the row's.
      const metaFields = shownScalars.filter((f) => (f !== groupBy || f.type === 'datetime') && f !== oneF || !(fit === 'columns' || fit === 'paged' || (groups && listish)));
      for (const c of [...item.children]) if (c.dataset?.dpK?.startsWith('cell-')) c.remove();
      if (fit === 'table') {
        ensure(item, 'meta', 'span', 'dp-meta', null).remove();
        for (const f of shownScalars) html(ensure(item, 'cell-' + f.name, 'span', 'dp-cell', null), scalarHTML(f, item.getAttribute(f.name), item));
      } else if (fit === 'stacked') {
        ensure(item, 'meta', 'span', 'dp-meta', null).remove();
        for (const f of metaFields.slice(0, 3)) {
          const v = scalarHTML(f, item.getAttribute(f.name), item);
          if (v) html(ensure(item, 'cell-' + f.name, 'div', 'dp-line', null), `<span>${esc(f.label)}</span><span>${v}</span>`);
        }
      } else if (!VIEW_FITS.has(fit) || fit === 'tree' || fit === 'focus' || fit === 'placed-list' || fit === 'canvas' || fit === 'thread' || fit === 'matrix' || fit === 'matrix-week') {
        const meta = ensure(item, 'meta', 'span', 'dp-meta', null);
        html(meta, metaFields.filter((f) => !(fit.startsWith('matrix') && f.a?.calc === undefined && f.type === 'dates')).map((f) => scalarHTML(f, item.getAttribute(f.name), item)).filter(Boolean).join(''));
        setA(meta, 'hidden', meta.innerHTML ? null : '');
      }
      // Row actions: the person's actions, Move to, Remove.
      const actHTML = [];
      for (const a of rowActs) if (actionOffered(a, item) && fit !== 'focus') actHTML.push(`<button type="button" class="dp-act-btn" data-act="${esc(M()?.id?.(a) || a.getAttribute('label'))}">${esc(a.getAttribute('label'))}</button>`);
      if (groupBy && groups && (fit === 'paged' || fit === 'columns') && ['choice', 'ref', 'person'].includes(groupBy.type)) {
        const from = groupOf(item);
        const ok = groups.filter((g) => g.value === from || moveAllowed(groupBy, groups, from, g.value, col).ok);
        actHTML.push(`<label class="dp-icon"><span class="dp-vh">Move to</span>${ICON.move}<select data-move style="position:absolute;inset:0;opacity:0;cursor:pointer" aria-label="Move to">${ok.map((g) => `<option value="${esc(g.value)}"${g.value === from ? ' selected' : ''}>${esc(g.label)}</option>`).join('')}</select></label>`);
      }
      if (removable && fit !== 'focus') actHTML.push(`<button type="button" class="dp-icon" data-remove aria-label="Remove">${ICON.trash}</button>`);
      const act = ensure(item, 'act', 'span', 'dp-act', null);
      html(act, actHTML.join(''));
      setA(act, 'hidden', actHTML.length ? null : '');
      act.onclick = (e) => {
        e.stopPropagation();
        if (e.target.closest('[data-remove]')) removeItem(item, title);
        const b = e.target.closest('[data-act]');
        if (b) { const a = rowActs.find((x) => (M()?.id?.(x) || x.getAttribute('label')) === b.dataset.act); if (a) runAction(a, [item]); }
      };
      const ms = act.querySelector('select[data-move]');
      if (ms) { ms.parentElement.style.position = 'relative'; ms.onchange = () => { if (ms.value !== groupOf(item)) commit(groupOps(groupBy, item, ms.value)); }; }
      if (od) item.onclick = (e) => { const nc = e.target.closest('dp-collection'); if (e.target.closest('.dp-act,.dp-check,.dp-radio,a') || (nc && item.contains(nc))) return; openRecord(od, item); };
      if (od) item.onkeydown = (e) => { if (e.key === 'Enter' && e.target === item) openRecord(od, item); };
      if ((reorder && !VIEW_FITS.has(fit)) || (groupBy && fit === 'columns')) wireDrag(item, col);
    }

    // Placement rules for this collection, generated from its schema.
    const rules = [];
    const sel = (it) => `${K} > dp-item[${M()?.id?.(it) ? `data-marble-id="${M().id(it)}"` : `data-dp-tmp="${idOf(it)}"`}]`;
    const ranked = !!q;
    if ((groups && listish) || ((sortBy || ranked) && fit !== 'columns' && !VIEW_FITS.has(fit)) || ((sortBy || ranked) && ['thread', 'focus', 'placed-list', 'matrix', 'matrix-week'].includes(fit))) {
      rules.push(`${K} > .dp-bar { order: -1 }`, `${K} > .dp-empty { order: 999999 }`, `${K} > .dp-composer { order: 999998 }`);
      if (groups) groups.forEach((g, gi) => rules.push(`${K} > .dp-group[data-dp-g="${CSS.escape(g.value)}"] { order: ${(gi + 1) * 10000 - 1} }`));
      for (const it of all) {
        const gi = groups ? Math.max(0, groups.findIndex((g) => g.value === groupOf(it))) : 0;
        rules.push(`${sel(it)} { order: ${(gi + 1) * 10000 + (sortBy || ranked ? it.__ord : 0)} }`);
      }
    }
    if (fit === 'cards' && sortBy) for (const it of all) rules.push(`${sel(it)} { order: ${it.__ord ?? 0} }`);
    if (fit === 'paged' && groups) rules.push(`${K} > dp-item:not([data-dp-g="${CSS.escape(page)}"]) { display: none }`);
    if (fit === 'columns' && groups) {
      rules.push(`${K} { grid-template-columns: repeat(${groups.length}, minmax(0, 1fr)) }`);
      groups.forEach((g, gi) => rules.push(`${K} > [data-dp-g="${CSS.escape(g.value)}"] { grid-column: ${gi + 1} / span 1 }`));
      const spans = new Set();
      for (const el of col.querySelectorAll(':scope > dp-item, :scope > .dp-colhead, :scope > .dp-bar')) if (el.dataset.dpSpan) spans.add(el.dataset.dpSpan);
      for (const s of spans) rules.push(`${K} > [data-dp-span="${s}"] { grid-row-end: span ${s} }`);
      rules.push(`${K} > .dp-colbg { top: ${col.__barH || 0}px }`);
      measureSoon(col);
    }
    if (fit === 'table') {
      const cols = [title, ...show.map((n) => byName.get(n)).filter((f) => f !== title)];
      rules.push(`${K} { grid-template-columns: minmax(10rem, 2fr) ${cols.slice(1).map(() => 'minmax(6.5rem, 1fr)').join(' ')} ${removable || rowActs.length ? 'auto' : ''} }`);
      cols.forEach((f, ci) => {
        if (isWord(f.type)) rules.push(`${K} > dp-item > [field="${CSS.escape(f.name)}"] { grid-column: ${ci + 1}; grid-row: 1 }`);
        else rules.push(`${K} > dp-item > [data-dp-k="cell-${CSS.escape(f.name)}"] { grid-column: ${ci + 1}; grid-row: 1 }`);
      });
      if (removable || rowActs.length) rules.push(`${K} > dp-item > .dp-act { grid-column: ${cols.length + 1}; grid-row: 1; opacity: 1 }`);
      const th = ensure(col, 'thead', 'div', 'dp-thead', bar.nextSibling);
      html(th, cols.map((f) => `<span>${esc(f.label)}</span>`).join('') + (removable || rowActs.length ? '<span></span>' : ''));
    } else ensure(col, 'thead', 'div', 'dp-thead', null).remove();
    // The views 2.1 added draw themselves.
    const ctx = { col, K, fields, byName, title, all, shown, fit, w, groups, groupBy, groupOf, show, od, rules, bar, A, days, rowActs, sortBy, filtered, passesWith };
    for (const c of [...col.children]) if (c.dataset?.dpK === 'vw' && !VIEW_FITS.has(fit)) c.remove();
    if (VIEW_FITS.has(fit)) VIEWS[fit]?.(ctx);
    for (const h of COLLECTION_HOOKS) { try { h(ctx); } catch (e) { console.error('[dpml]', e); } }
    const st = ensure(col, 'style', 'style', '', null);
    const css = rules.join('\n');
    if (st.textContent !== css) st.textContent = css;
  }

  const VIEWS = {};
  // ------------------------------------------------------------ the views 2.1 added
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const parseDay = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return isoDay(d); };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WD = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const hideItems = (ctx) => ctx.rules.push(`${ctx.K} > dp-item { display: none !important }`);
  const vw = (ctx, cls) => { const v = ensure(ctx.col, 'vw', 'div', 'dp-vw ' + cls, ctx.bar.nextSibling); v.className = 'dp-vw ' + cls; return v; };
  const toneOf = (f, item) => { if (!f) return 0; const v = item.getAttribute(f.name); const i = f.options ? f.options.findIndex((o) => o.value === v) : -1; return i < 0 ? 0 : i % 4; };
  const openOrNothing = (ctx, item) => { if (ctx.od && item) openRecord(ctx.od, item); };
  const dateField = (ctx, attr) => ctx.byName.get(ctx.A(attr)) || ctx.fields.find((f) => f.type === 'date' || f.type === 'datetime');

  // A chart over records: the x field's groups (dates by bucket), the y
  // measure, and a mark. Drawn in SVG on the web, Swift Charts on iOS.
  function chartData(fields, recs, A, page) {
    const byName = new Map(fields.map((f) => [f.name, f]));
    const xf = byName.get(A('x-by'));
    const [kind, yname] = (A('measure') || 'count').split(':');
    const bucket = A('bucket') || 'month';
    const keyFor = (r) => {
      if (!xf) return '';
      const v = r.el.getAttribute(xf.name) || (r.t[xf.name]?.text ?? '');
      if (xf.type === 'date' || xf.type === 'datetime') { const d = String(v).slice(0, 10); return bucket === 'day' ? d : bucket === 'week' ? addDays(d, -((parseDay(d).getDay() + 6) % 7)) : d.slice(0, 7); }
      return v;
    };
    const labelFor = (k) => {
      if (!xf) return k;
      if (xf.type === 'date' || xf.type === 'datetime') { if (k.length === 7) return MONTHS[+k.slice(5, 7) - 1] + (k.slice(0, 4) !== String(new Date().getFullYear()) ? ' ' + k.slice(2, 4) : ''); return fmtDate(k); }
      if (xf.type === 'choice') return xf.options.find((o) => o.value === k)?.label || k || '—';
      if (xf.type === 'ref') { const c = refCol(xf); const r = c && findByKey(c, k); return r ? titleOf(r) : k || '—'; }
      return k || '—';
    };
    const groups = new Map();
    for (const r of recs) { const k = keyFor(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    let keys = [...groups.keys()];
    if (xf && (xf.type === 'date' || xf.type === 'datetime')) keys.sort();
    else if (xf?.type === 'choice') keys.sort((a, b) => xf.options.findIndex((o) => o.value === a) - xf.options.findIndex((o) => o.value === b));
    const m = modelOf(fields, []);
    const rows = keys.map((k) => {
      const model = { ...m, items: modelOf(fields, groups.get(k)).items };
      let v = 0;
      try { v = derive(model, { measure: kind === 'count' ? 'count' : `${kind}:${yname}` }, page) || 0; } catch (e) { v = 0; }
      // A bar whose records all hold one value of x can stand for that value.
      const raws = new Set(groups.get(k).map((r) => (xf ? r.el.getAttribute(xf.name) : null)));
      // Only a value a filter can hold: one word, not a toggle's empty value (as the phone).
      const one = raws.size === 1 ? [...raws][0] : null;
      return { key: k, label: labelFor(k), value: v, raw: one && !/\s/.test(one) && xf && !['tags', 'refs', 'toggle'].includes(xf.type) ? one : null };
    });
    const yf = byName.get(yname);
    return { rows, money: yf?.type === 'money', currency: yf?.currency || 'USD', ylabel: kind === 'count' ? 'Count' : `${kind === 'sum' ? 'Total' : kind === 'avg' ? 'Average' : kind} ${yf?.label?.toLowerCase() || ''}`.trim() };
  }
  function chartHTML(data, mark, picked = null, pressable = false) {
    const dim = (r) => (picked !== null && r.raw !== picked ? ' dp-cdim' : '');
    const keyA = (r) => (pressable && r.raw !== null && r.raw !== undefined ? ` data-key="${esc(r.raw)}" tabindex="0" role="button" aria-pressed="${r.raw === picked}"` : '');
    const fmt = (v) => (data.money ? formatValue(v, 'money', data.currency) : formatValue(v, 'number'));
    if (!data.rows.length) return `<p class="dp-empty">Nothing to chart.</p>`;
    if (mark === 'table') {
      const rows = [...data.rows].sort((a, b) => b.value - a.value);
      return `<table class="dp-ctable"><thead><tr><th></th><th class="n">${esc(data.ylabel)}</th></tr></thead><tbody>${rows.map((r) => `<tr><th>${esc(r.label)}</th><td class="n">${esc(fmt(r.value))}</td></tr>`).join('')}</tbody></table>`;
    }
    const W = 640, H = 220, padL = 8, padB = 26, padT = 18;
    const max = Math.max(...data.rows.map((r) => r.value), 1);
    const n = data.rows.length;
    const cw = (W - padL * 2) / n;
    const y = (v) => padT + (H - padT - padB) * (1 - v / max);
    let marks = '';
    if (mark === 'line') {
      const pts = data.rows.map((r, i) => `${(padL + cw * (i + 0.5)).toFixed(1)},${y(r.value).toFixed(1)}`);
      marks = `<polyline points="${pts.join(' ')}" class="dp-cline"/>` + data.rows.map((r, i) => `<circle cx="${(padL + cw * (i + 0.5)).toFixed(1)}" cy="${y(r.value).toFixed(1)}" r="3.5" class="dp-cdot${dim(r)}"${keyA(r)}><title>${esc(r.label)}: ${esc(fmt(r.value))}</title></circle>`).join('');
    } else {
      const bw = Math.min(56, cw * 0.62);
      marks = data.rows.map((r, i) => { const x = padL + cw * (i + 0.5) - bw / 2; return `<rect x="${x.toFixed(1)}" y="${y(r.value).toFixed(1)}" width="${bw.toFixed(1)}" height="${(H - padB - y(r.value)).toFixed(1)}" rx="3" class="dp-cbar${dim(r)}"${keyA(r)}><title>${esc(r.label)}: ${esc(fmt(r.value))}</title></rect>`; }).join('');
    }
    const labels = data.rows.map((r, i) => `<text x="${(padL + cw * (i + 0.5)).toFixed(1)}" y="${H - 8}" class="dp-cx">${esc(r.label)}</text>`).join('');
    const values = data.rows.map((r, i) => `<text x="${(padL + cw * (i + 0.5)).toFixed(1)}" y="${(y(r.value) - 5).toFixed(1)}" class="dp-cv">${esc(fmt(r.value))}</text>`).join('');
    return `<svg class="dp-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(data.ylabel)} by group"><line x1="${padL}" x2="${W - padL}" y1="${H - padB}" y2="${H - padB}" class="dp-caxis"/>${marks}${values}${labels}</svg>`;
  }
  // A bar stands for one value of x when x is not a date bucketed wider than
  // a day; pressing it files the collection's filter (a look), as the filter
  // menu does, and the other bars stay, faded. Pressing it again clears it.
  const chartPressable = (ctx) => !!ctx.byName.get(ctx.A('x-by'));
  function chartRecords(ctx) {
    const xn = ctx.A('x-by');
    const picked = ctx.filtered?.[xn] ?? null;
    if (picked === null || !ctx.passesWith) return { recs: ctx.shown, picked: null };
    const others = { ...ctx.filtered }; delete others[xn];
    return { recs: ctx.all.filter((i) => ctx.passesWith(i, others)), picked };
  }
  function wireChartPress(ctx, v, data, picked) {
    if (!chartPressable(ctx)) return;
    const xn = ctx.A('x-by');
    const press = (k) => {
      const next = { ...(ctx.filtered || {}) };
      if (next[xn] === k) delete next[xn]; else next[xn] = k;
      const val = Object.entries(next).map(([a, b]) => `${a}=${b}`).join(' ');
      setAttr(ctx.col, 'filtered', val || null, { look: true });
    };
    v.addEventListener('click', (e) => { const m = e.target.closest('[data-key]'); if (m) press(m.dataset.key); else if (e.target.closest('[data-cshowall]')) { const cur = ctx.filtered?.[xn]; if (cur !== undefined) press(cur); } });
    v.addEventListener('keydown', (e) => { const m = e.target.closest?.('[data-key]'); if (m && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); press(m.dataset.key); } });
  }
  VIEWS.chart = (ctx) => {
    hideItems(ctx);
    const v = vw(ctx, 'dp-vw-chart');
    const { recs, picked } = chartRecords(ctx);
    const data = chartData(ctx.fields, recs.map((i) => record(i, ctx.fields)), ctx.A, PAGE);
    const row = picked !== null ? data.rows.find((r) => r.raw === picked) : null;
    html(v, (row ? `<div class="dp-calhead"><span>Only ${esc(row.label)}</span><span class="dp-grow"></span><button type="button" class="dp-btn" data-cshowall>Show all</button></div>` : '') + chartHTML(data, valueOf(ctx.col, 'collection', 'mark'), picked, chartPressable(ctx)));
    if (!v.__press) { v.__press = true; v.__ctx = ctx; wireChartPress({ get A() { return v.__ctx.A; }, get byName() { return v.__ctx.byName; }, get filtered() { return v.__ctx.filtered; }, get col() { return v.__ctx.col; } }, v, data, null); }
    v.__ctx = ctx;
  };

  // Calendar: a month, a week of hours, or an agenda.
  function calCursor(ctx, df) {
    if (!ctx.col.__day) {
      const today = isoDay(new Date());
      const ds = ctx.all.map((i) => String(i.getAttribute(df.name) || '').slice(0, 10)).filter(Boolean).sort();
      ctx.col.__day = ds.some((d) => d.slice(0, 7) === today.slice(0, 7)) || !ds.length ? today : ds[0];
    }
    return ctx.col.__day;
  }
  function calHead(ctx, label, step) {
    return `<div class="dp-calhead"><button type="button" class="dp-icon" data-step="-1" aria-label="Earlier">${ICON.back}</button><strong>${esc(label)}</strong><button type="button" class="dp-icon dp-flip" data-step="1" aria-label="Later">${ICON.back}</button><button type="button" class="dp-btn" data-today>Today</button></div>`;
  }
  function wireCal(ctx, v, df, step) {
    v.onclick = (e) => {
      const s = e.target.closest('[data-step]');
      if (s) { ctx.col.__day = step(ctx.col.__day, +s.dataset.step); schedule(); return; }
      if (e.target.closest('[data-today]')) { ctx.col.__day = isoDay(new Date()); schedule(); return; }
      const ev = e.target.closest('[data-rec]');
      if (ev) { openOrNothing(ctx, byId(ev.dataset.rec)); return; }
      const cell = e.target.closest('[data-day]');
      if (cell && ctx.A('add') !== null) addItem(ctx.col, ctx.fields, null, null, { [df.name]: df.type === 'datetime' ? cell.dataset.day + 'T09:00' : cell.dataset.day });
    };
    // Drag an event to another day: one setAttr, the time kept.
    v.ondragstart = (e) => { const ev = e.target.closest('[data-rec]'); if (ev) { e.dataTransfer.setData('text/plain', ev.dataset.rec); e.dataTransfer.effectAllowed = 'move'; } };
    v.ondragover = (e) => { if (e.target.closest('[data-day]')) e.preventDefault(); };
    v.ondrop = (e) => {
      const cell = e.target.closest('[data-day]'); const id = e.dataTransfer.getData('text/plain');
      const item = id && byId(id); if (!cell || !item) return;
      e.preventDefault();
      const old = item.getAttribute(df.name) || '';
      const next = df.type === 'datetime' ? cell.dataset.day + (old.slice(10) || 'T09:00') : cell.dataset.day;
      if (next !== old) setAttr(item, df.name, next);
    };
  }
  const evChip = (ctx, item, cf, timeF) => {
    const t = titleOf(item) || '—';
    const tm = timeF ? item.getAttribute(timeF.name) : (item.getAttribute(dateField(ctx, 'date-by').name) || '').slice(11, 16);
    return `<button type="button" class="dp-ev dp-t${toneOf(cf, item)}" draggable="true" data-rec="${esc(idOf(item))}">${tm ? `<span class="dp-evt">${esc(fmtTime(tm))}</span>` : ''}${esc(t)}</button>`;
  };
  VIEWS.month = (ctx) => {
    hideItems(ctx);
    const df = dateField(ctx, 'date-by'); if (!df) return;
    const cf = ctx.byName.get(ctx.A('color-by'));
    const timeF = ctx.fields.find((f) => f.type === 'time');
    const day = calCursor(ctx, df);
    const first = parseDay(day.slice(0, 7) + '-01');
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const today = isoDay(new Date());
    const byDay = new Map();
    for (const i of ctx.shown) { const d = String(i.getAttribute(df.name) || '').slice(0, 10); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(i); }
    for (const list of byDay.values()) if (timeF) list.sort((a, b) => String(a.getAttribute(timeF.name) || '99').localeCompare(String(b.getAttribute(timeF.name) || '99')));
    let cells = '';
    for (let k = 0; k < 42; k++) {
      const d = new Date(start); d.setDate(start.getDate() + k);
      const iso = isoDay(d);
      if (k >= 35 && d.getMonth() !== first.getMonth()) break;
      const evs = byDay.get(iso) || [];
      cells += `<div class="dp-day${d.getMonth() !== first.getMonth() ? ' dp-other' : ''}${iso === today ? ' dp-today' : ''}" data-day="${iso}"><span class="dp-dn">${d.getDate()}</span>${evs.slice(0, 3).map((i) => evChip(ctx, i, cf, timeF)).join('')}${evs.length > 3 ? `<span class="dp-more">${evs.length - 3} more</span>` : ''}</div>`;
    }
    const v = vw(ctx, 'dp-vw-month');
    html(v, calHead(ctx, `${MONTHS[first.getMonth()]} ${first.getFullYear()}`) + `<div class="dp-month">${WD.map((w) => `<div class="dp-wd">${w}</div>`).join('')}${cells}</div>`);
    wireCal(ctx, v, df, (d, n) => { const x = parseDay(d); x.setMonth(x.getMonth() + n, 1); return isoDay(x); });
  };
  VIEWS.week = (ctx) => {
    hideItems(ctx);
    const df = dateField(ctx, 'date-by'); if (!df) return;
    const cf = ctx.byName.get(ctx.A('color-by'));
    const times = ctx.fields.filter((f) => f.type === 'time');
    const [sf, ef] = times;
    const day = calCursor(ctx, df);
    const monday = addDays(day, -((parseDay(day).getDay() + 6) % 7));
    const H0 = 7, H1 = 21, rowH = 2.2;
    const mins = (t) => { const m = String(t || '').match(/(\d{2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
    let cols = '';
    for (let k = 0; k < 7; k++) {
      const iso = addDays(monday, k);
      const evs = ctx.shown.filter((i) => String(i.getAttribute(df.name) || '').slice(0, 10) === iso);
      const allDay = evs.filter((i) => mins(sf ? i.getAttribute(sf.name) : (i.getAttribute(df.name) || '').slice(11)) === null);
      const timed = evs.filter((i) => !allDay.includes(i));
      cols += `<div class="dp-wcol" data-day="${iso}"><div class="dp-wh${iso === isoDay(new Date()) ? ' dp-today' : ''}">${WD[k]} ${parseDay(iso).getDate()}</div><div class="dp-wall">${allDay.map((i) => evChip(ctx, i, cf, null)).join('')}</div><div class="dp-wgrid" style="height:${(H1 - H0) * rowH}rem">${timed.map((i) => {
        const a = mins(sf ? i.getAttribute(sf.name) : (i.getAttribute(df.name) || '').slice(11)); const b = mins(ef ? i.getAttribute(ef.name) : null) ?? a + 45;
        const top = Math.max(0, (a / 60 - H0) * rowH); const h = Math.max(1.2, ((b - a) / 60) * rowH);
        return `<button type="button" class="dp-ev dp-wev dp-t${toneOf(cf, i)}" draggable="true" data-rec="${esc(idOf(i))}" style="top:${top}rem;height:${h}rem"><span class="dp-evt">${esc(fmtTime(String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0')))}</span>${esc(titleOf(i))}</button>`;
      }).join('')}</div></div>`;
    }
    const hours = Array.from({ length: H1 - H0 }, (_, h) => `<div style="height:${rowH}rem">${(H0 + h) % 12 || 12}${H0 + h < 12 ? ' am' : ' pm'}</div>`).join('');
    const v = vw(ctx, 'dp-vw-week');
    const last = parseDay(addDays(monday, 6));
    html(v, calHead(ctx, `${MONTHS[parseDay(monday).getMonth()]} ${parseDay(monday).getDate()} to ${MONTHS[last.getMonth()]} ${last.getDate()}`) + `<div class="dp-week"><div class="dp-hours"><div class="dp-wh"></div><div class="dp-wall"></div>${hours}</div>${cols}</div>`);
    wireCal(ctx, v, df, (d, n) => addDays(d, 7 * n));
  };
  VIEWS.agenda = (ctx) => {
    hideItems(ctx);
    const df = dateField(ctx, 'date-by'); if (!df) return;
    const cf = ctx.byName.get(ctx.A('color-by'));
    const timeF = ctx.fields.find((f) => f.type === 'time');
    const day = calCursor(ctx, df);
    const from = day.slice(0, 7) + '-01';
    const byDay = new Map();
    for (const i of ctx.shown) { const d = String(i.getAttribute(df.name) || '').slice(0, 10); if (d >= from) { if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(i); } }
    const days = [...byDay.keys()].sort();
    const v = vw(ctx, 'dp-vw-agenda');
    html(v, calHead(ctx, `From ${fmtDate(from)}`) + (days.length ? days.map((d) => `<div class="dp-aday" data-day="${d}"><div class="dp-ah">${esc(dayLabel(d))}</div>${byDay.get(d).map((i) => evChip(ctx, i, cf, timeF)).join('')}</div>`).join('') : `<p class="dp-empty">Nothing from ${esc(fmtDate(from))} on.</p>`));
    wireCal(ctx, v, df, (d, n) => { const x = parseDay(d); x.setMonth(x.getMonth() + n, 1); return isoDay(x); });
  };

  // Timeline: lanes down the side, time across, bars for ranges and diamonds
  // for milestones; drag a bar to move both its dates.
  VIEWS.timeline = (ctx) => {
    hideItems(ctx);
    const sf = dateField(ctx, 'start-by'); if (!sf) return;
    const ef = ctx.byName.get(ctx.A('end-by'));
    const lanes = ctx.groups || [{ value: null, label: '' }];
    const recs = ctx.shown.filter((i) => i.getAttribute(sf.name));
    const starts = recs.map((i) => String(i.getAttribute(sf.name)).slice(0, 10));
    const ends = recs.map((i) => String((ef && i.getAttribute(ef.name)) || i.getAttribute(sf.name)).slice(0, 10));
    if (!recs.length) { html(vw(ctx, 'dp-vw-tl'), '<p class="dp-empty">Nothing dated yet.</p>'); return; }
    const scale = valueOf(ctx.col, 'collection', 'scale');
    let t0 = [...starts].sort()[0], t1 = [...ends].sort().slice(-1)[0];
    if (scale !== 'all') {
      const span = { day: 1, week: 7, month: 31 }[scale];
      if (!ctx.col.__t0) ctx.col.__t0 = scale === 'day' ? isoDay(new Date()) : t0;
      t0 = ctx.col.__t0; t1 = addDays(t0, span - 1);
    } else { t0 = addDays(t0, -1); t1 = addDays(t1, 1); }
    const dn = (s) => Math.round((parseDay(s) - parseDay(t0)) / 86400000);
    const total = Math.max(1, dn(t1) + 1);
    const pct = (s) => (100 * dn(s)) / total;
    // Ticks: days for short spans, the 1st of each month otherwise.
    let ticks = '';
    for (let k = 0; k < total; k++) {
      const d = addDays(t0, k);
      if (total <= 31 ? (total <= 14 || parseDay(d).getDay() === 1) : d.endsWith('-01')) ticks += `<span class="dp-tick" style="left:${(100 * k) / total}%">${total <= 31 ? parseDay(d).getDate() : MONTHS[parseDay(d).getMonth()]}</span>`;
    }
    const today = isoDay(new Date());
    const todayLine = today >= t0 && today <= t1 ? `<span class="dp-now" style="left:${pct(today)}%"></span>` : '';
    const rows = lanes.map((lane) => {
      const inLane = recs.filter((i) => !ctx.groupBy || ctx.groupOf(i) === lane.value);
      return `<div class="dp-lane"><div class="dp-lname">${esc(lane.label)}</div><div class="dp-ltrack">${todayLine}${inLane.map((i) => {
        const s = String(i.getAttribute(sf.name)).slice(0, 10); const e = ef && i.getAttribute(ef.name) ? String(i.getAttribute(ef.name)).slice(0, 10) : null;
        if (!e) return `<button type="button" class="dp-mile" data-rec="${esc(idOf(i))}" style="left:${pct(s)}%" title=""><span class="dp-dia"></span><span class="dp-mlabel">${esc(titleOf(i))}</span></button>`;
        const l = Math.max(0, pct(s)); const r = Math.min(100, pct(addDays(e, 1)));
        if (r <= 0 || l >= 100) return '';
        return `<button type="button" class="dp-tbar" data-rec="${esc(idOf(i))}" style="left:${l}%;width:${Math.max(r - l, 1.2)}%"><span>${esc(titleOf(i))}</span></button>`;
      }).join('')}</div></div>`;
    }).join('');
    const label = scale === 'all' ? `${fmtDate(addDays(t0, 1))} to ${fmtDate(addDays(t1, -1))}` : `${fmtDate(t0)} to ${fmtDate(t1)}`;
    const v = vw(ctx, 'dp-vw-tl');
    html(v, `<div class="dp-calhead">${scale !== 'all' ? `<button type="button" class="dp-icon" data-step="-1" aria-label="Earlier">${ICON.back}</button>` : ''}<strong>${esc(label)}</strong>${scale !== 'all' ? `<button type="button" class="dp-icon dp-flip" data-step="1" aria-label="Later">${ICON.back}</button>` : ''}</div><div class="dp-tl"><div class="dp-lane dp-ticks"><div class="dp-lname"></div><div class="dp-ltrack">${ticks}</div></div>${rows}</div>`);
    v.onclick = (e) => {
      const st = e.target.closest('[data-step]');
      if (st) { const span = { day: 1, week: 7, month: 31 }[scale] || 7; ctx.col.__t0 = addDays(ctx.col.__t0 || t0, span * +st.dataset.step); schedule(); return; }
      const b = e.target.closest('[data-rec]');
      if (b && !v.__dragged) openOrNothing(ctx, byId(b.dataset.rec));
    };
    // Drag a bar: the whole range moves by whole days, filed on release.
    v.onpointerdown = (e) => {
      const b = e.target.closest('.dp-tbar, .dp-mile'); if (!b || e.button !== 0) return;
      const item = byId(b.dataset.rec); const track = b.parentElement.getBoundingClientRect();
      const x0 = e.clientX; let dd = 0; v.__dragged = false;
      const move = (ev) => { dd = Math.round(((ev.clientX - x0) / track.width) * total); if (Math.abs(ev.clientX - x0) > 4) v.__dragged = true; b.style.transform = `translateX(${(dd / total) * track.width}px)`; };
      const up = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); b.style.transform = '';
        if (dd && item) {
          const ops = [{ type: 'setAttr', id: idOf(item), name: sf.name, value: shiftDate(item.getAttribute(sf.name), dd) }];
          if (ef && item.getAttribute(ef.name)) ops.push({ type: 'setAttr', id: idOf(item), name: ef.name, value: shiftDate(item.getAttribute(ef.name), dd) });
          commit(ops);
        }
        setTimeout(() => { v.__dragged = false; }, 0);
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    };
  };
  const shiftDate = (v, n) => addDays(String(v).slice(0, 10), n) + String(v).slice(10);
  VIEWS.lanes = (ctx) => {
    const sf = dateField(ctx, 'start-by'); if (!sf) return;
    const ef = ctx.byName.get(ctx.A('end-by'));
    // Under 480 points: a list by lane, each segment with its dates.
    for (const i of ctx.all) {
      const meta = ensure(i, 'meta', 'span', 'dp-meta', null);
      const s = i.getAttribute(sf.name); const e = ef && i.getAttribute(ef.name);
      html(meta, s ? `<span class="dp-num">${esc(fmtDate(String(s).slice(0, 10)))}${e ? ' to ' + esc(fmtDate(String(e).slice(0, 10))) : ''}</span>` : '');
      setA(meta, 'hidden', s ? null : '');
    }
    const order = [...ctx.all].sort((a, b) => String(a.getAttribute(sf.name) || '').localeCompare(String(b.getAttribute(sf.name) || '')));
    ctx.rules.push(`${ctx.K} { display: flex; flex-direction: column }`, `${ctx.K} > .dp-bar { order: -1 }`);
    (ctx.groups || [{ value: null }]).forEach((g, gi) => {
      const h = g.value !== null ? ensure(ctx.col, 'g-' + g.value, 'h3', 'dp-group', null) : null;
      if (h) { h.dataset.dpG = g.value; html(h, esc(g.label)); ctx.rules.push(`${ctx.K} > .dp-group[data-dp-g="${CSS.escape(g.value)}"] { order: ${(gi + 1) * 10000 - 1} }`); }
    });
    order.forEach((it, k) => { const gi = ctx.groups ? Math.max(0, ctx.groups.findIndex((g) => g.value === ctx.groupOf(it))) : 0; ctx.rules.push(`${ctx.K} > dp-item[data-marble-id="${M()?.id?.(it) || ''}"], ${ctx.K} > dp-item[data-dp-tmp="${it.dataset.dpTmp || '-'}"] { order: ${(gi + 1) * 10000 + k} }`); });
  };

  // Tree: records nested by a ref to their parent, in depth-first order,
  // folders opening and closing (the page's), the open record's path in its detail.
  VIEWS.tree = (ctx) => {
    const pf = ctx.byName.get(ctx.A('parent-by')); if (!pf) return;
    const closed = ctx.col.__closed || (ctx.col.__closed = new Set());
    const kidsOf = new Map();
    const keyed = new Map(ctx.all.map((i) => [keyOf(i), i]));
    for (const i of ctx.all) { const p = i.getAttribute(pf.name); const k = p && keyed.has(p) ? p : ''; if (!kidsOf.has(k)) kidsOf.set(k, []); kidsOf.get(k).push(i); }
    const order = []; const hidden = new Set();
    const walk = (k, depth, under) => {
      for (const i of kidsOf.get(k) || []) {
        order.push([i, depth]);
        if (under) hidden.add(i);
        const has = (kidsOf.get(keyOf(i)) || []).length > 0;
        setA(i, 'data-dp-depth', String(Math.min(depth, 8)));
        const tw = ensure(i, 'twist', 'button', 'dp-twist', i.firstChild);
        tw.type = 'button';
        tw.style.visibility = has ? '' : 'hidden';
        const open = !closed.has(keyOf(i));
        tw.setAttribute('aria-expanded', String(open));
        tw.setAttribute('aria-label', open ? 'Close' : 'Open');
        tw.onclick = (e) => { e.stopPropagation(); if (closed.has(keyOf(i))) closed.delete(keyOf(i)); else closed.add(keyOf(i)); schedule(); };
        walk(keyOf(i), depth + 1, under || !open);
      }
    };
    walk('', 0, false);
    ctx.rules.push(`${ctx.K} { display: flex; flex-direction: column }`, `${ctx.K} > .dp-bar { order: -1 }`);
    order.forEach(([it], k) => ctx.rules.push(`${ctx.K} > dp-item[${M()?.id?.(it) ? `data-marble-id="${M().id(it)}"` : `data-dp-tmp="${it.dataset.dpTmp}"`}] { order: ${k + 1}${hidden.has(it) ? '; display: none' : ''} }`));
  };

  // Thread: messages in time order, the person's own on the right, and a
  // composer at the end that adds one.
  VIEWS.thread = (ctx) => {
    const af = ctx.byName.get(ctx.A('author-by'));
    const tf = ctx.byName.get(ctx.A('time-by'));
    const me = ctx.A('me');
    const order = tf ? [...ctx.all].sort((a, b) => String(a.getAttribute(tf.name) || '').localeCompare(String(b.getAttribute(tf.name) || ''))) : ctx.all;
    ctx.rules.push(`${ctx.K} { display: flex; flex-direction: column; gap: .5rem }`, `${ctx.K} > .dp-bar { order: -1 }`, `${ctx.K} > .dp-composer { order: 999999 }`);
    order.forEach((it, k) => {
      setA(it, 'data-dp-me', af && me && it.getAttribute(af.name) === me ? '' : null);
      ctx.rules.push(`${ctx.K} > dp-item[${M()?.id?.(it) ? `data-marble-id="${M().id(it)}"` : `data-dp-tmp="${it.dataset.dpTmp}"`}] { order: ${k + 1} }`);
      const meta = ensure(it, 'meta', 'span', 'dp-meta', it.firstChild);
      const who = af ? it.getAttribute(af.name) || '' : '';
      const whoL = af?.options?.find((o) => o.value === who)?.label || who;
      const when = tf ? it.getAttribute(tf.name) : '';
      html(meta, `${esc(whoL)}${when ? ' · ' + esc(formatValue(when, 'ago')) : ''}`);
      setA(meta, 'hidden', whoL || when ? null : '');
    });
    const addW = ctx.A('add');
    if (addW !== null) {
      const form = ensure(ctx.col, 'composer', 'form', 'dp-composer', null);
      if (!form.__w) {
        form.__w = true;
        form.innerHTML = `<textarea class="dp-in" rows="2" placeholder="${esc(addW)}" aria-label="${esc(addW)}" enterkeyhint="send"></textarea><button type="submit" class="dp-add">Send</button>`;
        const ta = form.querySelector('textarea');
        const send = () => {
          const words = ta.value.trim(); if (!words) return;
          const extra = {};
          if (af && me) extra[af.name] = me;
          if (tf) { const n = new Date(); const p = (x) => String(x).padStart(2, '0'); extra[tf.name] = tf.type === 'date' ? isoDay(n) : `${isoDay(n)}T${p(n.getHours())}:${p(n.getMinutes())}`; }
          ta.value = '';
          addWithWords(ctx.col, ctx.fields, extra, words);
        };
        form.onsubmit = (e) => { e.preventDefault(); send(); };
        ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
      }
    } else ensure(ctx.col, 'composer', 'form', 'dp-composer', null).remove();
  };
  function addWithWords(col, fields, extra, words) {
    const tf = titleField(fields);
    const attrs = [`key="${mintKey(col)}"`];
    for (const [k, v] of Object.entries(extra)) attrs.push(v === '' ? k : `${k}="${esc(v)}"`);
    const tag = tf?.type === 'long-text' ? 'p' : 'span';
    commit([{ type: 'insert', parentId: idOf(col), beforeId: null, html: `<dp-item data-marble-id="${newId()}" ${attrs.join(' ')}><${tag} data-marble-id="${newId()}" field="${esc(tf?.name || 'title')}">${esc(words)}</${tag}></dp-item>` }]);
  }

  // One at a time: the first record its where still holds for, large, with
  // the actions as buttons and their keys; previous goes back through what
  // was seen.
  VIEWS.focus = (ctx) => {
    const col = ctx.col;
    col.__hist = col.__hist || [];
    let cur = col.__cur ? byId(col.__cur) : null;
    if (cur && !ctx.all.includes(cur)) cur = null;
    if (!cur || (!col.__pinned && cur.hasAttribute('data-dp-out'))) { cur = ctx.shown[0] || null; col.__pinned = false; }
    col.__cur = cur ? idOf(cur) : null;
    if (cur) setA(cur, 'data-dp-out', null);
    ctx.rules.push(`${ctx.K} > dp-item { display: none !important }`);
    if (cur) ctx.rules.push(`${ctx.K} > dp-item[${M()?.id?.(cur) ? `data-marble-id="${M().id(cur)}"` : `data-dp-tmp="${cur.dataset.dpTmp}"`}] { display: flex !important }`);
    const v = ensure(col, 'vw', 'div', 'dp-vw dp-focusbar', null);
    const acts = ctx.rowActs;
    const left = ctx.shown.filter((i) => i !== cur || !col.__pinned).length;
    html(v, cur ? `<button type="button" class="dp-btn" data-prev${col.__hist.length ? '' : ' disabled'}>Previous</button><span class="dp-grow"></span>${acts.map((a, ai) => `<button type="button" class="${ai === 0 ? 'dp-add' : 'dp-btn'} dp-fact" data-act="${esc(M()?.id?.(a) || a.getAttribute('label'))}">${esc(a.getAttribute('label'))}${shortcutOf(a) ? ` <kbd>${esc(shortcutOf(a).toUpperCase())}</kbd>` : ''}</button>`).join('')}<button type="button" class="dp-btn" data-next>Skip</button>` : `<p class="dp-empty">${esc(left ? '' : 'All reviewed.')}</p>`);
    v.onclick = (e) => {
      if (e.target.closest('[data-prev]')) { const id = col.__hist.pop(); if (id) { col.__cur = id; col.__pinned = true; schedule(); } return; }
      if (e.target.closest('[data-next]')) { const i = ctx.shown.indexOf(cur); const n = ctx.shown[(i + 1) % ctx.shown.length]; if (n && cur) { col.__hist.push(idOf(cur)); col.__cur = idOf(n); col.__pinned = true; schedule(); } return; }
      const b = e.target.closest('[data-act]');
      if (b && cur) focusAct(col, acts.find((x) => (M()?.id?.(x) || x.getAttribute('label')) === b.dataset.act), cur);
    };
  };
  async function focusAct(col, a, cur) {
    if (!a) return;
    col.__hist.push(idOf(cur));
    col.__pinned = false;
    await runAction(a, [cur]);
    schedule();
  }

  // A grid of records by days: a dates field ticked a day at a time.
  VIEWS.matrix = (ctx) => paintMatrix(ctx, ctx.days);
  VIEWS['matrix-week'] = (ctx) => paintMatrix(ctx, 7);
  function paintMatrix(ctx, n) {
    const df = ctx.byName.get(ctx.A('date-by')); if (!df) return;
    const today = isoDay(new Date());
    const daysList = Array.from({ length: n }, (_, k) => addDays(today, k - n + 1));
    const head = ensure(ctx.col, 'mhead', 'div', 'dp-mhead', ctx.bar.nextSibling);
    html(head, `<span></span><span class="dp-mdays">${daysList.map((d) => `<span${d === today ? ' class="dp-today"' : ''}><b>${WD[(parseDay(d).getDay() + 6) % 7]}</b>${parseDay(d).getDate()}</span>`).join('')}</span><span></span>`);
    ctx.rules.push(`${ctx.K} { --dp-mn: ${n} }`);
    for (const i of ctx.all) {
      const set = new Set((i.getAttribute(df.name) || '').split(/\s+/).filter(Boolean));
      const cells = ensure(i, 'mcells', 'span', 'dp-mdays dp-mcells', null);
      const h = daysList.map((d) => `<button type="button" data-d="${d}" aria-pressed="${set.has(d)}" aria-label="${esc(titleOf(i))}, ${esc(fmtDate(d))}"></button>`).join('');
      html(cells, h);
      cells.onclick = (e) => {
        const b = e.target.closest('[data-d]'); if (!b) return;
        e.stopPropagation();
        const now = new Set((i.getAttribute(df.name) || '').split(/\s+/).filter(Boolean));
        if (now.has(b.dataset.d)) now.delete(b.dataset.d); else now.add(b.dataset.d);
        setAttr(i, df.name, now.size ? [...now].sort().reverse().join(' ') : null);
      };
      // The meta (a streak, say) sits after the days.
      const meta = i.querySelector(':scope > .dp-meta');
      if (meta && meta.previousElementSibling !== cells) i.insertBefore(cells, meta);
    }
  }

  // A plan: records placed by x and y on a plane of width by height units,
  // dragged to move; unplaced records wait under it.
  VIEWS.canvas = (ctx) => {
    const A = ctx.A;
    const fx = ctx.byName.get(A('x-by')), fy = ctx.byName.get(A('y-by'));
    if (!fx || !fy) return;
    const fw = ctx.byName.get(A('w-by')), fh = ctx.byName.get(A('h-by'));
    const W = +(A('width') || 100), H = +(A('height') || 100), unit = A('unit') || '';
    const pw = Math.max(200, ctx.w - 2); const scale = pw / W; const ph = Math.round(H * scale);
    const bg = A('background');
    const plane = ensure(ctx.col, 'vw', 'div', 'dp-vw dp-plane', ctx.bar.nextSibling);
    plane.className = 'dp-vw dp-plane';
    plane.style.height = ph + 'px';
    plane.style.setProperty('--dp-grid', Math.max(8, (unit === 'in' ? 12 : 10) * scale) + 'px');
    // A plan's picture is the room itself: stretched to the plane, not tiled.
    plane.style.backgroundImage = bg ? `url("${bg.replace(/"/g, '')}")` : '';
    plane.style.backgroundSize = bg ? '100% 100%' : '';
    plane.style.backgroundRepeat = bg ? 'no-repeat' : '';
    plane.style.backgroundPosition = bg ? '0 0' : '';
    if (!plane.__lab) { plane.__lab = true; plane.setAttribute('aria-label', 'Plan'); }
    const barH = col_barH(ctx.col);
    const placed = ctx.all.filter((i) => i.getAttribute(fx.name) !== null && i.getAttribute(fy.name) !== null && i.getAttribute(fx.name) !== '');
    const waiting = ctx.all.filter((i) => !placed.includes(i));
    ctx.rules.push(`${ctx.K} { position: relative; display: block }`);
    for (const i of placed) {
      const x = +i.getAttribute(fx.name), y = +i.getAttribute(fy.name);
      const w = fw ? +(i.getAttribute(fw.name) || 0) : 0, h = fh ? +(i.getAttribute(fh.name) || 0) : 0;
      ctx.rules.push(`${ctx.K} > dp-item[${M()?.id?.(i) ? `data-marble-id="${M().id(i)}"` : `data-dp-tmp="${i.dataset.dpTmp}"`}] { position: absolute; left: ${(x * scale).toFixed(1)}px; top: ${(barH + y * scale).toFixed(1)}px; width: ${Math.max(56, w * scale).toFixed(1)}px; height: ${Math.max(36, h * scale).toFixed(1)}px }`);
      setA(i, 'data-dp-cur', 'placed');
    }
    for (const i of waiting) setA(i, 'data-dp-cur', 'waiting');
    const wh = ensure(ctx.col, 'waithead', 'h3', 'dp-group', null);
    if (waiting.length) { html(wh, `Not placed yet <span class="dp-n">${waiting.length}</span>`); ctx.col.insertBefore(wh, waiting[0]); } else wh.remove();
    wireCanvasDrag(ctx.col, plane, { fx, fy, scale, W, H });
  };
  const col_barH = (col) => { const b = col.querySelector(':scope > .dp-bar'); return b && !b.hidden ? Math.round(b.getBoundingClientRect().height) : 0; };
  function wireCanvasDrag(col, plane, g) {
    col.__canvas = g;
    if (col.__canvasWired) return;
    col.__canvasWired = true;
    col.addEventListener('pointerdown', (e) => {
      const item = e.target.closest('dp-item'); const geo = col.__canvas;
      if (!item || item.parentElement !== col || col.dataset.dpFit !== 'canvas' || e.button !== 0 || e.target.closest('[contenteditable]:focus,button,a,select,input,.dp-act')) return;
      const r = item.getBoundingClientRect();
      const ox = e.clientX - r.left, oy = e.clientY - r.top;
      const ghost = item.cloneNode(true);
      ghost.setAttribute('data-marble-transient', '');
      ghost.removeAttribute('data-marble-id');
      ghost.className = 'dp-ghost dp-planeghost';
      Object.assign(ghost.style, { width: r.width + 'px', height: r.height + 'px', left: r.left + 'px', top: r.top + 'px' });
      let moved = false;
      const move = (ev) => { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 4 && !moved) { moved = true; document.body.appendChild(ghost); item.classList.add('marble-dragging'); } if (moved) { ghost.style.left = ev.clientX - ox + 'px'; ghost.style.top = ev.clientY - oy + 'px'; } };
      const up = (ev) => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up);
        ghost.remove(); item.classList.remove('marble-dragging');
        if (!moved) return;
        const pr = plane.getBoundingClientRect();
        const x = (ev.clientX - ox - pr.left) / geo.scale, y = (ev.clientY - oy - pr.top) / geo.scale;
        if (x < -2 || y < -2 || x > geo.W || y > geo.H) return;
        const round = (v, max) => String(Math.max(0, Math.min(max, Math.round(v))));
        commit([{ type: 'setAttr', id: idOf(item), name: geo.fx.name, value: round(x, geo.W) }, { type: 'setAttr', id: idOf(item), name: geo.fy.name, value: round(y, geo.H) }]);
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    });
  }
  VIEWS['placed-list'] = (ctx) => {
    const fx = ctx.byName.get(ctx.A('x-by')), fy = ctx.byName.get(ctx.A('y-by'));
    const unit = ctx.A('unit') || '';
    for (const i of ctx.all) {
      const meta = ensure(i, 'meta', 'span', 'dp-meta', null);
      const x = fx && i.getAttribute(fx.name), y = fy && i.getAttribute(fy.name);
      const extra = x !== null && x !== '' ? `<span class="dp-num">${esc(x)}, ${esc(y)} ${esc(unit)}</span>` : '<span class="dp-num">Not placed</span>';
      if (!meta.innerHTML.includes(extra)) html(meta, meta.innerHTML + extra);
      setA(meta, 'hidden', null);
    }
    ctx.rules.push(`${ctx.K} { display: flex; flex-direction: column }`);
  };

  // ------------------------------------------------------------ 2.2: a grid by two fields
  // Records crossed by two fields (a student and an assignment, a row and a
  // column of a freezer box), one record a cell, its value shown and typed in
  // place; an empty cell adds the record that belongs there.
  function axisOf(f, recs) {
    if (!f) return [];
    if (f.type === 'ref') { const c = refCol(f); return c ? items(c).map((r) => ({ v: keyOf(r), label: titleOf(r) || '—' })) : []; }
    if (f.type === 'choice') return f.options.map((o) => ({ v: o.value, label: o.label }));
    if ((f.type === 'number' || f.type === 'range') && f.a?.min !== undefined && f.a?.max !== undefined) {
      const out = []; const step = +(f.a.step || 1);
      for (let x = +f.a.min; x <= +f.a.max; x += step) out.push({ v: String(x), label: String(x) });
      return out;
    }
    const vs = [...new Set(recs.map((i) => i.getAttribute(f.name)).filter((x) => x !== null && x !== ''))];
    vs.sort((a, b) => (!isNaN(+a) && !isNaN(+b) ? +a - +b : String(a).localeCompare(String(b))));
    return vs.map((v) => ({ v, label: f.type === 'date' ? fmtDate(v) : v }));
  }
  function cellValue(item, vf) {
    if (!vf) return '';
    if (isWord(vf.type)) return fieldEl(item, vf.name)?.textContent.trim() || '';
    if (vf.a?.calc !== undefined) { const r = evalIn(item, vf.a.calc); return r && typeof r === 'object' && 'iso' in r ? r.iso : r ?? ''; }
    return item.getAttribute(vf.name) ?? '';
  }
  const showCell = (v, vf) => (v === '' || v === null || v === undefined ? '' : vf?.type === 'money' ? formatValue(+v, 'money', vf.currency) : typeof v === 'number' || (vf && ['number', 'range', 'rating'].includes(vf.type)) ? formatValue(+v, 'number') : String(v));
  function agg(kind, nums) {
    if (kind === 'count') return nums.length;
    const n = nums.filter((x) => x !== null && !isNaN(x));
    if (!n.length) return null;
    if (kind === 'sum') return n.reduce((t, x) => t + x, 0);
    if (kind === 'min') return Math.min(...n);
    if (kind === 'max') return Math.max(...n);
    return n.reduce((t, x) => t + x, 0) / n.length;
  }
  VIEWS.pivot = (ctx) => {
    hideItems(ctx);
    const rf = ctx.byName.get(ctx.A('rows-by')), cf = ctx.byName.get(ctx.A('cols-by'));
    if (!rf || !cf) return;
    const vf = ctx.byName.get(ctx.A('value-by')) || ctx.title;
    const rows = axisOf(rf, ctx.shown), cols = axisOf(cf, ctx.shown);
    const cell = new Map();
    for (const i of ctx.shown) cell.set(`${i.getAttribute(rf.name) ?? ''}\u0000${i.getAttribute(cf.name) ?? ''}`, i);
    const sum = ctx.A('summary');
    const sumLabel = { avg: 'Average', sum: 'Total', count: 'Count', min: 'Lowest', max: 'Highest' }[sum] || '';
    const canAdd = ctx.A('add') !== null;
    const num = (i) => { const v = cellValue(i, vf); return v === '' || v === null ? null : +v; };
    let h = `<table class="dp-pivot"><thead><tr><th></th>${cols.map((c) => `<th scope="col">${esc(c.label)}</th>`).join('')}${sum ? `<th scope="col" class="dp-psum">${esc(sumLabel)}</th>` : ''}</tr></thead><tbody>`;
    for (const r of rows) {
      const inRow = [];
      h += `<tr><th scope="row">${esc(r.label)}</th>`;
      for (const c of cols) {
        const it = cell.get(`${r.v}\u0000${c.v}`);
        if (it) { inRow.push(num(it)); h += `<td><button type="button" class="dp-pcell" data-rec="${esc(idOf(it))}" aria-label="${esc(r.label)}, ${esc(c.label)}">${esc(showCell(cellValue(it, vf), vf)) || '<span class="dp-pdash">–</span>'}</button></td>`; }
        else h += `<td>${canAdd ? `<button type="button" class="dp-pcell dp-pempty" data-r="${esc(r.v)}" data-c="${esc(c.v)}" aria-label="Add for ${esc(r.label)}, ${esc(c.label)}"></button>` : ''}</td>`;
      }
      if (sum) h += `<td class="dp-psum">${esc(showCell(agg(sum, inRow), vf?.type === 'money' ? vf : null))}</td>`;
      h += '</tr>';
    }
    h += '</tbody>';
    if (sum) h += `<tfoot><tr><th scope="row">${esc(sumLabel)}</th>${cols.map((c) => `<td class="dp-psum">${esc(showCell(agg(sum, rows.map((r) => cell.get(`${r.v}\u0000${c.v}`)).filter(Boolean).map(num)), vf?.type === 'money' ? vf : null))}</td>`).join('')}<td></td></tr></tfoot>`;
    h += '</table>';
    const v = vw(ctx, 'dp-vw-pivot');
    if (v.querySelector('input.dp-pedit') === document.activeElement && document.activeElement) return;
    html(v, h);
    v.onclick = (e) => {
      const empty = e.target.closest('.dp-pempty');
      if (empty) { addItem(ctx.col, ctx.fields, null, null, { [rf.name]: empty.dataset.r, [cf.name]: empty.dataset.c }); return; }
      const b = e.target.closest('.dp-pcell[data-rec]');
      if (!b) return;
      const item = byId(b.dataset.rec);
      if (!item) return;
      if (!vf || vf.a?.calc !== undefined || !(isWord(vf.type) || ['number', 'money', 'range', 'rating', 'text'].includes(vf.type))) { openOrNothing(ctx, item); return; }
      // Type the cell's value in place; Return or leaving files it.
      const input = document.createElement('input');
      input.className = 'dp-in dp-pedit';
      input.type = isWord(vf.type) ? 'text' : 'number';
      if (!isWord(vf.type)) input.step = 'any';
      input.value = cellValue(item, vf);
      input.setAttribute('aria-label', b.getAttribute('aria-label'));
      b.replaceWith(input);
      input.focus(); input.select();
      let done = false;
      const file = (keep) => {
        if (done) return; done = true;
        const val = input.value.trim();
        if (keep && val !== String(cellValue(item, vf))) {
          if (isWord(vf.type)) { const fe = fieldEl(item, vf.name); if (fe) commit([{ type: 'setText', id: idOf(fe), text: val }]); else commit([{ type: 'insert', parentId: idOf(item), beforeId: null, html: `<span data-marble-id="${newId()}" field="${esc(vf.name)}">${esc(val)}</span>` }]); }
          else commit([{ type: 'setAttr', id: idOf(item), name: vf.name, value: val === '' ? null : val }]);
        }
        schedule();
      };
      input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); } if (ev.key === 'Escape') { done = true; schedule(); } });
      input.addEventListener('blur', () => file(true));
    };
  };
  VIEWS['pivot-list'] = (ctx) => {
    hideItems(ctx);
    const rf = ctx.byName.get(ctx.A('rows-by')), cf = ctx.byName.get(ctx.A('cols-by'));
    if (!rf || !cf) return;
    const vf = ctx.byName.get(ctx.A('value-by')) || ctx.title;
    const rows = axisOf(rf, ctx.shown), cols = axisOf(cf, ctx.shown);
    const v = vw(ctx, 'dp-vw-plist');
    html(v, rows.map((r) => `<div class="dp-prow"><div class="dp-ph">${esc(r.label)}</div>${cols.map((c) => { const it = ctx.shown.find((i) => (i.getAttribute(rf.name) ?? '') === r.v && (i.getAttribute(cf.name) ?? '') === c.v); return it ? `<button type="button" class="dp-pline" data-rec="${esc(idOf(it))}"><span>${esc(c.label)}</span><span>${esc(showCell(cellValue(it, vf), vf))}</span></button>` : ''; }).join('')}</div>`).join(''));
    v.onclick = (e) => { const b = e.target.closest('[data-rec]'); if (b) openOrNothing(ctx, byId(b.dataset.rec)); };
  };

  // Another view of records that live elsewhere: a chart, or rows.
  // A view's records: a collection's, or a records field's across all of a
  // collection's records (of="#workouts.exercises").
  function sourceOf(v) {
    const [id, sub] = (v.getAttribute('of') || '').replace(/^#/, '').split('.');
    const col = id && document.getElementById(id);
    if (!col || col.localName !== 'dp-collection') return {};
    if (!sub) return { col, fields: schema(col), els: items(col) };
    const rf = schema(col).find((f) => f.name === sub && f.type === 'records');
    if (!rf) return {};
    return { col, fields: rf.fields || [], els: items(col).flatMap((i) => { const n = nestedOf(i, sub); return n ? items(n) : []; }), nested: true };
  }
  function paintView(v) {
    const src = sourceOf(v);
    const col = src.col;
    if (!col) return;
    const fs = src.fields;
    const A = (n) => attrNow(v, n) ?? (['filter', 'search'].includes(n) ? null : attrOf(col, n));
    const where = v.getAttribute('where');
    let recs = src.els.filter((i) => (src.nested || !i.hasAttribute('data-dp-out')) && (!where || truthy(evalIn(i, where)))).map((i) => record(i, fs));
    // 2.3: a view may sort and keep the first few.
    const vsort = v.getAttribute('sort-by');
    if (vsort) { const [sf, dir] = vsort.split(':'); const f = fs.find((x) => x.name === sf); const val = (r) => { const x = f?.a?.calc ? fieldValue(r.el, f) : f && isWord(f.type) ? r.t[sf]?.text : r.el.getAttribute(sf); return x && typeof x === 'object' && 'iso' in x ? x.iso : x; }; recs.sort((a, b) => { const x = val(a), y = val(b); const n = !isNaN(+x) && !isNaN(+y) && x !== null && y !== null && x !== '' && y !== '' ? +x - +y : String(x ?? '').localeCompare(String(y ?? '')); return dir === 'desc' ? -n : n; }); }
    const vlim = +(v.getAttribute('limit') || 0);
    if (vlim) recs = recs.slice(0, vlim);
    const box = ensure(v, 'vw', 'div', 'dp-vw', v.firstChild);
    const view = v.getAttribute('view') || 'list';
    if (view === 'chart') { html(box, chartHTML(chartData(fs, recs, A, PAGE), v.getAttribute('mark') || 'bar')); return; }
    const tf = titleField(fs);
    const show = (v.getAttribute('show') || '').split(/\s+/).map((n) => fs.find((f) => f.name === n)).filter(Boolean);
    html(box, `<div class="dp-vrows">${recs.map((r) => `<button type="button" class="dp-vrow" data-rec="${esc(r.id || '')}"><span class="dp-vt">${esc(r.t[tf?.name]?.text || '')}</span><span class="dp-meta">${show.map((f) => scalarHTML(f, r.el.getAttribute(f.name), r.el)).join('')}</span></button>`).join('')}</div>`);
    box.onclick = (e) => { const b = e.target.closest('[data-rec]'); const item = b && byId(b.dataset.rec); const od = v.closest('dp-overview-detail') || item?.closest('dp-overview-detail'); if (item && od) openRecord(od, item); };
  }

  // A board's cards span as many 4px rows as their height needs.
  const measuring = new WeakSet();
  function measureSoon(col) {
    if (measuring.has(col)) return;
    measuring.add(col);
    requestAnimationFrame(() => {
      measuring.delete(col);
      if (col.dataset.dpFit !== 'columns') return;
      let changed = false;
      const bar = col.querySelector(':scope > .dp-bar');
      const barH = bar && !bar.hidden ? Math.round(bar.getBoundingClientRect().height) : 0;
      if (col.__barH !== barH) { col.__barH = barH; changed = true; }
      for (const el of col.querySelectorAll(':scope > dp-item, :scope > .dp-colhead, :scope > .dp-bar')) {
        if (el.hidden) continue;
        const h = el.getBoundingClientRect().height;
        const span = String(Math.max(1, Math.ceil((h + (el.localName === 'dp-item' ? 8 : 0)) / 4)));
        if (el.dataset.dpSpan !== span) { el.dataset.dpSpan = span; changed = true; }
      }
      if (changed) schedule();
    });
  }

  // ------------------------------------------------------------ word fields
  // Words holding markup (b, i, a, code) are filed whole as the element's
  // inner HTML, without the ids Marble gave the inline parts, so typing keeps
  // them, as the phone does (SPEC §7). Plain words are filed as setText.
  const INLINE_TAGS = /^(b|strong|i|em|a|code)$/;
  const hasMarkup = (el) => [...el.children].some((c) => INLINE_TAGS.test(c.localName));
  function inlineHTML(el) {
    const c = el.cloneNode(true);
    for (const x of c.querySelectorAll('[data-marble-transient]')) x.remove();
    for (const x of c.querySelectorAll('*')) { x.removeAttribute('data-marble-id'); x.removeAttribute('data-dp-tmp'); }
    return c.innerHTML;
  }
  const wordsOf = (el) => (hasMarkup(el) ? { rich: true, v: inlineHTML(el) } : { rich: false, v: el.textContent });
  const wordsOp = (id, w) => (w.rich ? { type: 'setInner', id, html: w.v } : { type: 'setText', id, text: w.v });
  function wireText(fe) {
    if (fe.__dpText) return;
    fe.__dpText = true;
    let before = null; let timer = null;
    const file = (final) => {
      if (before === null) return;
      const now = wordsOf(fe);
      if (now.rich === before.rich && now.v === before.v) return;
      const id = idOf(fe);
      const was = before;
      // Filed through commit, so a rule can refuse it and a log can keep it.
      const ok = commit([wordsOp(id, now)], { applied: true, undo: [wordsOp(id, was)] });
      if (ok === false) { if (was.rich) fe.innerHTML = was.v; else fe.textContent = was.v; before = final ? null : was; return; }
      before = final ? null : now;
    };
    fe.addEventListener('focus', () => { before = wordsOf(fe); });
    fe.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => file(false), 900); });
    fe.addEventListener('blur', () => { clearTimeout(timer); file(true); });
    fe.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && fe.closest('dp-item') && fe.getAttribute('data-dp-r') === 'title') { e.preventDefault(); fe.blur(); } });
    fe.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  // ------------------------------------------------------------ add, remove
  function addItem(col, fields, groupBy, page, extra = {}) {
    const title = titleField(fields);
    const attrs = [];
    // A record others may point at gets a key it can be pointed at by.
    attrs.push(`key="${mintKey(col)}"`);
    if (groupBy && page !== null && page !== undefined && groupBy.type !== 'choice') {
      const op = groupOps(groupBy, document.createElement('i'), page)[0];
      if (op.value !== null) attrs.push(`${groupBy.name}="${esc(op.value)}"`);
    }
    // A new record lands where it will be shown: the equalities its
    // collection's where asks for are filled in (box = #boxes.open.key).
    const where = attrOf(col, 'where');
    if (where) for (const m of where.matchAll(/([\w-]+)\s*=\s*([#\w.-]+)/g)) {
      const f = fields.find((x) => x.name === m[1]);
      if (!f || m[1] in extra || f.type === 'toggle') continue;
      let v = null; try { v = evaluate(m[2], scopeOf(null, { page: PAGE })); } catch (e) { v = null; }
      if (v && typeof v === 'object' && 'iso' in v) v = v.iso;
      if (v !== null && v !== undefined && typeof v !== 'object' && typeof v !== 'boolean') extra = { ...extra, [m[1]]: String(v) };
    }
    for (const [k, v] of Object.entries(extra)) attrs.push(v === '' ? k : `${k}="${esc(v)}"`);
    for (const f of fields) {
      if (f.name in extra) continue;
      // Every choice starts at its first option (the open column's, on a paged
      // board), as the Swift kit does, so a new record is the same bytes on both.
      if (f.type === 'choice' && f.options.length && f.a?.calc === undefined) {
        const v = f === groupBy && page ? page : f.options[0].value;
        attrs.push(`${f.name}="${esc(v)}"`);
      }
    }
    const tId = newId();
    const id = newId();
    const tag = title && title.type === 'long-text' ? 'p' : 'span';
    const op = { type: 'insert', parentId: idOf(col), beforeId: null,
      html: `<dp-item data-marble-id="${id}"${attrs.length ? ' ' + attrs.join(' ') : ''}><${tag} data-marble-id="${tId}" field="${esc(title?.name || 'title')}"></${tag}></dp-item>` };
    commit([op]);
    const od = col.parentElement?.localName === 'dp-overview-detail' ? col.parentElement : null;
    requestAnimationFrame(() => {
      paintAll();
      const item = byId(id);
      if (od && item) { openRecord(od, item); requestAnimationFrame(() => od.querySelector('.dp-dtitle')?.focus()); }
      else byId(tId)?.focus();
    });
  }
  function removeItem(item, title) {
    const name = title ? text(fieldEl(item, title.name) || item) : '';
    const od = item.closest('dp-overview-detail');
    if (od && od.getAttribute('open') === idOf(item)) setAttr(od, 'open', null, { look: true });
    commit([{ type: 'remove', id: idOf(item) }]);
    toast(name ? `Removed “${name.slice(0, 40)}”` : 'Removed');
  }
  let toastEl = null; let toastTimer = null;
  function toast(words, o = {}) {
    toastEl?.remove();
    toastEl = document.createElement('div');
    toastEl.className = 'dp-toast';
    toastEl.setAttribute('data-marble-transient', '');
    toastEl.setAttribute('role', 'status');
    const undoable = (o.undo || /^Removed|: \d+$/.test(words)) && M();
    toastEl.innerHTML = `<span>${esc(words)}</span>${undoable ? '<button type="button">Undo</button>' : ''}`;
    toastEl.querySelector('button')?.addEventListener('click', () => { M()?.undo(); toastEl?.remove(); schedule(); });
    document.body.appendChild(toastEl);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl?.remove(), 6000);
  }

  // ------------------------------------------------------------ drag
  // A pointer drags at once past 6px; a finger after a 400ms hold. The card
  // tracks one to one with no easing, and one gesture files its ops on release.
  let drag = null;
  function wireDrag(item, col) {
    if (item.__dpDrag) return;
    item.__dpDrag = true;
    item.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button,select,input,a,[contenteditable]:focus,.dp-act')) return;
      const touch = e.pointerType === 'touch';
      const start = { x: e.clientX, y: e.clientY, item, col, touch, armed: !touch, id: e.pointerId };
      if (touch) start.timer = setTimeout(() => { start.armed = true; if (navigator.vibrate) navigator.vibrate(8); begin(start, start.x, start.y); }, 400);
      drag = start;
    });
  }
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.live) {
      if (drag.touch && !drag.armed) { if (Math.hypot(dx, dy) > 8) { clearTimeout(drag.timer); drag = null; } return; }
      if (Math.hypot(dx, dy) < 6) return;
      begin(drag, e.clientX, e.clientY);
    }
    if (drag?.live) { e.preventDefault(); track(e.clientX, e.clientY); }
  }, { passive: false });
  window.addEventListener('touchmove', (e) => { if (drag?.live) e.preventDefault(); }, { passive: false });
  window.addEventListener('pointerup', () => { if (drag) { clearTimeout(drag.timer); if (drag.live) drop(); drag = null; } });
  window.addEventListener('pointercancel', () => { if (drag) { clearTimeout(drag.timer); end(); drag = null; } });
  function begin(d, x, y) {
    d.live = true;
    window.getSelection?.()?.removeAllRanges();
    const r = d.item.getBoundingClientRect();
    d.ox = x - r.left; d.oy = y - r.top;
    const g = document.createElement('div');
    g.className = 'dp-ghost';
    g.setAttribute('data-marble-transient', '');
    const t = d.item.querySelector('[data-dp-r="title"]');
    g.textContent = t ? text(t) : text(d.item);
    g.style.width = Math.min(r.width, 288) + 'px';
    document.body.appendChild(g);
    d.ghost = g;
    const line = document.createElement('div');
    line.className = 'dp-drop';
    line.setAttribute('data-marble-transient', '');
    document.body.appendChild(line);
    d.line = line;
    d.item.classList.add('marble-dragging');
    track(x, y);
  }
  function track(x, y) {
    const d = drag;
    d.ghost.style.left = x - Math.min(d.ox, 280) + 'px';
    d.ghost.style.top = y - d.oy + 'px';
    const col = d.col;
    const fit = col.dataset.dpFit;
    const fields = schema(col);
    const groupBy = fields.find((f) => f.name === attrOf(col, 'group-by'));
    let group = null;
    if (fit === 'columns' && groupBy) {
      const heads = [...col.querySelectorAll(':scope > .dp-colhead')];
      let best = heads[0];
      for (const h of heads) { const r = h.getBoundingClientRect(); if (x >= r.left - 5) best = h; }
      group = best?.dataset.dpG ?? null;
    } else if (fit === 'paged' && groupBy) group = col.dataset.dpPage;
    const sameGroup = (i) => !groupBy || i.dataset.dpG === group;
    const visible = items(col).filter((i) => i !== d.item && i.offsetParent !== null && (group === null ? true : sameGroup(i)));
    // In a grouped list, the group follows the row the drop lands next to.
    let before = null; let lineAt = null;
    const grid = fit === 'cards';
    for (const i of visible) {
      const r = i.getBoundingClientRect();
      const hit = grid ? (y < r.bottom && (y < r.top || x < r.left + r.width / 2)) : y < r.top + r.height / 2;
      if (hit) { before = i; lineAt = grid ? { x: r.left - 4, y: r.top, w: 2, h: r.height } : { x: r.left, y: r.top - 3, w: r.width, h: 2 }; break; }
    }
    if (!before) {
      const last = visible[visible.length - 1];
      if (last) { const r = last.getBoundingClientRect(); lineAt = grid ? { x: r.right + 2, y: r.top, w: 2, h: r.height } : { x: r.left, y: r.bottom + 3, w: r.width, h: 2 }; }
      else if (fit === 'columns') { const h = col.querySelector(`:scope > .dp-colhead[data-dp-g="${CSS.escape(group)}"]`); const r = h?.getBoundingClientRect(); if (r) lineAt = { x: r.left + 6, y: r.bottom + 4, w: r.width - 12, h: 2 }; }
    }
    if (groupBy && fit !== 'columns' && fit !== 'paged') {
      const near = before || visible[visible.length - 1];
      group = near ? near.dataset.dpG : group;
    }
    // A board refuses a move its option does not allow, and says so.
    let refused = null;
    if (groupBy && group !== null && group !== undefined && group !== d.item.dataset.dpG) {
      const r = moveAllowed(groupBy, groupsFor(groupBy, items(col), attrOf(col, 'sort-by')), d.item.dataset.dpG, group, col);
      if (!r.ok) refused = r.why;
    }
    d.line.classList.toggle('marble-dp-refused', !!refused);
    d.ghost.dataset.refused = refused || '';
    d.target = { before, group, groupBy, refused };
    if (lineAt) Object.assign(d.line.style, { left: lineAt.x + 'px', top: lineAt.y + 'px', width: lineAt.w + 'px', height: lineAt.h + 'px', display: 'block' });
    else d.line.style.display = 'none';
  }
  function drop() {
    const d = drag;
    const t = d.target || {};
    const ops = [];
    if (t.refused) { end(); toast(t.refused); return; }
    if (t.groupBy && t.group !== null && t.group !== undefined && t.group !== d.item.dataset.dpG) ops.push(...groupOps(t.groupBy, d.item, t.group));
    // The file's order: before the record the drop landed before; at the end
    // of a group, after that group's last record.
    let beforeEl = t.before;
    if (!beforeEl && t.groupBy && t.group !== null) {
      const inGroup = items(d.col).filter((i) => i !== d.item && i.dataset.dpG === t.group);
      const last = inGroup[inGroup.length - 1];
      if (last) { let n = last.nextElementSibling; while (n && n.localName !== 'dp-item') n = n.nextElementSibling; beforeEl = n === d.item ? (() => { let m = d.item.nextElementSibling; while (m && m.localName !== 'dp-item') m = m.nextElementSibling; return m; })() : n; }
    }
    let nextNow = d.item.nextElementSibling; while (nextNow && nextNow.localName !== 'dp-item') nextNow = nextNow.nextElementSibling;
    if ((beforeEl || null) !== (nextNow || null) && beforeEl !== d.item) ops.push({ type: 'move', id: idOf(d.item), parentId: idOf(d.col), beforeId: beforeEl ? idOf(beforeEl) : null });
    end();
    if (ops.length) commit(ops);
  }
  function end() {
    if (!drag) return;
    drag.ghost?.remove(); drag.line?.remove();
    drag.item.classList.remove('marble-dragging');
    drag.live = false;
    // A click after a drag is not an open.
    const it = drag.item; it.__justDragged = true; setTimeout(() => { it.__justDragged = false; }, 0);
  }

  // ------------------------------------------------------------ overview and detail
  function openRecord(od, item) {
    if (item.__justDragged) return;
    const id = idOf(item);
    if (od.getAttribute('open') !== id) setAttr(od, 'open', id, { look: true });
  }
  // What a collection needs in its first form: a board its columns, a table
  // its columns, a list nothing. A pattern's need includes its parts' needs.
  function needOf(col) {
    const view = valueOf(col, 'collection', 'view');
    const fields = schema(col);
    const g = fields.find((f) => f.name === attrOf(col, 'group-by'));
    const groups = g ? groupsFor(g, items(col), attrOf(col, 'sort-by')).length : 1;
    const show = (col.getAttribute('show') || '').split(/\s+/).filter((n) => fields.some((f) => f.name === n)).length;
    const first = P.collection.dims.view.fits[view][0];
    const room = P.collection.room;
    if (first.needs === 'groups') return groups * (room.boardColumn + room.boardGap);
    if (first.needs === 'columns') return room.tableTitle + show * room.tableField + room.tablePad;
    if (first.needs === 'compare') return room.compareRow + ((col.getAttribute('picked') || '').split(/\s+/).filter(Boolean).length || Math.min(+(attrOf(col, 'limit') || 3), items(col).length) || 1) * room.compareCol;
    return typeof first.needs === 'number' ? first.needs : 0;
  }
  function paintOverviewDetail(od) {
    const v = valueOf(od, 'overview-detail', 'open-in');
    const w = widthOf(od);
    const col0 = kids(od, 'dp-collection')[0];
    const fit = fitFor('overview-detail', 'open-in', v, w, { overview: col0 ? needOf(col0) : 0 });
    const viewEl = !col0 ? kids(od, 'dp-view')[0] : null;
    setA(od, 'data-dp-fit', fit);
    setA(od, 'data-dp-room', roomOf(w));
    // The overview is a collection, or a view of records that live elsewhere.
    const col = kids(od, 'dp-collection')[0] || (viewEl && sourceOf(viewEl).col);
    const det = kids(od, 'dp-detail')[0];
    if (!col || !det) return;
    const openId = od.getAttribute('open');
    const item = openId ? items(col).find((i) => idOf(i) === openId) : null;
    setA(od, 'data-dp-has-open', item ? '' : null);
    setA(det, 'data-dp-fit-detail', fit);
    const overlay = (fit === 'dialog' || fit === 'sheet') && item;
    const scrim = ensure(od, 'scrim', 'div', 'dp-scrim', det);
    setA(scrim, 'hidden', overlay ? null : '');
    scrim.onclick = () => setAttr(od, 'open', null, { look: true });
    paintDetail(det, od, col, item, fit);
  }
  function paintDetail(det, od, col, item, fit) {
    const fields = schema(col);
    const title = titleField(fields);
    const names = (det.getAttribute('fields') || fields.map((f) => f.name).join(' ')).split(/\s+/).filter(Boolean);
    const shown = names.map((n) => fields.find((f) => f.name === n)).filter((f) => f && f !== title);
    const root = ensure(det, 'view', 'div', 'dp-dview', det.firstChild);
    if (!item) {
      const words = det.getAttribute('empty') || 'Open one to see it here.';
      if (root.__for !== 'none') { root.innerHTML = `<p class="dp-none">${esc(words)}</p>`; root.__for = 'none'; }
      return;
    }
    const rowActs = actionsOf(col).filter((a) => a.getAttribute('for') === 'item');
    const key = idOf(item) + '|' + fit + '|' + names.join(' ') + '|' + fields.map((f) => f.name + f.type + f.options.map((o) => o.value).join()).join() + '|' + rowActs.length;
    if (root.__for !== key) {
      root.__for = key;
      const back = fit === 'push' ? `<button type="button" class="dp-back" data-close>${ICON.back}<span>Back</span></button>`
        : fit === 'side-by-side' || fit === 'in-place' ? '' : `<button type="button" class="dp-icon" data-close aria-label="Close">${ICON.close}</button>`;
      const rm = hasAttr(col, 'removable') ? `<button type="button" class="dp-icon" data-remove aria-label="Remove">${ICON.trash}</button>` : '';
      const acts = rowActs.map((a) => `<button type="button" class="dp-act-btn" data-act="${esc(M()?.id?.(a) || a.getAttribute('label'))}">${esc(a.getAttribute('label'))}</button>`).join('');
      root.innerHTML = `<div class="dp-dhead">${back}<span class="dp-crumbs"></span><span class="dp-grow"></span>${acts}${rm}</div>`
        + `<div class="dp-dtitle" contenteditable="plaintext-only" data-f="${esc(title?.name || '')}" data-ph="${esc(title?.label || '')}"></div>`
        + `<div class="dp-props">${shown.map((f) => control(f)).join('')}</div>`;
      root.onclick = (e) => {
        if (e.target.closest('[data-close]')) setAttr(od, 'open', null, { look: true });
        else if (e.target.closest('[data-remove]')) removeItem(item, title);
        const ab = e.target.closest('[data-act]');
        if (ab) { const a = rowActs.find((x) => (M()?.id?.(x) || x.getAttribute('label')) === ab.dataset.act); if (a) runAction(a, [item]); }
        const crumb = e.target.closest('[data-crumb]');
        if (crumb) { const r = byId(crumb.dataset.crumb); if (r) openRecord(od, r); }
        const seg = e.target.closest('.dp-seg button');
        if (seg && seg.closest('.dp-props') && !seg.closest('.dp-nested')) {
          const f = fields.find((x) => x.name === seg.parentElement.dataset.f);
          const v = seg.dataset.v;
          if (f.type === 'choice' && seg.disabled) return;
          setAttr(item, f.name, item.getAttribute(f.name) === v && f.a?.required === undefined ? null : v);
        }
        const sw = e.target.closest('.dp-switch');
        if (sw && !sw.closest('.dp-nested')) { const f = fields.find((x) => x.name === sw.dataset.f); commit(toggleOps(item, f)); }
        const star = e.target.closest('.dp-rate button');
        if (star && !star.closest('.dp-nested')) { const f = star.parentElement.dataset.f; const v = star.dataset.v; setAttr(item, f, item.getAttribute(f) === v ? null : v); }
        const chip = e.target.closest('.dp-tagpick button');
        if (chip && !chip.closest('.dp-nested')) {
          const f = chip.parentElement.dataset.f;
          const now = (item.getAttribute(f) || '').split(/\s+/).filter(Boolean);
          const v = chip.dataset.v;
          const next = now.includes(v) ? now.filter((x) => x !== v) : [...now, v];
          setAttr(item, f, next.length ? next.join(' ') : null);
        }
      };
      for (const inp of root.querySelectorAll('.dp-props > input.dp-in, .dp-props > select.dp-in, .dp-props > .dp-rangebox > input')) {
        const f = fields.find((x) => x.name === inp.dataset.f);
        if (!f) continue;
        const file = () => {
          let v = inp.value.trim();
          if (f.type === 'refs' && inp.dataset.add !== undefined) { if (!v) return; const now = (item.getAttribute(f.name) || '').split(/\s+/).filter(Boolean); if (!now.includes(v)) setAttr(item, f.name, [...now, v].join(' ')); inp.value = ''; return; }
          setAttr(item, f.name, v === '' ? null : v);
        };
        inp.onchange = file;
        if (inp.type === 'range') inp.oninput = () => { const o = inp.parentElement.querySelector('output'); if (o) o.textContent = inp.value; };
      }
      for (const sel of root.querySelectorAll('.dp-refs select[data-add]')) {
        const f = fields.find((x) => x.name === sel.dataset.f);
        sel.onchange = () => { const v = sel.value; if (!v) return; const now = (item.getAttribute(f.name) || '').split(/\s+/).filter(Boolean); if (!now.includes(v)) setAttr(item, f.name, [...now, v].join(' ')); sel.value = ''; };
      }
      for (const x of root.querySelectorAll('.dp-refs [data-unref]')) x.onclick = (e) => { e.stopPropagation(); const f = x.closest('.dp-refs').dataset.f; const now = (item.getAttribute(f) || '').split(/\s+/).filter((k) => k && k !== x.dataset.unref); setAttr(item, f, now.length ? now.join(' ') : null); };
      for (const ed of root.querySelectorAll('.dp-dtitle[data-f], .dp-props > [contenteditable][data-f]')) wireDetailText(ed, item, col, fields);
    }
    // An action is offered only where its where holds, on the record as it is now.
    for (const b of root.querySelectorAll('.dp-dhead [data-act]')) { const a = rowActs.find((x) => (M()?.id?.(x) || x.getAttribute('label')) === b.dataset.act); b.hidden = !!a && !actionOffered(a, item); }
    // Breadcrumbs: the open record's parents, for a tree.
    const pf = fields.find((f) => f.name === attrOf(col, 'parent-by'));
    const crumbs = root.querySelector('.dp-crumbs');
    if (crumbs) {
      const chain = [];
      let cur = item; const seen = new Set();
      while (pf && cur && !seen.has(cur)) { seen.add(cur); const k = cur.getAttribute(pf.name); const p = k ? findByKey(col, k) : null; if (p) chain.unshift(p); cur = p; }
      html(crumbs, chain.map((r) => `<button type="button" class="dp-crumb" data-crumb="${esc(idOf(r))}">${esc(titleOf(r))}</button>`).join('<span class="dp-crumb-sep">/</span>'));
    }
    // Values, every paint, except in the control someone is in.
    const t = root.querySelector('.dp-dtitle');
    if (t && document.activeElement !== t) { const fe = fieldEl(item, title?.name); const s = fe ? fe.textContent.trim() : ''; if (t.textContent !== s) t.textContent = s; }
    for (const f of shown) {
      const el = root.querySelector(`.dp-props > [data-f="${CSS.escape(f.name)}"]`);
      if (!el) continue;
      if (f.type === 'records') { renderNested(el, item, f); continue; }
      const kk = (f.a?.as && FIELD_AS[f.a.as]) || FIELD_KINDS[f.type];
      if (kk?.sync) { kk.sync(el, f, item, { col, root, fields, od }); continue; }
      if (el.contains(document.activeElement)) continue;
      if (f.a?.calc !== undefined || f.type === 'referrers') { html(el, scalarHTML(f, null, item) || '–'); continue; }
      const v = item.getAttribute(f.name) || '';
      if (isWord(f.type)) {
        const fe = fieldEl(item, f.name);
        if (fe && hasMarkup(fe)) { const h = inlineHTML(fe); if (el.innerHTML !== h) el.innerHTML = h; }
        else { const s = fe ? fe.textContent.trim() : ''; if (el.textContent !== s) el.textContent = s; }
      }
      else if (f.type === 'toggle') el.setAttribute('aria-checked', String(item.hasAttribute(f.name)));
      else if (f.type === 'choice' && el.classList.contains('dp-seg')) {
        const groups = f.options.map((o) => ({ value: o.value, label: o.label, limit: o.limit, to: o.to }));
        for (const b of el.children) { b.setAttribute('aria-pressed', String(b.dataset.v === v)); b.disabled = (!!v && !moveAllowed(f, groups, v, b.dataset.v, col).ok) || (b.dataset.v !== v && !optionOffered(f, b.dataset.v, item)); }
      }
      else if (f.type === 'choice' && el.localName === 'select') { for (const o of el.options) if (o.value) o.disabled = o.value !== v && !optionOffered(f, o.value, item); if (el.value !== v) el.value = v; }
      else if (f.type === 'rating') for (const b of el.children) b.setAttribute('aria-pressed', String(+b.dataset.v <= +v));
      else if (f.type === 'tags') for (const b of el.children) b.setAttribute('aria-pressed', String(v.split(/\s+/).includes(b.dataset.v)));
      else if (f.type === 'ref') { if (!el.__opts) { el.__opts = true; } refOptions(el, f, true); if (el.value !== v) el.value = v; }
      else if (f.type === 'refs') {
        const c = refCol(f);
        const chips = el.querySelector('.dp-refchips');
        html(chips, v.split(/\s+/).filter(Boolean).map((k) => { const r = c && findByKey(c, k); return `<span class="dp-chip dp-ref">${esc(r ? titleOf(r) : k)}<button type="button" data-unref="${esc(k)}" aria-label="Remove ${esc(r ? titleOf(r) : k)}">×</button></span>`; }).join(''));
        for (const x of chips.querySelectorAll('[data-unref]')) x.onclick = (e) => { e.stopPropagation(); const now = v.split(/\s+/).filter((k) => k && k !== x.dataset.unref); setAttr(item, f.name, now.length ? now.join(' ') : null); };
        refOptions(el.querySelector('select'), f, false, v.split(/\s+/));
      }
      else if (f.type === 'range') { const inp = el.querySelector('input'); if (inp.value !== v) inp.value = v; const o = el.querySelector('output'); if (o) o.textContent = v; }
      else if (f.type === 'dates') el.textContent = v ? `${v.split(/\s+/).filter(Boolean).length} days` : '–';
      else if ('value' in el) { const vv = f.type === 'datetime' ? v.slice(0, 16) : v; if (el.value !== vv) el.value = vv; }
      // A field that breaks its own rule says so under it.
      const bad = fieldProblem(f, v, item);
      const msg = root.querySelector(`.dp-props > .dp-bad[data-for="${CSS.escape(f.name)}"]`);
      setA(el, 'aria-invalid', bad ? 'true' : null);
      if (msg) { msg.textContent = bad || ''; msg.hidden = !bad; }
    }
  }
  function fieldProblem(f, v, item) {
    if (f.a?.required !== undefined && f.type !== 'toggle' && !v && !(isWord(f.type) && item && fieldEl(item, f.name)?.textContent.trim())) return `${f.label} is needed`;
    if (v && f.a?.min !== undefined && !isNaN(+v) && +v < +f.a.min) return `At least ${f.a.min}`;
    if (v && f.a?.max !== undefined && !isNaN(+v) && +v > +f.a.max) return `At most ${f.a.max}`;
    if (v && f.a?.pattern) { try { if (!new RegExp('^(?:' + f.a.pattern + ')$').test(v)) return `${f.label} is not in the right form`; } catch (e) { /* a bad pattern is the validator's to report */ } }
    if (v && f.type === 'email' && !/^[^\s@]+@[^\s@]+$/.test(v)) return 'Not an email address';
    return '';
  }
  function refOptions(sel, f, withNone, skip = []) {
    if (!sel) return;
    const c = refCol(f);
    const opts = c ? items(c).map((r) => [keyOf(r), titleOf(r) || '—']) : [];
    const h = (withNone ? '<option value=""></option>' : `<option value="">Add ${esc((f.label || '').toLowerCase())}…</option>`) + opts.filter(([k]) => !skip.includes(k)).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('');
    if (sel.__h !== h) { const keepV = sel.value; sel.innerHTML = h; sel.__h = h; sel.value = keepV; }
  }
  function control(f) {
    const id = 'dpf-' + Math.random().toString(36).slice(2, 8);
    const lab = (wide) => `<label for="${id}"${wide ? ' class="dp-wide"' : ''}>${esc(f.label)}</label>`;
    const bad = `<div class="dp-bad dp-wide" data-for="${esc(f.name)}" role="status" hidden></div>`;
    const kk = (f.a?.as && FIELD_AS[f.a.as]) || FIELD_KINDS[f.type];
    if (kk?.control) { const h = kk.control(f, id, lab, bad); if (h) return h; }
    if (f.a?.calc !== undefined || f.type === 'referrers') return lab() + `<div id="${id}" class="dp-calc" data-f="${esc(f.name)}"></div>`;
    if (f.type === 'records') return `<label class="dp-wide">${esc(f.label)}</label><div class="dp-nested dp-wide" data-f="${esc(f.name)}"></div>`;
    if (isWord(f.type)) return lab(f.type === 'long-text') + `<div id="${id}" class="dp-text${f.type === 'long-text' ? ' dp-long dp-wide' : ''}" contenteditable="plaintext-only" data-f="${esc(f.name)}" aria-label="${esc(f.label)}"${f.a?.placeholder ? ` data-dp-ph="${esc(f.a.placeholder)}"` : ''}></div>` + bad;
    if (f.type === 'toggle') return lab() + `<button id="${id}" type="button" class="dp-switch" role="switch" data-f="${esc(f.name)}" aria-checked="false"></button>`;
    if (f.type === 'choice') {
      if (f.options.length <= 4) return `<label>${esc(f.label)}</label><div class="dp-seg" role="group" aria-label="${esc(f.label)}" data-f="${esc(f.name)}">${f.options.map((o) => `<button type="button" data-v="${esc(o.value)}" aria-pressed="false">${esc(o.label)}</button>`).join('')}</div>`;
      return lab() + `<select id="${id}" class="dp-in" data-f="${esc(f.name)}"><option value=""></option>${f.options.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}</select>`;
    }
    if (f.type === 'rating') { const max = +(f.a?.max || 5); return `<label>${esc(f.label)}</label><div class="dp-rate" role="group" aria-label="${esc(f.label)}" data-f="${esc(f.name)}">${Array.from({ length: max }, (_, i) => `<button type="button" data-v="${i + 1}" aria-label="${i + 1} of ${max}" aria-pressed="false">${ICON.star}</button>`).join('')}</div>`; }
    if (f.type === 'tags') return `<label>${esc(f.label)}</label><div class="dp-tagpick" role="group" aria-label="${esc(f.label)}" data-f="${esc(f.name)}">${(f.options || []).map((o) => `<button type="button" data-v="${esc(o.value)}" aria-pressed="false">${esc(o.label)}</button>`).join('')}</div>`;
    if (f.type === 'ref') return lab() + `<select id="${id}" class="dp-in" data-f="${esc(f.name)}"></select>`;
    if (f.type === 'refs') return `<label>${esc(f.label)}</label><div class="dp-refs" data-f="${esc(f.name)}"><span class="dp-refchips"></span><select class="dp-in" data-f="${esc(f.name)}" data-add aria-label="Add ${esc(f.label)}"></select></div>`;
    if (f.type === 'range') return lab() + `<div class="dp-rangebox" data-f="${esc(f.name)}"><input id="${id}" type="range" data-f="${esc(f.name)}" min="${esc(f.a?.min ?? 0)}" max="${esc(f.a?.max ?? 100)}" step="${esc(f.a?.step ?? 1)}"><output></output></div>` + bad;
    if (f.type === 'dates') return lab() + `<div id="${id}" class="dp-calc" data-f="${esc(f.name)}"></div>`;
    const type = { date: 'date', datetime: 'datetime-local', time: 'time', month: 'month', number: 'number', money: 'number', url: 'url', email: 'email', color: 'color' }[f.type] || 'text';
    const extra = type === 'number' ? ` step="${esc(f.a?.step ?? 'any')}" inputmode="decimal"${f.a?.min !== undefined ? ` min="${esc(f.a.min)}"` : ''}${f.a?.max !== undefined ? ` max="${esc(f.a.max)}"` : ''}` : type === 'email' ? ' inputmode="email" autocapitalize="off" spellcheck="false"' : '';
    return lab() + `<input id="${id}" class="dp-in" type="${type}"${extra} data-f="${esc(f.name)}" enterkeyhint="done"${f.a?.placeholder ? ` placeholder="${esc(f.a.placeholder)}"` : ''}${f.a?.required !== undefined ? ' required' : ''}>` + bad;
  }

  // ------------------------------------------------------------ nested records in a detail
  // A record's nested records, drawn in its detail from the real elements:
  // every edit files an op on the nested record itself.
  function renderNested(box, item, f) {
    const nested = nestedOf(item, f.name);
    const recs = nested ? kids(nested, 'dp-item') : [];
    const sub = f.fields || [];
    const tf = titleField(sub);
    const view = f.a?.view || 'list';
    const show = (f.a?.show || '').split(/\s+/).map((n) => sub.find((x) => x.name === n)).filter(Boolean);
    const one = sub.find((x) => x.type === 'toggle' && x.a?.one !== undefined);
    const tick = view === 'task-list' ? sub.find((x) => x.type === 'toggle') : null;
    // Redraw when a nested record changes, or when the record holding them
    // does (a nested calc may read its parent).
    const sig = recs.map((r) => idOf(r) + [...r.attributes].map((a) => a.name + a.value).join() + (tf && fieldEl(r, tf.name)?.textContent)).join('|') + view + '|' + [...item.attributes].map((a) => a.name + a.value).join();
    // The list redraws; the composer and the add button are made once, so a
    // person typing the next message keeps their place.
    const list = ensure(box, 'nlist', 'div', 'dp-nlist', box.firstChild);
    if (box.__sig === sig || list.contains(document.activeElement)) return;
    box.__sig = sig;
    const me = f.a?.me;
    const authorF = sub.find((x) => x.name === f.a?.['author-by']);
    const timeF = sub.find((x) => x.name === f.a?.['time-by']);
    let rows = recs;
    if (view === 'thread' && timeF) rows = [...recs].sort((a, b) => String(a.getAttribute(timeF.name) || '').localeCompare(String(b.getAttribute(timeF.name) || '')));
    const rowHTML = (r) => {
      const t = tf ? fieldEl(r, tf.name)?.textContent.trim() || '' : '';
      if (view === 'thread') {
        const who = authorF ? r.getAttribute(authorF.name) || '' : '';
        const whoLabel = authorF?.options?.find((o) => o.value === who)?.label || who;
        const when = timeF ? r.getAttribute(timeF.name) : '';
        return `<div class="dp-bubble${me && who === me ? ' dp-mine' : ''}" data-r="${esc(idOf(r))}"><div class="dp-bmeta">${esc(whoLabel)}${when ? ' · ' + esc(formatValue(when, 'ago')) : ''}</div><div class="dp-btext">${esc(t)}</div></div>`;
      }
      const meta = show.filter((x) => x !== tf).map((x) => scalarHTML(x, r.getAttribute(x.name), r)).filter(Boolean).join('');
      return `<div class="dp-nrow${f.a?.numbered !== undefined ? ' dp-numrow' : ''}" data-r="${esc(idOf(r))}">`
        + (one ? `<button type="button" class="dp-radio" role="radio" aria-checked="${r.hasAttribute(one.name)}" aria-label="${esc(one.label)}" data-one></button>` : '')
        + (tick ? `<button type="button" class="dp-check" role="checkbox" aria-checked="${r.hasAttribute(tick.name)}" aria-label="${esc(tick.label)}" data-tick>${ICON.check}</button>` : '')
        + `<span class="dp-nt" contenteditable="plaintext-only" data-ph="${esc(tf?.label || '')}">${esc(t)}</span>`
        + `<span class="dp-meta">${meta}</span>`
        + (f.a?.removable !== undefined ? `<button type="button" class="dp-icon" data-rm aria-label="Remove">${ICON.trash}</button>` : '')
        + `</div>`;
    };
    const addW = f.a?.add;
    list.className = `dp-nlist dp-nlist-${view}`;
    list.innerHTML = rows.map(rowHTML).join('') || `<p class="dp-none">${esc(view === 'thread' ? 'No messages yet.' : 'None yet.')}</p>`;
    if (addW && !box.querySelector(':scope > .dp-composer, :scope > [data-nadd]')) box.insertAdjacentHTML('beforeend', view === 'thread'
      ? `<form class="dp-composer" data-marble-transient><textarea class="dp-in" rows="2" placeholder="${esc(addW)}" aria-label="${esc(addW)}" enterkeyhint="send"></textarea><button type="submit" class="dp-add">Send</button></form>`
      : `<button type="button" class="dp-btn" data-nadd data-marble-transient>${esc(addW)}</button>`);
    const recOf = (el) => byId(el.closest('[data-r]').dataset.r);
    box.onclick = (e) => {
      if (e.target.closest('[data-nadd]')) addNested(item, f, {});
      const o = e.target.closest('[data-one]'); if (o) commit(toggleOps(recOf(o), one));
      const k = e.target.closest('[data-tick]'); if (k) commit(toggleOps(recOf(k), tick));
      const rm = e.target.closest('[data-rm]'); if (rm) removeItem(recOf(rm), tf);
    };
    for (const ed of box.querySelectorAll('.dp-nt')) {
      let before = null;
      ed.addEventListener('focus', () => { before = ed.textContent; });
      ed.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ed.blur(); } });
      ed.addEventListener('blur', () => {
        const r = recOf(ed); const now = ed.textContent.trim();
        if (!r || now === before) return;
        const fe = tf && fieldEl(r, tf.name);
        if (fe) commit([{ type: 'setText', id: idOf(fe), text: now }]);
        else if (tf) commit([{ type: 'insert', parentId: idOf(r), beforeId: null, html: `<span data-marble-id="${newId()}" field="${esc(tf.name)}">${esc(now)}</span>` }]);
      });
    }
    const form = box.querySelector('.dp-composer');
    if (form && !form.__w) {
      form.__w = true;
      const ta = form.querySelector('textarea');
      const send = () => {
        const words = ta.value.trim(); if (!words) return;
        const extra = {};
        if (authorF && me) extra[authorF.name] = me;
        if (timeF) { const n = new Date(); const p = (x) => String(x).padStart(2, '0'); extra[timeF.name] = timeF.type === 'date' ? `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}` : `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}T${p(n.getHours())}:${p(n.getMinutes())}`; }
        ta.value = '';
        addNested(item, f, extra, words);
      };
      form.onsubmit = (e) => { e.preventDefault(); send(); };
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    }
  }
  // Add a nested record: into the record's nested collection, making the
  // collection first if the record has none yet (two ops, one step).
  function addNested(item, f, extra = {}, words = '') {
    const sub = f.fields || [];
    const tf = titleField(sub);
    const attrs = [`key="${mintKey(nestedOf(item, f.name))}"`];
    for (const [k, v] of Object.entries(extra)) attrs.push(v === '' ? k : `${k}="${esc(v)}"`);
    for (const x of sub) if (x.type === 'choice' && x.options.length && !(x.name in extra)) attrs.push(`${x.name}="${esc(x.options[0].value)}"`);
    const tag = tf?.type === 'long-text' ? 'p' : 'span';
    const itemHTML = (id) => `<dp-item data-marble-id="${id}" ${attrs.join(' ')}><${tag} data-marble-id="${newId()}" field="${esc(tf?.name || 'title')}">${esc(words)}</${tag}></dp-item>`;
    let nested = nestedOf(item, f.name);
    const ops = [];
    let parentId;
    if (!nested) { parentId = newId(); ops.push({ type: 'insert', parentId: idOf(item), beforeId: null, html: `<dp-collection data-marble-id="${parentId}" field="${esc(f.name)}"></dp-collection>` }); }
    else parentId = idOf(nested);
    const id = newId();
    ops.push({ type: 'insert', parentId, beforeId: null, html: itemHTML(id) });
    commit(ops);
    if (!words) requestAnimationFrame(() => requestAnimationFrame(() => { const row = document.querySelector(`.dp-nested [data-r="${CSS.escape(id)}"] .dp-nt`); row?.focus(); }));
  }
  // Words typed in the detail go into the record's own field element; a
  // record that has none yet gets one, inserted on the first commit.
  function wireDetailText(ed, item, col, fields) {
    let before = null; let timer = null;
    const name = ed.dataset.f;
    const f = fields.find((x) => x.name === name);
    const file = () => {
      const now = wordsOf(ed);
      const fe = fieldEl(item, name);
      const was = fe ? wordsOf(fe) : { rich: false, v: '' };
      if (now.rich === was.rich && now.v === was.v) return;
      if (fe) commit([wordsOp(idOf(fe), now)], { undo: [wordsOp(idOf(fe), before ?? was)] });
      else {
        const tag = f?.type === 'long-text' ? 'p' : 'span';
        commit([{ type: 'insert', parentId: idOf(item), beforeId: null, html: `<${tag} data-marble-id="${newId()}" field="${esc(name)}">${now.rich ? now.v : esc(now.v)}</${tag}>` }]);
      }
    };
    ed.addEventListener('focus', () => { const fe = fieldEl(item, name); before = fe ? wordsOf(fe) : { rich: false, v: '' }; });
    ed.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(file, 900); });
    ed.addEventListener('blur', () => { clearTimeout(timer); file(); before = null; });
    ed.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && ed.classList.contains('dp-dtitle')) { e.preventDefault(); ed.blur(); } });
  }

  // ------------------------------------------------------------ forms
  function paintForm(form) {
    // A form with search: a box that narrows its fields by their labels.
    if (form.hasAttribute('search')) {
      const box = ensure(form, 'search', 'input', 'dp-in dp-search dp-formsearch', form.firstChild);
      box.type = 'search'; box.placeholder = 'Search'; box.setAttribute('aria-label', 'Search settings');
      box.oninput = () => { form.__q = box.value; schedule(); };
      const q = (form.__q || '').trim().toLowerCase();
      for (const f of form.querySelectorAll('dp-field')) if (!f.closest('dp-collection')) setA(f, 'data-dp-out', q && !(f.getAttribute('label') || f.getAttribute('name') || '').toLowerCase().includes(q) ? '' : null);
      for (const fs of form.querySelectorAll('fieldset')) setA(fs, 'data-dp-out', q && ![...fs.querySelectorAll('dp-field')].some((f) => !f.hasAttribute('data-dp-out')) ? '' : null);
    }
    const v = valueOf(form, 'form', 'labels');
    const w = widthOf(form);
    setA(form, 'data-dp-fit', fitFor('form', 'labels', v, w));
    for (const fe of form.querySelectorAll('dp-field')) {
      if (fe.closest('dp-collection')) continue;
      const f = { ...fieldOf(fe), el: fe };
      for (const o of kids(fe, 'option')) o.hidden = true;
      const key = f.type + f.options.map((o) => o.value).join();
      const lab = ensure(fe, 'lab', 'label', 'dp-flab2', fe.firstChild);
      if (lab.textContent !== f.label) lab.textContent = f.label;
      let c = [...fe.children].find((x) => x.dataset?.dpK === 'ctl');
      if (c && c.__key !== key) { c.remove(); c = null; }
      if (!c) {
        const wrap = document.createElement('div');
        wrap.innerHTML = control(f).replace(/^<label[^>]*>.*?<\/label>/, '');
        c = wrap.firstElementChild;
        c.setAttribute('data-marble-transient', '');
        c.dataset.dpK = 'ctl';
        c.__key = key;
        lab.htmlFor = c.id || '';
        fe.insertBefore(c, lab.nextSibling);
        c.onclick = (e) => {
          const b = e.target.closest('.dp-seg button');
          if (b) setAttr(fe, 'value', b.dataset.v);
          if (e.target.closest('.dp-switch')) setAttr(fe, 'value', fe.hasAttribute('value') ? null : '');
          // Stars and tag chips file the form's value as they do a record's (as the phone does).
          const star = e.target.closest('.dp-rate button');
          if (star) setAttr(fe, 'value', fe.getAttribute('value') === star.dataset.v ? null : star.dataset.v);
          const chip = e.target.closest('.dp-tagpick button');
          if (chip) {
            const now = (fe.getAttribute('value') || '').split(/\s+/).filter(Boolean);
            const next = now.includes(chip.dataset.v) ? now.filter((x) => x !== chip.dataset.v) : [...now, chip.dataset.v];
            setAttr(fe, 'value', next.length ? next.join(' ') : null);
          }
        };
        if ('value' in c && c.localName !== 'button') c.onchange = () => setAttr(fe, 'value', c.value);
        // A slider sits in a box with its number; it files from the input.
        const rng = c.querySelector?.('input[type="range"]');
        if (rng) { rng.onchange = () => setAttr(fe, 'value', rng.value); rng.oninput = () => { const o = c.querySelector('output'); if (o) o.textContent = rng.value; }; }
        if (c.isContentEditable) {
          let timer = null;
          const file = () => { if (c.textContent !== (fe.getAttribute('value') || '')) setAttr(fe, 'value', c.textContent); };
          c.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(file, 900); });
          c.addEventListener('blur', () => { clearTimeout(timer); file(); });
        }
      }
      const hint = fe.getAttribute('hint');
      const h = ensure(fe, 'hint', 'div', 'dp-hint', null);
      if (hint) { if (h.textContent !== hint) h.textContent = hint; } else h.remove();
      if (c.contains(document.activeElement)) continue;
      const val = fe.getAttribute('value');
      if (f.type === 'toggle') c.setAttribute('aria-checked', String(fe.hasAttribute('value')));
      else if (c.classList.contains('dp-seg')) for (const b of c.children) { b.setAttribute('aria-pressed', String(b.dataset.v === val)); b.disabled = b.dataset.v !== val && !optionOffered(f, b.dataset.v, fe); }
      else if (c.localName === 'select' && f.type === 'choice') { for (const o of c.options) if (o.value) o.disabled = o.value !== val && !optionOffered(f, o.value, fe); if (c.value !== (val || '')) c.value = val || ''; }
      else if (c.isContentEditable) { if (c.textContent !== (val || '')) c.textContent = val || ''; }
      else if (c.classList.contains('dp-rate')) for (const b of c.children) b.setAttribute('aria-pressed', String(+b.dataset.v <= +(val || 0)));
      else if (c.classList.contains('dp-tagpick')) for (const b of c.children) b.setAttribute('aria-pressed', String((val || '').split(/\s+/).includes(b.dataset.v)));
      else if ('value' in c && c.value !== (val || '')) c.value = val || '';
      else { const rng = c.querySelector?.('input[type="range"]'); if (rng && rng.value !== (val || '')) { rng.value = val || ''; const o = c.querySelector('output'); if (o) o.textContent = val || ''; } }
      // A field kind 2.3 added fills its own control in a form too.
      const kk = (f.a?.as && FIELD_AS[f.a.as]) || FIELD_KINDS[f.type];
      if (kk?.syncForm) kk.syncForm(c, f, fe);
    }
  }

  // ------------------------------------------------------------ values
  function paintValue(el) {
    const of = (el.getAttribute('of') || '').replace(/^#/, '');
    const col = of && document.getElementById(of);
    let v = null;
    let currency = 'USD';
    if (el.hasAttribute('calc')) {
      try { v = derive(null, { calc: el.getAttribute('calc') }, PAGE); } catch (e) { v = null; }
      if (v && typeof v === 'object' && 'iso' in v) v = v.iso;
    } else if (col && col.localName === 'dp-collection') {
      const measure = el.getAttribute('measure') || 'count';
      const fs = schema(col);
      // shown: only the records the collection shows now (its where, the
      // person's filter, the search).
      const recs = items(col).filter((i) => !el.hasAttribute('shown') || !i.hasAttribute('data-dp-out'));
      try { v = derive(modelOf(fs, recs.map((i) => record(i, fs))), { measure, where: el.getAttribute('where') || '' }, PAGE); } catch (e) { v = null; }
      const f = fs.find((x) => x.name === measure.split(':')[1]);
      if (f) currency = f.currency;
    }
    const format = el.getAttribute('format') || (measure(el) === 'share' ? 'percent' : 'number');
    const s = formatValue(v, format, currency);
    if (el.localName === 'dp-stat') {
      const l = ensure(el, 'l', 'span', 'dp-sl', el.firstChild);
      const label = el.getAttribute('label') || '';
      if (l.textContent !== label) l.textContent = label;
      const sv = ensure(el, 'v', 'span', 'dp-sv', null);
      if (sv.textContent !== s) sv.textContent = s;
    } else {
      const sv = ensure(el, 'v', 'span', '', null);
      if (sv.textContent !== s) sv.textContent = s;
    }
  }
  const measure = (el) => (el.getAttribute('measure') || 'count').split(':')[0];

  // ------------------------------------------------------------ tabs, app, dashboard
  function paintTabs(tabs) {
    const list = kids(tabs, 'dp-tab');
    const want = tabs.getAttribute('current');
    const cur = list.find((t) => idOf(t) === want) || list.find((t) => t.getAttribute('label') === want) || list[0];
    list.forEach((t) => t.classList.toggle('marble-current', t === cur));
    const bar = ensure(tabs, 'bar', 'div', 'dp-tabbar', tabs.firstChild);
    const labels = list.map((t) => t.getAttribute('label') || '');
    const need = labels.reduce((s, l) => s + l.length * 7.5 + 26, 8);
    const fit = fitFor('tabs', 'style', valueOf(tabs, 'tabs', 'style'), widthOf(tabs), { labels: need });
    setA(tabs, 'data-dp-fit', fit);
    if (fit === 'menu') {
      html(bar, `<select class="dp-pick" aria-label="Tab">${list.map((t, i) => `<option value="${i}"${t === cur ? ' selected' : ''}>${esc(labels[i])}</option>`).join('')}</select>`);
      bar.firstChild.onchange = (e) => setAttr(tabs, 'current', idOf(list[+e.target.value]), { look: true });
    } else {
      html(bar, `<div class="dp-seg" role="tablist">${list.map((t, i) => `<button type="button" role="tab" data-i="${i}" aria-pressed="${t === cur}" aria-selected="${t === cur}">${esc(labels[i])}</button>`).join('')}</div>`);
      bar.onclick = (e) => { const b = e.target.closest('button'); if (b) setAttr(tabs, 'current', idOf(list[+b.dataset.i]), { look: true }); };
    }
  }
  function paintApp(app) {
    const places = kids(app, 'dp-place');
    const want = app.getAttribute('current');
    const cur = places.find((p) => idOf(p) === want) || places.find((p) => p.getAttribute('label') === want) || places[0];
    places.forEach((p) => p.classList.toggle('marble-current', p === cur));
    const w = widthOf(app);
    const fit = fitFor('app', 'nav', valueOf(app, 'app', 'nav'), w);
    setA(app, 'data-dp-fit', fit);
    setA(app, 'data-dp-room', roomOf(w));
    const go = (e) => { const b = e.target.closest('button[data-i]'); if (b) setAttr(app, 'current', idOf(places[+b.dataset.i]), { look: true }); };
    const side = ensure(app, 'side', 'nav', 'dp-side', app.firstChild);
    const bottom = ensure(app, 'bottom', 'nav', 'dp-tabs-bottom', null);
    const top = ensure(app, 'top', 'div', 'dp-tabbar', app.firstChild);
    const name = app.getAttribute('label') || '';
    side.hidden = fit !== 'sidebar'; bottom.hidden = fit !== 'tab-bar'; top.hidden = fit !== 'tabs';
    if (fit === 'sidebar') html(side, (name ? `<div class="dp-apptitle">${esc(name)}</div>` : '') + places.map((p, i) => `<button type="button" data-i="${i}"${p === cur ? ' aria-current="page"' : ''}>${esc(p.getAttribute('label') || '')}</button>`).join(''));
    if (fit === 'tab-bar') html(bottom, places.map((p, i) => `<button type="button" data-i="${i}"${p === cur ? ' aria-current="page"' : ''}>${ICON.place}<span>${esc(p.getAttribute('label') || '')}</span></button>`).join(''));
    if (fit === 'tabs') html(top, `<div class="dp-seg">${places.map((p, i) => `<button type="button" data-i="${i}" aria-pressed="${p === cur}">${esc(p.getAttribute('label') || '')}</button>`).join('')}</div>`);
    side.onclick = bottom.onclick = top.onclick = go;
  }
  function paintDashboard(d) {
    setA(d, 'data-dp-fit', fitFor('dashboard', 'arrangement', valueOf(d, 'dashboard', 'arrangement'), widthOf(d)));
  }

  // ------------------------------------------------------------ steps
  // A wizard: one step at a time, Back and Next, and Next waits until the
  // step's required fields hold values. Where the person is, is kept.
  function stepProblems(step) {
    const out = [];
    for (const f of step.querySelectorAll('dp-form dp-field')) {
      if (f.closest('dp-collection') || f.hasAttribute('data-dp-off')) continue;
      const fo = fieldOf(f);
      const v = f.getAttribute('value') || '';
      const bad = fieldProblem(fo, fo.type === 'toggle' ? (f.hasAttribute('value') ? 'on' : '') : v, null);
      if (bad) out.push({ el: f, why: bad });
    }
    return out;
  }
  function paintSteps(st) {
    const steps = kids(st, 'dp-step');
    if (!steps.length) return;
    const want = st.getAttribute('current');
    const cur = steps.find((s) => idOf(s) === want) || steps.find((s) => s.getAttribute('label') === want) || steps[0];
    const ci = steps.indexOf(cur);
    steps.forEach((s) => s.classList.toggle('marble-current', s === cur));
    const fit = fitFor('steps', 'style', valueOf(st, 'steps', 'style'), widthOf(st));
    setA(st, 'data-dp-fit', fit);
    const head = ensure(st, 'head', 'ol', 'dp-stephead', st.firstChild);
    if (fit === 'numbered') html(head, steps.map((s, i) => `<li class="${i < ci ? 'dp-done' : i === ci ? 'dp-cur' : ''}"><button type="button" data-i="${i}"${i < ci ? '' : ' disabled'} aria-current="${i === ci ? 'step' : 'false'}"><span class="dp-sn">${i < ci ? ICON.check : i + 1}</span>${esc(s.getAttribute('label') || '')}</button></li>`).join(''));
    else html(head, `<li class="dp-stepbar"><span>Step ${ci + 1} of ${steps.length}</span> <strong>${esc(cur.getAttribute('label') || '')}</strong><span class="dp-track"><span style="width:${((ci + 1) / steps.length) * 100}%"></span></span></li>`);
    head.onclick = (e) => { const b = e.target.closest('button[data-i]'); if (b && !b.disabled) setAttr(st, 'current', idOf(steps[+b.dataset.i])); };
    const foot = ensure(st, 'foot', 'div', 'dp-stepfoot', null);
    const problems = stepProblems(cur);
    const last = ci === steps.length - 1;
    html(foot, `${ci > 0 ? '<button type="button" class="dp-btn" data-back>Back</button>' : ''}<span class="dp-grow"></span><span class="dp-stepwhy" role="status"></span>${last ? '' : `<button type="button" class="dp-add${problems.length ? ' dp-wait' : ''}" data-next>Next</button>`}`);
    foot.onclick = (e) => {
      if (e.target.closest('[data-back]')) setAttr(st, 'current', idOf(steps[ci - 1]));
      if (e.target.closest('[data-next]')) {
        const p = stepProblems(cur);
        if (p.length) { foot.querySelector('.dp-stepwhy').textContent = p[0].why; p[0].el.querySelector('input,select,textarea,[contenteditable],button')?.focus(); return; }
        setAttr(st, 'current', idOf(steps[ci + 1]));
      }
    };
  }

  // ------------------------------------------------------------ documents and contents
  const BLOCKS = new Set(['h1', 'h2', 'h3', 'h4', 'p', 'li', 'blockquote']);
  const cleanInner = (el) => { const c = el.cloneNode(true); for (const x of c.querySelectorAll('[data-marble-id],[data-marble-transient],[contenteditable]')) { if (x.hasAttribute('data-marble-transient')) { x.remove(); continue; } x.removeAttribute('data-marble-id'); x.removeAttribute('contenteditable'); } return c.innerHTML; };
  function paintDocument(doc) {
    const blocks = [...doc.querySelectorAll('h1,h2,h3,h4,p,li,blockquote')].filter((b) => !isTransient(b) && (b.parentElement === doc || b.parentElement.parentElement === doc));
    for (const b of blocks) {
      setA(b, 'contenteditable', 'true');
      if (b.__dpDoc) continue;
      b.__dpDoc = true;
      let before = null;
      b.addEventListener('focus', () => { before = cleanInner(b); });
      b.addEventListener('blur', () => {
        const now = cleanInner(b);
        if (before === null || now === before) return;
        const id = idOf(b);
        if (/<[a-z]/i.test(now)) commit([{ type: 'setInner', id, html: now }], { undo: [{ type: 'setInner', id, html: before }] });
        else commit([{ type: 'setText', id, text: b.textContent }], { undo: [{ type: 'setInner', id, html: before }] });
        before = null;
      });
      b.addEventListener('keydown', (e) => {
        const mod = e.metaKey || e.ctrlKey;
        if (mod && (e.key === 'b' || e.key === 'i')) { e.preventDefault(); document.execCommand(e.key === 'b' ? 'bold' : 'italic'); return; }
        if (mod && e.key === 'k') { e.preventDefault(); const url = window.prompt('Link to'); if (url) document.execCommand('createLink', false, url); return; }
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          b.blur();
          const id = newId();
          const tag = b.localName === 'li' ? 'li' : 'p';
          let next = b.nextElementSibling; while (next && isTransient(next)) next = next.nextElementSibling;
          commit([{ type: 'insert', parentId: idOf(b.parentElement), beforeId: next ? idOf(next) : null, html: `<${tag} data-marble-id="${id}"></${tag}>` }]);
          requestAnimationFrame(() => requestAnimationFrame(() => { paintAll(); byId(id)?.focus(); }));
          return;
        }
        if (e.key === 'Backspace' && !b.textContent && blocks.length > 1) {
          e.preventDefault();
          const prev = blocks[blocks.indexOf(b) - 1];
          commit([{ type: 'remove', id: idOf(b) }]);
          prev?.focus();
        }
      });
    }
  }
  function paintContents(c) {
    const target = document.getElementById((c.getAttribute('for') || '').replace(/^#/, ''));
    const box = ensure(c, 'list', 'nav', 'dp-toc', c.firstChild);
    box.setAttribute('aria-label', 'Contents');
    if (!target) { html(box, ''); return; }
    const hs = [...target.querySelectorAll('h1,h2,h3,h4')].filter((h) => !isTransient(h));
    const top = Math.min(...hs.map((h) => +h.localName[1]), 9);
    html(box, hs.map((h, i) => `<button type="button" data-h="${i}" class="dp-toc-l${+h.localName[1] - top}">${esc(text(h) || '—')}</button>`).join(''));
    box.onclick = (e) => { const b = e.target.closest('[data-h]'); if (b) hs[+b.dataset.h]?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); };
  }
  // An action outside a collection (in a form, on a page) draws its own
  // button right after itself; it sets its form's fields or starts an agent.
  function paintLooseAction(a) {
    const label = a.getAttribute('label') || '';
    const b = ensure(a.parentElement, 'act-' + idOf(a), 'button', 'dp-btn', a.nextSibling);
    b.type = 'button';
    if (b.textContent !== label) b.textContent = label;
    b.classList.toggle('marble-dp-danger', a.hasAttribute('confirm') || a.hasAttribute('remove'));
    b.onclick = async () => {
      const form = a.closest('dp-form');
      if (form && a.hasAttribute('set') && !a.hasAttribute('data-marble-run')) {
        if (a.hasAttribute('confirm') && !(await confirmBox(a.getAttribute('confirm'), label))) return;
        const ops = [];
        // set's grammar, as on a record: quoted words, today and now.
        for (const term of setTerms(a.getAttribute('set'))) {
          const m = term.match(/^(!?)([\w-]+)(?:=(.+))?$/); if (!m) continue;
          const f = [...form.querySelectorAll('dp-field')].find((x) => x.getAttribute('name') === m[2]);
          let v = m[1] ? null : m[3] ?? '';
          if (v && v.length > 1 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
          if (v === 'today') v = nowIso().slice(0, 10); else if (v === 'now') v = nowIso();
          if (f && (f.getAttribute('value') ?? null) !== v) ops.push({ type: 'setAttr', id: idOf(f), name: 'value', value: v });
        }
        if (ops.length) commit(ops);
        return;
      }
      runAction(a, []);
    };
  }

  // ------------------------------------------------------------ the loop
  let painting = false; let queued = false;
    // ---------------------------------------------------------------- kit/23/parts.js
  // DPML 2.3: parts. A sheet of cells, banners, progress and status (a stat
  // or a field as a bar or a ring, a choice as a trail of stages, badges on
  // places, tabs and steps), help behind a question mark, a tour, a command
  // palette, a reader, and values suggested as a person types. Inlined into
  // the kit's closure by build.mjs; its own names live in this function so
  // they never meet another module's.
  (() => {
  pageOnlyAdd('data-dp-anchor', 'data-dp-tour-at', 'data-dp-size', 'data-dp-measure');
  WATCH.push('dp-sheet', 'dp-banner', 'dp-tour');

  const PICON = {
    note: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M10 9v4.5"/><circle cx="10" cy="6.4" r=".5" fill="currentColor"/></svg>',
    good: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M6.9 10.2l2.1 2.1 4.1-4.5"/></svg>',
    warn: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.2 17.4 16H2.6z"/><path d="M10 8v3.6"/><circle cx="10" cy="13.7" r=".45" fill="currentColor"/></svg>',
    bad: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M10 6.2v4.6"/><circle cx="10" cy="13.6" r=".45" fill="currentColor"/></svg>',
    help: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7.25"/><path d="M8 8.1a2 2 0 1 1 2.8 1.8c-.5.25-.8.6-.8 1.15v.45"/><circle cx="10" cy="13.7" r=".45" fill="currentColor"/></svg>',
    search: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8.8" cy="8.8" r="5.3"/><path d="M12.8 12.8 16.5 16.5"/></svg>',
    narrow: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M7 6h6M7 10h6M7 14h6"/></svg>',
    standard: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M5 6h10M5 10h10M5 14h10"/></svg>',
    wide: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2.5 6h15M2.5 10h15M2.5 14h15"/></svg>',
  };
  const HEADS = new Set(['h1', 'h2', 'h3', 'h4']);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = () => matchMedia('(pointer: coarse)').matches;
  const NUM = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const NUM2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const plain = (v) => (v && typeof v === 'object' && 'iso' in v ? v.iso : v);
  const offered = (f, v, el) => (typeof optionOffered === 'function' ? optionOffered(f, v, el) : true);

  // ------------------------------------------------------------ popovers
  // A popover beside a part: the [popover] top layer, placed by CSS anchor
  // positioning where the browser has it (the part carries a page-only
  // data-dp-anchor, so nothing is written into the file), and from the part's
  // box where it does not.
  const ANCHORS = typeof CSS !== 'undefined' && !!CSS.supports?.('anchor-name: --a');
  function popEl(name, cls, kind = 'manual') {
    let p = document.querySelector(`body > [data-dp-pop="${name}"]`);
    if (!p) {
      p = document.createElement('div');
      p.setAttribute('data-marble-transient', '');
      p.setAttribute('popover', kind);
      p.dataset.dpPop = name;
      p.className = 'dp-pop ' + cls;
      document.body.appendChild(p);
    }
    return p;
  }
  const isOpen = (p) => { try { return p.matches(':popover-open'); } catch (e) { return false; } };
  const show = (p) => { try { if (!isOpen(p)) p.showPopover(); } catch (e) { /* not in the page */ } };
  const hide = (p) => { try { if (p && isOpen(p)) p.hidePopover(); } catch (e) { /* already gone */ } };
  function placeBy(p, el, gap = 6) {
    const r = el.getBoundingClientRect();
    const w = p.offsetWidth; const h = p.offsetHeight;
    let top = r.bottom + gap;
    if (top + h > innerHeight - 8 && r.top - gap - h > 8) top = r.top - gap - h;
    p.style.left = clamp(r.left, 8, Math.max(8, innerWidth - w - 8)) + 'px';
    p.style.top = Math.max(8, top) + 'px';
  }
  function anchorTo(p, el) {
    const name = p.dataset.dpPop;
    for (const x of document.querySelectorAll(`[data-dp-anchor="${name}"]`)) if (x !== el) x.removeAttribute('data-dp-anchor');
    if (el.getAttribute('data-dp-anchor') !== name) el.setAttribute('data-dp-anchor', name);
    if (!ANCHORS) placeBy(p, el);
  }

  // ------------------------------------------------------------ the sheet
  // Cells by A1, worked out by tree.mjs's sheetOf with the page's lookup, so a
  // cell may read another sheet (#other.B2) or a collection, and a banner or a
  // stat may read a cell (#budget.D8). The grid is drawn; the dp-cell elements
  // are the file's words and formulas, and stay as they are.
  // Two cells at one address (two writers typed into an empty cell at once):
  // the first in the file is read, drawn and typed in, here and on the phone.
  const cellsOf = (el) => kids(el, 'dp-cell').map((c) => ({ el: c, at: (c.getAttribute('at') || '').trim().toUpperCase(), text: text(c), calc: c.hasAttribute('calc') ? c.getAttribute('calc') : undefined }));
  PAGE_KINDS['dp-sheet'] = (el, page) => ({ sheet: sheetOf(cellsOf(el), page) });
  const cellEl = (el, at) => kids(el, 'dp-cell').find((c) => (c.getAttribute('at') || '').trim().toUpperCase() === at) || null;
  const rawOf = (c) => (!c ? '' : c.hasAttribute('calc') ? '=' + c.getAttribute('calc') : text(c));
  let sheetSeq = 0;
  // What a person types into a formula, read as they meant it: cell names in
  // any case, and B2-C2 as a subtraction (expr.mjs reads a hyphen as part of
  // a word, which is right for field names and wrong in a sheet).
  const tidyCalc = (src) => String(src).trim()
    .replace(/(^|[^\w#-])([a-z]{1,3})(\d+)(?![\w(])/g, (m, pre, l, d) => pre + l.toUpperCase() + d)
    .replace(/([A-Z]{1,3}\d+)-(?=[A-Z]{1,3}\d+|\d|\()/g, '$1 - ');
  // Why a cell cannot be worked out: a formula that does not read, a function
  // there is none of, a cell that reads itself (through any path), or a sum
  // that fails. sheetOf answers null for all of these; the person needs which.
  function sheetProblems(cells, sheet) {
    const out = new Map();
    const deps = new Map();
    for (const c of cells) {
      if (c.calc === undefined) continue;
      let toks;
      try { toks = lex(c.calc); parseExpr(c.calc); } catch (e) { out.set(c.at, { kind: 'err', msg: String(e.message || e) }); continue; }
      for (let i = 0; i < toks.length - 1; i++) {
        const t = toks[i]; const n = toks[i + 1];
        if (t.t === 'word' && n.t === 'op' && n.v === '(' && !AGG.has(t.v) && !FN.has(t.v)) { out.set(c.at, { kind: 'err', msg: `there is no function called ${t.v}` }); break; }
      }
      const refs = [];
      for (const t of toks) {
        if (t.t !== 'word') continue;
        if (RANGE.test(t.v)) { const [a, b] = t.v.split(':').map(splitA1); if (a && b) for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++) for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++) refs.push(colName(x) + y); }
        else if (CELL.test(t.v)) refs.push(t.v);
      }
      deps.set(c.at, refs);
    }
    const state = new Map(); const stack = []; const loops = new Map();
    const visit = (at) => {
      if (state.get(at) === 2) return;
      if (state.get(at) === 1) { const path = stack.slice(stack.indexOf(at)); for (const x of path) if (!loops.has(x)) loops.set(x, [...path.slice(path.indexOf(x)), ...path.slice(0, path.indexOf(x)), x]); return; }
      if (!deps.has(at)) { state.set(at, 2); return; }
      state.set(at, 1); stack.push(at);
      for (const d of deps.get(at)) visit(d);
      stack.pop(); state.set(at, 2);
    };
    for (const at of deps.keys()) visit(at);
    for (const [at, path] of loops) out.set(at, { kind: 'cycle', msg: `it reads its own cell: ${path.join(' → ')}` });
    for (const c of cells) {
      if (c.calc === undefined || out.has(c.at)) continue;
      try {
        const v = plain(evaluate(c.calc, { rec: null, parent: null, page: PAGE, calcs: null, sheet }));
        if (typeof v === 'number' && !isFinite(v)) out.set(c.at, { kind: 'err', msg: 'it divides by zero' });
      } catch (e) { out.set(c.at, { kind: 'err', msg: String(e.message || e) }); }
    }
    return out;
  }
  function cellShown(c, v, prob) {
    if (prob) return { s: prob.kind === 'cycle' ? '#CYCLE' : '#ERR', num: false, bad: prob };
    if (!c) return { s: '', num: false };
    if (c.calc !== undefined) {
      v = plain(v);
      if (v === null || v === undefined || v === '') return { s: '', num: false };
      if (typeof v === 'number') return { s: Number.isInteger(Math.round(v * 1e6) / 1e6) ? NUM.format(v) : NUM2.format(v), num: true };
      if (typeof v === 'boolean') return { s: v ? 'Yes' : 'No', num: false };
      return { s: String(v), num: false };
    }
    const m = c.text.match(/^-?\d+(?:\.(\d+))?$/);
    if (m) { const d = (m[1] || '').length; return { s: new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).format(+c.text), num: true }; }
    return { s: c.text, num: typeof v === 'number' };
  }
  function sheetState(el) {
    const cols = clamp(Math.round(+el.getAttribute('cols') || 1), 1, 104);
    const rows = clamp(Math.round(+el.getAttribute('rows') || 1), 1, 1000);
    const head = (el.getAttribute('head') || '').split(/\s+/);
    const cells = cellsOf(el);
    // Worked out from the cells as they are now: a lookup made before the last
    // edit may still hold the old values.
    const sheet = sheetOf(cells, PAGE);
    return { cols, rows, headRow: head.includes('row'), headCol: head.includes('col'), cells, byAt: cells.reduce((m, c) => (m.has(c.at) ? m : m.set(c.at, c)), new Map()), sheet, probs: sheetProblems(cells, sheet),
      widths: (el.getAttribute('widths') || '').split(/\s+/).filter(Boolean).map(Number) };
  }
  const firstCell = (st) => colName(st.headCol && st.cols > 1 ? 2 : 1) + (st.headRow && st.rows > 1 ? 2 : 1);
  function paintSheet(el) {
    if (!el.dataset.dpKey) el.dataset.dpKey = 's' + (++sheetSeq);
    const key = 'dps' + el.dataset.dpKey;
    const st = sheetState(el);
    const inSheet = (a) => { const p = a && splitA1(a); return !!p && p[0] <= st.cols && p[1] <= st.rows; };
    // Like any spreadsheet, one cell is always the chosen one.
    if (!inSheet(el.__sel)) el.__sel = firstCell(st);
    const sel = el.__sel;
    const box = ensure(el, 'sheet', 'div', 'dp-sheetbox', el.firstChild);
    // The formula line: the selected cell's name, and what it holds.
    const fl = ensure(box, 'fl', 'div', 'dp-sfl', box.firstChild);
    if (!fl.__w) {
      fl.__w = true;
      fl.innerHTML = `<span class="dp-sat"></span><input class="dp-in dp-sfx" spellcheck="false" autocomplete="off" autocapitalize="off" enterkeyhint="done"><p class="dp-snote" role="status"></p>`;
      wireFormulaLine(el, fl.querySelector('input'));
    }
    const fx = fl.querySelector('input');
    const selC = sel ? st.byAt.get(sel) : null;
    fl.querySelector('.dp-sat').textContent = sel || '';
    fx.disabled = !sel;
    fx.setAttribute('aria-label', sel ? `What ${sel} holds` : 'What the selected cell holds');
    fx.placeholder = sel ? 'Words, a number, or = and a formula' : '';
    if (document.activeElement !== fx && !el.__edit) fx.value = rawOf(selC?.el);
    const prob = sel && st.probs.get(sel);
    const note = fl.querySelector('.dp-snote');
    const words = prob ? `${sel} can't be worked out: ${prob.msg}.` : '';
    if (note.textContent !== words) note.textContent = words;
    note.hidden = !words;
    // The grid: column letters, row numbers, and every cell, drawn.
    const grid = ensure(box, 'grid', 'div', 'dp-sgrid', null);
    setA(grid, 'tabindex', '0');
    setA(grid, 'role', 'grid');
    let head = el.previousElementSibling; while (head && isTransient(head)) head = head.previousElementSibling;
    setA(grid, 'aria-label', head && HEADS.has(head.localName) ? text(head) : 'Sheet');
    setA(grid, 'aria-activedescendant', sel ? `${key}-${sel}` : null);
    if (!grid.__w) { grid.__w = true; wireGrid(el, grid); }
    if (el.__edit) return;
    const w = (c) => st.widths[c - 1] > 0 ? st.widths[c - 1] : st.headCol && c === 1 ? 9 : 6.5;
    let total = 2.75;
    let cg = '<col style="width:2.75rem">';
    for (let c = 1; c <= st.cols; c++) { cg += `<col style="width:${w(c)}rem">`; total += w(c); }
    const sc = sel ? splitA1(sel) : null;
    let h = `<table class="dp-stable" role="presentation" style="width:${total}rem"><colgroup>${cg}</colgroup><thead><tr role="row"><th class="dp-scorner" aria-hidden="true"></th>`;
    for (let c = 1; c <= st.cols; c++) h += `<th role="columnheader" class="dp-sletter${sc && sc[0] === c ? ' dp-son' : ''}${st.headCol && c === 1 ? ' dp-sfirst' : ''}">${colName(c)}</th>`;
    h += '</tr></thead><tbody>';
    for (let r = 1; r <= st.rows; r++) {
      h += `<tr role="row"><th role="rowheader" class="dp-srow${sc && sc[1] === r ? ' dp-son' : ''}">${r}</th>`;
      for (let c = 1; c <= st.cols; c++) {
        const at = colName(c) + r;
        const cell = st.byAt.get(at);
        const shown = cellShown(cell, cell ? st.sheet.cell(at) : null, st.probs.get(at));
        const cls = ['dp-sc'];
        if (shown.num) cls.push('dp-snum');
        if (shown.bad) cls.push('dp-sbad');
        if ((st.headRow && r === 1) || (st.headCol && c === 1)) cls.push(st.headRow && r === 1 ? 'dp-shead' : 'dp-slabel');
        if (st.headCol && c === 1) cls.push('dp-sfirst');
        h += `<td role="gridcell" id="${key}-${at}" data-at="${at}" class="${cls.join(' ')}" aria-selected="${at === sel}"${shown.bad ? ` title="${esc(shown.bad.msg)}"` : ''}>${esc(shown.s)}</td>`;
      }
      h += '</tr>';
    }
    html(grid, h + '</tbody></table>');
  }
  function selectCell(el, at, scroll = true) {
    el.__sel = at;
    paintSheet(el);
    const td = el.querySelector(`td[data-at="${at}"]`);
    if (scroll && td) td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const gridOf = (el) => el.querySelector(':scope > .dp-sheetbox > .dp-sgrid');
  // Typing in a cell files setText on its dp-cell, or inserts the cell (in
  // reading order) when the sheet has none there yet; `=…` files its calc and
  // clears its words. Nothing is ever removed.
  function fileCell(el, at, raw) {
    raw = String(raw ?? '');
    const isCalc = raw.trim().startsWith('=');
    const calc = isCalc ? tidyCalc(raw.trim().slice(1)) : null;
    const c = cellEl(el, at);
    const ops = [];
    if (c) {
      const id = idOf(c);
      if (isCalc) {
        if (c.getAttribute('calc') !== calc) ops.push({ type: 'setAttr', id, name: 'calc', value: calc });
        if (c.textContent !== '') ops.push({ type: 'setText', id, text: '' });
      } else {
        if (c.hasAttribute('calc')) ops.push({ type: 'setAttr', id, name: 'calc', value: null });
        if (c.textContent !== raw) ops.push({ type: 'setText', id, text: raw });
      }
    } else {
      if (!raw.trim()) return;
      const [cc, rr] = splitA1(at);
      const next = kids(el, 'dp-cell').find((x) => { const p = splitA1((x.getAttribute('at') || '').trim().toUpperCase()); return p && (p[1] > rr || (p[1] === rr && p[0] > cc)); });
      ops.push({ type: 'insert', parentId: idOf(el), beforeId: next ? idOf(next) : null,
        html: `<dp-cell data-marble-id="${newId()}" at="${at}"${isCalc ? ` calc="${esc(calc)}"` : ''}>${isCalc ? '' : esc(raw)}</dp-cell>` });
    }
    if (ops.length) commit(ops);
  }
  function startEdit(el, at, mode, first) {
    const grid = gridOf(el);
    const td = grid?.querySelector(`td[data-at="${at}"]`);
    if (!td) return;
    if (el.__edit) finishEdit(el, true);
    const before = rawOf(cellEl(el, at));
    const inp = document.createElement('input');
    inp.className = 'dp-sedit';
    inp.spellcheck = false; inp.autocomplete = 'off'; inp.setAttribute('autocapitalize', 'off'); inp.enterKeyHint = 'next';
    inp.setAttribute('aria-label', at);
    inp.value = first !== undefined ? first : before;
    el.__edit = { at, mode, before, input: inp };
    td.textContent = '';
    td.classList.add('marble-dp-sediting');
    td.appendChild(inp);
    grid.__h = null;
    inp.focus({ preventScroll: true });
    inp.setSelectionRange(inp.value.length, inp.value.length);
    const fx = el.querySelector('.dp-sfx');
    inp.addEventListener('input', () => { if (fx) fx.value = inp.value; });
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
      if (e.key === 'Enter') { e.preventDefault(); finishEdit(el, true, [0, e.shiftKey ? -1 : 1]); }
      else if (e.key === 'Tab') { e.preventDefault(); finishEdit(el, true, [e.shiftKey ? -1 : 1, 0]); }
      else if (e.key === 'Escape') { e.preventDefault(); finishEdit(el, false); }
      else if (mode === 'enter' && arrows[e.key]) { e.preventDefault(); finishEdit(el, true, arrows[e.key]); }
    });
    inp.addEventListener('blur', () => { if (el.__edit?.input === inp) finishEdit(el, true, null, true); });
  }
  function finishEdit(el, keep, move = null, fromBlur = false) {
    const ed = el.__edit;
    if (!ed) return;
    el.__edit = null;
    const v = ed.input.value;
    if (keep && v !== ed.before) fileCell(el, ed.at, v);
    const grid = gridOf(el);
    if (grid) grid.__h = null;
    const st = sheetState(el);
    let at = ed.at;
    if (move) { const [c, r] = splitA1(at); at = colName(clamp(c + move[0], 1, st.cols)) + clamp(r + move[1], 1, st.rows); }
    selectCell(el, at, !!move);
    if (!fromBlur) grid?.focus({ preventScroll: true });
  }
  function wireGrid(el, grid) {
    grid.addEventListener('click', (e) => {
      const td = e.target.closest('td[data-at]');
      if (!td || e.target.closest('.dp-sedit')) return;
      const at = td.dataset.at;
      const again = el.__sel === at;
      selectCell(el, at, false);
      grid.focus({ preventScroll: true });
      // A finger presses a chosen cell again to type in it.
      if (again && (e.pointerType === 'touch' || coarse())) startEdit(el, at, 'edit');
    });
    grid.addEventListener('dblclick', (e) => { const td = e.target.closest('td[data-at]'); if (td && !e.target.closest('.dp-sedit')) startEdit(el, td.dataset.at, 'edit'); });
    grid.addEventListener('keydown', (e) => {
      if (el.__edit || e.target !== grid) return;
      const st = sheetState(el);
      const sel = el.__sel || firstCell(st);
      const [c, r] = splitA1(sel);
      const go = (dc, dr) => { e.preventDefault(); selectCell(el, colName(clamp(c + dc, 1, st.cols)) + clamp(r + dr, 1, st.rows)); };
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowUp') go(0, -1);
      else if (e.key === 'ArrowDown') go(0, 1);
      else if (e.key === 'ArrowLeft') go(-1, 0);
      else if (e.key === 'ArrowRight') go(1, 0);
      else if (e.key === 'Enter') go(0, e.shiftKey ? -1 : 1);
      else if (e.key === 'Tab') { if ((e.shiftKey && c > 1) || (!e.shiftKey && c < st.cols)) go(e.shiftKey ? -1 : 1, 0); }
      else if (e.key === 'F2') { e.preventDefault(); startEdit(el, sel, 'edit'); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (cellEl(el, sel)) fileCell(el, sel, ''); }
      else if (e.key.length === 1) { e.preventDefault(); startEdit(el, sel, 'enter', e.key); }
    });
  }
  function wireFormulaLine(el, fx) {
    let before = null;
    fx.addEventListener('focus', () => { before = fx.value; });
    fx.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); const at = el.__sel; if (at && fx.value !== before) fileCell(el, at, fx.value); before = fx.value; gridOf(el)?.focus({ preventScroll: true }); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fx.value = before ?? ''; before = null; gridOf(el)?.focus({ preventScroll: true }); }
    });
    fx.addEventListener('blur', () => { const at = el.__sel; if (at && before !== null && fx.value !== before) fileCell(el, at, fx.value); before = null; });
  }
  PAINTERS.push({ sel: 'dp-sheet', paint: paintSheet });

  // ------------------------------------------------------------ banners
  // A quiet tinted row, its icon drawn in the tone's colour, while its when
  // holds (the core's data-dp-off). Its actions are drawn by the core as
  // loose actions, right where they sit. With dismiss, a close button files
  // dismissed as a look, so each person closes their own.
  PAINTERS.push({ sel: 'dp-banner', paint(b) {
    const tone = valueOf(b, 'banner', 'tone');
    setA(b, 'data-dp-fit', tone);
    html(ensure(b, 'icon', 'span', 'dp-bicon', b.firstChild), PICON[tone] || PICON.note);
    if (b.hasAttribute('dismiss')) {
      const x = ensure(b, 'x', 'button', 'dp-icon dp-bx', null);
      x.type = 'button';
      x.setAttribute('aria-label', 'Dismiss');
      if (!x.firstChild) x.innerHTML = ICON.close;
      x.onclick = () => setAttr(b, 'dismissed', '', { look: true });
    } else ensure(b, 'x', 'button', 'dp-icon dp-bx', null).remove();
  } });

  // ------------------------------------------------------------ progress and status
  // A number against its range, as a bar or a ring. The ring is a gauge, not a
  // disc: a thin stroke on a track, so it never reads as a spinner.
  const ringSVG = (p, size, stroke) => {
    const r = (size - stroke) / 2; const C = 2 * Math.PI * r;
    return `<svg class="dp-ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="dp-rtrack"/>`
      + `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="dp-rfill" stroke-dasharray="${(clamp(p, 0, 1) * C).toFixed(2)} ${C.toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"${p <= 0 ? ' hidden' : ''}/></svg>`;
  };
  const barHTML = (p) => `<span class="dp-track" aria-hidden="true"><span style="width:${(clamp(p, 0, 1) * 100).toFixed(1)}%"></span></span>`;
  // A stat's own number, as the core works it out for the tile.
  function statNumber(el) {
    let v = null;
    if (el.hasAttribute('calc')) { try { v = derive(null, { calc: el.getAttribute('calc') }, PAGE); } catch (e) { v = null; } }
    else {
      const col = document.getElementById((el.getAttribute('of') || '').replace(/^#/, ''));
      if (col && col.localName === 'dp-collection') {
        const fs = schema(col);
        const recs = items(col).filter((i) => !el.hasAttribute('shown') || !i.hasAttribute('data-dp-out'));
        try { v = derive(modelOf(fs, recs.map((i) => record(i, fs))), { measure: el.getAttribute('measure') || 'count', where: el.getAttribute('where') || '' }, PAGE); } catch (e) { v = null; }
      }
    }
    if (v && typeof v === 'object' && 'day' in v) v = v.day;
    return v === null || v === undefined || v === '' || isNaN(+v) ? null : +v;
  }
  PAINTERS.push({ sel: 'dp-stat', paint(el) {
    const as = valueOf(el, 'stat', 'as');
    setA(el, 'data-dp-fit', as === 'tile' ? null : as);
    const g = ensure(el, 'gauge', 'span', 'dp-sgauge', as === 'ring' ? el.firstChild : null);
    if (as === 'tile') { g.remove(); return; }
    const v = statNumber(el);
    const max = +el.getAttribute('max') || 100;
    const p = v === null ? 0 : v / max;
    g.setAttribute('role', 'meter');
    g.setAttribute('aria-valuemin', '0');
    g.setAttribute('aria-valuemax', String(max));
    g.setAttribute('aria-valuenow', String(v ?? 0));
    g.setAttribute('aria-label', el.getAttribute('label') || 'Progress');
    g.classList.toggle('marble-dp-over', p > 1);
    html(g, as === 'ring' ? ringSVG(p, 48, 5) : barHTML(p));
  } });

  // A field's number: worked out for a calc field, read otherwise.
  function fieldNumber(item, f) {
    let v = f.a?.calc !== undefined ? evalIn(item, f.a.calc) : item.getAttribute(f.name);
    if (v && typeof v === 'object' && 'day' in v) v = v.day;
    return v === null || v === undefined || v === '' || typeof v === 'boolean' || isNaN(+v) ? null : +v;
  }
  const gaugeable = (f) => ['number', 'range', 'money'].includes(f.type) || f.a?.calc !== undefined;
  const rangeOf = (f) => { const lo = +(f.a?.min ?? 0) || 0; const hi = f.a?.max !== undefined && !isNaN(+f.a.max) ? +f.a.max : 100; return [lo, hi > lo ? hi : lo + 1]; };
  const share = (f, n) => { const [lo, hi] = rangeOf(f); return n === null ? 0 : (n - lo) / (hi - lo); };
  const showNum = (f, n) => (n === null ? '–' : f.type === 'money' ? formatValue(n, 'money', f.currency) : formatValue(n, 'number'));
  function gaugeKind(kind) {
    return {
      html(f, v, item) {
        if (!gaugeable(f)) return undefined;
        const n = fieldNumber(item, f);
        if (n === null) return '';
        const [lo, hi] = rangeOf(f);
        return `<span class="dp-fgauge dp-fg-${kind}" role="meter" aria-valuemin="${lo}" aria-valuemax="${hi}" aria-valuenow="${n}" aria-label="${esc(f.label)}"><span class="dp-flab">${esc(f.label)}</span>${kind === 'ring' ? ringSVG(share(f, n), 16, 3) : barHTML(share(f, n))}<span class="dp-num">${esc(showNum(f, n))}</span></span>`;
      },
      control(f, id, lab, bad) {
        if (!gaugeable(f) || (f.type === 'range' && f.a?.calc === undefined)) return undefined;
        const calc = f.a?.calc !== undefined;
        const [lo, hi] = rangeOf(f);
        return lab() + `<div class="dp-gaugebox dp-fg-${kind}" data-f="${esc(f.name)}"><span class="dp-gshape"></span>`
          + (calc ? '<span class="dp-num dp-gv"></span>' : `<input id="${id}" class="dp-in" type="number" inputmode="decimal" step="${esc(f.a?.step ?? 'any')}" min="${lo}" max="${hi}" data-f="${esc(f.name)}" enterkeyhint="done">`)
          + '</div>' + bad;
      },
      sync(el, f, item) {
        const n = fieldNumber(item, f);
        html(el.querySelector('.dp-gshape'), kind === 'ring' ? ringSVG(share(f, n), 28, 4) : barHTML(share(f, n)));
        const gv = el.querySelector('.dp-gv');
        if (gv) { const s = showNum(f, n); if (gv.textContent !== s) gv.textContent = s; }
        const inp = el.querySelector('input');
        if (inp) {
          if (!inp.__w) { inp.__w = true; inp.addEventListener('change', () => { const v = inp.value.trim(); if ((item.getAttribute(f.name) ?? '') !== v) setAttr(item, f.name, v === '' ? null : v); }); }
          if (document.activeElement !== inp) { const v = item.getAttribute(f.name) || ''; if (inp.value !== v) inp.value = v; }
        }
        const bad = fieldProblem(f, item.getAttribute(f.name) || '', item);
        const msg = el.parentElement?.querySelector(`:scope > .dp-bad[data-for="${CSS.escape(f.name)}"]`);
        setA(inp || el, 'aria-invalid', bad ? 'true' : null);
        if (msg) { msg.textContent = bad || ''; msg.hidden = !bad; }
      },
    };
  }
  FIELD_AS.bar = gaugeKind('bar');
  FIELD_AS.ring = gaugeKind('ring');

  // A choice as a trail of stages: where the record is, the ones before it
  // done. A row shows it compact; a detail draws every stage, and pressing one
  // moves the record there if its option's `to` (and limit and when) allow.
  const stageAt = (f, v) => f.options.findIndex((o) => o.value === v);
  FIELD_AS.stages = {
    html(f, v) {
      if (f.type !== 'choice' || !f.options.length) return undefined;
      const i = stageAt(f, v);
      const cur = f.options[i];
      return `<span class="dp-trail" role="img" aria-label="${esc(`${f.label}: ${cur ? cur.label : 'not started'}, ${i + 1} of ${f.options.length}`)}">`
        + `<span class="dp-tsegs" aria-hidden="true">${f.options.map((o, k) => `<span class="${k < i ? 'dp-tdone' : k === i ? 'dp-tcur' : ''}"></span>`).join('')}</span>`
        + `<span class="dp-tlab">${esc(cur ? cur.label : '')}</span></span>`;
    },
    control(f) {
      if (f.type !== 'choice' || !f.options.length) return undefined;
      return `<label class="dp-wide">${esc(f.label)}</label><ol class="dp-stages dp-wide" data-f="${esc(f.name)}" aria-label="${esc(f.label)}" style="--dp-n:${f.options.length}">`
        + f.options.map((o) => `<li><button type="button" data-v="${esc(o.value)}"><span class="dp-sdot" aria-hidden="true">${ICON.check}</span><span class="dp-slab">${esc(o.label)}</span></button></li>`).join('') + '</ol>';
    },
    sync(el, f, item, ctx) {
      const v = item.getAttribute(f.name) || '';
      const i = stageAt(f, v);
      const groups = f.options.map((o) => ({ value: o.value, label: o.label, limit: o.limit, to: o.to }));
      [...el.children].forEach((li, k) => {
        const b = li.firstElementChild;
        li.className = k < i ? 'dp-done' : k === i ? 'dp-cur' : '';
        b.setAttribute('aria-current', k === i ? 'step' : 'false');
        const ok = k === i || (moveAllowed(f, groups, v, b.dataset.v, ctx.col).ok && offered(f, b.dataset.v, item));
        b.disabled = !ok;
      });
      el.onclick = (e) => {
        const b = e.target.closest('button[data-v]');
        if (!b || b.disabled || b.dataset.v === v) return;
        const why = moveAllowed(f, groups, v, b.dataset.v, ctx.col);
        if (!why.ok) { toast(why.why); return; }
        setAttr(item, f.name, b.dataset.v);
      };
    },
  };

  // Badges: badge="expression" on a place, a tab or a step, worked out every
  // paint. A label is a button, and a button carries no digit (Design Don'ts):
  // over 0 it gets a small steady dot, and the number goes in its name
  // ("Returns, 3") and its tooltip. Nothing at 0 or empty.
  function badgeOf(el) {
    const src = el.getAttribute('badge');
    if (!src) return '';
    const v = plain(evalIn(el, src));
    if (v === null || v === undefined || v === false || v === true || v === '' || typeof v === 'object') return '';
    if (typeof v === 'number') return !isFinite(v) || Math.round(v) === 0 ? '' : NUM.format(Math.round(v));
    return String(v);
  }
  function putBadge(btn, n, label) {
    if (!btn) return;
    let s = [...btn.children].find((c) => c.classList.contains('dp-badge'));
    if (!n) { s?.remove(); if (btn.dataset.dpBadged !== undefined) { btn.removeAttribute('title'); delete btn.dataset.dpBadged; } return; }
    if (!s) { s = document.createElement('span'); s.className = 'dp-badge'; btn.appendChild(s); }
    const words = `, ${n}`;
    if (s.textContent !== words) s.innerHTML = `<span class="dp-vh">${esc(words)}</span>`;
    btn.dataset.dpBadged = '';
    setA(btn, 'title', `${label || ''}, ${n}`);
  }

  // ------------------------------------------------------------ help
  // help="words" on any dp- element or field: a question mark after its label
  // or heading, whose words show beside it on hover or focus with a pointer,
  // and on a press by touch.
  function helpBtn(parent, words, before = null) {
    const b = ensure(parent, 'help', 'button', 'dp-help', before);
    b.type = 'button';
    if (!b.firstChild) b.innerHTML = PICON.help;
    if (b.dataset.words !== words) { b.dataset.words = words; b.setAttribute('aria-label', 'Help: ' + words); }
    return b;
  }
  function helpPlace(el, words) {
    if (el.localName === 'dp-collection') return; // in its bar, from the collection's hook
    if (el.localName === 'dp-field') {
      if (el.closest('dp-collection') || !el.closest('dp-form')) return; // a schema field: in a detail, from dp-detail
      const lab = [...el.children].find((c) => c.dataset?.dpK === 'lab');
      if (lab) helpBtn(lab, words);
      return;
    }
    if (el.localName === 'dp-stat') { const l = el.querySelector(':scope > .dp-sl'); if (l) helpBtn(l, words); return; }
    if (el.localName === 'dp-app') { const t = el.querySelector(':scope > .dp-side:not([hidden]) > .dp-apptitle'); if (t) { helpBtn(t, words); return; } }
    // Its own heading, else the heading just before it, else its first line.
    const own = [...el.children].find((c) => !isTransient(c) && c.localName !== 'dp-field');
    if (own && HEADS.has(own.localName)) { helpBtn(own, words); return; }
    let prev = el.previousElementSibling;
    while (prev && isTransient(prev)) prev = prev.previousElementSibling;
    if (prev && HEADS.has(prev.localName) && !prev.closest('dp-document')) { helpBtn(prev, words); return; }
    helpBtn(el, words, el.firstChild).classList.add('marble-dp-help-top');
  }
  PAINTERS.push({ sel: '[help]', paint(el) {
    if (!el.localName.startsWith('dp-')) return;
    const words = (el.getAttribute('help') || '').trim();
    if (words) helpPlace(el, words);
  } });
  COLLECTION_HOOKS.push((ctx) => {
    const words = (attrOf(ctx.col, 'help') || '').trim();
    if (!words || ctx.col.getAttribute('field')) return;
    helpBtn(ctx.bar, words, ctx.bar.querySelector(':scope > .dp-grow'));
    setA(ctx.bar, 'hidden', null);
  });
  // A field's help sits beside its label in the open record's detail.
  PAINTERS.push({ sel: 'dp-detail', paint(det) {
    const od = det.closest('dp-overview-detail');
    const col = od && (kids(od, 'dp-collection')[0] || (kids(od, 'dp-view')[0] && sourceOf(kids(od, 'dp-view')[0]).col));
    if (!col) return;
    for (const f of schema(col)) {
      const words = (f.a?.help || '').trim();
      if (!words) continue;
      const ctl = det.querySelector(`.dp-props > [data-f="${CSS.escape(f.name)}"]`);
      const lab = ctl?.previousElementSibling;
      if (lab && lab.localName === 'label') helpBtn(lab, words);
    }
  } });
  let helpFor = null; let helpPinned = false; let helpTimer = null;
  function showHelp(b) {
    const p = popEl('help', 'dp-helppop');
    p.setAttribute('role', 'tooltip');
    if (p.textContent !== b.dataset.words) p.textContent = b.dataset.words || '';
    helpFor = b;
    anchorTo(p, b);
    show(p);
    if (!ANCHORS) placeBy(p, b);
  }
  function hideHelp() { clearTimeout(helpTimer); helpPinned = false; helpFor = null; hide(document.querySelector('body > [data-dp-pop="help"]')); }
  document.addEventListener('pointerover', (e) => {
    const b = e.target.closest?.('.dp-help');
    if (!b || e.pointerType === 'touch') return;
    clearTimeout(helpTimer);
    helpTimer = setTimeout(() => showHelp(b), 220);
  });
  document.addEventListener('pointerout', (e) => {
    const b = e.target.closest?.('.dp-help');
    if (!b || e.pointerType === 'touch' || b.contains(e.relatedTarget)) return;
    clearTimeout(helpTimer);
    if (!helpPinned && document.activeElement !== b) hideHelp();
  });
  document.addEventListener('focusin', (e) => { const b = e.target.closest?.('.dp-help'); if (b && b.matches(':focus-visible')) showHelp(b); });
  document.addEventListener('focusout', (e) => { const b = e.target.closest?.('.dp-help'); if (b && !helpPinned) hideHelp(); });
  // A press: on its own, so a question mark in a row or a bar opens nothing else.
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('.dp-help');
    if (b) {
      e.preventDefault(); e.stopPropagation();
      if (helpFor === b && helpPinned) hideHelp(); else { showHelp(b); helpPinned = true; }
      return;
    }
    if (helpPinned && !e.target.closest?.('[data-dp-pop="help"]')) hideHelp();
  }, true);
  // Escape puts the words away, and only that.
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && helpFor) { e.stopPropagation(); hideHelp(); } }, true);
  addEventListener('scroll', () => { if (helpFor && !ANCHORS) hideHelp(); }, { capture: true, passive: true });

  // ------------------------------------------------------------ the tour
  // Tips in order, each a small card pointing at its part, shown once per
  // person: Done or Skip files seen as a look, and Show the tour again takes
  // it back. Where a part sits in another place or tab, the tour goes there.
  let tourOn = null; let tourAt = 0; let tourRaf = 0;
  function reveal(el) {
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (p.localName === 'dp-place' && p.parentElement?.localName === 'dp-app' && !p.classList.contains('marble-current')) setAttr(p.parentElement, 'current', idOf(p), { look: true });
      if (p.localName === 'dp-tab' && p.parentElement?.localName === 'dp-tabs' && !p.classList.contains('marble-current')) setAttr(p.parentElement, 'current', idOf(p), { look: true });
    }
  }
  const tipsOf = (t) => kids(t, 'dp-tip').filter((x) => document.getElementById((x.getAttribute('for') || '').replace(/^#/, '')));
  const tipTarget = (tip) => document.getElementById((tip.getAttribute('for') || '').replace(/^#/, ''));
  function placeTip() {
    tourRaf = 0;
    const card = document.querySelector('body > [data-dp-pop="tour"]');
    const tip = tourOn && tipsOf(tourOn)[tourAt];
    const target = tip && tipTarget(tip);
    if (!card || !target || !isOpen(card)) return;
    const r = target.getBoundingClientRect();
    const vt = Math.max(0, r.top); const vb = Math.min(innerHeight, r.bottom);
    const w = card.offsetWidth; const h = card.offsetHeight; const gap = 12;
    let side = 'below';
    let top = vb + gap;
    if (top + h > innerHeight - 8) { if (vt - gap - h >= 8) { side = 'above'; top = vt - gap - h; } else { side = 'inside'; top = Math.max(8, innerHeight - h - 12); } }
    const cx = clamp((Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, 0, innerWidth);
    const left = clamp(cx - w / 2, 8, Math.max(8, innerWidth - w - 8));
    card.style.left = left + 'px';
    card.style.top = top + 'px';
    card.dataset.side = side;
    card.style.setProperty('--dp-ax', clamp(cx - left, 18, w - 18) + 'px');
  }
  const soonPlace = () => { if (!tourRaf) tourRaf = requestAnimationFrame(placeTip); };
  addEventListener('scroll', () => { if (tourOn) soonPlace(); }, { capture: true, passive: true });
  addEventListener('resize', () => { if (tourOn) soonPlace(); });
  function showTip(t, i) {
    const tips = tipsOf(t);
    if (!tips.length) return endTour(t, false);
    tourOn = t; tourAt = clamp(i, 0, tips.length - 1);
    const tip = tips[tourAt];
    const target = tipTarget(tip);
    if (!target.getClientRects().length) reveal(target);
    for (const x of document.querySelectorAll('[data-dp-tour-at]')) if (x !== target) x.removeAttribute('data-dp-tour-at');
    target.setAttribute('data-dp-tour-at', '');
    const card = popEl('tour', 'dp-tipcard');
    card.setAttribute('role', 'dialog');
    const label = tip.getAttribute('label');
    card.setAttribute('aria-label', label || `Tour, ${tourAt + 1} of ${tips.length}`);
    const last = tourAt === tips.length - 1;
    card.innerHTML = (label ? `<p class="dp-tip-h">${esc(label)}</p>` : '') + `<p class="dp-tip-w">${esc(text(tip))}</p>`
      + `<div class="dp-tip-row"><span class="dp-tip-n">${tourAt + 1} of ${tips.length}</span><span class="dp-grow"></span>`
      + `<button type="button" class="dp-tip-skip" data-skip>Skip the tour</button>`
      + `${tourAt > 0 ? '<button type="button" class="dp-btn" data-prev>Back</button>' : ''}<button type="button" class="dp-add" data-next>${last ? 'Done' : 'Next'}</button></div><span class="dp-tip-arrow" aria-hidden="true"></span>`;
    card.onclick = (e) => {
      if (e.target.closest('[data-skip]')) endTour(t, true);
      else if (e.target.closest('[data-prev]')) showTip(t, tourAt - 1);
      else if (e.target.closest('[data-next]')) { if (last) endTour(t, true); else showTip(t, tourAt + 1); }
    };
    card.onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endTour(t, true); } };
    show(card);
    requestAnimationFrame(() => {
      target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
      placeTip();
      card.querySelector('[data-next]')?.focus({ preventScroll: true });
    });
  }
  function endTour(t, file) {
    hide(document.querySelector('body > [data-dp-pop="tour"]'));
    for (const x of document.querySelectorAll('[data-dp-tour-at]')) x.removeAttribute('data-dp-tour-at');
    tourOn = null; tourAt = 0;
    if (file && !t.hasAttribute('seen')) setAttr(t, 'seen', '', { look: true });
  }
  PAINTERS.push({ sel: 'dp-tour', paint(t) {
    const seen = t.hasAttribute('seen');
    const again = ensure(t, 'again', 'button', 'dp-tour-again', null);
    again.type = 'button';
    if (again.textContent !== 'Show the tour again') again.textContent = 'Show the tour again';
    again.onclick = () => setAttr(t, 'seen', null, { look: true });
    if (seen || t.hasAttribute('data-dp-off')) { if (tourOn === t) endTour(t, false); return; }
    if (tourOn === t) { soonPlace(); return; }
    if (tourOn || t.__starting) return;
    // A tour starts by itself only while the part holding it is on screen: a
    // tour in a tab nobody has opened waits, rather than opening the tab.
    const shown = () => !!t.parentElement && t.parentElement.getClientRects().length > 0 && t.parentElement.checkVisibility?.() !== false;
    if (!shown()) return;
    t.__starting = true;
    // Once the page has settled, so the first tip points at where its part is.
    setTimeout(() => { t.__starting = false; if (!t.hasAttribute('seen') && !tourOn && t.isConnected && shown()) showTip(t, 0); }, 350);
  } });

  // ------------------------------------------------------------ the app: badges and the palette
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  PAINTERS.push({ sel: 'dp-app', paint(app) {
    const places = kids(app, 'dp-place');
    const navs = [':scope > .dp-side', ':scope > .dp-tabbar', ':scope > .dp-tabs-bottom'].map((s) => app.querySelector(s)).filter(Boolean);
    for (const nav of navs) for (const b of nav.querySelectorAll('button[data-i]')) { const pl = places[+b.dataset.i]; putBadge(b, pl ? badgeOf(pl) : '', pl?.getAttribute('label')); }
    // The palette's way in for a hand without a keyboard, and its key for one with.
    for (const nav of navs) {
      const want = app.hasAttribute('palette') && !nav.hidden;
      const kind = nav.classList.contains('dp-side') ? 'side' : nav.classList.contains('dp-tabbar') ? 'top' : 'bottom';
      const before = kind === 'side' ? nav.querySelector('button[data-i]') : null;
      const b = ensure(nav, 'find', 'button', kind === 'top' ? 'dp-icon dp-find' : 'dp-find', want ? before : null);
      if (!want) { b.remove(); continue; }
      b.type = 'button';
      b.setAttribute('aria-label', `Search places, records and actions (${MAC ? '⌘K' : 'Ctrl K'})`);
      const h = kind === 'side' ? `${PICON.search}<span>Search</span><kbd>${MAC ? '⌘K' : 'Ctrl K'}</kbd>` : kind === 'bottom' ? `${PICON.search}<span>Search</span>` : PICON.search;
      html(b, h);
      if (kind === 'top') b.title = `Search (${MAC ? '⌘K' : 'Ctrl K'})`;
      b.onclick = (e) => { e.stopPropagation(); openPalette(app); };
    }
  } });
  PAINTERS.push({ sel: 'dp-tabs', paint(tabs) {
    const list = kids(tabs, 'dp-tab');
    const bar = [...tabs.children].find((c) => c.dataset?.dpK === 'bar');
    if (!bar) return;
    for (const b of bar.querySelectorAll('button[data-i]')) { const t = list[+b.dataset.i]; putBadge(b, t ? badgeOf(t) : '', t?.getAttribute('label')); }
    for (const o of bar.querySelectorAll('select option')) { const t = list[+o.value]; if (!t) continue; const n = badgeOf(t); const s = (t.getAttribute('label') || '') + (n ? `, ${n}` : ''); if (o.textContent !== s) o.textContent = s; }
  } });
  PAINTERS.push({ sel: 'dp-steps', paint(st) {
    const steps = kids(st, 'dp-step');
    const head = [...st.children].find((c) => c.dataset?.dpK === 'head');
    if (!head) return;
    for (const b of head.querySelectorAll('button[data-i]')) { const s = steps[+b.dataset.i]; putBadge(b, s ? badgeOf(s) : '', s?.getAttribute('label')); }
    const strong = head.querySelector('.dp-stepbar strong');
    if (strong) { const cur = steps.find((s) => s.classList.contains('marble-current')) || steps[0]; putBadge(strong, cur ? badgeOf(cur) : '', cur?.getAttribute('label')); }
  } });

  // The palette: Mod+K finds the app's places, every titled record on the
  // page and every action, and goes there or does it.
  function partName(el) {
    const pl = el.closest('dp-place'); if (pl?.getAttribute('label')) return pl.getAttribute('label');
    let n = el.parentElement?.localName === 'dp-overview-detail' ? el.parentElement : el;
    for (let p = n.previousElementSibling; p; p = p.previousElementSibling) if (HEADS.has(p.localName)) return text(p);
    return '';
  }
  function paletteEntries(app) {
    const out = [];
    for (const pl of kids(app, 'dp-place')) out.push({ kind: 'Places', label: pl.getAttribute('label') || '', run: () => setAttr(app, 'current', idOf(pl), { look: true }) });
    for (const col of document.querySelectorAll('dp-collection')) {
      if (isTransient(col) || col.hasAttribute('field') || col.hasAttribute('derive')) continue;
      const where = partName(col);
      for (const it of items(col)) {
        if (it.hasAttribute('data-marble-transient')) continue;
        const t = titleOf(it);
        if (t) out.push({ kind: 'Records', label: t, hint: where, run: () => goRecord(it) });
      }
    }
    for (const a of document.querySelectorAll('dp-action[label]')) {
      if (isTransient(a) || a.parentElement?.localName === 'dp-field' || a.closest('dp-tip')) continue;
      const label = a.getAttribute('label');
      const col = a.closest('dp-collection');
      if (!col) {
        out.push({ kind: 'Actions', label, hint: partName(a), run: () => { const b = [...(a.parentElement?.children || [])].find((c) => c.dataset?.dpK === 'act-' + idOf(a)); if (b) b.click(); else runAction(a, []); } });
        continue;
      }
      if (col.getAttribute('field')) continue;
      if (a.getAttribute('for') === 'item') {
        const od = col.parentElement?.localName === 'dp-overview-detail' ? col.parentElement : null;
        const open = od && items(col).find((i) => idOf(i) === od.getAttribute('open'));
        if (open && actionOffered(a, open)) out.push({ kind: 'Actions', label: `${label}: ${titleOf(open) || '—'}`, hint: partName(col), run: () => runAction(a, [open]) });
        continue;
      }
      const btn = () => col.querySelector(`:scope > .dp-bar > [data-dp-k="${CSS.escape('bulk-' + (M()?.id?.(a) || label))}"]`);
      if (btn()?.disabled) continue;
      out.push({ kind: 'Actions', label, hint: partName(col), run: () => { const b = btn(); if (b) b.click(); else runAction(a, items(col).filter((i) => !i.hasAttribute('data-dp-out') && actionOffered(a, i))); } });
    }
    return out;
  }
  function goRecord(item) {
    reveal(item);
    const col = item.parentElement;
    const od = col.parentElement?.localName === 'dp-overview-detail' ? col.parentElement : null;
    if (od) openRecord(od, item);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const to = od ? (kids(od, 'dp-detail')[0] || item) : item;
      to.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
      if (!od) { setA(item, 'tabindex', item.getAttribute('tabindex') ?? '-1'); item.focus({ preventScroll: true }); }
    }));
  }
  const rankOf = (label, q) => {
    if (!q) return 1;
    const l = label.toLowerCase();
    if (l.startsWith(q)) return 4;
    if (l.split(/[\s:—-]+/).some((w) => w.startsWith(q))) return 3;
    if (l.includes(q)) return 2;
    const ws = q.split(/\s+/).filter(Boolean);
    return ws.length > 1 && ws.every((w) => l.includes(w)) ? 1 : 0;
  };
  let palApp = null; let palEntries = []; let palShown = []; let palActive = 0; let palBack = null;
  function openPalette(app) {
    const p = popEl('palette', 'dp-palette', 'auto');
    if (isOpen(p)) { hide(p); return; }
    palApp = app; palEntries = paletteEntries(app); palActive = 0;
    palBack = document.activeElement;
    if (!p.__w) {
      p.__w = true;
      p.setAttribute('role', 'dialog');
      p.setAttribute('aria-label', 'Search');
      p.innerHTML = `<input class="dp-in dp-palq" type="search" role="combobox" aria-expanded="true" aria-controls="dp-pal-list" aria-autocomplete="list" placeholder="Go to a place, a record or an action" aria-label="Search places, records and actions" autocomplete="off" spellcheck="false" enterkeyhint="go"><div class="dp-pallist" id="dp-pal-list" role="listbox" aria-label="Results"></div>`;
      const q = p.querySelector('input');
      q.addEventListener('input', () => { palActive = 0; drawPalette(); });
      q.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); palActive = Math.min(palShown.length - 1, palActive + 1); drawPalette(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); palActive = Math.max(0, palActive - 1); drawPalette(); }
        else if (e.key === 'Enter') { e.preventDefault(); runEntry(palShown[palActive]); }
        // A search box takes Escape to clear itself; here it closes the palette.
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(p); }
      });
      const list = p.querySelector('.dp-pallist');
      list.addEventListener('click', (e) => { const r = e.target.closest('[data-i]'); if (r) runEntry(palShown[+r.dataset.i]); });
      list.addEventListener('pointermove', (e) => { const r = e.target.closest('[data-i]'); if (r && +r.dataset.i !== palActive) { palActive = +r.dataset.i; drawPalette(false); } });
      p.addEventListener('toggle', (e) => { if (e.newState === 'closed') { const b = palBack; palBack = null; if (b?.isConnected && document.activeElement?.closest?.('[data-dp-pop="palette"]') !== null) b.focus?.({ preventScroll: true }); } });
    }
    const q = p.querySelector('input');
    q.value = '';
    drawPalette();
    show(p);
    q.focus();
  }
  function drawPalette(scroll = true) {
    const p = document.querySelector('body > [data-dp-pop="palette"]');
    if (!p) return;
    const q = p.querySelector('input').value.trim().toLowerCase();
    const groups = ['Places', 'Records', 'Actions'];
    const caps = { Places: 12, Records: q ? 40 : 6, Actions: 12 };
    palShown = [];
    for (const g of groups) {
      const hits = palEntries.map((x, i) => ({ x, i, r: x.kind === g ? rankOf(x.label, q) : 0 })).filter((h) => h.r > 0).sort((a, b) => b.r - a.r || a.i - b.i).slice(0, caps[g]);
      for (const h of hits) palShown.push(h.x);
    }
    palActive = clamp(palActive, 0, Math.max(0, palShown.length - 1));
    let h = ''; let last = '';
    palShown.forEach((x, i) => {
      if (x.kind !== last) { h += `<div class="dp-palg" role="presentation">${esc(x.kind)}</div>`; last = x.kind; }
      h += `<div class="dp-palrow" role="option" id="dp-pal-${i}" data-i="${i}" aria-selected="${i === palActive}"><span class="dp-palt">${esc(x.label)}</span>${x.hint ? `<span class="dp-palh">${esc(x.hint)}</span>` : ''}</div>`;
    });
    if (!palShown.length) h = `<p class="dp-palnone">Nothing called “${esc(q)}”.</p>`;
    const list = p.querySelector('.dp-pallist');
    html(list, h);
    p.querySelector('input').setAttribute('aria-activedescendant', palShown.length ? `dp-pal-${palActive}` : '');
    if (scroll) list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }
  function runEntry(x) {
    if (!x) return;
    palBack = null;
    hide(document.querySelector('body > [data-dp-pop="palette"]'));
    x.run();
  }
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'k' || e.defaultPrevented) return;
    if (e.target.closest?.('dp-document [contenteditable]')) return; // there it makes a link
    const app = [...document.querySelectorAll('dp-app[palette]')].find((a) => !isTransient(a));
    if (!app) return;
    e.preventDefault();
    openPalette(app);
  });

  // ------------------------------------------------------------ the reader
  // dp-document read: words to read, not to write. Its size and line are
  // open dimensions; where the person is, is a look (at: the block at the
  // top of the view), filed when they stop scrolling, at most once a second,
  // and taken back on open; a thin line along the top says how far through.
  const readBlocks = (doc) => [...doc.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,figure,pre')].filter((b) => !isTransient(b) && (b.parentElement === doc || b.parentElement.parentElement === doc));
  const shellTop = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--marble-shell-top')) || 0;
  function scrollerOf(el) {
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) return p;
    }
    return null;
  }
  function viewOf(doc) {
    const s = scrollerOf(doc);
    if (!s) return { top: shellTop(), bottom: innerHeight };
    const r = s.getBoundingClientRect();
    return { top: r.top, bottom: r.top + s.clientHeight };
  }
  function topBlock(doc) {
    const v = viewOf(doc);
    const bs = readBlocks(doc);
    return bs.find((b) => b.getBoundingClientRect().bottom > v.top + 8) || bs[bs.length - 1] || null;
  }
  function readProgress(doc) {
    const line = [...doc.children].find((c) => c.dataset?.dpK === 'rline');
    if (!line) return;
    const v = viewOf(doc);
    const r = doc.getBoundingClientRect();
    const total = r.height - (v.bottom - v.top);
    const p = total > 0 ? clamp((v.top - r.top) / total, 0, 1) : (r.bottom <= v.bottom ? 1 : 0);
    const bar = line.firstElementChild;
    const s = `scaleX(${p.toFixed(4)})`;
    if (bar && bar.style.transform !== s) bar.style.transform = s;
    line.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    // The contents, if any points here, marks the section the person is in.
    const top = topBlock(doc);
    if (doc.id && top) {
      const heads = [...doc.querySelectorAll('h1,h2,h3,h4')].filter((h) => !isTransient(h));
      let cur = -1;
      heads.forEach((h, i) => { if (h === top || (h.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING)) cur = i; });
      for (const c of document.querySelectorAll(`dp-contents[for="#${CSS.escape(doc.id)}"] .dp-toc [data-h]`)) setA(c, 'aria-current', +c.dataset.h === cur ? 'location' : null);
    }
  }
  function fileAt(doc) {
    if (doc.__restoring || !doc.isConnected) return;
    const wait = 1000 - (Date.now() - (doc.__atLast || 0));
    if (wait > 0) { clearTimeout(doc.__atT); doc.__atT = setTimeout(() => fileAt(doc), wait); return; }
    const b = topBlock(doc);
    if (!b) return;
    const id = idOf(b);
    const was = doc.getAttribute('at');
    if (was === id || (!was && b === readBlocks(doc)[0])) return;
    doc.__atLast = Date.now();
    setAttr(doc, 'at', id, { look: true });
  }
  const readers = new Set(); let readRaf = 0;
  addEventListener('scroll', () => {
    if (!readers.size || readRaf) return;
    readRaf = requestAnimationFrame(() => {
      readRaf = 0;
      for (const d of readers) {
        if (!d.isConnected) { readers.delete(d); continue; }
        readProgress(d);
        clearTimeout(d.__atT);
        d.__atT = setTimeout(() => fileAt(d), 300);
      }
    });
  }, { capture: true, passive: true });
  function readerSeg(bar, doc, dim, label, draw) {
    const d = P.document.dims[dim];
    const spec = (doc.getAttribute('choose') || '').split(/\s+/).find((t) => canon(doc, t.split(':')[0]) === dim);
    const seg = ensure(bar, 'r-' + dim, 'div', 'dp-seg dp-rseg', null);
    if (!spec) { seg.remove(); return; }
    const vals = spec.includes(':') ? spec.split(':')[1].split(',').filter((v) => d.values.includes(v)) : d.values;
    const cur = attrNow(doc, dim) || d.default;
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', label);
    html(seg, vals.map((v) => `<button type="button" data-v="${esc(v)}" aria-pressed="${v === cur}" aria-label="${esc(d.names[v] || v)}" title="${esc(d.names[v] || v)}">${draw(v)}</button>`).join(''));
    seg.onclick = (e) => { const b = e.target.closest('button[data-v]'); if (b && b.dataset.v !== (attrNow(doc, dim) || d.default)) setNamed(doc, dim, b.dataset.v); };
  }
  PAINTERS.push({ sel: 'dp-document[read]', paint(doc) {
    // Reading, not writing: what the core made editable is not, here.
    for (const b of doc.querySelectorAll('[contenteditable]')) if (!isTransient(b)) b.removeAttribute('contenteditable');
    const w = widthOf(doc);
    setA(doc, 'data-dp-size', valueOf(doc, 'document', 'size'));
    setA(doc, 'data-dp-measure', fitFor('document', 'line', valueOf(doc, 'document', 'line'), w));
    const line = ensure(doc, 'rline', 'div', 'dp-rline', doc.firstChild);
    if (!line.firstChild) { line.innerHTML = '<span></span>'; line.setAttribute('role', 'progressbar'); line.setAttribute('aria-label', 'How far through'); line.setAttribute('aria-valuemin', '0'); line.setAttribute('aria-valuemax', '100'); }
    const choose = (doc.getAttribute('choose') || '').trim();
    const bar = ensure(doc, 'rbar', 'div', 'dp-rbar', line.nextSibling);
    if (!choose) bar.remove();
    else {
      readerSeg(bar, doc, 'size', 'Text size', (v) => `<span class="dp-ra dp-ra-${v}" aria-hidden="true">A</span>`);
      // On a phone every measure is the screen's width, so it offers nothing.
      if (w >= 560) readerSeg(bar, doc, 'line', 'Line length', (v) => PICON[v] || ''); else ensure(bar, 'r-line', 'div', '', null).remove();
      if (!bar.children.length) bar.remove();
    }
    readers.add(doc);
    readProgress(doc);
    // The kept place is restored the first time the reader is on screen.
    if (!doc.__restored && doc.getClientRects().length) {
      doc.__restored = true;
      const at = doc.getAttribute('at');
      const b = at && byId(at);
      if (b && doc.contains(b)) {
        doc.__restoring = true;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          b.scrollIntoView({ block: 'start' });
          readProgress(doc);
          setTimeout(() => { doc.__restoring = false; }, 400);
        }));
      }
    }
  } });

  // ------------------------------------------------------------ suggest
  // suggest="#col.field" (or #col, for titles) on a text field: values from
  // there that match what is typed, under the field, in a detail, a form or
  // a record's own line. Choosing one puts it in the field and files it as
  // typing does (the field's own blur files it).
  let sugFor = null; let sugVals = []; let sugActive = -1; let sugChoosing = false;
  function suggestSpec(t) {
    if (!t.isContentEditable) return null;
    const fe = t.closest('dp-field');
    if (fe && fe.closest('dp-form') && !fe.closest('dp-collection')) return fe.getAttribute('suggest');
    const det = t.closest('dp-detail');
    if (det) {
      const od = det.closest('dp-overview-detail');
      const col = od && (kids(od, 'dp-collection')[0] || (kids(od, 'dp-view')[0] && sourceOf(kids(od, 'dp-view')[0]).col));
      const f = col && t.dataset.f && schema(col).find((x) => x.name === t.dataset.f);
      return f?.a?.suggest || null;
    }
    if (t.hasAttribute('field')) {
      const item = t.closest('dp-item'); const col = item?.parentElement;
      const f = col && schema(col).find((x) => x.name === t.getAttribute('field'));
      return f?.a?.suggest || null;
    }
    return null;
  }
  function suggestValues(spec, typed) {
    const [id, fname] = String(spec).replace(/^#/, '').split('.');
    const col = document.getElementById(id);
    if (!col || col.localName !== 'dp-collection') return [];
    const fs = schema(col);
    const f = fname ? fs.find((x) => x.name === fname) : null;
    const seen = new Map();
    for (const it of items(col)) {
      let v = !fname ? titleOf(it) : !f ? '' : isWord(f.type) ? text(fieldEl(it, f.name) || document.createElement('i')) : (it.getAttribute(f.name) || '');
      const vals = f && f.type === 'tags' ? v.split(/\s+/) : [v];
      for (const x of vals) { const s = String(x || '').trim(); if (s && !seen.has(s.toLowerCase())) seen.set(s.toLowerCase(), s); }
    }
    const q = typed.trim().toLowerCase();
    if (!q) return [];
    return [...seen.values()].filter((v) => v.toLowerCase() !== q && v.toLowerCase().includes(q))
      .sort((a, b) => (b.toLowerCase().startsWith(q) - a.toLowerCase().startsWith(q)) || a.localeCompare(b)).slice(0, 6);
  }
  function drawSuggest() {
    const p = popEl('suggest', 'dp-sugpop');
    if (!sugFor || !sugVals.length) { hide(p); return; }
    p.setAttribute('role', 'listbox');
    p.setAttribute('aria-label', 'Suggestions');
    html(p, sugVals.map((v, i) => `<div class="dp-sugrow" role="option" data-i="${i}" aria-selected="${i === sugActive}">${esc(v)}</div>`).join(''));
    if (!p.__w) {
      p.__w = true;
      // A press keeps the caret in the field, then chooses.
      p.addEventListener('pointerdown', (e) => { e.preventDefault(); const r = e.target.closest('[data-i]'); if (r) chooseSuggest(sugVals[+r.dataset.i]); });
    }
    anchorTo(p, sugFor);
    show(p);
    if (!ANCHORS) placeBy(p, sugFor, 4);
  }
  function hideSuggest() { sugFor = null; sugVals = []; sugActive = -1; hide(document.querySelector('body > [data-dp-pop="suggest"]')); }
  function chooseSuggest(v) {
    const t = sugFor;
    if (!t || v === undefined) return;
    hideSuggest();
    sugChoosing = true;
    t.textContent = v;
    t.dispatchEvent(new Event('input', { bubbles: true }));
    sugChoosing = false;
    t.blur();
  }
  document.addEventListener('input', (e) => {
    if (sugChoosing) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    const spec = suggestSpec(t);
    if (!spec) { if (sugFor === t) hideSuggest(); return; }
    sugFor = t; sugVals = suggestValues(spec, t.textContent || ''); sugActive = -1;
    drawSuggest();
  });
  document.addEventListener('keydown', (e) => {
    if (!sugFor || e.target !== sugFor || !sugVals.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); sugActive = e.key === 'ArrowDown' ? Math.min(sugVals.length - 1, sugActive + 1) : Math.max(0, sugActive - 1); drawSuggest(); }
    else if ((e.key === 'Enter' || e.key === 'Tab') && sugActive >= 0) { e.preventDefault(); e.stopPropagation(); chooseSuggest(sugVals[sugActive]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideSuggest(); }
  }, true);
  document.addEventListener('focusout', (e) => { if (e.target === sugFor) setTimeout(() => { if (sugFor && document.activeElement !== sugFor) hideSuggest(); }, 0); });
  })();

  // ---------------------------------------------------------------- kit/23/records.js
  // DPML 2.3: records and rules. Records worked out by derive, a kept history
  // (log), rules that hold while people edit (unique, dp-rule refuse, option
  // when), search marks, and pages. Inlined into the kit's closure.
  pageOnlyAdd('data-dp-derived', 'data-dp-broken');
  WATCH.push('dp-rule');

  // ------------------------------------------------------------ derive
  // A derived collection's records are drawn as transient dp-items, made fresh
  // each paint from tree.mjs's deriveItems, so every view draws them as it
  // draws stored ones. Nobody edits them; the core knows a derive collection
  // offers no add, remove, reorder or typing.
  PRE_HOOKS.push((col) => {
    if (!col.hasAttribute('derive')) return;
    const fs = schema(col);
    const tf = titleField(fs);
    let recs = [];
    try { recs = deriveItems(col.getAttribute('derive'), fs, PAGE); } catch (e) { recs = []; }
    const have = new Map(items(col).filter((i) => i.hasAttribute('data-dp-derived')).map((i) => [i.getAttribute('key'), i]));
    const keep = new Set();
    for (const r of recs) {
      let it = have.get(r.key);
      if (!it) {
        it = document.createElement('dp-item');
        it.setAttribute('data-marble-transient', '');
        it.setAttribute('data-dp-derived', '');
        it.setAttribute('key', r.key);
      }
      it.__rec = r;
      for (const [k, v] of Object.entries(r.a)) if (it.getAttribute(k) !== v) it.setAttribute(k, v);
      for (const at of [...it.attributes]) if (!at.name.startsWith('data-') && !['key', 'class', 'tabindex', 'contenteditable', 'style'].includes(at.name) && !(at.name in r.a)) it.removeAttribute(at.name);
      col.appendChild(it); // in the order derive gives
      keep.add(it);
    }
    for (const [, it] of have) if (!keep.has(it)) it.remove();
    // Words: a derived record's word fields are its calc, worked out now.
    for (const it of keep) {
      for (const f of fs.filter((x) => isWord(x.type))) {
        let fe = [...it.children].find((c) => c.getAttribute?.('field') === f.name);
        let val = '';
        if (f.a?.calc) { const r = evalIn(it, f.a.calc); val = r === null || r === undefined ? '' : typeof r === 'object' && 'iso' in r ? r.iso : String(r); }
        else val = it.getAttribute(f.name) || '';
        if (!fe && (f === tf || val)) { fe = document.createElement(f === tf ? 'h3' : 'span'); fe.setAttribute('field', f.name); it.insertBefore(fe, it.firstChild); }
        if (fe && fe.textContent !== val) fe.textContent = val;
      }
      // A ref or person value drawn as the title when there are no words.
      if (tf && !isWord(tf.type)) { /* the meta draws it */ }
    }
  });

  // ------------------------------------------------------------ the log
  // log="#history": every change a person makes to a record of this
  // collection adds one record to the log, in the same step, so Undo takes
  // back both. The words say what changed, in the fields' own labels.
  let askedMe = false;
  const labelFor = (f, v) => {
    if (v === null || v === undefined || v === '') return '–';
    if (f?.type === 'choice') return f.options.find((o) => o.value === v)?.label ?? v;
    if (f?.type === 'ref' || f?.type === 'refs') { const c = refCol(f); return String(v).split(/\s+/).filter(Boolean).map((k) => { const r = c && findByKey(c, k); return r ? titleOf(r) || k : k; }).join(', '); }
    if (f?.type === 'date') return fmtDate(v);
    if (f?.type === 'datetime') return fmtDate(String(v).slice(0, 10)) + ', ' + fmtTime(String(v).slice(11, 16));
    if (f?.type === 'money') return formatValue(+v, 'money', f.currency);
    return String(v);
  };
  const clip = (s, n = 60) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  EXTEND.push((ops) => {
    const entries = new Map(); // record el -> { col, log, words: [] }
    const extra = [];
    const note = (item, col, words) => {
      const log = document.getElementById((col.getAttribute('log') || '').replace(/^#/, ''));
      if (!log || log.localName !== 'dp-collection' || log === col) return;
      if (!entries.has(item)) entries.set(item, { col, log, words: [] });
      if (words) entries.get(item).words.push(words);
    };
    for (const op of ops) {
      if (op.type === 'insert') {
        const parent = byId(op.parentId);
        if (parent?.localName === 'dp-collection' && parent.hasAttribute('log') && /^\s*<dp-item/.test(op.html)) {
          const t = document.createElement('template'); t.innerHTML = op.html;
          const it = t.content.firstElementChild;
          const fs = schema(parent); const tf = titleField(fs);
          const ttl = tf ? [...it.querySelectorAll('[field]')].find((e) => e.getAttribute('field') === tf.name)?.textContent : '';
          entries.set(it, { col: parent, log: document.getElementById(parent.getAttribute('log').replace(/^#/, '')), words: [ttl ? `Added “${clip(ttl, 40)}”` : 'Added'], key: it.getAttribute('key') });
        }
        continue;
      }
      const el = op.id ? byId(op.id) : null;
      if (!el) continue;
      const item = el.localName === 'dp-item' ? el : el.closest('dp-item');
      const col = item?.parentElement;
      if (!item || col?.localName !== 'dp-collection' || !col.hasAttribute('log') || item.hasAttribute('data-dp-derived')) continue;
      const fs = schema(col);
      if (op.type === 'remove' && el === item) { note(item, col, `Removed “${clip(titleOf(item), 40)}”`); continue; }
      if (op.type === 'setAttr' && el === item) {
        if (op.name === 'key') continue;
        const f = fs.find((x) => x.name === op.name);
        if (!f) continue;
        const old = item.getAttribute(op.name);
        if (f.type === 'toggle') note(item, col, op.value === null ? `${f.label}: off` : `${f.label}: on`);
        else note(item, col, `${f.label}: ${clip(labelFor(f, old), 30)} → ${clip(labelFor(f, op.value), 30)}`);
        continue;
      }
      if ((op.type === 'setText' || op.type === 'setInner') && el.hasAttribute('field')) {
        const f = fs.find((x) => x.name === el.getAttribute('field'));
        const nw = op.type === 'setText' ? op.text : (() => { const d = document.createElement('div'); d.innerHTML = op.html || ''; return d.textContent; })();
        note(item, col, `${f?.label || el.getAttribute('field')}: “${clip(nw, 50)}”`);
      }
    }
    if (!entries.size) return extra;
    const who = meName();
    if (!who && !askedMe) { askedMe = true; setTimeout(() => needMe(), 0); }
    const stamp = nowIso();
    for (const [item, e] of entries) {
      if (!e.log) continue;
      const lf = schema(e.log);
      const has = (n) => lf.some((f) => f.name === n);
      const vals = { what: e.words.join('; '), at: stamp };
      if (has('who') && who) vals.who = who;
      if (has('record')) {
        // A record with no key is named by its id, which a reference also
        // accepts: nothing is filed on it, so two writers logging changes to
        // it at once name the same record.
        vals.record = e.key || item.getAttribute('key') || idOf(item);
      }
      const made = newItemOp(e.log, lf, vals);
      // Newest first in the file.
      const first = items(e.log).find((i) => !i.hasAttribute('data-dp-derived'));
      extra.push({ ...made.op, beforeId: first ? idOf(first) : null });
    }
    return extra;
  });

  // ------------------------------------------------------------ rules that hold
  // A change is tried on the page and taken back at once; if it breaks unique
  // or a rule that refuses, it is not made, and the words say why.
  function trial(ops, check) {
    const m = M();
    if (!m?.invert || !m?.apply) return null;
    const inv = [];
    const was = painting;
    painting = true;
    try {
      for (const op of ops) { let back = null; try { back = m.invert(op); } catch (e) { back = null; } inv.unshift(back); m.apply(op); }
      PAGE = pageLookup();
      return check();
    } catch (e) {
      return null;
    } finally {
      for (const op of inv) if (op) { try { m.apply(op); } catch (e) { /* already back */ } }
      PAGE = pageLookup();
      mo.takeRecords();
      painting = was;
    }
  }
  const touched = (ops) => {
    const cols = new Set(); const recs = new Set(); const forms = new Set(); const newIds = [];
    for (const op of ops) {
      const el = op.id ? byId(op.id) : op.parentId ? byId(op.parentId) : null;
      if (!el) continue;
      const item = el.localName === 'dp-item' ? el : el.closest('dp-item');
      if (op.type === 'insert') { const m = /data-marble-id="([^"]+)"/.exec(op.html || ''); if (m) newIds.push(m[1]); }
      const col = item ? item.parentElement : el.localName === 'dp-collection' ? el : null;
      if (col?.localName === 'dp-collection') cols.add(col);
      if (item && op.type !== 'remove') recs.add(item);
      const form = el.closest('dp-form'); if (form) forms.add(form);
    }
    return { cols, recs, forms, newIds };
  };
  // A record's values for unique, joined; null when one of them is empty.
  const uniqueNames = (col) => (col.getAttribute('unique') || '').split(/\s+/).filter(Boolean);
  function uniqueKeyOf(col, fs, i, names) {
    const vs = names.map((n) => { const f = fs.find((x) => x.name === n); return f && isWord(f.type) ? text(fieldEl(i, n) || document.createElement('i')) : i.getAttribute(n); });
    return vs.some((v) => v === null || v === '') ? null : vs.join('\u0001');
  }
  // Every rule with refuse that these ops reach, and whether it holds now: one
  // entry per rule and record (or per rule, on the page or a form).
  function refusingRules(ruled, formRules, recs) {
    const out = [];
    for (const col of ruled) for (const r of kids(col, 'dp-rule').filter((x) => x.hasAttribute('refuse'))) {
      const test = r.getAttribute('test'); if (!test) continue;
      const says = r.getAttribute('says') || 'That would break a rule.';
      if (r.getAttribute('for') === 'all') { out.push({ key: idOf(r), says, holds: truthy(evalIn(r, test)) }); continue; }
      for (const i of items(col).filter((x) => recs(x))) out.push({ key: idOf(r) + '|' + idOf(i), says, holds: truthy(evalIn(i, test)) });
    }
    for (const r of formRules) if (r.getAttribute('test')) out.push({ key: idOf(r), says: r.getAttribute('says') || 'That would break a rule.', holds: truthy(evalIn(r, r.getAttribute('test'))) });
    return out;
  }
  // A change is refused only for a rule it breaks. Where a rule already fails
  // (two writers' edits merged, an agent or a hand edit put it there) the
  // record is marked, and changes to it still go through, so a file that
  // arrives broken is never locked: one that mends it clears the mark.
  GUARDS.push((ops, opts = {}) => {
    if (ops.every((o) => o.type === 'remove' || o.type === 'move')) return null;
    const t = touched(ops);
    const ruled = [...t.cols].filter((c) => c.hasAttribute('unique') || kids(c, 'dp-rule').some((r) => r.hasAttribute('refuse')));
    const formRules = [...t.forms].flatMap((f) => [...f.querySelectorAll('dp-rule[refuse]')].filter((r) => !r.closest('dp-collection')));
    if (!ruled.length && !formRules.length) return null;
    const isNew = (i) => t.newIds.includes(i.getAttribute('data-marble-id'));
    const reached = (i) => t.recs.has(i) || isNew(i);
    // Before: each reached record's unique values, and which rules fail
    // already. Typed words are on the page before they are filed (applied),
    // so the page as it was is read by taking them back for a moment.
    const uniqBefore = new Map();
    let failing = new Set();
    const readBefore = () => {
      for (const col of ruled) { const names = uniqueNames(col); if (!names.length) continue; const fs = schema(col); for (const i of items(col)) if (reached(i)) uniqBefore.set(i, uniqueKeyOf(col, fs, i, names)); }
      failing = new Set(refusingRules(ruled, formRules, reached).filter((x) => !x.holds).map((x) => x.key));
    };
    if (opts.applied && opts.undo) trial(opts.undo, readBefore); else readBefore();
    return trial(ops, () => {
      for (const col of ruled) {
        const names = uniqueNames(col);
        if (!names.length) continue;
        const fs = schema(col);
        const all = items(col);
        for (const i of all) {
          if (!reached(i)) continue;
          const k = uniqueKeyOf(col, fs, i, names);
          if (k === null || (!isNew(i) && uniqBefore.get(i) === k)) continue;
          const other = all.find((x) => x !== i && uniqueKeyOf(col, fs, x, names) === k);
          if (other) {
            const labels = names.map((n) => fs.find((x) => x.name === n)?.label || n);
            return `${titleOf(other) || 'Another record'} already has this ${labels.join(' and ').toLowerCase()}.`;
          }
        }
      }
      const broke = refusingRules(ruled, formRules, reached).find((x) => !x.holds && !failing.has(x.key));
      return broke ? broke.says : null;
    });
  });

  // A record that breaks a rule, or holds an option no longer offered, says
  // so in its own row. A rule on the whole collection says so under its bar.
  COLLECTION_HOOKS.push((ctx) => {
    const rules = kids(ctx.col, 'dp-rule');
    const choiceWhen = ctx.fields.filter((f) => f.type === 'choice' && f.options.some((o) => o.when));
    // What two writers' edits can leave behind when they merge, each valid on
    // its own: two records sharing what unique keeps apart, a one toggle on for
    // several. The kit marks them and repairs nothing: a repair would be a
    // change nobody made.
    const uNames = ctx.col.hasAttribute('derive') ? [] : uniqueNames(ctx.col);
    const clash = new Map();
    if (uNames.length) {
      const first = new Map();
      for (const i of ctx.all) {
        const k = uniqueKeyOf(ctx.col, ctx.fields, i, uNames); if (k === null) continue;
        if (first.has(k)) { clash.set(i, first.get(k)); if (!clash.has(first.get(k))) clash.set(first.get(k), i); } else first.set(k, i);
      }
    }
    const uLabels = uNames.map((n) => (ctx.fields.find((x) => x.name === n)?.label || n).toLowerCase()).join(' and ');
    const ones = ctx.fields.filter((f) => f.type === 'toggle' && f.a?.one !== undefined).map((f) => ({ f, on: ctx.all.filter((i) => i.hasAttribute(f.name)).length })).filter((x) => x.on > 1);
    for (const item of ctx.all) {
      const words = [];
      for (const r of rules) if (r.getAttribute('for') !== 'all' && r.getAttribute('test') && !truthy(evalIn(item, r.getAttribute('test')))) words.push(r.getAttribute('says') || 'Breaks a rule');
      for (const f of choiceWhen) { const v = item.getAttribute(f.name); if (v && !optionOffered(f, v, item)) words.push(`${f.label}: ${f.options.find((o) => o.value === v)?.label ?? v} is not offered with these choices`); }
      if (clash.has(item)) words.push(`Has the same ${uLabels} as ${titleOf(clash.get(item)) || 'another record'}`);
      for (const { f, on } of ones) if (item.hasAttribute(f.name)) words.push(`${f.label} is on for ${on} records; it is meant for one`);
      setA(item, 'data-dp-broken', words.length ? '' : null);
      const n = ensure(item, 'broken', 'span', 'dp-broken', null);
      if (words.length) { if (n.textContent !== words.join(' · ')) n.textContent = words.join(' · '); n.setAttribute('role', 'note'); }
      else n.remove();
    }
    const allWords = rules.filter((r) => r.getAttribute('for') === 'all' && r.getAttribute('test') && !truthy(evalIn(r, r.getAttribute('test')))).map((r) => r.getAttribute('says') || 'A rule does not hold');
    const box = ensure(ctx.col, 'rules', 'p', 'dp-rulenote', ctx.bar.nextSibling);
    if (allWords.length) { if (box.textContent !== allWords.join(' · ')) box.textContent = allWords.join(' · '); box.setAttribute('role', 'status'); }
    else box.remove();
    if (allWords.length) ctx.rules.push(`${ctx.K} > .dp-rulenote { order: -1; grid-column: 1 / -1 }`);
  });
  // A rule in a form shows its words while it does not hold.
  PAINTERS.push({ sel: 'dp-form dp-rule', paint(r) {
    if (r.closest('dp-collection')) return;
    const ok = !r.getAttribute('test') || truthy(evalIn(r, r.getAttribute('test')));
    setA(r, 'data-dp-broken', ok ? null : '');
    const n = ensure(r, 'says', 'span', 'dp-rulesays', null);
    const w = r.getAttribute('says') || '';
    if (n.textContent !== w) n.textContent = w;
  } });

  // ------------------------------------------------------------ search marks
  // The words a search found are marked where they sit, with the browser's
  // highlight registry: nothing in the page changes.
  const found = new Map();
  COLLECTION_HOOKS.push((ctx) => {
    if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight === 'undefined') return;
    const q = (ctx.col.__q || '').trim().toLowerCase();
    const words = q.split(/\s+/).filter((w) => w.length > 1);
    const ranges = [];
    if (words.length) {
      for (const item of ctx.shown) for (const fe of ownFields(item)) {
        if (!isWord(ctx.byName.get(fe.getAttribute('field'))?.type)) continue;
        const walker = document.createTreeWalker(fe, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const s = n.nodeValue.toLowerCase();
          for (const w of words) { let i = s.indexOf(w); while (i >= 0) { const r = new Range(); r.setStart(n, i); r.setEnd(n, i + w.length); ranges.push(r); i = s.indexOf(w, i + w.length); } }
        }
      }
    }
    found.set(ctx.col, ranges);
    const all = [...found.values()].flat();
    if (all.length) CSS.highlights.set('dp-found', new Highlight(...all)); else CSS.highlights.delete('dp-found');
  });

  // ------------------------------------------------------------ pages
  // page-size: Previous and Next with a pointer, Show more by touch. The page
  // is a look, so each person keeps their own.
  COLLECTION_HOOKS.push((ctx) => {
    const info = ctx.col.__pageInfo;
    const pager = ensure(ctx.col, 'pager', 'div', 'dp-pager', null);
    if (!info || info.total <= info.size) { pager.remove(); return; }
    const from = (info.pg - 1) * info.size + 1;
    const to = Math.min(info.total, info.pg * info.size);
    if (info.more) html(pager, info.pg < info.pages ? `<button type="button" class="dp-btn" data-more>Show ${Math.min(info.size, info.total - to)} more</button><span class="dp-n">${to} of ${info.total}</span>` : `<span class="dp-n">All ${info.total}</span>`);
    else html(pager, `<button type="button" class="dp-btn" data-pg="${info.pg - 1}"${info.pg > 1 ? '' : ' disabled'}>Previous</button><span class="dp-n">${from}–${to} of ${info.total}</span><button type="button" class="dp-btn" data-pg="${info.pg + 1}"${info.pg < info.pages ? '' : ' disabled'}>Next</button>`);
    pager.onclick = (e) => {
      const b = e.target.closest('[data-pg],[data-more]');
      if (!b || b.disabled) return;
      const n = b.dataset.more !== undefined ? info.pg + 1 : +b.dataset.pg;
      setAttr(ctx.col, 'page', n > 1 ? String(n) : null, { look: true });
    };
    ctx.rules.push(`${ctx.K} > .dp-pager { order: 999999; grid-column: 1 / -1 }`);
  });
  // A new search or filter starts again from the first page.
  document.addEventListener('input', (e) => { const col = e.target.closest?.('dp-collection[page]'); if (col && e.target.classList.contains('dp-search')) setAttr(col, 'page', null, { look: true }); }, true);

  // ---------------------------------------------------------------- kit/23/space.js
/* DPML 2.3, the space group: pictures drawn from records (dp-picture), a
   canvas drawn as those pictures with handles to resize, places on a map,
   times to book, and media (files, sounds, films, a player) and code.
   Inlined into the kit's closure by kit/build.mjs, so it uses the core's
   helpers; everything it draws is transient, and every gesture files an op. */
(() => {
  pageOnlyAdd('data-dp-pictured', 'data-dp-now', 'data-dp-code', 'data-dp-sel', 'data-dp-mediael');
  WATCH.push('dp-picture');
  // The page's lookup keeps `me` for a paint; when the person says who they
  // are mid-gesture (an action that sets taken-by=(me)), it is read afresh
  // before the action works out its values.
  const meWatch = () => new MutationObserver(() => { PAGE = pageLookup(); }).observe(document.body, { attributes: true, attributeFilter: ['me'] });
  if (document.body) meWatch(); else document.addEventListener('DOMContentLoaded', meWatch);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const selOf = (K, it) => `${K} > dp-item[${M()?.id?.(it) ? `data-marble-id="${M().id(it)}"` : `data-dp-tmp="${idOf(it)}"`}]`;
  const SVG_ICON = (d, extra = '') => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
  const SP_ICON = {
    play: '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M6.5 4.2v11.6c0 .5.5.8.9.5l9-5.8a.6.6 0 0 0 0-1L7.4 3.7c-.4-.3-.9 0-.9.5z"/></svg>',
    pause: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect fill="currentColor" x="5" y="4" width="3.4" height="12" rx="1"/><rect fill="currentColor" x="11.6" y="4" width="3.4" height="12" rx="1"/></svg>',
    prev: '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M15 4.6v10.8c0 .5-.5.8-.9.5L6.6 10.5a.6.6 0 0 1 0-1l7.5-5.4c.4-.3.9 0 .9.5z"/><rect fill="currentColor" x="4" y="4.5" width="2" height="11" rx=".8"/></svg>',
    next: '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M5 4.6v10.8c0 .5.5.8.9.5l7.5-5.4a.6.6 0 0 0 0-1L5.9 4.1c-.4-.3-.9 0-.9.5z"/><rect fill="currentColor" x="14" y="4.5" width="2" height="11" rx=".8"/></svg>',
    file: SVG_ICON('<path d="M11.5 3.5H6.2c-.7 0-1.2.5-1.2 1.2v10.6c0 .7.5 1.2 1.2 1.2h7.6c.7 0 1.2-.5 1.2-1.2V7z"/><path d="M11.5 3.5V7H15"/>'),
    pin: '<svg viewBox="0 0 24 32" aria-hidden="true"><path fill="currentColor" d="M12 1C5.9 1 1 5.8 1 11.8 1 19.6 10 29.4 11.2 30.7c.4.4 1.1.4 1.5 0C14 29.4 23 19.6 23 11.8 23 5.8 18.1 1 12 1z"/><circle cx="12" cy="11.5" r="4.2" fill="var(--paper)"/></svg>',
    plus: SVG_ICON('<path d="M10 4.5v11M4.5 10h11"/>'),
    minus: SVG_ICON('<path d="M4.5 10h11"/>'),
  };

  // ---------------------------------------------------------------- pictures
  // A dp-picture holds one <svg>; any attribute or words in it may hold
  // {expression}, worked out on the record (or the form), and any element may
  // carry when. Only the subset both kits draw is copied out: these tags and
  // attributes, path data in M L H V C Q Z, transforms that translate, scale
  // and rotate. The template is never shown; its filled copies are transient.
  const PIC_TAGS = new Set(['svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan', 'title']);
  const PIC_ATTRS = new Set(['viewBox', 'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'points', 'd', 'transform',
    'fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray',
    'font-size', 'font-weight', 'text-anchor', 'dominant-baseline']);
  const picShow = (v) => {
    if (v === null || v === undefined || v === false) return '';
    if (v === true) return 'true';
    if (typeof v === 'number') return isFinite(v) ? String(Math.round(v * 1000) / 1000) : '';
    if (typeof v === 'object') return 'iso' in v ? v.iso : '';
    return String(v);
  };
  const picSafe = (name, v) => {
    if (/url\s*\(|javascript:|[<>"]|expression\s*\(/i.test(v)) return false;
    if (name === 'd') return /^[MLHVCQZmlhvcqz\d\s.,eE+-]*$/.test(v);
    if (name === 'transform') return /^(\s*(translate|scale|rotate)\s*\([\d\s.,eE+-]*\)\s*,?)*\s*$/.test(v);
    if (name === 'points' || name === 'viewBox') return /^[\d\s.,eE+-]*$/.test(v);
    return true;
  };
  // A collection's picture: its own, or, for a nested collection, the one on
  // the records field that shapes it.
  function pictureOf(col) {
    if (!col) return null;
    const own = kids(col, 'dp-picture')[0];
    if (own) return own;
    const fname = col.getAttribute('field');
    if (!fname) return null;
    const outer = col.closest('dp-item')?.parentElement;
    const f = outer && kids(outer, 'dp-field').find((x) => x.getAttribute('name') === fname);
    return (f && kids(f, 'dp-picture')[0]) || null;
  }
  const picSvg = (pic) => [...pic.children].find((c) => c.localName === 'svg') || null;
  function fillPicture(pic, scopeEl) {
    const svg = picSvg(pic);
    if (!svg) return '';
    let scope = null;
    try { scope = scopeFor(scopeEl); } catch (e) { return ''; }
    const ev = (src) => { try { return evaluate(src, scope); } catch (e) { return null; } };
    const fill = (s) => (s.includes('{') ? s.replace(/\{([^{}]*)\}/g, (_, x) => picShow(ev(x))) : s);
    const walk = (el, root) => {
      const tag = el.localName;
      if (!PIC_TAGS.has(tag)) return '';
      if (el.hasAttribute('when') && !truthy(ev(el.getAttribute('when')))) return '';
      let a = root ? ' aria-hidden="true" focusable="false"' : '';
      let style = '';
      for (const { name, value } of el.attributes) {
        const n = name === 'viewbox' ? 'viewBox' : name;
        if (!PIC_ATTRS.has(n)) continue;
        const v = fill(value).trim();
        if (v === '' || !picSafe(n, v)) continue;
        // A token is a variable, which a presentation attribute may not read.
        if ((n === 'fill' || n === 'stroke') && v.startsWith('var(')) { style += `${n}:${v};`; continue; }
        a += ` ${n}="${esc(v)}"`;
      }
      if (style) a += ` style="${esc(style)}"`;
      let inner = '';
      for (const c of el.childNodes) {
        if (c.nodeType === 3) { if (tag === 'text' || tag === 'tspan' || tag === 'title') inner += esc(fill(c.nodeValue)); }
        else if (c.nodeType === 1 && !c.hasAttribute('data-marble-transient')) inner += walk(c, false);
      }
      return `<${tag}${a}>${inner}</${tag}>`;
    };
    return walk(svg, true);
  }
  // What a picture depends on, so it is filled again only when that changes:
  // the record's values, the person, and the template itself. A template that
  // reads the page or the clock is worked out every paint, and the drawing
  // changes only when the result does.
  const recSig = (item) => {
    let s = '';
    for (const { name, value } of item.attributes) if (!name.startsWith('data-dp-') && !name.startsWith('aria-') && !['class', 'tabindex', 'contenteditable', 'style'].includes(name)) s += name + '=' + value + '\u0001';
    for (const e of ownFields(item)) s += e.getAttribute('field') + ':' + e.textContent + '\u0001';
    const outer = item.parentElement?.closest?.('dp-item');
    return outer ? s + '\u0003' + recSig(outer) : s;
  };
  let picTick = 0;
  function drawPicture(host, pic, scopeEl, sig, tpl = picSvg(pic)?.outerHTML || '') {
    const live = /#|\bnow\b|\btoday\b/.test(tpl);
    const key = tpl + '\u0002' + sig + '\u0002' + (meName() || '') + (live ? '\u0002' + (++picTick) : '');
    if (host.__picKey === key) return false;
    host.__picKey = key;
    html(host, fillPicture(pic, scopeEl));
    const vb = (host.firstElementChild?.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) host.style.setProperty('--dp-pic-ar', `${vb[2]} / ${vb[3]}`);
    return true;
  }
  const picAspect = (pic) => { const vb = (picSvg(pic)?.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number); return vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? vb[2] / vb[3] : 1; };
  // Views that draw records as pictures of their own hide the records; those
  // need no picture inside each record.
  const HIDES_ITEMS = new Set(['map', 'slots', 'slots-agenda', 'chart', 'month', 'week', 'agenda', 'timeline', 'pivot', 'pivot-list', 'compare', 'compare-one', 'graph']);
  COLLECTION_HOOKS.push((ctx) => {
    const pic = pictureOf(ctx.col);
    setA(ctx.col, 'data-dp-pictured', pic ? '' : null);
    const draws = pic && !HIDES_ITEMS.has(ctx.fit);
    if (!draws) { if (ctx.col.__hadPic) for (const i of ctx.all) i.querySelector(':scope > [data-dp-k="pic"]')?.remove(); ctx.col.__hadPic = false; return; }
    ctx.col.__hadPic = true;
    const tpl = picSvg(pic)?.outerHTML || '';
    // The lead of a card, the node itself on a canvas, a mark at the start of
    // a row anywhere else.
    const role = ctx.fit === 'cards' || ctx.fit === 'focus' ? 'lead' : ctx.fit === 'canvas' ? 'node' : 'mark';
    for (const item of ctx.all) {
      const host = ensure(item, 'pic', 'div', '');
      const cls = `dp-pic dp-pic-${role}`;
      if (host.className !== cls) host.className = cls;
      host.setAttribute('aria-hidden', 'true');
      drawPicture(host, pic, item, recSig(item), tpl);
    }
    if (ctx.fit === 'table') ctx.rules.push(`${ctx.K} > dp-item > .dp-pic { grid-column: 1; grid-row: 1; justify-self: start; padding: 0; margin-left: .75rem }`, `${ctx.K} > dp-item > [data-dp-r="title"] { padding-left: 3.4rem }`);
  });
  // The head of the open record's detail, a mark on each nested record there,
  // and only the actions whose where holds for the open record.
  PAINTERS.push({ sel: 'dp-overview-detail', paint(od) {
    const det = kids(od, 'dp-detail')[0];
    const root = det && det.querySelector(':scope > .dp-dview');
    if (!root) return;
    const viewEl = kids(od, 'dp-view')[0];
    const col = kids(od, 'dp-collection')[0] || (viewEl && sourceOf(viewEl).col);
    const openId = od.getAttribute('open');
    const item = col && openId ? items(col).find((i) => idOf(i) === openId) : null;
    const pic = pictureOf(col);
    const title = root.querySelector(':scope > .dp-dtitle');
    if (pic && item && title) drawPicture(ensure(root, 'pic', 'div', 'dp-pic dp-pic-head', title), pic, item, recSig(item));
    else root.querySelector(':scope > [data-dp-k="pic"]')?.remove();
    if (!item) return;
    const acts = actionsOf(col);
    for (const b of root.querySelectorAll(':scope > .dp-dhead [data-act]')) {
      const a = acts.find((x) => (M()?.id?.(x) || x.getAttribute('label')) === b.dataset.act);
      setA(b, 'hidden', a && !actionOffered(a, item) ? '' : null);
    }
    for (const box of root.querySelectorAll('.dp-props > .dp-nested[data-f]')) {
      const fe = kids(col, 'dp-field').find((x) => x.getAttribute('name') === box.dataset.f);
      const np = fe && kids(fe, 'dp-picture')[0];
      if (!np) continue;
      for (const row of box.querySelectorAll('.dp-nrow[data-r]')) { const r = byId(row.dataset.r); if (r) drawPicture(ensure(row, 'pic', 'div', 'dp-pic dp-pic-mark'), np, r, recSig(r)); }
    }
  } });
  // In a form, the picture draws the form's values, as a configurator's
  // preview does, right where the template sits.
  PAINTERS.push({ sel: 'dp-form dp-picture', paint(pic) {
    if (pic.closest('dp-collection') || pic.parentElement?.localName === 'dp-field') return;
    const form = pic.closest('dp-form');
    let sig = '';
    for (const f of form.querySelectorAll('dp-field')) if (!f.closest('dp-collection')) sig += f.getAttribute('name') + (f.hasAttribute('value') ? '=' + f.getAttribute('value') : '') + ';';
    drawPicture(ensure(pic.parentElement, 'pic-' + idOf(pic), 'div', 'dp-pic dp-pic-form', pic.nextSibling), pic, pic, sig);
  } });

  // ---------------------------------------------------------------- the canvas
  // With a picture, each placed record is drawn as its picture, at its size
  // (w-by, h-by) or, without them, as large as its nearest neighbour allows.
  // With w-by and h-by, corner handles resize it: one gesture, one step.
  // reorder="none" fixes the records where they are (a seat map).
  const fieldStep = (f) => { const s = +(f?.a?.step || 0); return s > 0 ? s : 1; };
  const roundTo = (v, s) => Math.round(v / s) * s;
  const numStr = (v) => String(Math.round(v * 1000) / 1000);
  COLLECTION_HOOKS.push((ctx) => {
    const col = ctx.col;
    if (ctx.fit !== 'canvas') { if (col.__hadHandles) { for (const h of col.querySelectorAll(':scope > dp-item > .dp-handle')) h.remove(); col.__hadHandles = false; } for (const i of ctx.all) setA(i, 'data-dp-sel', null); return; }
    const A = ctx.A;
    const fx = ctx.byName.get(A('x-by')), fy = ctx.byName.get(A('y-by'));
    if (!fx || !fy) return;
    const fw = ctx.byName.get(A('w-by')), fh = ctx.byName.get(A('h-by'));
    const W = +(A('width') || 100), H = +(A('height') || 100);
    const scale = Math.max(200, ctx.w - 2) / W;
    const fixed = (A('reorder') || 'manual') === 'none';
    const placed = ctx.all.filter((i) => i.getAttribute('data-dp-cur') === 'placed');
    const pic = pictureOf(col);
    col.__space = { fx, fy, fw, fh, scale, W, H, barH: col_barH(col) };
    if (pic) {
      // Without w-by and h-by: as large as the closest two records allow.
      let near = Infinity;
      const pts = placed.map((i) => [+i.getAttribute(fx.name), +i.getAttribute(fy.name)]);
      for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) near = Math.min(near, Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]) || Infinity);
      const auto = isFinite(near) ? near * 0.86 : W / 10;
      const ar = picAspect(pic);
      for (const i of placed) {
        let w = fw ? +(i.getAttribute(fw.name) || 0) : 0, h = fh ? +(i.getAttribute(fh.name) || 0) : 0;
        if (!(w > 0 && h > 0)) { w = ar >= 1 ? auto : auto * ar; h = ar >= 1 ? auto / ar : auto; }
        ctx.rules.push(`${selOf(ctx.K, i)} { width: ${Math.max(10, w * scale).toFixed(1)}px; height: ${Math.max(10, h * scale).toFixed(1)}px }`);
      }
    }
    // The record a person last pressed is selected (the page's); in a detail,
    // the open one is.
    for (const i of ctx.all) setA(i, 'data-dp-sel', col.__sel && idOf(i) === col.__sel ? '' : null);
    const handles = fw && fh && !fixed;
    col.__hadHandles = handles;
    for (const i of ctx.all) {
      for (const c of ['nw', 'ne', 'sw', 'se']) {
        if (!handles || i.getAttribute('data-dp-cur') !== 'placed') { i.querySelector(`:scope > [data-dp-k="h-${c}"]`)?.remove(); continue; }
        const b = ensure(i, 'h-' + c, 'button', 'dp-handle');
        b.type = 'button'; b.dataset.c = c; b.tabIndex = -1;
        b.setAttribute('aria-label', `Resize ${titleOf(i) || 'it'}`);
      }
    }
    wireCanvasMore(col);
  });
  function wireCanvasMore(col) {
    if (col.__spaceWired) return;
    col.__spaceWired = true;
    // Selecting, and holding a fixed plan still. Capture runs before the
    // core's drag, so a fixed record never starts one.
    col.addEventListener('pointerdown', (e) => {
      if (col.dataset.dpFit !== 'canvas') return;
      const item = e.target.closest('dp-item');
      if (!item || item.parentElement !== col) return;
      if (col.__sel !== idOf(item)) { col.__sel = idOf(item); schedule(); }
      if (e.target.closest('.dp-handle')) { e.stopPropagation(); resizeFrom(e, col, item, e.target.closest('.dp-handle').dataset.c); return; }
      if ((attrOf(col, 'reorder') || 'manual') === 'none' && !e.target.closest('button,a,input,select,[contenteditable]')) e.stopPropagation();
    }, true);
  }
  function resizeFrom(e, col, item, corner) {
    const g = col.__space;
    if (!g?.fw || !g?.fh || e.button !== 0) return;
    e.preventDefault();
    const n = (f) => +(item.getAttribute(f.name) || 0);
    const s0 = { x: n(g.fx), y: n(g.fy), w: n(g.fw) || 1, h: n(g.fh) || 1 };
    const x0 = e.clientX, y0 = e.clientY;
    const touch = e.pointerType === 'touch';
    let armed = !touch, live = false, timer = null, last = null;
    const ghost = document.createElement('div');
    ghost.className = 'dp-resizeghost';
    ghost.setAttribute('data-marble-transient', '');
    const rectFor = (ev) => {
      const dx = (ev.clientX - x0) / g.scale, dy = (ev.clientY - y0) / g.scale;
      const west = corner.includes('w'), north = corner.includes('n');
      let w = s0.w + (west ? -dx : dx), h = s0.h + (north ? -dy : dy);
      // Shift keeps the shape: the side that moved more leads.
      if (ev.shiftKey) { const k = Math.abs(w / s0.w - 1) > Math.abs(h / s0.h - 1) ? w / s0.w : h / s0.h; w = s0.w * k; h = s0.h * k; }
      const sw = fieldStep(g.fw), sh = fieldStep(g.fh);
      w = Math.max(sw, roundTo(w, sw)); h = Math.max(sh, roundTo(h, sh));
      return { x: west ? s0.x + s0.w - w : s0.x, y: north ? s0.y + s0.h - h : s0.y, w, h };
    };
    const place = (r) => Object.assign(ghost.style, { left: r.x * g.scale + 'px', top: g.barH + r.y * g.scale + 'px', width: r.w * g.scale + 'px', height: r.h * g.scale + 'px' });
    const begin = () => { live = true; col.appendChild(ghost); place(s0); if (touch && navigator.vibrate) navigator.vibrate(8); };
    if (touch) timer = setTimeout(() => { armed = true; begin(); }, 400);
    const move = (ev) => {
      if (!armed) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) stop(); return; }
      if (!live) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return; begin(); }
      ev.preventDefault();
      last = rectFor(ev); place(last);
    };
    const stop = () => { clearTimeout(timer); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', stop); ghost.remove(); };
    const up = (ev) => {
      stop();
      if (!live) return;
      const r = rectFor(ev);
      const id = idOf(item);
      const ops = [];
      const put = (f, v) => { if (f && item.getAttribute(f.name) !== numStr(v)) ops.push({ type: 'setAttr', id, name: f.name, value: numStr(v) }); };
      put(g.fw, r.w); put(g.fh, r.h);
      if (corner.includes('w')) put(g.fx, r.x);
      if (corner.includes('n')) put(g.fy, r.y);
      if (ops.length) commit(ops);
    };
    addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', stop);
  }

  // ---------------------------------------------------------------- places
  // A place is "lat,lng" in decimal degrees. Shown to four places (about ten
  // metres); kept to five when a person places it.
  const parsePlace = (v) => {
    const m = String(v ?? '').split(',');
    if (m.length !== 2 || m[0].trim() === '' || m[1].trim() === '') return null;
    const lat = +m[0], lng = +m[1];
    return isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
  };
  const placeStr = (p, n = 5) => `${(+p[0]).toFixed(n)},${(+p[1]).toFixed(n)}`;
  FIELD_KINDS.place = {
    html(f, v) {
      const p = parsePlace(v);
      return p ? `<span class="dp-num dp-coord">${esc(p[0].toFixed(4))}, ${esc(p[1].toFixed(4))}</span>` : '';
    },
    control(f, id) {
      return `<label for="${id}">${esc(f.label)}</label><div class="dp-placebox" data-f="${esc(f.name)}" role="group" aria-label="${esc(f.label)}">`
        + `<input id="${id}" class="dp-in" type="number" step="any" min="-90" max="90" inputmode="decimal" enterkeyhint="next" data-ll="0" aria-label="Latitude" placeholder="Latitude">`
        + `<input class="dp-in" type="number" step="any" min="-180" max="180" inputmode="decimal" enterkeyhint="done" data-ll="1" aria-label="Longitude" placeholder="Longitude">`
        + `<button type="button" class="dp-linkbtn" data-showmap hidden>Show on the map</button></div>`;
    },
    sync(el, f, item, c) {
      el.__item = item;
      const ins = el.querySelectorAll('input[data-ll]');
      if (!el.__w) {
        el.__w = true;
        const file = () => {
          const it = el.__item; const a = ins[0].value.trim(), b = ins[1].value.trim();
          if (a === '' && b === '') { if (it.hasAttribute(f.name)) setAttr(it, f.name, null); return; }
          if (a === '' || b === '' || !parsePlace(a + ',' + b)) return;
          const v = `${+a},${+b}`;
          if (it.getAttribute(f.name) !== v) setAttr(it, f.name, v);
        };
        for (const i of ins) i.addEventListener('change', file);
        el.querySelector('[data-showmap]').onclick = () => showOnMap(c.col, el.__item, f);
      }
      const p = parsePlace(item.getAttribute(f.name));
      if (!el.contains(document.activeElement)) { ins[0].value = p ? String(p[0]) : ''; ins[1].value = p ? String(p[1]) : ''; }
      setA(el.querySelector('[data-showmap]'), 'hidden', p && c.col && valueOf(c.col, 'collection', 'view') === 'map' ? null : '');
    },
  };
  // From a detail: centre the map on a record's place and bring it into view.
  function showOnMap(col, item, f) {
    const p = parsePlace(item?.getAttribute(f.name));
    if (!col || !p) return;
    const z = Math.max(+(col.getAttribute('zoom') || 0) || (col.__map?.view?.z ?? 0), 15);
    commit([{ type: 'setAttr', id: idOf(col), name: 'center', value: placeStr(p) }, { type: 'setAttr', id: idOf(col), name: 'zoom', value: String(z) }], { look: true });
    col.__map && (col.__map.live = null);
    requestAnimationFrame(() => col.querySelector(':scope > .dp-vw-map')?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  }

  // ---------------------------------------------------------------- the map
  // Web Mercator: a world 256 << z pixels wide. Without tiles the places are
  // drawn on a plain plane with a faint graticule and a scale (a Marble
  // document does not fetch); with tiles the file names, under them.
  const TILE = 256;
  const wx = (lng, z) => ((lng + 180) / 360) * TILE * 2 ** z;
  const wy = (lat, z) => { const s = Math.sin((clamp(lat, -85.05, 85.05) * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z; };
  const lngAt = (x, z) => (x / (TILE * 2 ** z)) * 360 - 180;
  const latAt = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** z); return (180 / Math.PI) * Math.atan(Math.sinh(n)); };
  const ZMIN = 1, ZMAX = 19;
  function fitView(pts, W, H) {
    if (!pts.length) return { lat: 20, lng: 0, z: 1 };
    const xs = pts.map((p) => wx(p[1], 0)), ys = pts.map((p) => wy(p[0], 0));
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const m = 56;
    const z = pts.length === 1 || (x1 - x0 < 1e-9 && y1 - y0 < 1e-9) ? 15 : Math.log2(Math.min((W - 2 * m) / Math.max(x1 - x0, 1e-9), (H - 2 * m) / Math.max(y1 - y0, 1e-9)));
    return { lat: latAt((y0 + y1) / 2, 0), lng: lngAt((x0 + x1) / 2, 0), z: clamp(z, ZMIN, 17) };
  }
  const screenOf = (view, W, H) => {
    const cx = wx(view.lng, view.z), cy = wy(view.lat, view.z);
    return {
      to: (lat, lng) => [wx(lng, view.z) - cx + W / 2, wy(lat, view.z) - cy + H / 2],
      from: (sx, sy) => [latAt(cy + sy - H / 2, view.z), lngAt(cx + sx - W / 2, view.z)],
    };
  };
  // Zoom to z keeping the place under (sx, sy) where it is.
  const zoomAround = (view, z, sx, sy, W, H) => {
    const [lat, lng] = screenOf(view, W, H).from(sx, sy);
    const nz = clamp(z, ZMIN, ZMAX);
    const cx = wx(lng, nz) - (sx - W / 2), cy = wy(lat, nz) - (sy - H / 2);
    return { lat: latAt(cy, nz), lng: lngAt(cx, nz), z: nz };
  };
  const NICE = [1, 2, 5];
  const niceBelow = (v) => { const e = 10 ** Math.floor(Math.log10(v)); let best = e; for (const k of NICE) if (k * e <= v) best = k * e; return best; };
  VIEW_FITS.add('map');
  VIEWS.map = (ctx) => {
    hideItems(ctx);
    const col = ctx.col;
    const af = ctx.byName.get(ctx.A('at-by'));
    if (!af) return;
    const v = vw(ctx, 'dp-vw-map');
    const W = Math.max(200, Math.round(ctx.w));
    const H = Math.round(clamp(W * 0.62, 260, 520));
    const pts = []; const unplaced = [];
    for (const i of ctx.shown) { const p = parsePlace(i.getAttribute(af.name)); if (p) pts.push({ item: i, p }); else unplaced.push(i); }
    const fit = fitView(pts.map((x) => x.p), W, H);
    const c = parsePlace(col.getAttribute('center'));
    const zAttr = +col.getAttribute('zoom');
    const view = { lat: c ? c[0] : fit.lat, lng: c ? c[1] : fit.lng, z: zAttr > 0 ? clamp(zAttr, ZMIN, ZMAX) : fit.z };
    const st = col.__map || (col.__map = {});
    Object.assign(st, { col, v, W, H, af, pts, view, fields: ctx.fields, od: ctx.od, tiles: ctx.A('tiles'), credit: ctx.A('credit'), canAdd: ctx.A('add') !== null });
    if (!v.querySelector(':scope > .dp-map')) {
      v.__h = null;
      v.innerHTML = `<div class="dp-map" role="group" aria-label="Map"><div class="dp-tiles"></div><svg class="dp-grat" aria-hidden="true"></svg><div class="dp-pins"></div>`
        + `<div class="dp-mapctl"><button type="button" class="dp-icon" data-zoom="1" aria-label="Zoom in">${SP_ICON.plus}</button><button type="button" class="dp-icon" data-zoom="-1" aria-label="Zoom out">${SP_ICON.minus}</button></div>`
        + `<div class="dp-scalebar" aria-hidden="true"><span class="dp-sbar"></span><span class="dp-slab"></span></div><div class="dp-credit"></div></div><div class="dp-unplaced"></div>`;
      wireMap(st);
    }
    drawMap(st);
    const un = v.querySelector('.dp-unplaced');
    html(un, unplaced.length ? `<span class="dp-flab">No place yet</span>${unplaced.map((i) => `<button type="button" class="dp-chip" data-rec="${esc(idOf(i))}">${esc(titleOf(i) || 'Untitled')}</button>`).join('')}` : '');
    un.onclick = (e) => { const b = e.target.closest('[data-rec]'); if (b) openOrNothing(ctx, byId(b.dataset.rec)); };
    // The bar's add puts the new place in the middle of the map.
    const add = ctx.bar.querySelector(':scope > [data-dp-k="add"]');
    if (add) add.onclick = () => { const s = st.live || st.view; addItem(col, ctx.fields, null, null, { [af.name]: placeStr([s.lat, s.lng]) }); };
  };
  function drawMap(st) {
    const view = st.live || st.view;
    const { W, H, v } = st;
    const map = v.querySelector('.dp-map');
    map.style.height = H + 'px';
    const S = screenOf(view, W, H);
    // Tiles from the URL the file names, at the nearest whole zoom, scaled.
    const tl = map.querySelector('.dp-tiles');
    const want = new Map();
    if (st.tiles) {
      const tz = clamp(Math.round(view.z), 0, ZMAX);
      const f = 2 ** (view.z - tz);
      const n = 2 ** tz;
      const cx = wx(view.lng, tz), cy = wy(view.lat, tz);
      const xa = Math.floor((cx - W / 2 / f) / TILE), xb = Math.floor((cx + W / 2 / f) / TILE);
      const ya = Math.max(0, Math.floor((cy - H / 2 / f) / TILE)), yb = Math.min(n - 1, Math.floor((cy + H / 2 / f) / TILE));
      for (let tx = xa; tx <= xb; tx++) for (let ty = ya; ty <= yb; ty++) {
        const x = ((tx % n) + n) % n;
        want.set(`${tz}/${tx}/${ty}`, { url: st.tiles.replace('{z}', tz).replace('{x}', x).replace('{y}', ty), left: (tx * TILE - cx) * f + W / 2, top: (ty * TILE - cy) * f + H / 2, size: TILE * f });
      }
    }
    for (const img of [...tl.children]) if (!want.has(img.dataset.t)) img.remove();
    for (const [k, t] of want) {
      let img = tl.querySelector(`img[data-t="${k}"]`);
      if (!img) { img = document.createElement('img'); img.dataset.t = k; img.alt = ''; img.draggable = false; img.decoding = 'async'; img.onerror = () => { img.style.visibility = 'hidden'; }; img.src = t.url; tl.appendChild(img); }
      Object.assign(img.style, { left: t.left.toFixed(1) + 'px', top: t.top.toFixed(1) + 'px', width: Math.ceil(t.size + 0.5) + 'px', height: Math.ceil(t.size + 0.5) + 'px' });
    }
    // A plain plane: a faint graticule at a round step of degrees.
    const g = map.querySelector('.dp-grat');
    if (!st.tiles) {
      const [latT, lngL] = S.from(0, 0), [latB, lngR] = S.from(W, H);
      const step = niceBelow(Math.max(1e-6, (lngR - lngL) / 5));
      let lines = '';
      for (let x = Math.ceil(lngL / step) * step; x <= lngR; x += step) { const sx = S.to(latT, x)[0]; lines += `<line x1="${sx.toFixed(1)}" x2="${sx.toFixed(1)}" y1="0" y2="${H}"/>`; }
      for (let y = Math.ceil(latB / step) * step; y <= latT; y += step) { const sy = S.to(y, lngL)[1]; lines += `<line y1="${sy.toFixed(1)}" y2="${sy.toFixed(1)}" x1="0" x2="${W}"/>`; }
      g.setAttribute('viewBox', `0 0 ${W} ${H}`);
      html(g, lines);
      g.hidden = false;
    } else g.hidden = true;
    // Pins, each a button with its title beside it.
    const pl = map.querySelector('.dp-pins');
    const openId = st.od?.getAttribute('open');
    const have = new Map([...pl.children].map((b) => [b.dataset.rec, b]));
    const keep = new Set();
    for (const { item, p } of st.pts) {
      const id = idOf(item);
      keep.add(id);
      let b = have.get(id);
      if (!b) { b = document.createElement('button'); b.type = 'button'; b.className = 'dp-pin'; b.dataset.rec = id; pl.appendChild(b); }
      const t = titleOf(item) || 'Untitled';
      const inner = `${SP_ICON.pin}<span class="dp-pinlab">${esc(t)}</span>`;
      if (b.__h !== inner) { b.innerHTML = inner; b.__h = inner; }
      b.setAttribute('aria-label', `${t}, ${p[0].toFixed(4)}, ${p[1].toFixed(4)}`);
      b.classList.toggle('marble-dp-pin-open', !!openId && id === openId);
      if (b.__drag) continue;
      const [sx, sy] = S.to(p[0], p[1]);
      b.style.left = sx.toFixed(1) + 'px'; b.style.top = sy.toFixed(1) + 'px';
    }
    for (const [id, b] of have) if (!keep.has(id)) b.remove();
    placeLabels(pl, W);
    // The scale: a round distance about a hundred points long.
    const mpp = (156543.03392 * Math.cos((view.lat * Math.PI) / 180)) / 2 ** view.z;
    const m = niceBelow(mpp * 100);
    map.querySelector('.dp-sbar').style.width = (m / mpp).toFixed(1) + 'px';
    const lab = m >= 1000 ? `${m / 1000} km` : `${m} m`;
    const sl = map.querySelector('.dp-slab'); if (sl.textContent !== lab) sl.textContent = lab;
    const cr = map.querySelector('.dp-credit');
    if (cr.textContent !== (st.credit || '')) cr.textContent = st.credit || '';
    cr.hidden = !st.credit;
  }
  // Each pin's title beside it, right if it fits, else left; a title that
  // would cover another pin or title is left off (the pin still says it).
  // The open pin's title is placed first.
  function placeLabels(pl, W) {
    const pins = [...pl.children].map((b) => ({ b, x: parseFloat(b.style.left), y: parseFloat(b.style.top), lab: b.querySelector('.dp-pinlab') })).filter((p) => p.lab);
    pins.sort((a, b) => (b.b.classList.contains('marble-dp-pin-open') - a.b.classList.contains('marble-dp-pin-open')) || a.y - b.y);
    const taken = pins.map((p) => ({ x: p.x - 12, y: p.y - 31, w: 24, h: 32, b: p.b }));
    // The zoom buttons, the scale and the credit are in the way too.
    for (const c of pl.parentElement.querySelectorAll(':scope > .dp-mapctl, :scope > .dp-scalebar, :scope > .dp-credit:not([hidden])')) taken.push({ x: c.offsetLeft, y: c.offsetTop, w: c.offsetWidth, h: c.offsetHeight, b: null });
    const hit = (r, skip) => taken.some((t) => t.b !== skip && r.x < t.x + t.w && r.x + r.w > t.x && r.y < t.y + t.h && r.y + r.h > t.y);
    for (const p of pins) {
      const w = p.lab.offsetWidth, h = p.lab.offsetHeight || 20;
      const right = { x: p.x + 13, y: p.y - 28, w, h }, left = { x: p.x - 13 - w, y: p.y - 28, w, h };
      const side = right.x + w <= W - 2 && !hit(right, p.b) ? 'r' : left.x >= 2 && !hit(left, p.b) ? 'l' : '';
      p.lab.classList.toggle('marble-dp-lab-left', side === 'l');
      p.lab.classList.toggle('marble-dp-lab-off', !side);
      if (side) taken.push({ ...(side === 'r' ? right : left), b: null });
    }
  }
  function wireMap(st) {
    const map = st.v.querySelector('.dp-map');
    const ptrs = new Map();
    let gest = null;
    const local = (e) => { const r = map.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const fileView = () => {
      const view = st.live; st.live = null;
      if (!view) return;
      const ops = [];
      const id = idOf(st.col);
      const c = placeStr([view.lat, view.lng]);
      if (st.col.getAttribute('center') !== c) ops.push({ type: 'setAttr', id, name: 'center', value: c });
      const z = String(Math.round(view.z * 100) / 100);
      if (st.col.getAttribute('zoom') !== z) ops.push({ type: 'setAttr', id, name: 'zoom', value: z });
      if (ops.length) commit(ops, { look: true }); else schedule();
    };
    // A map fitted to its places would refit when one moves or is added;
    // the view the person is looking at is kept (a look) first.
    const freezeView = () => { if (st.col.hasAttribute('center') && st.col.hasAttribute('zoom')) return; st.live = st.live || { ...st.view }; fileView(); };
    map.addEventListener('click', (e) => {
      const zb = e.target.closest('[data-zoom]');
      if (zb) { const view = st.live || st.view; st.live = { ...view, z: clamp(Math.round(view.z) + +zb.dataset.zoom, ZMIN, ZMAX) }; fileView(); return; }
      const pin = e.target.closest('.dp-pin');
      if (pin && e.detail === 0) { const item = byId(pin.dataset.rec); if (item && st.od) openRecord(st.od, item); }
    });
    let wheelT = null;
    map.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [sx, sy] = local(e);
      const view = st.live || st.view;
      st.live = zoomAround(view, view.z - clamp(e.deltaY, -120, 120) * 0.004, sx, sy, st.W, st.H);
      drawMap(st);
      clearTimeout(wheelT); wheelT = setTimeout(fileView, 280);
    }, { passive: false });
    map.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.dp-mapctl, .dp-credit')) return;
      const pin = e.target.closest('.dp-pin');
      if (pin) { pinDrag(e, pin); return; }
      map.setPointerCapture?.(e.pointerId);
      ptrs.set(e.pointerId, local(e));
      const view = st.live || st.view;
      if (ptrs.size === 1) gest = { kind: 'pan', start: local(e), view, moved: false };
      else if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        gest = { kind: 'pinch', d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], view, moved: true };
      }
    });
    map.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId) || !gest) return;
      ptrs.set(e.pointerId, local(e));
      if (gest.kind === 'pan') {
        const [x, y] = local(e);
        const dx = x - gest.start[0], dy = y - gest.start[1];
        if (!gest.moved && Math.hypot(dx, dy) < 4) return;
        gest.moved = true;
        const v0 = gest.view;
        st.live = { lat: latAt(wy(v0.lat, v0.z) - dy, v0.z), lng: lngAt(wx(v0.lng, v0.z) - dx, v0.z), z: v0.z };
      } else {
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const z = clamp(gest.view.z + Math.log2(d / gest.d0), ZMIN, ZMAX);
        const anchored = zoomAround(gest.view, z, gest.mid[0], gest.mid[1], st.W, st.H);
        st.live = { ...anchored, lat: latAt(wy(anchored.lat, z) - (mid[1] - gest.mid[1]), z), lng: lngAt(wx(anchored.lng, z) - (mid[0] - gest.mid[0]), z) };
      }
      drawMap(st);
    });
    const end = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (ptrs.size) { const [p] = [...ptrs.values()]; gest = { kind: 'pan', start: p, view: st.live || st.view, moved: true }; return; }
      const g = gest; gest = null;
      if (!g) return;
      if (g.moved) { fileView(); return; }
      // A press on the map, not a pan: add a place there.
      if (e.type === 'pointerup' && st.canAdd) {
        const [lat, lng] = screenOf(st.live || st.view, st.W, st.H).from(...local(e));
        freezeView();
        addItem(st.col, st.fields, null, null, { [st.af.name]: placeStr([lat, lng]) });
      }
    };
    map.addEventListener('pointerup', end);
    map.addEventListener('pointercancel', end);
    // Drag a pin to move the place: at once with a pointer, after a hold with
    // a finger. A press without a move opens the record.
    const pinDrag = (e, pin) => {
      const item = byId(pin.dataset.rec);
      if (!item) return;
      e.preventDefault();
      const touch = e.pointerType === 'touch';
      const s0 = local(e);
      const p0 = [parseFloat(pin.style.left), parseFloat(pin.style.top)];
      let armed = !touch, live = false;
      const timer = touch ? setTimeout(() => { armed = true; live = true; pin.__drag = true; pin.classList.add('marble-dp-pin-drag'); if (navigator.vibrate) navigator.vibrate(8); }, 400) : null;
      const move = (ev) => {
        const [x, y] = local(ev);
        if (!armed) { if (Math.hypot(x - s0[0], y - s0[1]) > 8) stop(); return; }
        if (!live) { if (Math.hypot(x - s0[0], y - s0[1]) < 4) return; live = true; pin.__drag = true; pin.classList.add('marble-dp-pin-drag'); }
        ev.preventDefault();
        pin.style.left = p0[0] + x - s0[0] + 'px'; pin.style.top = p0[1] + y - s0[1] + 'px';
      };
      const stop = () => { clearTimeout(timer); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', stop); pin.__drag = false; pin.classList.remove('marble-dp-pin-drag'); };
      const up = (ev) => {
        const wasLive = live;
        stop();
        if (!wasLive) { if (st.od) openRecord(st.od, item); return; }
        const [x, y] = local(ev);
        const [lat, lng] = screenOf(st.live || st.view, st.W, st.H).from(p0[0] + x - s0[0], p0[1] + y - s0[1]);
        const v = placeStr([lat, lng]);
        if (item.getAttribute(st.af.name) !== v) { freezeView(); setAttr(item, st.af.name, v); } else schedule();
      };
      addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', stop);
    };
  }
  // Under its room, a map is a list of its places with their coordinates.
  COLLECTION_HOOKS.push((ctx) => {
    const on = ctx.fit === 'map-list';
    const af = on && ctx.byName.get(ctx.A('at-by'));
    for (const i of ctx.all) {
      if (!on || !af || ctx.show.includes(af.name)) { if (i.querySelector(':scope > [data-dp-k="coords"]')) ensure(i, 'coords', 'span', '', null).remove(); continue; }
      const s = ensure(i, 'coords', 'span', 'dp-meta dp-coords', null);
      html(s, FIELD_KINDS.place.html(af, i.getAttribute(af.name)) || '<span class="dp-num">No place yet</span>');
    }
  });

  // ---------------------------------------------------------------- slots
  // Times to book: a grid of the days present (seven at a time) by times of
  // day, each record a button; under 512 points an agenda, each day with its
  // times in a row that wraps. Pressing a time runs the collection's first
  // per-record action on it, else opens it.
  const WDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const slotDay = (d) => { const x = parseDay(d); const today = (globalThis.__dpNow || isoDay(new Date())).slice(0, 10); return d === today ? `Today, ${MONTHS[x.getMonth()]} ${x.getDate()}` : `${WDAY[x.getDay()]}, ${MONTHS[x.getMonth()]} ${x.getDate()}`; };
  const hhmm = (v) => String(v || '').slice(11, 16);
  function slotsOf(ctx) {
    const sf = ctx.byName.get(ctx.A('start-by')) || ctx.fields.find((f) => f.type === 'datetime');
    const ef = ctx.byName.get(ctx.A('end-by'));
    if (!sf) return null;
    const recs = ctx.shown.filter((i) => /T\d\d:\d\d/.test(i.getAttribute(sf.name) || '')).sort((a, b) => String(a.getAttribute(sf.name)).localeCompare(String(b.getAttribute(sf.name))));
    const byDay = new Map();
    for (const i of recs) { const d = i.getAttribute(sf.name).slice(0, 10); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(i); }
    return { sf, ef, recs, days: [...byDay.keys()], byDay };
  }
  const slotButton = (ctx, s, i, day) => {
    const st = i.getAttribute(s.sf.name); const en = s.ef ? i.getAttribute(s.ef.name) : '';
    const act = ctx.rowActs.find((a) => actionOffered(a, i));
    const what = act ? act.getAttribute('label') : ctx.od ? 'Open' : '';
    const t = titleOf(i);
    return `<button type="button" class="dp-slot" data-start="${esc(st)}" aria-label="${esc(slotDay(day))}, ${esc(fmtTime(hhmm(st)))}${en ? ' to ' + esc(fmtTime(hhmm(en))) : ''}${t ? ', ' + esc(t) : ''}${what ? ', ' + esc(what) : ''}"${!act && !ctx.od ? ' disabled' : ''}><span class="dp-slot-t">${esc(fmtTime(hhmm(st)))}</span>${t ? `<span class="dp-slot-n">${esc(t)}</span>` : ''}</button>`;
  };
  function wireSlots(ctx, v, s) {
    v.onclick = (e) => {
      const st = e.target.closest('[data-step]');
      if (st) { ctx.col.__slotAt = Math.max(0, (ctx.col.__slotAt || 0) + 7 * +st.dataset.step); schedule(); return; }
      const b = e.target.closest('.dp-slot[data-start]');
      if (!b) return;
      // Found again by its time: a worked-out record is drawn afresh each paint.
      const i = items(ctx.col).find((x) => x.getAttribute(s.sf.name) === b.dataset.start && !x.hasAttribute('data-dp-out'));
      if (!i) return;
      const a = ctx.rowActs.find((x) => actionOffered(x, i));
      if (a) runAction(a, [i]); else openOrNothing(ctx, i);
    };
  }
  VIEW_FITS.add('slots'); VIEW_FITS.add('slots-agenda');
  VIEWS.slots = (ctx) => {
    hideItems(ctx);
    const s = slotsOf(ctx); if (!s) return;
    const v = vw(ctx, 'dp-vw-slots');
    if (!s.days.length) { html(v, `<p class="dp-empty">${esc(ctx.A('empty') || 'No times left.')}</p>`); return; }
    const at = clamp(ctx.col.__slotAt || 0, 0, Math.max(0, s.days.length - 1));
    ctx.col.__slotAt = at;
    const days = s.days.slice(at, at + 7);
    const times = [...new Set(days.flatMap((d) => s.byDay.get(d).map((i) => hhmm(i.getAttribute(s.sf.name)))))].sort();
    const head = s.days.length > 7 ? `<div class="dp-calhead"><button type="button" class="dp-icon" data-step="-1" aria-label="Earlier days"${at ? '' : ' disabled'}>${ICON.back}</button><strong>${esc(slotDay(days[0]))} to ${esc(slotDay(days[days.length - 1]))}</strong><button type="button" class="dp-icon dp-flip" data-step="1" aria-label="Later days"${at + 7 < s.days.length ? '' : ' disabled'}>${ICON.back}</button></div>` : '';
    let grid = `<div class="dp-slots" style="--dp-sd:${days.length}" role="grid" aria-label="Times">`;
    grid += days.map((d) => `<div class="dp-slot-h" role="columnheader">${esc(slotDay(d))}</div>`).join('');
    for (const t of times) for (const d of days) {
      const i = s.byDay.get(d).find((x) => hhmm(x.getAttribute(s.sf.name)) === t);
      grid += i ? slotButton(ctx, s, i, d) : '<span class="dp-slot-gap"></span>';
    }
    grid += '</div>';
    html(v, head + grid);
    wireSlots(ctx, v, s);
  };
  VIEWS['slots-agenda'] = (ctx) => {
    hideItems(ctx);
    const s = slotsOf(ctx); if (!s) return;
    const v = vw(ctx, 'dp-vw-slots');
    if (!s.days.length) { html(v, `<p class="dp-empty">${esc(ctx.A('empty') || 'No times left.')}</p>`); return; }
    html(v, s.days.map((d) => `<section class="dp-sday"><h4 class="dp-sday-h">${esc(slotDay(d))}</h4><div class="dp-stimes">${s.byDay.get(d).map((i) => slotButton(ctx, s, i, d)).join('')}</div></section>`).join(''));
    wireSlots(ctx, v, s);
  };

  // ---------------------------------------------------------------- media
  // A file, a sound or a film is a child element of the record: <a field
  // href>, <audio field src>, <video field src>. In a row it is a chip (a
  // sound plays from it); in a detail a drop zone with a Choose button sends
  // the file to the drive, beside the app, and files the element pointing at it.
  const MEDIA_TYPES = ['file', 'audio', 'video'];
  const mediaEl = (item, name) => fieldEl(item, name) || null;
  const mediaSrc = (el) => (el ? el.getAttribute('src') || el.getAttribute('href') || '' : '');
  const fileName = (src) => {
    let s = String(src || '');
    const q = s.match(/[?&]path=([^&]+)/);
    if (q) { try { s = decodeURIComponent(q[1]); } catch (e) { s = q[1]; } }
    s = s.split(/[?#]/)[0];
    try { s = decodeURIComponent(s); } catch (e) { /* as written */ }
    return s.split('/').filter(Boolean).pop() || s;
  };
  // One sound at a time from the rows' play buttons.
  let rowAudio = null; let rowAudioFor = null;
  const rowPlaying = (item) => !!rowAudio && rowAudioFor === item && !rowAudio.paused;
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('.dp-mplay');
    if (!b) return;
    e.stopPropagation();
    const item = b.closest('dp-item');
    const src = item && mediaSrc(mediaEl(item, b.dataset.f));
    if (!src) return;
    if (rowAudio && rowAudioFor === item && !rowAudio.paused) { rowAudio.pause(); schedule(); return; }
    rowAudio?.pause();
    rowAudio = new Audio(src); rowAudioFor = item;
    rowAudio.onended = rowAudio.onpause = () => schedule();
    rowAudio.play().catch(() => toast('This sound could not be played here.'));
    schedule();
  }, true);
  for (const type of MEDIA_TYPES) {
    FIELD_KINDS[type] = {
      html(f, v, item) {
        const src = mediaSrc(mediaEl(item, f.name));
        if (!src) return '';
        const name = fileName(src);
        if (type === 'audio') { const on = rowPlaying(item); return `<button type="button" class="dp-chip dp-mplay" data-f="${esc(f.name)}" aria-pressed="${on}" aria-label="${on ? 'Pause' : 'Play'} ${esc(name)}">${on ? SP_ICON.pause : SP_ICON.play}<span>${esc(name)}</span></button>`; }
        return `<a class="dp-chip dp-fchip" href="${esc(src)}" target="_blank" rel="noopener">${SP_ICON.file}<span>${esc(name)}</span></a>`;
      },
      control(f, id) {
        const what = type === 'audio' ? 'a sound' : type === 'video' ? 'a film' : 'a file';
        const accept = type === 'audio' ? ' accept="audio/*"' : type === 'video' ? ' accept="video/*"' : '';
        return `<label class="dp-wide" for="${id}">${esc(f.label)}</label><div class="dp-dropzone dp-wide" data-f="${esc(f.name)}"><div class="dp-dz-now"></div>`
          + `<div class="dp-dz-row"><span class="dp-dz-say">Drop ${what} here, or</span><label class="dp-btn dp-dz-pick">Choose a file<input id="${id}" type="file" class="dp-vh"${accept}></label></div></div>`;
      },
      sync(el, f, item) {
        el.__item = item;
        if (!el.__w) {
          el.__w = true;
          const take = (file) => { if (file) sendMedia(el, f, type, file); };
          el.querySelector('input[type=file]').onchange = (e) => { take(e.target.files?.[0]); e.target.value = ''; };
          el.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); el.classList.add('marble-dp-dz-over'); } });
          el.addEventListener('dragleave', () => el.classList.remove('marble-dp-dz-over'));
          el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('marble-dp-dz-over'); take(e.dataTransfer?.files?.[0]); });
        }
        if (el.__busy) return;
        const src = mediaSrc(mediaEl(item, f.name));
        const name = fileName(src);
        const now = !src ? '<span class="dp-dz-none">None yet</span>'
          : type === 'video' ? `<video class="dp-dz-video" src="${esc(src)}" controls preload="metadata"></video><span class="dp-dz-name">${esc(name)}</span>`
          : type === 'audio' ? `<audio class="dp-dz-audio" src="${esc(src)}" controls preload="none"></audio><span class="dp-dz-name">${esc(name)}</span>`
          : `<a class="dp-chip dp-fchip" href="${esc(src)}" target="_blank" rel="noopener">${SP_ICON.file}<span>${esc(name)}</span></a>`;
        html(el.querySelector('.dp-dz-now'), now);
        el.querySelector('.dp-dz-say').textContent = src ? 'Drop another here to replace it, or' : `Drop ${type === 'audio' ? 'a sound' : type === 'video' ? 'a film' : 'a file'} here, or`;
      },
    };
  }
  // Marble's upload session: start, send the bytes at the offset the host
  // has, finish. Answers { path, href }. Only inside Marble, which knows the
  // document's path; the file goes into the folder the document is in.
  async function toDrive(file, onProgress) {
    const app = M()?.app;
    if (!app) { const e = new Error('Files are kept by the drive, so adding one works when this page is open in Marble.'); e.noHost = true; throw e; }
    const folder = String(app).includes('/') ? String(app).slice(0, String(app).lastIndexOf('/')) : '';
    const ask = async (url, opt) => {
      const r = await fetch(url, opt);
      let j = {};
      try { j = await r.json(); } catch (e) { j = {}; }
      if (!r.ok && r.status !== 409) throw new Error(j.error || `the drive answered ${r.status}`);
      return j;
    };
    const s = await ask('/drive/uploads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder, name: file.name, bytes: file.size, modified: file.lastModified || null }) });
    let received = +s.received || 0;
    const chunk = Math.max(64 * 1024, +s.chunk || 8 * 1024 * 1024);
    let stuck = 0;
    while (received < file.size) {
      const end = Math.min(file.size, received + chunk);
      const j = await ask(`/drive/uploads/${encodeURIComponent(s.id)}?offset=${received}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file.slice(received, end) });
      const at = Number(j.received);
      if (!Number.isSafeInteger(at) || at < 0) throw new Error('the drive lost count of the bytes');
      stuck = at === received ? stuck + 1 : 0;
      if (stuck > 3) throw new Error('the drive stopped taking the file');
      received = at;
      onProgress?.(received / Math.max(1, file.size));
    }
    const done = await ask(`/drive/uploads/${encodeURIComponent(s.id)}/finish`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    return { path: done.path, href: `/drive/file?path=${encodeURIComponent(done.path)}` };
  }
  async function sendMedia(el, f, type, file) {
    const item = el.__item;
    const say = el.querySelector('.dp-dz-say');
    el.__busy = true;
    say.textContent = `Sending ${file.name}…`;
    try {
      const put = await toDrive(file, (k) => { say.textContent = `Sending ${file.name}: ${Math.round(k * 100)}%`; });
      const fe = mediaEl(item, f.name);
      const attr = fe && fe.localName === 'a' ? 'href' : 'src';
      if (fe) {
        const ops = [{ type: 'setAttr', id: idOf(fe), name: attr, value: put.href }];
        if (fe.localName === 'a') ops.push({ type: 'setText', id: idOf(fe), text: file.name });
        commit(ops);
      } else {
        const tag = { file: 'a', audio: 'audio', video: 'video' }[type];
        const body = tag === 'a' ? `<a data-marble-id="${newId()}" field="${esc(f.name)}" href="${esc(put.href)}">${esc(file.name)}</a>` : `<${tag} data-marble-id="${newId()}" field="${esc(f.name)}" src="${esc(put.href)}" controls></${tag}>`;
        commit([{ type: 'insert', parentId: idOf(item), beforeId: null, html: body }]);
      }
    } catch (e) {
      if (e.noHost) toast(e.message); else toast(`Couldn't send ${file.name}: ${e.message}.`);
    } finally {
      el.__busy = false;
      schedule();
    }
  }
  // In a row, the raw media element gives way to the chip; an <img> written
  // for a sound or a file (the lines spelling's @src) does too.
  COLLECTION_HOOKS.push((ctx) => {
    const media = ctx.fields.filter((f) => MEDIA_TYPES.includes(f.type));
    const code = ctx.fields.filter((f) => f.type === 'code');
    if (!media.length && !code.length) return;
    for (const i of ctx.all) {
      for (const f of media) { const e = mediaEl(i, f.name); if (e) { setA(e, 'data-dp-mediael', ''); setA(e, 'data-dp-show', '0'); } }
      for (const f of code) { const e = fieldEl(i, f.name); if (e) { setA(e, 'data-dp-code', ''); wireCodeInline(e); } }
    }
  });

  // ---------------------------------------------------------------- the player
  // view="player": the stage plays the record whose now toggle is on (one at
  // a time), with play and pause, previous, next and a scrubber; when one
  // ends the next plays. The queue is the collection itself, reordered as a
  // list. Over 720 points the queue sits beside the stage.
  const PLAYERS = new Set(['player', 'player-wide']);
  const mmss = (t) => { if (!isFinite(t) || t < 0) t = 0; const m = Math.floor(t / 60); return `${m}:${String(Math.floor(t % 60)).padStart(2, '0')}`; };
  COLLECTION_HOOKS.push((ctx) => {
    const col = ctx.col;
    const on = PLAYERS.has(ctx.fit);
    if (!on) { if (col.__hadStage) { col.querySelector(':scope > [data-dp-k="stage"]')?.remove(); for (const i of ctx.all) { i.querySelector(':scope > [data-dp-k="qplay"]')?.remove(); setA(i, 'data-dp-now', null); } col.__hadStage = false; } return; }
    col.__hadStage = true;
    const srcF = ctx.byName.get(ctx.A('src-by'));
    const nowF = ctx.byName.get(ctx.A('now-by'));
    if (!srcF) return;
    const queue = ctx.sortBy ? [...ctx.shown].sort((a, b) => (a.__ord ?? 0) - (b.__ord ?? 0)) : ctx.shown;
    let cur = (nowF && queue.find((i) => i.hasAttribute(nowF.name))) || (col.__cur && queue.find((i) => idOf(i) === col.__cur)) || queue[0] || null;
    const stage = ensure(col, 'stage', 'div', 'dp-stage', ctx.bar.nextSibling);
    const P = col.__player || (col.__player = { col });
    Object.assign(P, { queue, cur, srcF, nowF, ctx });
    if (!stage.__built) {
      stage.__built = true;
      stage.setAttribute('role', 'group');
      stage.setAttribute('aria-label', 'Now playing');
      stage.innerHTML = `<div class="dp-stage-media"></div><div class="dp-stage-info"><div class="dp-stage-title"></div><div class="dp-stage-sub"></div></div>`
        + `<input type="range" class="dp-scrub" min="0" max="0" step="0.1" value="0" aria-label="Position">`
        + `<div class="dp-stage-time"><span data-t="cur">0:00</span><span data-t="dur">0:00</span></div>`
        + `<div class="dp-stage-ctl"><button type="button" class="dp-icon" data-p="prev" aria-label="Previous">${SP_ICON.prev}</button><button type="button" class="dp-icon dp-playbtn" data-p="play" aria-label="Play">${SP_ICON.play}</button><button type="button" class="dp-icon" data-p="next" aria-label="Next">${SP_ICON.next}</button></div>`;
      wireStage(P, stage);
    }
    // The media element: one, kept across paints; a sound is heard, a film seen.
    const box = stage.querySelector('.dp-stage-media');
    const tag = srcF.type === 'video' ? 'video' : 'audio';
    let media = box.querySelector(':scope > audio, :scope > video');
    if (!media || media.localName !== tag) {
      media?.remove();
      media = document.createElement(tag);
      media.preload = 'metadata';
      if (tag === 'video') media.playsInline = true;
      box.appendChild(media);
      wireMedia(P, stage, media);
    }
    P.media = media;
    const src = cur ? mediaSrc(mediaEl(cur, srcF.name)) : '';
    const key = cur ? idOf(cur) + '|' + src : '';
    if (P.key !== key) {
      P.key = key;
      if (src) { media.src = src; media.load?.(); } else media.removeAttribute('src');
      if (P.wantPlay && src) media.play().catch(() => { P.wantPlay = false; drawStageState(P, stage); });
    }
    // Artwork: the collection's picture, drawn from the record playing.
    const pic = pictureOf(col);
    const art = ensure(box, 'art', 'div', 'dp-pic dp-stage-art', box.firstChild);
    if (pic && cur && tag === 'audio') drawPicture(art, pic, cur, recSig(cur)); else { html(art, ''); art.__picKey = null; }
    setA(art, 'hidden', pic && cur && tag === 'audio' ? null : '');
    const t = cur ? titleOf(cur) : '';
    const tEl = stage.querySelector('.dp-stage-title');
    if (tEl.textContent !== (t || (cur ? 'Untitled' : 'Nothing to play'))) tEl.textContent = t || (cur ? 'Untitled' : 'Nothing to play');
    const sub = cur ? ctx.show.map((n) => ctx.byName.get(n)).filter((f) => f && f !== srcF && f !== nowF && !isWord(f.type)).map((f) => scalarHTML(f, cur.getAttribute(f.name), cur)).filter(Boolean).join('') : '';
    html(stage.querySelector('.dp-stage-sub'), sub);
    drawStageState(P, stage);
    // The queue: a play mark at the start of each row, the one playing marked.
    for (const i of ctx.all) {
      const b = ensure(i, 'qplay', 'button', 'dp-qplay');
      b.type = 'button';
      const isCur = i === cur;
      setA(i, 'data-dp-now', isCur ? '' : null);
      const playing = isCur && P.media && !P.media.paused;
      const inner = playing ? SP_ICON.pause : SP_ICON.play;
      if (b.__h !== inner) { b.innerHTML = inner; b.__h = inner; }
      b.setAttribute('aria-label', `${playing ? 'Pause' : 'Play'} ${titleOf(i) || ''}`.trim());
      b.onclick = (e) => { e.stopPropagation(); if (i === P.cur && P.media && !P.media.paused) { P.media.pause(); return; } playRecord(P, i); };
      // The now toggle is this play mark; the core's radio for it would say it twice.
      const radio = i.querySelector(':scope > .dp-radio');
      if (radio && nowF && ctx.fields.find((f) => f.type === 'toggle' && f.a?.one !== undefined) === nowF) radio.hidden = true;
    }
  });
  function playRecord(P, item) {
    P.wantPlay = true;
    if (item === P.cur) { P.media?.play().catch(() => { P.wantPlay = false; schedule(); }); schedule(); return; }
    if (P.nowF) { const ops = toggleOps(item, P.nowF); if (!item.hasAttribute(P.nowF.name)) commit(ops); }
    else { P.col.__cur = idOf(item); schedule(); }
  }
  const stepRecord = (P, d) => { const k = P.queue.indexOf(P.cur); return P.queue[k + d] || null; };
  function drawStageState(P, stage) {
    const m = P.media;
    const playing = !!m && !m.paused && !m.ended;
    const pb = stage.querySelector('[data-p="play"]');
    const inner = playing ? SP_ICON.pause : SP_ICON.play;
    if (pb.__h !== inner) { pb.innerHTML = inner; pb.__h = inner; }
    pb.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    pb.disabled = !P.cur;
    stage.querySelector('[data-p="prev"]').disabled = !stepRecord(P, -1) && !(m && m.currentTime > 2);
    stage.querySelector('[data-p="next"]').disabled = !stepRecord(P, 1);
    const sc = stage.querySelector('.dp-scrub');
    const dur = m && isFinite(m.duration) ? m.duration : 0;
    if (document.activeElement !== sc) { sc.max = String(dur || 0); sc.value = String(m ? m.currentTime : 0); }
    sc.disabled = !dur;
    stage.querySelector('[data-t="cur"]').textContent = mmss(m ? m.currentTime : 0);
    stage.querySelector('[data-t="dur"]').textContent = mmss(dur);
  }
  function wireStage(P, stage) {
    stage.addEventListener('click', (e) => {
      const b = e.target.closest('[data-p]');
      if (!b || b.disabled) return;
      const m = P.media;
      if (b.dataset.p === 'play') { if (m && !m.paused) { P.wantPlay = false; m.pause(); } else if (P.cur) playRecord(P, P.cur); }
      if (b.dataset.p === 'next') { const n = stepRecord(P, 1); if (n) { P.wantPlay = P.wantPlay || (m && !m.paused); playRecord(P, n); } }
      if (b.dataset.p === 'prev') {
        if (m && m.currentTime > 2) { m.currentTime = 0; drawStageState(P, stage); return; }
        const n = stepRecord(P, -1); if (n) { P.wantPlay = P.wantPlay || (m && !m.paused); playRecord(P, n); }
      }
    });
    const sc = stage.querySelector('.dp-scrub');
    sc.addEventListener('input', () => { if (P.media && isFinite(P.media.duration)) { P.media.currentTime = +sc.value; stage.querySelector('[data-t="cur"]').textContent = mmss(+sc.value); } });
  }
  function wireMedia(P, stage, media) {
    const redraw = () => drawStageState(P, stage);
    for (const ev of ['timeupdate', 'loadedmetadata', 'durationchange', 'seeked']) media.addEventListener(ev, redraw);
    media.addEventListener('play', () => { P.wantPlay = true; schedule(); });
    media.addEventListener('pause', () => { if (!media.ended) P.wantPlay = false; schedule(); });
    // When one ends the next plays: the now toggle moves to it, one step.
    media.addEventListener('ended', () => {
      const n = stepRecord(P, 1);
      if (n) { P.wantPlay = true; playRecord(P, n); } else { P.wantPlay = false; schedule(); }
    });
  }
  // Space plays and pauses the player in front of the person.
  document.addEventListener('keydown', (e) => {
    if (e.key !== ' ' || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input,textarea,select,button,a,[contenteditable]')) return;
    const col = document.querySelector('dp-collection[data-dp-fit="player"], dp-collection[data-dp-fit="player-wide"]');
    const P = col?.__player;
    if (!P?.media || !P.cur) return;
    e.preventDefault();
    if (!P.media.paused) { P.wantPlay = false; P.media.pause(); } else playRecord(P, P.cur);
  });

  // ---------------------------------------------------------------- code
  // type="code": words in a monospace editor with line numbers, Tab indenting
  // two spaces; filed with setText like other words. A row shows the first line.
  const codeTab = (e, insert) => {
    if (e.key !== 'Tab' || e.metaKey || e.ctrlKey || e.altKey) return false;
    e.preventDefault();
    insert(e.shiftKey);
    return true;
  };
  function wireCodeInline(fe) {
    if (fe.__dpCode) return;
    fe.__dpCode = true;
    fe.setAttribute('spellcheck', 'false');
    fe.addEventListener('keydown', (e) => {
      if (fe.getAttribute('contenteditable') === null) return;
      codeTab(e, (back) => { if (!back) document.execCommand('insertText', false, '  '); });
    });
  }
  // In a form the value is the field's own value attribute; the core draws
  // the control, and these fill and file it.
  PAINTERS.push({ sel: 'dp-form dp-field[type="place"], dp-form dp-field[type="code"]', paint(fe) {
    if (fe.closest('dp-collection')) return;
    const c = [...fe.children].find((x) => x.dataset?.dpK === 'ctl');
    if (!c) return;
    const v = fe.getAttribute('value') || '';
    if (fe.getAttribute('type') === 'place') {
      const ins = c.querySelectorAll('input[data-ll]');
      if (!c.__w) {
        c.__w = true;
        const file = () => { const a = ins[0].value.trim(), b = ins[1].value.trim(); const nv = a === '' && b === '' ? null : parsePlace(a + ',' + b) ? `${+a},${+b}` : undefined; if (nv !== undefined && nv !== fe.getAttribute('value')) setAttr(fe, 'value', nv); };
        for (const i of ins) i.addEventListener('change', file);
      }
      const p = parsePlace(v);
      if (!c.contains(document.activeElement)) { ins[0].value = p ? String(p[0]) : ''; ins[1].value = p ? String(p[1]) : ''; }
      return;
    }
    const ta = c.querySelector('textarea'); const gut = c.querySelector('.dp-gutter');
    const lines = () => { const n = Math.max(1, ta.value.split('\n').length); if (gut.__n !== n) { gut.__n = n; gut.textContent = Array.from({ length: n }, (_, k) => k + 1).join('\n'); } ta.rows = clamp(n, 4, 24); };
    if (!c.__w) {
      c.__w = true;
      let timer = null;
      const file = () => { if (ta.value !== (fe.getAttribute('value') || '')) setAttr(fe, 'value', ta.value); };
      ta.addEventListener('input', () => { lines(); clearTimeout(timer); timer = setTimeout(file, 900); });
      ta.addEventListener('blur', () => { clearTimeout(timer); file(); });
      ta.addEventListener('scroll', () => { gut.scrollTop = ta.scrollTop; });
      ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') { ta.blur(); return; } codeTab(e, (back) => { if (!back) { ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); } }); });
    }
    if (document.activeElement !== ta && ta.value !== v) ta.value = v;
    lines();
  } });
  FIELD_KINDS.code = {
    control(f, id) {
      return `<label class="dp-wide" for="${id}">${esc(f.label)}${f.a?.lang ? ` <span class="dp-flab">${esc(f.a.lang)}</span>` : ''}</label>`
        + `<div class="dp-code dp-wide" data-f="${esc(f.name)}"><pre class="dp-gutter" aria-hidden="true">1</pre>`
        + `<textarea id="${id}" class="dp-codein" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off" rows="4"${f.a?.lang ? ` lang="${esc(f.a.lang)}"` : ''}></textarea></div>`;
    },
    sync(el, f, item) {
      el.__item = item;
      const ta = el.querySelector('textarea');
      const gut = el.querySelector('.dp-gutter');
      const lines = () => {
        const n = Math.max(1, ta.value.split('\n').length);
        if (gut.__n !== n) { gut.__n = n; gut.textContent = Array.from({ length: n }, (_, k) => k + 1).join('\n'); }
        ta.rows = clamp(n, 4, 24);
        gut.scrollTop = ta.scrollTop;
      };
      if (!el.__w) {
        el.__w = true;
        let before = null; let timer = null;
        const file = () => {
          const it = el.__item; const now = ta.value;
          const fe = fieldEl(it, f.name);
          const was = fe ? fe.textContent : '';
          if (now === was) return;
          if (fe) commit([{ type: 'setText', id: idOf(fe), text: now }], { undo: [{ type: 'setText', id: idOf(fe), text: before ?? was }] });
          else commit([{ type: 'insert', parentId: idOf(it), beforeId: null, html: `<pre data-marble-id="${newId()}" field="${esc(f.name)}">${esc(now)}</pre>` }]);
          before = now;
        };
        ta.addEventListener('focus', () => { before = fieldEl(el.__item, f.name)?.textContent ?? ''; });
        ta.addEventListener('input', () => { lines(); clearTimeout(timer); timer = setTimeout(file, 900); });
        ta.addEventListener('blur', () => { clearTimeout(timer); file(); before = null; });
        ta.addEventListener('scroll', () => { gut.scrollTop = ta.scrollTop; });
        ta.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') { ta.blur(); return; }
          codeTab(e, (back) => {
            const s = ta.selectionStart, en = ta.selectionEnd;
            if (back) {
              const ls = ta.value.lastIndexOf('\n', s - 1) + 1;
              const cut = ta.value.slice(ls, ls + 2).match(/^ {1,2}/)?.[0].length || 0;
              if (cut) { ta.setRangeText('', ls, ls + cut, 'preserve'); ta.selectionStart = ta.selectionEnd = Math.max(ls, s - cut); }
            } else ta.setRangeText('  ', s, en, 'end');
            ta.dispatchEvent(new Event('input'));
          });
        });
      }
      if (document.activeElement !== ta) { const fe = fieldEl(item, f.name); const v = fe ? fe.textContent.replace(/^\n/, '') : ''; if (ta.value !== v) ta.value = v; }
      lines();
    },
  };
})();

  // ---------------------------------------------------------------- kit/23/views.js
/* DPML 2.3, the views group: compare and graph; and what 2.3 adds to the
   timeline (dependencies, numbers, a resizable end, a context strip, the
   strip under a chart too), to one at a time (stories) and to the thread
   (replies, resolving, comments anchored to records or blocks, reactions,
   an agent run per message, suggestion chips). Inlined into the kit's
   closure by kit/build.mjs; its names live in this function so they never
   meet another module's. Everything drawn is transient; every gesture is an
   op, and the file is the state. */
(() => {
  pageOnlyAdd('data-dp-reply', 'data-dp-folded', 'data-dp-threads', 'data-dp-story', 'data-dp-coverfill', 'data-dp-paused');
  WATCH.push('dp-suggest');

  const ICON3 = {
    bubble: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 4h11a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5H9.5L6 16.2v-2.7H4.5A1.5 1.5 0 0 1 3 12V5.5A1.5 1.5 0 0 1 4.5 4Z"/></svg>',
    bubblePlus: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4h11a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5H9.5L6 16.2v-2.7H4.5A1.5 1.5 0 0 1 3 12V5.5A1.5 1.5 0 0 1 4.5 4Z"/><path d="M10 6.4v4.6M7.7 8.7h4.6"/></svg>',
    reply: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5 4 9l4 4"/><path d="M4.5 9H11a4.5 4.5 0 0 1 4.5 4.5V15"/></svg>',
    pause: '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><rect x="5.5" y="4.5" width="3" height="11" rx="1"/><rect x="11.5" y="4.5" width="3" height="11" rx="1"/></svg>',
    play: '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M6.5 4.7v10.6a.7.7 0 0 0 1.05.6l8.5-5.3a.7.7 0 0 0 0-1.2l-8.5-5.3a.7.7 0 0 0-1.05.6Z"/></svg>',
    x: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6.5 6.5l7 7M13.5 6.5l-7 7"/></svg>',
    react: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="6.75"/><path d="M7.4 11.6c.7.9 1.6 1.3 2.6 1.3s1.9-.4 2.6-1.3"/><circle cx="7.8" cy="8.3" r=".4" fill="currentColor"/><circle cx="12.2" cy="8.3" r=".4" fill="currentColor"/></svg>',
  };
  const p2 = (n) => String(n).padStart(2, '0');
  const itemSel = (K, it) => `${K} > dp-item[${M()?.id?.(it) ? `data-marble-id="${M().id(it)}"` : `data-dp-tmp="${idOf(it)}"`}]`;
  const snip = (s, n = 48) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
  const nameOf = (it) => titleOf(it) || labelOf(it) || '—';
  const refocus = (root, sel) => requestAnimationFrame(() => requestAnimationFrame(() => root.querySelector(sel)?.focus()));
  // A finger holds before it drags; once held, the page must not scroll.
  let held = false;
  window.addEventListener('touchmove', (e) => { if (held) e.preventDefault(); }, { passive: false });
  // A press that must wait 400 ms on touch, and goes at once with a pointer.
  function pressDrag(e, { move, up, cancel }) {
    const touch = e.pointerType === 'touch';
    const st = { armed: !touch, live: false, x0: e.clientX, y0: e.clientY };
    if (touch) st.timer = setTimeout(() => { st.armed = true; held = true; navigator.vibrate?.(8); }, 400);
    const end = () => { clearTimeout(st.timer); held = false; removeEventListener('pointermove', mv); removeEventListener('pointerup', fin); removeEventListener('pointercancel', no); };
    const mv = (ev) => {
      const dist = Math.hypot(ev.clientX - st.x0, ev.clientY - st.y0);
      if (!st.armed) { if (dist > 8) { end(); cancel?.(); } return; }
      if (!st.live && dist < 4) return;
      st.live = true;
      move(ev, ev.clientX - st.x0, ev.clientY - st.y0);
    };
    const fin = (ev) => { end(); up(ev, st.live, ev.clientX - st.x0, ev.clientY - st.y0); };
    const no = () => { end(); cancel?.(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', fin); addEventListener('pointercancel', no);
    return st;
  }

  // ================================================================ compare
  // Picked records as columns, the fields `show` names as rows, the rows
  // whose values differ marked. Under its need, one record at a time.
  VIEW_FITS.add('compare'); VIEW_FITS.add('compare-one');
  const NONE = '<span class="dp-cmp-none">–</span>';
  function cmpColumns(ctx) {
    const raw = ctx.col.getAttribute('picked');
    if (raw !== null) {
      const out = [];
      for (const k of raw.split(/\s+/).filter(Boolean)) { const it = findByKey(ctx.col, k); if (it && !out.includes(it)) out.push(it); }
      return out;
    }
    return ctx.shown.slice(0, Math.max(1, parseInt(ctx.A('limit'), 10) || 3));
  }
  // A cell: what it shows, and the plain value two cells are compared by.
  function cmpCell(f, item) {
    if (isWord(f.type)) { const fe = fieldEl(item, f.name); const t = fe ? text(fe) : ''; return { key: t, html: t ? esc(t) : NONE }; }
    if (f.type === 'image') { const im = fieldEl(item, f.name); const src = im?.getAttribute('src') || ''; return { key: src, html: src ? `<img class="dp-cmp-img" src="${esc(src)}" alt="${esc(im.getAttribute('alt') || '')}">` : NONE }; }
    if (MEDIA.has(f.type)) { const fe = fieldEl(item, f.name); const src = fe?.getAttribute('src') || fe?.getAttribute('href') || ''; return { key: src, html: src ? esc(text(fe) || src.split('/').pop()) : NONE }; }
    let v = f.a?.calc !== undefined ? fieldValue(item, f) : f.type === 'toggle' ? item.hasAttribute(f.name) : item.getAttribute(f.name);
    if (v && typeof v === 'object' && 'iso' in v) v = v.iso;
    if (f.type === 'toggle') return { key: v ? '1' : '0', html: v ? `<span class="dp-cmp-yes" role="img" aria-label="Yes">${ICON.check}</span>` : '<span class="dp-cmp-none" role="img" aria-label="No">–</span>' };
    if (v === null || v === undefined || v === '' || (typeof v === 'number' && isNaN(v))) return { key: '', html: NONE };
    if (f.type === 'money') return { key: String(+v), html: `<span class="dp-num">${esc(formatValue(+v, 'money', f.currency))}</span>` };
    if (['number', 'range'].includes(f.type) || typeof v === 'number') return { key: String(+v), html: `<span class="dp-num">${esc(formatValue(+v, 'number'))}</span>` };
    if (f.a?.calc !== undefined) return { key: String(v), html: esc(f.type === 'date' || f.type === 'datetime' ? fmtDate(String(v).slice(0, 10)) : String(v)) };
    if (f.type === 'ref' || f.type === 'refs') {
      const c = refCol(f); const ks = String(v).split(/\s+/).filter(Boolean);
      return { key: ks.join(' '), html: ks.map((k) => { const r = c && findByKey(c, k); return `<span class="dp-chip dp-ref">${esc(r ? labelOf(r) : k)}</span>`; }).join('') };
    }
    return { key: String(v), html: scalarHTML(f, String(v), item) || NONE };
  }
  function paintCompare(ctx) {
    hideItems(ctx);
    const col = ctx.col;
    const cols = cmpColumns(ctx);
    // The room it needs counts the columns it draws (vocab: 140 + 170 each).
    const fit = fitFor('collection', 'view', 'compare', ctx.w, { picked: Math.max(1, cols.length) });
    setA(col, 'data-dp-fit', fit);
    const oneF = ctx.fields.find((f) => f.type === 'toggle' && f.a?.one !== undefined && f.a?.calc === undefined);
    const rowFs = (ctx.show.length ? ctx.show.map((n) => ctx.byName.get(n)) : ctx.fields).filter((f) => f && f !== ctx.title && f !== oneF && f.type !== 'records');
    const cells = rowFs.map((f) => cols.map((it) => cmpCell(f, it)));
    const differs = rowFs.map((f, r) => cols.length > 1 && new Set(cells[r].map((c) => c.key)).size > 1);
    const anyDiff = differs.some(Boolean);
    const left = ctx.all.filter((i) => !cols.includes(i) && !i.hasAttribute('data-dp-derived'));
    const addSel = left.length ? `<select class="dp-pick dp-cmp-add" data-add aria-label="Add to compare"><option value="">Add to compare</option>${left.map((i) => `<option value="${esc(keyOf(i))}">${esc(nameOf(i))}</option>`).join('')}</select>` : '';
    const on = (it) => !!oneF && it.hasAttribute(oneF.name);
    const head = (it) => {
      const t = nameOf(it);
      return `<div class="dp-cmp-h"><button type="button" class="dp-cmp-t" data-open="${esc(idOf(it))}">${esc(t)}</button><button type="button" class="dp-icon dp-cmp-x" data-out="${esc(keyOf(it))}" aria-label="Take ${esc(t)} out of the comparison">${ICON3.x}</button></div>`
        + (oneF ? `<button type="button" class="${on(it) ? 'dp-add' : 'dp-btn'} dp-cmp-one" data-one="${esc(idOf(it))}" aria-pressed="${on(it)}">${on(it) ? ICON.check + esc(oneF.label) : 'Choose'}</button>` : '');
    };
    // With no records at all the collection's own empty words say it.
    const empty = ctx.all.length ? '<p class="dp-empty">Nothing to compare yet.</p>' : '';
    let h;
    if (fit === 'compare') {
      h = (addSel ? `<div class="dp-cmp-tools">${addSel}</div>` : '') + (!cols.length ? empty
        : `<table class="dp-cmp"><colgroup><col class="dp-cmp-lc">${cols.map(() => '<col>').join('')}</colgroup>`
        + `<thead><tr><td class="dp-cmp-key">${anyDiff ? '<span><i class="dp-cmp-dot"></i>Differs</span>' : ''}</td>${cols.map((it) => `<th scope="col"${on(it) ? ' class="dp-cmp-on"' : ''}>${head(it)}</th>`).join('')}</tr></thead>`
        + `<tbody>${rowFs.map((f, r) => `<tr${differs[r] ? ' class="dp-diff"' : ''}><th scope="row">${differs[r] ? '<i class="dp-cmp-dot" aria-hidden="true"></i>' : ''}${esc(f.label)}${differs[r] ? '<span class="dp-vh">, differs</span>' : ''}</th>${cells[r].map((c, ci) => `<td${on(cols[ci]) ? ' class="dp-cmp-on"' : ''}>${c.html}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    } else {
      const at = cols.find((it) => keyOf(it) === col.__cmpAt) || cols.find(on) || cols[0] || null;
      col.__cmpAt = at ? keyOf(at) : null;
      const ai = cols.indexOf(at);
      const labels = cols.map(nameOf);
      const need = labels.reduce((t, l) => t + l.length * 7.6 + 30, 8);
      const nav = cols.length < 2 ? '' : need <= ctx.w
        ? `<div class="dp-seg dp-cmp-nav" role="group" aria-label="Showing">${cols.map((it, i) => `<button type="button" data-at="${esc(keyOf(it))}" aria-pressed="${it === at}">${esc(labels[i])}</button>`).join('')}</div>`
        : `<select class="dp-pick dp-cmp-nav" data-at aria-label="Showing">${cols.map((it, i) => `<option value="${esc(keyOf(it))}"${it === at ? ' selected' : ''}>${esc(labels[i])}</option>`).join('')}</select>`;
      h = (nav || addSel ? `<div class="dp-cmp-tools">${nav}${addSel}</div>` : '') + (!at ? empty
        : `<div class="dp-cmp1${on(at) ? ' dp-cmp-on' : ''}" data-swipe>${head(at)}${anyDiff ? '<p class="dp-cmp-key"><i class="dp-cmp-dot"></i>Differs from the others</p>' : ''}`
        + `<dl>${rowFs.map((f, r) => `<div${differs[r] ? ' class="dp-diff"' : ''}><dt>${differs[r] ? '<i class="dp-cmp-dot" aria-hidden="true"></i>' : ''}${esc(f.label)}${differs[r] ? '<span class="dp-vh">, differs</span>' : ''}</dt><dd>${cells[r][ai].html}</dd></div>`).join('')}</dl></div>`);
    }
    const v = vw(ctx, 'dp-vw-cmp');
    html(v, h);
    const keys = cols.map(keyOf);
    const pick = (next) => setAttr(col, 'picked', next.join(' '), { look: true });
    const step = (d) => { const i = keys.indexOf(col.__cmpAt); const n = keys[i + d]; if (n) { col.__cmpAt = n; schedule(); } };
    v.onclick = (e) => {
      const out = e.target.closest('[data-out]'); if (out) { pick(keys.filter((k) => k !== out.dataset.out)); return; }
      const one = e.target.closest('[data-one]'); if (one && oneF) { const it = byId(one.dataset.one); if (it) commit(toggleOps(it, oneF)); return; }
      const o = e.target.closest('[data-open]'); if (o) { openOrNothing(ctx, byId(o.dataset.open)); return; }
      const at = e.target.closest('button[data-at]'); if (at) { col.__cmpAt = at.dataset.at; schedule(); }
    };
    v.onchange = (e) => {
      const s = e.target;
      if (s.matches('select[data-add]') && s.value) pick([...keys, s.value]);
      else if (s.matches('select[data-at]')) { col.__cmpAt = s.value; schedule(); }
    };
    v.onkeydown = (e) => { if (fit === 'compare-one' && e.target.closest('[data-swipe]') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); } };
    // A finger swipes between records, as a phone pages.
    v.onpointerdown = (e) => {
      if (fit !== 'compare-one' || e.pointerType !== 'touch' || !e.target.closest('[data-swipe]')) return;
      const x0 = e.clientX, y0 = e.clientY;
      const up = (ev) => { removeEventListener('pointerup', up); const dx = ev.clientX - x0, dy = ev.clientY - y0; if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) step(dx < 0 ? 1 : -1); };
      addEventListener('pointerup', up);
    };
  }
  VIEWS.compare = paintCompare;
  VIEWS['compare-one'] = paintCompare;

  // ================================================================ graph
  // Records as cards, links-by as curves between them: laid out in layers by
  // their links (longest path from the roots), or where x-by and y-by put
  // them. Drag from a card's dot onto another card to link them.
  VIEW_FITS.add('graph'); VIEW_FITS.add('graph-list');
  const linkField = (ctx) => { const f = ctx.byName.get(ctx.A('links-by') || ''); return f && (f.type === 'ref' || f.type === 'refs') ? f : null; };
  const linksOf = (it, lf) => (it.getAttribute(lf.name) || '').split(/\s+/).filter(Boolean);
  // A refs field keeps the whole list; a ref keeps the one it points at.
  const linkOps = (it, lf, keys) => { const ks = [...new Set(keys)]; return [{ type: 'setAttr', id: idOf(it), name: lf.name, value: ks.length ? (lf.type === 'refs' ? ks.join(' ') : ks[ks.length - 1]) : null }]; };
  function graphModel(ctx, lf) {
    const nodes = ctx.shown;
    const byKey = new Map();
    for (const n of nodes) { byKey.set(keyOf(n), n); const mid = M()?.id?.(n); if (mid) byKey.set(mid, n); }
    const edges = [];
    for (const a of nodes) for (const k of linksOf(a, lf)) { const b = byKey.get(k); if (b && b !== a && !edges.some(([x, y]) => x === a && y === b)) edges.push([a, b, k]); }
    return { nodes, byKey, edges };
  }
  function graphLayout(ctx, nodes, edges) {
    const preds = new Map(nodes.map((n) => [n, []]));
    for (const [a, b] of edges) preds.get(b).push(a);
    // Longest path from the roots; a loop is cut where it closes.
    const layer = new Map(); const state = new Map();
    const depth = (n) => {
      if (state.get(n) === 2) return layer.get(n);
      if (state.get(n) === 1) return -1;
      state.set(n, 1);
      let d = 0;
      for (const p of preds.get(n)) { const x = depth(p); if (x >= 0) d = Math.max(d, x + 1); }
      state.set(n, 2); layer.set(n, d);
      return d;
    };
    nodes.forEach(depth);
    const L = nodes.length ? Math.max(...layer.values()) + 1 : 1;
    const byLayer = Array.from({ length: L }, () => []);
    for (const n of nodes) byLayer[layer.get(n)].push(n);
    // One pass of barycentres: a card sits level with what leads to it.
    const at = new Map();
    byLayer.forEach((ns) => ns.forEach((n, j) => at.set(n, j)));
    for (let l = 1; l < L; l++) {
      const bc = new Map(byLayer[l].map((n) => { const ps = preds.get(n); return [n, ps.length ? ps.reduce((t, p) => t + at.get(p), 0) / ps.length : at.get(n)]; }));
      byLayer[l].sort((a, b) => bc.get(a) - bc.get(b) || at.get(a) - at.get(b));
      byLayer[l].forEach((n, j) => at.set(n, j));
    }
    const W = Math.max(280, ctx.w), NH = 58, PAD = 8;
    const maxN = Math.max(1, ...byLayer.map((x) => x.length));
    const pos = new Map();
    let mode = 'lr', NW = Math.min(196, Math.floor((W - PAD * 2 - (L - 1) * 56) / L)), H;
    if (NW >= 120) {
      const gx = L > 1 ? Math.min(110, (W - PAD * 2 - L * NW) / (L - 1)) : 0; const gy = 18;
      byLayer.forEach((ns, l) => ns.forEach((n, j) => pos.set(n, { x: PAD + l * (NW + gx), y: PAD + ((maxN - ns.length) * (NH + gy)) / 2 + j * (NH + gy) })));
      H = PAD * 2 + maxN * (NH + gy) - gy;
    } else {
      // Too many layers across: they run down the page instead.
      mode = 'tb';
      const gx = 16, gy = 44;
      NW = Math.max(96, Math.min(196, Math.floor((W - PAD * 2 - (maxN - 1) * gx) / maxN)));
      byLayer.forEach((ns, l) => { const rowW = ns.length * NW + (ns.length - 1) * gx; ns.forEach((n, j) => pos.set(n, { x: PAD + Math.max(0, (W - PAD * 2 - rowW) / 2) + j * (NW + gx), y: PAD + l * (NH + gy) })); });
      H = PAD * 2 + L * (NH + gy) - gy;
    }
    // Placed by the file: x-by and y-by, in points; a record with no place yet
    // keeps the place the layers give it until it is dragged.
    const fx = ctx.byName.get(ctx.A('x-by') || ''), fy = ctx.byName.get(ctx.A('y-by') || '');
    let scale = 1;
    if (fx && fy) {
      const has = (n) => n.getAttribute(fx.name) !== null && n.getAttribute(fx.name) !== '' && n.getAttribute(fy.name) !== null && n.getAttribute(fy.name) !== '';
      let ext = 0;
      for (const n of nodes) if (has(n)) ext = Math.max(ext, +n.getAttribute(fx.name) + NW);
      scale = ext > W - PAD ? (W - PAD) / ext : 1;
      for (const n of nodes) if (has(n)) pos.set(n, { x: Math.min(W - NW - 2, Math.max(0, +n.getAttribute(fx.name) * scale)), y: Math.max(0, +n.getAttribute(fy.name) * scale) });
      for (const n of nodes) H = Math.max(H, pos.get(n).y + NH + PAD);
    }
    return { pos, NW, NH, W, H, mode, scale, fx: fx && fy ? fx : null, fy: fx && fy ? fy : null };
  }
  // A curve from one card's dot to the next card's edge. When the plain curve
  // would run under another card (an edge that skips a layer), it bends round
  // the side of the cards in its way.
  const edgePath = (p, q, g, rects = null) => {
    const tb = g.mode === 'tb';
    const x1 = tb ? p.x + g.NW / 2 : p.x + g.NW, y1 = tb ? p.y + g.NH : p.y + g.NH / 2;
    const x2 = tb ? q.x + g.NW / 2 : q.x - 3, y2 = tb ? q.y - 3 : q.y + g.NH / 2;
    const c = Math.max(tb ? 24 : 30, (tb ? Math.abs(y2 - y1) : Math.abs(x2 - x1)) / 2);
    const f = (n) => n.toFixed(1);
    const c1 = tb ? [x1, y1 + c] : [x1 + c, y1], c2 = tb ? [x2, y2 - c] : [x2 - c, y2];
    const plain = { d: `M${f(x1)},${f(y1)} C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(x2)},${f(y2)}`, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
    if (!rects) return plain;
    const pt = (t) => { const u = 1 - t; return [u * u * u * x1 + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * x2, u * u * u * y1 + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * y2]; };
    const hit = rects.filter((r) => { for (let t = 0.1; t < 0.95; t += 0.1) { const [x, y] = pt(t); if (x > r.x - 6 && x < r.x + g.NW + 6 && y > r.y - 6 && y < r.y + g.NH + 6) return true; } return false; });
    if (!hit.length) return plain;
    const bx0 = Math.min(...hit.map((r) => r.x)) - 16, bx1 = Math.max(...hit.map((r) => r.x + g.NW)) + 16;
    const by0 = Math.min(...hit.map((r) => r.y)) - 16, by1 = Math.max(...hit.map((r) => r.y + g.NH)) + 16;
    let wx, wy;
    if (tb) { wy = (y1 + y2) / 2; const left = x1 <= (bx0 + bx1) / 2; wx = left ? bx0 : bx1; if (wx < 4 || wx > g.W - 4) wx = left ? bx1 : bx0; if (wx < 4 || wx > g.W - 4) return plain; }
    else { wx = (x1 + x2) / 2; const up = y1 <= (by0 + by1) / 2; wy = up ? by0 : by1; if (wy < 4) wy = by1; }
    const k = c * 0.8;
    const d = tb ? `M${f(x1)},${f(y1)} C${f(x1)},${f(y1 + k)} ${f(wx)},${f(wy - k)} ${f(wx)},${f(wy)} S${f(x2)},${f(y2 - k)} ${f(x2)},${f(y2)}`
      : `M${f(x1)},${f(y1)} C${f(x1 + k)},${f(y1)} ${f(wx - k)},${f(wy)} ${f(wx)},${f(wy)} S${f(x2 - k)},${f(y2)} ${f(x2)},${f(y2)}`;
    return { d, mx: wx, my: wy };
  };
  const arrowDef = (id) => `<marker id="${id}" viewBox="0 0 8 8" refX="7" refY="4" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,.6 7.4,4 0,7.4Z"/></marker>`;
  const edgeId = (a, k) => `${idOf(a)}|${k}`;
  function linkPicker(n, lf, nodes, cls = '') {
    const now = linksOf(n, lf);
    const opts = nodes.filter((m) => m !== n && !now.includes(keyOf(m)) && !now.includes(M()?.id?.(m)));
    return opts.length ? `<select class="dp-pick${cls}" data-link="${esc(idOf(n))}" aria-label="Add a link from ${esc(nameOf(n))}"><option value="">Add a link</option>${opts.map((m) => `<option value="${esc(keyOf(m))}">${esc(nameOf(m))}</option>`).join('')}</select>` : '';
  }
  function linkChips(n, lf, byKey) {
    return linksOf(n, lf).map((k) => { const r = byKey.get(k); const t = r ? nameOf(r) : k; return `<span class="dp-chip dp-ref">${esc(t)}<button type="button" class="dp-unchip" data-unlink-k="${esc(k)}" data-from="${esc(idOf(n))}" aria-label="Remove the link to ${esc(t)}">${ICON3.x}</button></span>`; }).join('');
  }
  function unlink(from, lf, k) { if (from) commit(linkOps(from, lf, linksOf(from, lf).filter((x) => x !== k))); }
  function addLink(from, lf, k) { if (from && k && !linksOf(from, lf).includes(k)) commit(linkOps(from, lf, [...linksOf(from, lf), k])); }
  VIEWS.graph = (ctx) => {
    hideItems(ctx);
    const lf = linkField(ctx);
    const v = vw(ctx, 'dp-vw-graph');
    if (!lf) { html(v, ''); return; }
    const col = ctx.col;
    const { nodes, byKey, edges } = graphModel(ctx, lf);
    if (!nodes.length) { html(v, ctx.A('empty') ? `<p class="dp-empty">${esc(ctx.A('empty'))}</p>` : ''); return; }
    const g = graphLayout(ctx, nodes, edges);
    let sel = col.__gsel || '';
    const selNode = sel.startsWith('n:') ? nodes.find((n) => idOf(n) === sel.slice(2)) : null;
    const selEdge = sel.startsWith('e:') ? edges.find(([a, , k]) => edgeId(a, k) === sel.slice(2)) : null;
    if (!selNode && !selEdge) sel = col.__gsel = '';
    const mk = `dpga-${col.dataset.dpKey}`;
    const openId = ctx.od?.getAttribute('open');
    const metaFs = ctx.show.map((n) => ctx.byName.get(n)).filter((f) => f && f !== ctx.title && f !== lf && f !== g.fx && f !== g.fy && !isWord(f.type));
    let unlinkBtn = '';
    const edgeHTML = edges.map(([a, b, k]) => {
      const e = edgePath(g.pos.get(a), g.pos.get(b), g, nodes.filter((n) => n !== a && n !== b).map((n) => g.pos.get(n))); const id = edgeId(a, k); const on = sel === 'e:' + id;
      if (on) unlinkBtn = `<button type="button" class="dp-btn dp-gx" data-unlink style="left:${e.mx.toFixed(1)}px;top:${e.my.toFixed(1)}px">Remove link</button>`;
      return `<g class="dp-gedge${on ? ' dp-sel' : ''}" data-edge="${esc(id)}"><path class="dp-ghit" d="${e.d}"/><path class="dp-gline" d="${e.d}" marker-end="url(#${mk}${on ? 's' : ''})"/></g>`;
    }).join('');
    const nodeHTML = nodes.map((n) => {
      const p = g.pos.get(n); const id = idOf(n); const t = nameOf(n);
      const meta = metaFs.map((f) => scalarHTML(f, n.getAttribute(f.name), n)).filter(Boolean).join('');
      const outs = linksOf(n, lf).map((k) => byKey.get(k)).filter(Boolean).map(nameOf);
      return `<div class="dp-gnode${sel === 'n:' + id ? ' dp-sel' : ''}${openId && openId === id ? ' marble-open' : ''}" data-node="${esc(id)}" tabindex="0" role="button" aria-label="${esc(t)}${outs.length ? ', ' + esc(lf.label.toLowerCase()) + ' ' + esc(outs.join(', ')) : ''}" style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;width:${g.NW}px;height:${g.NH}px"><span class="dp-gt">${esc(t)}</span>${meta ? `<span class="dp-meta">${meta}</span>` : ''}<span class="dp-gport" data-port aria-hidden="true"></span></div>`;
    }).join('');
    let tools;
    if (selNode) tools = `<span class="dp-gtl"><strong>${esc(nameOf(selNode))}</strong> ${esc(lf.label.toLowerCase())}</span>${linkChips(selNode, lf, byKey)}${linkPicker(selNode, lf, nodes)}`;
    else if (selEdge) tools = `<span class="dp-gtl">From <strong>${esc(nameOf(selEdge[0]))}</strong> to <strong>${esc(nameOf(selEdge[1]))}</strong></span>`;
    else tools = `<span class="dp-gtl dp-ghint"><span class="dp-hint-ptr">Drag from the dot on a card onto another card to link them.</span><span class="dp-hint-touch">Hold the dot on a card, then drag onto another card to link them.</span></span>`;
    html(v, `<div class="dp-gplane dp-g-${g.mode}${g.fx ? ' dp-g-placed' : ''}" style="height:${Math.ceil(g.H)}px" tabindex="-1" aria-label="${esc(ctx.A('label') || 'Graph')}"><svg class="dp-gedges" width="${g.W}" height="${Math.ceil(g.H)}" aria-hidden="true"><defs>${arrowDef(mk)}${arrowDef(mk + 's')}</defs>${edgeHTML}<path class="dp-gtemp" d=""/></svg>${nodeHTML}${unlinkBtn}</div><div class="dp-gtools">${tools}</div>`);
    v.__g = { ...g, lf, edges, nodes };
    const plane = v.querySelector('.dp-gplane');
    const choose = (s) => { col.__gsel = s; schedule(); };
    v.onclick = (e) => {
      if (v.__dragged) return;
      if (e.target.closest('[data-unlink]')) { if (selEdge) { col.__gsel = ''; unlink(selEdge[0], lf, selEdge[2]); } return; }
      const u = e.target.closest('[data-unlink-k]'); if (u) { unlink(byId(u.dataset.from), lf, u.dataset.unlinkK); return; }
      if (e.target.closest('select')) return;
      const ge = e.target.closest('.dp-gedge'); if (ge) { choose('e:' + ge.dataset.edge); refocus(v, '.dp-gplane'); return; }
      const n = e.target.closest('.dp-gnode');
      if (n) { choose('n:' + n.dataset.node); openOrNothing(ctx, byId(n.dataset.node)); return; }
      if (e.target.closest('.dp-gplane') && sel) choose('');
    };
    v.onchange = (e) => { const s = e.target.closest('select[data-link]'); if (s && s.value) addLink(byId(s.dataset.link), lf, s.value); };
    v.onkeydown = (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selEdge && !e.target.closest('select,input,textarea,[contenteditable]')) { e.preventDefault(); col.__gsel = ''; unlink(selEdge[0], lf, selEdge[2]); return; }
      if (e.key === 'Escape' && sel) { choose(''); return; }
      const n = e.target.closest?.('.dp-gnode');
      if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose('n:' + n.dataset.node); openOrNothing(ctx, byId(n.dataset.node)); refocus(v, `.dp-gnode[data-node="${CSS.escape(n.dataset.node)}"]`); }
    };
    v.onpointerdown = (e) => {
      if (e.button !== 0) return;
      const nodeEl = e.target.closest('.dp-gnode'); if (!nodeEl) return;
      const port = e.target.closest('[data-port]');
      const geo = v.__g;
      if (!port && !geo.fx) return;
      const from = byId(nodeEl.dataset.node); if (!from) return;
      const p0 = geo.pos.get(from); if (!p0) return;
      if (port) e.preventDefault();
      const pr = plane.getBoundingClientRect();
      const temp = plane.querySelector('.dp-gtemp');
      let over = null;
      v.__dragged = false;
      // Edges that touch the dragged card follow it.
      const touching = geo.edges.filter(([a, b]) => a === from || b === from).map(([a, b, k]) => [a, b, plane.querySelector(`.dp-gedge[data-edge="${CSS.escape(edgeId(a, k))}"]`)]);
      pressDrag(e, {
        move(ev, dx, dy) {
          v.__dragged = true;
          ev.preventDefault();
          if (port) {
            const sx = geo.mode === 'tb' ? p0.x + geo.NW / 2 : p0.x + geo.NW, sy = geo.mode === 'tb' ? p0.y + geo.NH : p0.y + geo.NH / 2;
            temp.setAttribute('d', `M${sx},${sy} L${ev.clientX - pr.left},${ev.clientY - pr.top}`);
            const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.dp-gnode');
            const next = hit && hit !== nodeEl && plane.contains(hit) ? hit : null;
            if (over !== next) { over?.classList.remove('marble-dp-target'); next?.classList.add('marble-dp-target'); over = next; }
          } else {
            nodeEl.style.transform = `translate(${dx}px, ${dy}px)`;
            const moved = new Map(geo.pos); moved.set(from, { x: p0.x + dx, y: p0.y + dy });
            for (const [a, b, gEl] of touching) if (gEl) { const d = edgePath(moved.get(a), moved.get(b), geo).d; for (const path of gEl.querySelectorAll('path')) path.setAttribute('d', d); }
          }
        },
        up(ev, live, dx, dy) {
          temp.setAttribute('d', ''); over?.classList.remove('marble-dp-target');
          setTimeout(() => { v.__dragged = false; }, 0);
          if (!live) return;
          if (port) { if (over) { const to = byId(over.dataset.node); if (to) addLink(from, lf, keyOf(to)); } return; }
          nodeEl.style.transform = '';
          const nx = Math.max(0, Math.round((p0.x + dx) / geo.scale)), ny = Math.max(0, Math.round((p0.y + dy) / geo.scale));
          commit([{ type: 'setAttr', id: idOf(from), name: geo.fx.name, value: String(nx) }, { type: 'setAttr', id: idOf(from), name: geo.fy.name, value: String(ny) }]);
        },
        cancel() { temp.setAttribute('d', ''); over?.classList.remove('marble-dp-target'); nodeEl.style.transform = ''; },
      });
    };
  };
  // Under 480 points: a list, each record with chips for what it leads to and
  // a picker that adds a link, the twin of the drag.
  VIEWS['graph-list'] = (ctx) => {
    hideItems(ctx);
    const lf = linkField(ctx);
    const v = vw(ctx, 'dp-vw-glist');
    if (!lf) { html(v, ''); return; }
    const { nodes, byKey } = graphModel(ctx, lf);
    const metaFs = ctx.show.map((n) => ctx.byName.get(n)).filter((f) => f && f !== ctx.title && f !== lf && !isWord(f.type) && f.name !== ctx.A('x-by') && f.name !== ctx.A('y-by'));
    const openId = ctx.od?.getAttribute('open');
    html(v, nodes.length ? `<div class="dp-glist">${nodes.map((n) => {
      const meta = metaFs.map((f) => scalarHTML(f, n.getAttribute(f.name), n)).filter(Boolean).join('');
      const chips = linkChips(n, lf, byKey);
      return `<div class="dp-glrow${openId && openId === idOf(n) ? ' marble-open' : ''}" data-node="${esc(idOf(n))}"><button type="button" class="dp-glt" data-open>${esc(nameOf(n))}</button>${meta ? `<span class="dp-meta">${meta}</span>` : ''}<div class="dp-glinks">${chips ? `<span class="dp-flab">${esc(lf.label)}</span>${chips}` : ''}${linkPicker(n, lf, nodes, ' dp-glpick')}</div></div>`;
    }).join('')}</div>` : ctx.A('empty') ? `<p class="dp-empty">${esc(ctx.A('empty'))}</p>` : '');
    v.onclick = (e) => {
      const u = e.target.closest('[data-unlink-k]'); if (u) { unlink(byId(u.dataset.from), lf, u.dataset.unlinkK); return; }
      const o = e.target.closest('[data-open]'); if (o) openOrNothing(ctx, byId(o.closest('[data-node]').dataset.node));
    };
    v.onchange = (e) => { const s = e.target.closest('select[data-link]'); if (s && s.value) addLink(byId(s.dataset.link), lf, s.value); };
  };

  // ================================================================ timeline
  // The 2.1 timeline, grown: an axis of days or of numbers (seconds, minutes,
  // hours), dependencies drawn from a bar's end to the bar that waits on it,
  // a right edge that drags to resize, and a context strip whose window
  // (a look) is what the lanes show. Same classes and gestures as 2.1.
  const DAY_MS = 864e5;
  const dayNum = (v) => Math.floor(Date.parse(String(v).slice(0, 10) + 'T00:00:00Z') / DAY_MS);
  const dayStr = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
  const UNIT_STEPS = { s: [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200], min: [1, 2, 5, 10, 15, 30, 60, 120, 240, 480], h: [0.25, 0.5, 1, 2, 3, 6, 12, 24, 48] };
  function fmtUnits(n, unit) {
    const neg = n < 0; n = Math.abs(n);
    let s;
    if (unit === 's') { const t = Math.round(n); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; s = h ? `${h}:${p2(m)}:${p2(x)}` : `${m}:${p2(x)}`; }
    else if (unit === 'min') { const t = Math.round(n); s = `${Math.floor(t / 60)}:${p2(t % 60)}`; }
    else if (unit === 'h') s = `${formatValue(n, 'number')} h`;
    else s = formatValue(n, 'number');
    return (neg ? '-' : '') + s;
  }
  // Positions on the axis are numbers: days since 1970 for dates (a bar ends
  // after its last day), the field's own numbers otherwise.
  function tlAxis(ctx, sf, ef) {
    if (sf.type === 'number' || sf.type === 'range') {
      const unit = ctx.A('unit') || '';
      const step = +(ef?.a?.step || sf.a?.step) || (unit === 'h' ? 0.25 : 1);
      const put = (n) => String(+(Math.round(n / step) * step).toFixed(4));
      return { num: true, unit, step, s: (v) => +v, e: (v) => +v, put, putEnd: put, fmt: (n) => fmtUnits(n, unit) };
    }
    const put = (n, like) => dayStr(n) + String(like || '').slice(10);
    return { num: false, unit: 'day', step: 1, s: dayNum, e: (v) => dayNum(v) + 1, put, putEnd: (n, like) => put(n - 1, like), fmt: (n) => fmtDate(dayStr(n)) };
  }
  const niceStep = (ax, span, most) => {
    const list = UNIT_STEPS[ax.unit] || [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
    for (const s of list) if (span / s <= most) return s;
    const top = list[list.length - 1];
    return top * Math.ceil(span / most / top);
  };
  const winOf = (ax, raw) => {
    if (!raw) return null;
    const [a, b] = String(raw).split(',').map((x) => x.trim());
    if (!a || !b) return null;
    const lo = ax.s(a), hi = ax.e(b);
    return isFinite(lo) && isFinite(hi) && hi > lo ? [lo, hi] : null;
  };
  const winStr = (ax, lo, hi) => (ax.num ? `${ax.put(lo)},${ax.put(hi)}` : `${dayStr(lo)},${dayStr(hi - 1)}`);
  function tlMoveOps(g, item, d) {
    const ops = [];
    const sv = item.getAttribute(g.sf.name);
    ops.push({ type: 'setAttr', id: idOf(item), name: g.sf.name, value: g.ax.put(g.ax.s(sv) + d, sv) });
    const ev = g.ef && item.getAttribute(g.ef.name);
    if (ev) ops.push({ type: 'setAttr', id: idOf(item), name: g.ef.name, value: g.ax.num ? g.ax.put(+ev + d) : g.ax.put(dayNum(ev) + d, ev) });
    return ops.filter((o) => o.value !== item.getAttribute(o.name));
  }
  function tlResizeOps(g, item, d) {
    const sv = item.getAttribute(g.sf.name), ev = g.ef && item.getAttribute(g.ef.name);
    if (!ev) return [];
    const end = Math.max(g.ax.s(sv) + (g.ax.num ? g.ax.step : 1), g.ax.e(ev) + d);
    const value = g.ax.putEnd(end, ev);
    return value === ev ? [] : [{ type: 'setAttr', id: idOf(item), name: g.ef.name, value }];
  }
  // The window of a context strip: drag it to pan, its edges to resize, or
  // press the strip to bring it there. Live while dragging, filed (a look)
  // on release; the whole span is no window at all.
  function dragWindow(e, col, o) {
    const strip = e.target.closest('[data-ctx]');
    const R = strip.getBoundingClientRect();
    const span = o.hi - o.lo;
    const snap = (n) => Math.round(n / o.q) * o.q;
    const h = e.target.closest('[data-h]')?.dataset.h;
    const inWin = !!e.target.closest('[data-win]');
    let a0 = o.a, b0 = o.b;
    if (!h && !inWin) { const w = b0 - a0; const c = o.lo + ((e.clientX - R.left) / R.width) * span; a0 = Math.max(o.lo, Math.min(o.hi - w, snap(c - w / 2))); b0 = a0 + w; }
    e.preventDefault();
    let cur = [a0, b0];
    const live = () => { col.__winLive = o.str(cur[0], cur[1]); schedule(); };
    if (!h && !inWin) live();
    const x0 = e.clientX;
    const move = (ev) => {
      const d = snap(((ev.clientX - x0) / R.width) * span);
      if (h === 'l') cur = [Math.max(o.lo, Math.min(b0 - o.q, a0 + d)), b0];
      else if (h === 'r') cur = [a0, Math.min(o.hi, Math.max(a0 + o.q, b0 + d))];
      else { const w = b0 - a0; const a = Math.max(o.lo, Math.min(o.hi - w, a0 + d)); cur = [a, a + w]; }
      live();
    };
    const end = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      col.__winLive = undefined;
      const val = cur[0] <= o.lo && cur[1] >= o.hi ? null : o.str(cur[0], cur[1]);
      if ((col.getAttribute('window') ?? null) !== val) setAttr(col, 'window', val, { look: true }); else schedule();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  }
  function keyWindow(e, col, o, root) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return false;
    e.preventDefault();
    const w = o.b - o.a; const d = Math.max(o.q, Math.round((w * 0.1) / o.q) * o.q) * (e.key === 'ArrowRight' ? 1 : -1);
    let a = o.a, b = o.b;
    if (e.shiftKey) b = Math.min(o.hi, Math.max(a + o.q, b + d)); else { a = Math.max(o.lo, Math.min(o.hi - w, a + d)); b = a + w; }
    const val = a <= o.lo && b >= o.hi ? null : o.str(a, b);
    if ((col.getAttribute('window') ?? null) !== val) setAttr(col, 'window', val, { look: true });
    refocus(root, '[data-win]');
    return true;
  }
  const ctxStrip = (inner, wl, wr, label, h = 0) => `<div class="dp-ctx" data-ctx${h ? ` style="height:${h}px"` : ''}>${inner}<div class="dp-ctxwin" data-win tabindex="0" role="group" aria-label="Shown: ${esc(label)}. Arrow keys move it; with Shift they move its end." style="left:${wl.toFixed(3)}%;width:${Math.max(wr - wl, 0.8).toFixed(3)}%"><span class="dp-ctxh" data-h="l"></span><span class="dp-ctxh" data-h="r"></span></div></div>`;

  VIEWS.timeline = (ctx) => {
    hideItems(ctx);
    const col = ctx.col;
    const sf = dateField(ctx, 'start-by'); if (!sf) return;
    const ef = ctx.byName.get(ctx.A('end-by') || '');
    const ax = tlAxis(ctx, sf, ef);
    const lanes = ctx.groups || [{ value: null, label: '' }];
    const has = (i, f) => { const x = i.getAttribute(f.name); return x !== null && x !== '' && (!ax.num || !isNaN(+x)); };
    const recs = ctx.shown.filter((i) => has(i, sf));
    if (!recs.length) { html(vw(ctx, 'dp-vw-tl'), !ctx.shown.length && ctx.A('empty') ? '' : `<p class="dp-empty">${ax.num ? 'Nothing placed yet.' : 'Nothing dated yet.'}</p>`); return; }
    const S = (i) => ax.s(i.getAttribute(sf.name));
    const E = (i) => (ef && has(i, ef) ? Math.max(ax.e(i.getAttribute(ef.name)), S(i)) : null);
    const minS = Math.min(...recs.map(S));
    const maxE = Math.max(...recs.map((i) => E(i) ?? S(i) + (ax.num ? 0 : 1)));
    const trackW = Math.max(120, ctx.w - 150);
    const most = Math.max(2, Math.floor(trackW / 64));
    // The whole span: a day either side for dates, as 2.1 drew it; from zero
    // to a whole tick for numbers.
    let fullLo, fullHi;
    if (ax.num) { const lo0 = Math.min(0, minS); const st = niceStep(ax, Math.max(maxE - lo0, ax.step), most); fullLo = Math.floor(lo0 / st) * st; fullHi = Math.max(fullLo + st, Math.ceil(maxE / st) * st); }
    else {
      fullLo = minS - 1; fullHi = maxE + 1;
      // A milestone near the end keeps room for its words after it.
      for (const i of recs) if (E(i) === null) { const k = Math.min(0.6, (nameOf(i).length * 7 + 30) / trackW); const hi = Math.ceil((S(i) - fullLo * k) / (1 - k)); if (hi > fullHi) fullHi = hi; }
    }
    const scale = ax.num ? 'all' : valueOf(col, 'collection', 'scale');
    const win = winOf(ax, col.__winLive ?? col.getAttribute('window'));
    let lo, hi;
    if (win) [lo, hi] = win;
    else if (scale !== 'all') {
      const span = { day: 1, week: 7, month: 31 }[scale];
      if (!col.__t0) col.__t0 = scale === 'day' ? nowIso().slice(0, 10) : dayStr(minS);
      lo = dayNum(col.__t0); hi = lo + span;
    } else { lo = fullLo; hi = fullHi; }
    const total = Math.max(ax.num ? ax.step : 1, hi - lo);
    const pct = (n) => (100 * (n - lo)) / total;
    let ticks = '';
    if (ax.num) { const st = niceStep(ax, total, most); for (let t = Math.ceil(lo / st) * st; t < hi - 1e-9; t += st) ticks += `<span class="dp-tick" style="left:${pct(t)}%">${esc(ax.fmt(t))}</span>`; }
    else for (let k = 0; k < total; k++) {
      const d = dayStr(lo + k); const wd = new Date((lo + k) * DAY_MS).getUTCDay();
      if (total <= 31 ? (total <= 14 || wd === 1) : d.endsWith('-01')) ticks += `<span class="dp-tick" style="left:${(100 * k) / total}%">${total <= 31 ? +d.slice(8) : MONTHS[+d.slice(5, 7) - 1]}</span>`;
    }
    const today = ax.num ? null : dayNum(nowIso());
    const todayLine = today !== null && today >= lo && today < hi ? `<span class="dp-now" style="left:${pct(today)}%"></span>` : '';
    const bar = (i) => {
      const id = idOf(i); const t = nameOf(i); const s = S(i), e = E(i);
      if (e === null) {
        const p = pct(s); if (p < 0 || p > 100) return '';
        const left = p + ((t.length * 7 + 24) * 100) / trackW > 100;
        return `<button type="button" class="dp-mile${left ? ' dp-mile-l' : ''}" data-rec="${esc(id)}" style="left:${p}%"><span class="dp-dia"></span><span class="dp-mlabel">${esc(t)}</span></button>`;
      }
      const l = pct(s), r = pct(e);
      if (r <= 0 || l >= 100) return '';
      const L = Math.max(0, l), R = Math.min(100, r);
      return `<button type="button" class="dp-tbar${l < 0 ? ' dp-cut-s' : ''}${r > 100 ? ' dp-cut-e' : ''}" data-rec="${esc(id)}" style="left:${L}%;width:${Math.max(R - L, 1.2)}%"><span>${esc(t)}</span>${r <= 100 ? '<span class="dp-tend" data-end aria-hidden="true"></span>' : ''}</button>`;
    };
    const rows = lanes.map((lane) => `<div class="dp-lane"><div class="dp-lname">${esc(lane.label)}</div><div class="dp-ltrack">${todayLine}${recs.filter((i) => !ctx.groupBy || ctx.groupOf(i) === lane.value).map(bar).join('')}</div></div>`).join('');
    const label = win || scale !== 'all' ? `${ax.fmt(lo)} to ${ax.num ? ax.fmt(hi) : ax.fmt(hi - 1)}` : ax.num ? `${ax.fmt(fullLo)} to ${ax.fmt(fullHi)}` : `${ax.fmt(lo + 1)} to ${ax.fmt(hi - 2)}`;
    const paging = !win && scale !== 'all';
    let strip = '';
    if (ctx.A('context') !== null) {
      const fspan = fullHi - fullLo; const fp = (n) => (100 * (n - fullLo)) / fspan;
      const rowH = Math.max(2, Math.min(6, Math.floor(34 / lanes.length)));
      const marks = recs.map((i) => {
        const li = ctx.groupBy ? Math.max(0, lanes.findIndex((x) => x.value === ctx.groupOf(i))) : 0;
        const s = S(i), e = E(i) ?? s; const l = fp(s);
        return `<i style="left:${l.toFixed(3)}%;width:${Math.max(fp(e) - l, 0.5).toFixed(3)}%;top:${4 + li * (rowH + 2)}px;height:${rowH}px"></i>`;
      }).join('');
      const wl = Math.max(0, fp(lo)), wr = Math.min(100, fp(hi));
      strip = `<div class="dp-lane dp-ctxlane"><div class="dp-lname"></div>${ctxStrip(`<span class="dp-ctxmarks" aria-hidden="true">${marks}</span>`, wl, wr, label, Math.max(28, 8 + lanes.length * (rowH + 2)))}</div>`;
    }
    const v = vw(ctx, 'dp-vw-tl');
    html(v, `<div class="dp-calhead">${paging ? `<button type="button" class="dp-icon" data-step="-1" aria-label="Earlier">${ICON.back}</button>` : ''}<strong>${esc(label)}</strong>${paging ? `<button type="button" class="dp-icon dp-flip" data-step="1" aria-label="Later">${ICON.back}</button>` : ''}${win ? '<span class="dp-grow"></span><button type="button" class="dp-btn" data-all>Show all</button>' : ''}</div><div class="dp-tl"><div class="dp-lane dp-ticks"><div class="dp-lname"></div><div class="dp-ltrack">${ticks}</div></div>${rows}</div>${strip}`);
    const lf = ctx.byName.get(ctx.A('links-by') || '');
    drawDeps(v, ctx, recs, lf && (lf.type === 'ref' || lf.type === 'refs') ? lf : null);
    const g = { ax, sf, ef, lo, hi, fullLo, fullHi };
    const winO = () => ({ lo: fullLo, hi: fullHi, a: Math.max(fullLo, lo), b: Math.min(fullHi, hi), q: ax.step, str: (a, b) => winStr(ax, a, b) });
    v.onclick = (e) => {
      const st = e.target.closest('[data-step]');
      if (st) { const span = { day: 1, week: 7, month: 31 }[scale] || 7; col.__t0 = dayStr(dayNum(col.__t0 || dayStr(lo)) + span * +st.dataset.step); schedule(); return; }
      if (e.target.closest('[data-all]')) { setAttr(col, 'window', null, { look: true }); return; }
      const b = e.target.closest('[data-rec]');
      if (b && !v.__dragged) openOrNothing(ctx, byId(b.dataset.rec));
    };
    v.onkeydown = (e) => {
      if (e.target.closest?.('[data-win]')) { keyWindow(e, col, winO(), v); return; }
      const b = e.target.closest?.('.dp-tbar, .dp-mile');
      if (!b || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      const item = byId(b.dataset.rec); if (!item) return;
      const d = (e.key === 'ArrowRight' ? 1 : -1) * ax.step;
      const ops = e.shiftKey ? tlResizeOps(g, item, d) : tlMoveOps(g, item, d);
      if (ops.length) { commit(ops); refocus(v, `[data-rec="${CSS.escape(b.dataset.rec)}"]`); }
    };
    // Drag a bar to move it, its right edge to resize it; whole days, or the
    // field's step. A finger holds first.
    v.onpointerdown = (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('[data-ctx]')) { dragWindow(e, col, winO()); return; }
      const b = e.target.closest('.dp-tbar, .dp-mile'); if (!b) return;
      const item = byId(b.dataset.rec); if (!item) return;
      const resize = !!e.target.closest('[data-end]') && !!ef;
      const track = b.parentElement.getBoundingClientRect();
      const w0 = b.getBoundingClientRect().width;
      const css0 = b.getAttribute('style');
      const per = (hi - lo) / track.width;
      const snap = (u) => (ax.num ? Math.round(u / ax.step) * ax.step : Math.round(u));
      let d = 0;
      v.__dragged = false;
      pressDrag(e, {
        move(ev, dx) {
          if (Math.abs(dx) > 4) v.__dragged = true;
          d = snap(dx * per);
          if (resize) b.style.width = Math.max(8, w0 + d / per) + 'px'; else b.style.transform = `translateX(${d / per}px)`;
        },
        up(ev, live) {
          b.setAttribute('style', css0);
          setTimeout(() => { v.__dragged = false; }, 0);
          if (!live || !d) return;
          const ops = resize ? tlResizeOps(g, item, d) : tlMoveOps(g, item, d);
          if (ops.length) commit(ops);
        },
        cancel() { b.setAttribute('style', css0); },
      });
    };
  };
  // Dependencies: an arrow from the end of what a record waits on (links-by
  // holds those keys) to the record's start. Measured after the lanes are
  // laid out, so it follows the bars at any width.
  function drawDeps(v, ctx, recs, lf) {
    const tl = v.querySelector('.dp-tl'); if (!tl) return;
    let svg = tl.querySelector(':scope > svg.dp-tdeps');
    if (!lf) { svg?.remove(); return; }
    const base = tl.getBoundingClientRect();
    const at = (id) => {
      const b = tl.querySelector(`[data-rec="${CSS.escape(id)}"]`); if (!b) return null;
      const r = (b.querySelector('.dp-dia') || b).getBoundingClientRect();
      return { l: r.left - base.left, r: r.right - base.left, y: r.top - base.top + r.height / 2 };
    };
    const mk = `dpta-${ctx.col.dataset.dpKey}`;
    let paths = '';
    for (const i of recs) for (const k of linksOf(i, lf)) {
      const p = findByKey(ctx.col, k); if (!p || p === i) continue;
      const A = at(idOf(p)), B = at(idOf(i)); if (!A || !B) continue;
      const x1 = A.r, y1 = A.y, x2 = B.l - 1, y2 = B.y;
      let d;
      if (Math.abs(y2 - y1) < 2 && x2 > x1 + 2) d = `M${x1.toFixed(1)},${y1.toFixed(1)} H${x2.toFixed(1)}`;
      else if (x2 - x1 >= 16) { const c = Math.max(8, (x2 - x1) / 2); d = `M${x1.toFixed(1)},${y1.toFixed(1)} C${(x1 + c).toFixed(1)},${y1.toFixed(1)} ${(x2 - c).toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`; }
      else { const mid = Math.abs(y2 - y1) < 2 ? y1 + 18 : (y1 + y2) / 2; d = `M${x1.toFixed(1)},${y1.toFixed(1)} h6 V${mid.toFixed(1)} H${(x2 - 9).toFixed(1)} V${y2.toFixed(1)} H${x2.toFixed(1)}`; }
      paths += `<path data-dep="${esc(idOf(p))}>${esc(idOf(i))}" d="${d}" marker-end="url(#${mk})"/>`;
    }
    if (!paths) { svg?.remove(); return; }
    if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'dp-tdeps'); svg.setAttribute('aria-hidden', 'true'); tl.appendChild(svg); }
    svg.setAttribute('width', String(Math.round(base.width))); svg.setAttribute('height', String(Math.round(base.height)));
    const inner = `<defs>${arrowDef(mk)}</defs>${paths}`;
    if (svg.__h !== inner) { svg.innerHTML = inner; svg.__h = inner; }
  }
  // Under 480 points: a list by lane, each with its span, in the order of the
  // axis (numbers in number order).
  VIEWS.lanes = (ctx) => {
    const sf = dateField(ctx, 'start-by'); if (!sf) return;
    const ef = ctx.byName.get(ctx.A('end-by') || '');
    const ax = tlAxis(ctx, sf, ef);
    const show = (x) => (ax.num ? ax.fmt(+x) : fmtDate(String(x).slice(0, 10)));
    for (const i of ctx.all) {
      const meta = ensure(i, 'meta', 'span', 'dp-meta', null);
      const s = i.getAttribute(sf.name); const e = ef && i.getAttribute(ef.name);
      html(meta, s ? `<span class="dp-num">${esc(show(s))}${e ? ' to ' + esc(show(e)) : ''}</span>` : '');
      setA(meta, 'hidden', s ? null : '');
    }
    const at = (i) => { const s = i.getAttribute(sf.name); return s === null || s === '' || isNaN(ax.s(s)) ? Infinity : ax.s(s); };
    const order = [...ctx.all].sort((a, b) => at(a) - at(b));
    ctx.rules.push(`${ctx.K} { display: flex; flex-direction: column }`, `${ctx.K} > .dp-bar { order: -1 }`);
    (ctx.groups || [{ value: null }]).forEach((g, gi) => {
      if (g.value === null) return;
      const h = ensure(ctx.col, 'g-' + g.value, 'h3', 'dp-group', null);
      h.dataset.dpG = g.value; html(h, esc(g.label));
      ctx.rules.push(`${ctx.K} > .dp-group[data-dp-g="${CSS.escape(g.value)}"] { order: ${(gi + 1) * 10000 - 1} }`);
    });
    order.forEach((it, k) => { const gi = ctx.groups ? Math.max(0, ctx.groups.findIndex((g) => g.value === ctx.groupOf(it))) : 0; ctx.rules.push(`${itemSel(ctx.K, it)} { order: ${(gi + 1) * 10000 + k} }`); });
  };

  // ================================================================ chart context
  // A chart with context: the overview strip under it holds every bucket, and
  // the window (a look, the first and last bucket's keys) is what the chart
  // above draws.
  const coreChart = VIEWS.chart;
  VIEWS.chart = (ctx) => {
    const col = ctx.col;
    const raw = col.__winLive ?? col.getAttribute('window');
    if (ctx.A('context') === null && !raw) return coreChart(ctx);
    hideItems(ctx);
    const data = chartData(ctx.fields, ctx.shown.map((i) => record(i, ctx.fields)), ctx.A, PAGE);
    const keys = data.rows.map((r) => r.key);
    const n = keys.length;
    const idx = (k, first) => {
      let i = keys.indexOf(k); if (i >= 0) return i;
      if (first) { i = keys.findIndex((x) => x >= k); return i < 0 ? n - 1 : i; }
      for (let j = n - 1; j >= 0; j--) if (keys[j] <= k) return j;
      return 0;
    };
    let i0 = 0, i1 = n - 1;
    if (raw && n) { const [a, b] = String(raw).split(','); i0 = idx((a || '').trim(), true); i1 = Math.max(i0, idx((b || '').trim(), false)); }
    const v = vw(ctx, 'dp-vw-chart');
    const mark = valueOf(col, 'collection', 'mark');
    const sub = { ...data, rows: data.rows.slice(i0, i1 + 1) };
    const windowed = !!raw && n && (i0 > 0 || i1 < n - 1);
    const label = n ? `${data.rows[i0].label} to ${data.rows[i1].label}` : '';
    const max = Math.max(1, ...data.rows.map((r) => r.value));
    const strip = ctx.A('context') !== null && n > 1 ? ctxStrip(`<svg class="dp-ctxbars" viewBox="0 0 ${n} 10" preserveAspectRatio="none" aria-hidden="true">${data.rows.map((r, i) => { const hgt = (9 * Math.max(0, r.value)) / max; return `<rect x="${i + 0.18}" width=".64" y="${(10 - hgt).toFixed(3)}" height="${hgt.toFixed(3)}"/>`; }).join('')}</svg>`, (100 * i0) / n, (100 * (i1 + 1)) / n, label) : '';
    html(v, (windowed ? `<div class="dp-calhead"><strong>${esc(label)}</strong><span class="dp-grow"></span><button type="button" class="dp-btn" data-all>Show all</button></div>` : '') + chartHTML(sub, mark) + strip);
    const winO = () => ({ lo: 0, hi: n, a: i0, b: i1 + 1, q: 1, str: (a, b) => `${keys[a]},${keys[b - 1]}` });
    v.onclick = (e) => { if (e.target.closest('[data-all]')) setAttr(col, 'window', null, { look: true }); };
    v.onpointerdown = (e) => { if (e.button === 0 && e.target.closest('[data-ctx]')) dragWindow(e, col, winO()); };
    v.onkeydown = (e) => { if (e.target.closest?.('[data-win]')) keyWindow(e, col, winO(), v); };
  };

  // ================================================================ stories
  // One at a time with advance: it moves on by itself, a segment per record
  // along the top filling with time. A press (a hold, on touch) pauses; a tap
  // on the left third goes back. With cover, the picture fills the frame.
  const coreFocus = VIEWS.focus;
  VIEWS.focus = (ctx) => {
    // As with the composer: the bar stays last without being moved, so a
    // button in it keeps the focus across a paint.
    keepLast(ctx.col, ctx.col.querySelector(':scope > .dp-focusbar'));
    coreFocus(ctx);
    const col = ctx.col;
    const sec = +(ctx.A('advance') || 0);
    const story = sec > 0;
    setA(col, 'data-dp-story', story ? '' : null);
    setA(col, 'data-dp-coverfill', story && ctx.A('cover') ? '' : null);
    const cur = col.__cur ? byId(col.__cur) : null;
    for (const i of ctx.all) if (i !== cur || !story) i.querySelector(':scope > .dp-segs')?.remove();
    const fbar = col.querySelector(':scope > .dp-focusbar');
    if (!story) { fbar?.querySelector(':scope > .dp-story-pp')?.remove(); return; }
    col.__advOrder = ctx.shown.map((i) => idOf(i));
    setA(col, 'data-dp-paused', col.__advPaused ? '' : null);
    if (!cur) return;
    const at = ctx.shown.indexOf(cur);
    const segs = ensure(cur, 'segs', 'div', 'dp-segs', cur.firstChild);
    segs.setAttribute('aria-hidden', 'true');
    html(segs, ctx.shown.map((r, k) => `<span><i style="width:${k < at ? 100 : 0}%"></i></span>`).join(''));
    col.__advFill = at >= 0 ? segs.children[at]?.firstElementChild || null : null;
    // A story is read, not typed into.
    for (const fe of ownFields(cur)) setA(fe, 'contenteditable', null);
    if (fbar) {
      const pp = ensure(fbar, 'pp', 'button', 'dp-icon dp-story-pp', fbar.querySelector(':scope > .dp-grow'));
      pp.type = 'button';
      const paused = !!col.__advPaused;
      pp.setAttribute('aria-pressed', String(paused));
      pp.setAttribute('aria-label', paused ? 'Play' : 'Pause');
      html(pp, paused ? ICON3.play : ICON3.pause);
      pp.onclick = (e) => { e.stopPropagation(); storyToggle(col); };
    }
    if (!cur.__story) {
      cur.__story = true;
      cur.addEventListener('pointerdown', (e) => {
        if (!col.hasAttribute('data-dp-story') || e.button !== 0 || e.target.closest('button,a,select,input,.dp-act')) return;
        const t0 = performance.now(), x0 = e.clientX, y0 = e.clientY, touch = e.pointerType !== 'mouse';
        if (touch) { col.__advHeld = true; schedule(); }
        const up = (ev) => {
          removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
          col.__advHeld = false;
          const tap = ev.type === 'pointerup' && performance.now() - t0 < 300 && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 10;
          if (!tap) { schedule(); return; }
          if (touch) { const r = cur.getBoundingClientRect(); storyStep(col, ev.clientX < r.left + r.width / 3 ? -1 : 1); }
          else storyToggle(col);
        };
        addEventListener('pointerup', up); addEventListener('pointercancel', up);
      });
    }
    storyLoop(col);
  };
  function storyStep(col, dir) {
    const order = col.__advOrder || []; const i = order.indexOf(col.__cur);
    col.__hist = col.__hist || [];
    if (dir > 0) {
      if (i >= 0 && i < order.length - 1) { col.__hist.push(col.__cur); col.__cur = order[i + 1]; col.__pinned = true; }
      else { col.__advPaused = true; col.__advEnded = true; col.__advEl = Infinity; }
    } else {
      const id = col.__hist.pop();
      if (id) { col.__cur = id; col.__pinned = true; } else col.__advEl = 0;
    }
    schedule();
  }
  function storyToggle(col) {
    if (col.__advEnded) {
      // At the end, Play starts over.
      const first = (col.__advOrder || [])[0];
      if (first) { col.__hist = []; col.__cur = first; col.__pinned = true; }
      col.__advEnded = false; col.__advEl = 0; col.__advPaused = false;
    } else col.__advPaused = !col.__advPaused;
    schedule();
  }
  function storyLoop(col) {
    if (col.__advLoop) return;
    col.__advLoop = true;
    col.__advLast = performance.now();
    const tick = (now) => {
      if (!col.isConnected || !col.hasAttribute('data-dp-story') || col.dataset.dpFit !== 'focus') { col.__advLoop = false; return; }
      if (col.__advCur !== col.__cur) { col.__advCur = col.__cur; if (col.__advEl !== Infinity || !col.__advEnded) col.__advEl = 0; col.__advEnded = false; }
      const ms = (+(attrOf(col, 'advance') || 0) || 5) * 1000;
      const stop = col.__advPaused || col.__advHeld || document.hidden;
      if (!stop) col.__advEl = (col.__advEl || 0) + Math.min(100, now - col.__advLast);
      col.__advLast = now;
      const f = Math.min(1, (col.__advEl || 0) / ms);
      if (col.__advFill) col.__advFill.style.width = (f * 100).toFixed(2) + '%';
      if (f >= 1 && !stop) storyStep(col, 1);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // ================================================================ reactions
  // agree:Ada Kim,Jun Lee|thanks:Ada Kim. The field's options are the
  // reactions; a press adds the person's own or takes it back.
  const parseReacts = (v) => {
    const m = new Map();
    for (const part of String(v || '').split('|')) {
      const i = part.indexOf(':'); if (i < 1) continue;
      const names = part.slice(i + 1).split(',').map((s) => s.trim()).filter(Boolean);
      if (names.length) m.set(part.slice(0, i).trim(), names);
    }
    return m;
  };
  const writeReacts = (f, m) => {
    const order = [...f.options.map((o) => o.value), ...[...m.keys()].filter((k) => !f.options.some((o) => o.value === k))];
    return order.filter((k) => m.get(k)?.length).map((k) => `${k}:${m.get(k).join(',')}`).join('|') || null;
  };
  const reactsInner = (f, v, item, all = true) => {
    const m = parseReacts(v); const me = meName(); const id = idOf(item);
    return f.options.filter((o) => all || m.get(o.value)?.length).map((o) => {
      const who = m.get(o.value) || []; const mine = !!me && who.includes(me);
      return `<button type="button" class="dp-react" data-rec="${esc(id)}" data-f="${esc(f.name)}" data-v="${esc(o.value)}" data-n="${who.length}" aria-pressed="${mine}"${who.length ? ` title="${esc(who.join(', '))}"` : ''} aria-label="${esc(o.label)}, ${who.length}${who.length ? ': ' + esc(who.join(', ')) : ''}">${esc(o.label)}${who.length ? `<span class="dp-n">${who.length}</span>` : ''}</button>`;
    }).join('');
  };
  FIELD_KINDS.reactions = {
    html: (f, v, item) => `<span class="dp-reacts" role="group" aria-label="${esc(f.label)}">${reactsInner(f, v, item)}</span>`,
    control: (f) => `<label>${esc(f.label)}</label><div class="dp-reacts dp-reactbox" role="group" aria-label="${esc(f.label)}" data-f="${esc(f.name)}"></div>`,
    sync: (el, f, item) => { html(el, reactsInner(f, item.getAttribute(f.name), item)); },
  };
  // One listener for every reaction anywhere (rows, threads, details), ahead
  // of the row's own press, so a reaction never opens the record.
  document.addEventListener('click', async (e) => {
    const b = e.target.closest?.('.dp-react[data-rec][data-f]'); if (!b) return;
    e.stopPropagation(); e.preventDefault();
    const { rec, f: fname, v } = b.dataset;
    const me = await needMe(); if (!me) return;
    const item = byId(rec); if (!item?.parentElement) return;
    const f = schema(item.parentElement).find((x) => x.name === fname); if (!f) return;
    const m = parseReacts(item.getAttribute(f.name));
    const who = m.get(v) || [];
    m.set(v, who.includes(me) ? who.filter((n) => n !== me) : [...who, me]);
    item.parentElement.__reactOpen = null;
    setAttr(item, f.name, writeReacts(f, m));
  }, true);

  // ================================================================ thread
  // Replies nest under what they answer, a resolved thread folds to a line,
  // comments anchor to a record or a block with a count beside it, and the
  // composer can start an agent each time a message is sent.
  const anchorEl = (id) => (id ? byId(id) : null);
  const anchorWords = (of, key) => {
    if (of.type === 'ref') { const c = refCol(of); const r = c && findByKey(c, key); return r ? labelOf(r) : key; }
    const el = anchorEl(key);
    return el ? text(el) || el.getAttribute('aria-label') || '' : 'a part no longer here';
  };
  if (!FIELD_KINDS.anchor) FIELD_KINDS.anchor = { html: (f, v) => (v ? `<span class="dp-chip dp-ref">${esc(snip(text(anchorEl(v) || document.createElement('i')) || 'A part no longer here', 32))}</span>` : undefined) };
  const DOC_BLOCKS = 'h1,h2,h3,h4,p,li,blockquote';
  const docBlockOf = (el) => {
    const b = el?.closest?.(DOC_BLOCKS); const doc = b?.closest('dp-document');
    return b && doc && !isTransient(b) && (b.parentElement === doc || b.parentElement.parentElement === doc) ? b : null;
  };
  let focusBlock = null;
  const anchorThreads = () => [...document.querySelectorAll('dp-collection[on-by]')];
  document.addEventListener('focusin', (e) => { const b = docBlockOf(e.target); if (b !== focusBlock) { focusBlock = b; if (anchorThreads().length) schedule(); } });
  document.addEventListener('focusout', () => setTimeout(() => { const b = docBlockOf(document.activeElement); if (b !== focusBlock) { focusBlock = b; if (anchorThreads().length) schedule(); } }, 0));

  function resolverField(fields, af) { return fields.find((f) => f.type === 'person' && f !== af && /resolv/i.test(f.name + ' ' + (f.label || ''))) || null; }
  // Who resolved a thread: a person field for it, else the collection's log.
  function resolverOf(col, it, zf, pf) {
    if (pf && it.getAttribute(pf.name)) return it.getAttribute(pf.name);
    const lc = document.getElementById((attrOf(col, 'log') || '').replace(/^#/, ''));
    if (!lc || lc.localName !== 'dp-collection') return '';
    const k = keyOf(it), mid = M()?.id?.(it);
    const hits = items(lc).filter((h) => { const r = h.getAttribute('record'); const w = text(fieldEl(h, 'what') || document.createElement('i')); return (r === k || (mid && r === mid)) && w.toLowerCase().includes(zf.label.toLowerCase()); });
    hits.sort((a, b) => String(b.getAttribute('at') || '').localeCompare(String(a.getAttribute('at') || '')));
    return hits[0]?.getAttribute('who') || '';
  }
  async function threadSend(col, wordsIn) {
    const form = col.querySelector(':scope > .dp-composer');
    const ta = form?.querySelector('textarea');
    const words = String(wordsIn ?? ta?.value ?? '').trim();
    if (!words) return;
    const fields = schema(col);
    const A = (n) => attrOf(col, n);
    const fld = (attr, types) => { const f = fields.find((x) => x.name === A(attr)); return f && types.includes(f.type) ? f : null; };
    const af = fields.find((x) => x.name === A('author-by'));
    const tf = fld('time-by', ['date', 'datetime']);
    const rf = fld('reply-by', ['ref']);
    const of = fld('on-by', ['ref', 'anchor']);
    if (ta && wordsIn === undefined) ta.value = '';
    const extra = {};
    // A thread with no me takes the person's name, asked once.
    if (af) { let who = A('me'); if (!who && af.type !== 'choice') who = meName() || (await needMe()); if (who) extra[af.name] = who; }
    if (tf) extra[tf.name] = tf.type === 'date' ? nowIso().slice(0, 10) : nowIso();
    if (rf && col.__replyTo) extra[rf.name] = col.__replyTo;
    else if (of && col.__on) extra[of.name] = col.__on;
    col.__replyTo = null;
    addWithWords(col, fields, extra, words);
    // run: the Send button carries the brief, and Marble starts an agent
    // with it once the message is in the file.
    const btn = form?.querySelector('button[type="submit"]');
    if (A('run') && btn && window.marbleRun?.run) window.marbleRun.run(btn);
    schedule();
  }
  // The core keeps its composer last by moving it there whenever something
  // follows it (the collection's style does, every paint), and a moved
  // composer loses the caret. Whatever follows it goes before it instead:
  // a thread is ordered by CSS, so the DOM order shows nowhere.
  const keepLast = (col, el) => { if (el) while (el.nextSibling) col.insertBefore(el.nextSibling, el); };
  const coreThread = VIEWS.thread;
  VIEWS.thread = (ctx) => { keepLast(ctx.col, ctx.col.querySelector(':scope > .dp-composer')); coreThread(ctx); threadMore(ctx); ctx.col.__v3t = true; };
  function threadMore(ctx) {
    const { col, A, byName } = ctx;
    const pickF = (attr, types) => { const f = byName.get(A(attr) || ''); return f && types.includes(f.type) ? f : null; };
    const af = byName.get(A('author-by') || '');
    const tf = pickF('time-by', ['date', 'datetime']);
    const rf = pickF('reply-by', ['ref']);
    const zf = pickF('resolve-by', ['toggle']);
    const of = pickF('on-by', ['ref', 'anchor']);
    const canAdd = A('add') !== null;
    const tname = ctx.title?.name;
    // Mine, when the thread names no me: the person's own name.
    if (!A('me') && af && af.type !== 'choice') { const me = meName(); for (const it of ctx.all) setA(it, 'data-dp-me', me && it.getAttribute(af.name) === me ? '' : null); }
    setA(col, 'data-dp-threads', rf || zf || of ? '' : null);
    const keyed = new Map();
    for (const it of ctx.all) { keyed.set(keyOf(it), it); const mid = M()?.id?.(it); if (mid) keyed.set(mid, it); }
    const parentOf = (it) => { if (!rf) return null; const k = it.getAttribute(rf.name); const p = k ? keyed.get(k) : null; return p && p !== it ? p : null; };
    const time = (it) => (tf ? String(it.getAttribute(tf.name) || '') : '');
    const byTime = (a, b) => time(a).localeCompare(time(b)) || ctx.all.indexOf(a) - ctx.all.indexOf(b);
    const kidsOf = new Map(); const roots = [];
    for (const it of ctx.all) { const p = parentOf(it); if (!p) roots.push(it); else { if (!kidsOf.has(p)) kidsOf.set(p, []); kidsOf.get(p).push(it); } }
    const order = []; const depth = new Map(); const rootFor = new Map();
    const walk = (list, d, root) => { for (const it of [...list].sort(byTime)) { if (depth.has(it)) continue; depth.set(it, d); rootFor.set(it, root || it); order.push(it); walk(kidsOf.get(it) || [], d + 1, root || it); } };
    walk(roots, 0, null);
    for (const it of [...ctx.all].sort(byTime)) if (!depth.has(it)) { depth.set(it, 0); rootFor.set(it, it); order.push(it); walk(kidsOf.get(it) || [], 1, it); }
    const anchorOf = (it) => (of ? it.getAttribute(of.name) || rootFor.get(it).getAttribute(of.name) || '' : '');
    const folded = (r) => !!zf && r.hasAttribute(zf.name);
    const flt = of ? col.__on || null : null;
    const pf = zf ? resolverField(ctx.fields, af) : null;
    const reactFs = ctx.fields.filter((f) => f.type === 'reactions' && (!ctx.show.length || ctx.show.includes(f.name)));
    const whoOf = (it) => { const w = af ? it.getAttribute(af.name) || '' : ''; return af?.options?.find((o) => o.value === w)?.label || w; };
    const words = (it) => text(fieldEl(it, tname) || document.createElement('i'));
    const descendants = (it) => (kidsOf.get(it) || []).reduce((t, k) => t + 1 + descendants(k), 0);
    if (rf || zf || of || reactFs.length) order.forEach((it, k) => {
      const r = rootFor.get(it);
      const hide = (flt && anchorOf(it) !== flt) || (r !== it && folded(r));
      ctx.rules.push(`${itemSel(ctx.K, it)} { order: ${k + 1}${hide ? '; display: none !important' : ''} }`);
      setA(it, 'data-dp-reply', depth.get(it) ? String(Math.min(depth.get(it), 3)) : null);
      const isRoot = r === it;
      setA(it, 'data-dp-folded', isRoot && folded(it) ? '' : null);
      // A resolved thread: one line, who resolved it, and Reopen.
      if (isRoot && folded(it)) {
        const n = descendants(it); const who = resolverOf(col, it, zf, pf);
        const fold = ensure(it, 'fold', 'div', 'dp-fold', null);
        html(fold, `<span class="dp-fold-w">${who ? 'Resolved by ' + esc(who) : 'Resolved'}</span><span class="dp-fold-t">${esc(snip(words(it), 90))}</span>${n ? `<span class="dp-n">${n} ${n === 1 ? 'reply' : 'replies'}</span>` : ''}<button type="button" class="dp-btn" data-reopen>Reopen</button>`);
        fold.onclick = (e) => { if (!e.target.closest('[data-reopen]')) return; e.stopPropagation(); const ops = [{ type: 'setAttr', id: idOf(it), name: zf.name, value: null }]; if (pf && it.getAttribute(pf.name)) ops.push({ type: 'setAttr', id: idOf(it), name: pf.name, value: null }); commit(ops); };
      } else it.querySelector(':scope > .dp-fold')?.remove();
      // What a comment is about, when the thread shows them all.
      const an = of && isRoot ? it.getAttribute(of.name) : null;
      if (an && !flt && !folded(it)) {
        const q = ensure(it, 'onq', 'button', 'dp-onq', fieldEl(it, tname) || null);
        q.type = 'button';
        html(q, `On “${esc(snip(anchorWords(of, an), 56))}”`);
        q.onclick = (e) => { e.stopPropagation(); col.__on = an; col.__replyTo = null; schedule(); (of.type === 'anchor' ? anchorEl(an) : findByKey(refCol(of) || col, an))?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
      } else it.querySelector(':scope > .dp-onq')?.remove();
      // Reactions given, under the words; React, Reply and Resolve in a
      // small bar that floats over the message under a pointer, and sits
      // under it on touch.
      const open = col.__reactOpen === idOf(it) && !folded(r);
      const reacts = folded(r) ? '' : reactFs.map((f) => { const inner = reactsInner(f, it.getAttribute(f.name), it, open); return inner ? `<span class="dp-reacts${open ? ' dp-open' : ''}" role="group" aria-label="${esc(f.label)}">${inner}</span>` : ''; }).join('');
      const row = ensure(it, 'tacts', 'div', 'dp-tacts', null);
      html(row, reacts);
      setA(row, 'hidden', reacts ? null : '');
      const acts = [];
      if (reactFs.length && !folded(r)) acts.push(`<button type="button" class="dp-tact" data-react aria-expanded="${open}">${ICON3.react}React</button>`);
      if (rf && canAdd && !folded(r)) acts.push(`<button type="button" class="dp-tact" data-reply>${ICON3.reply}Reply</button>`);
      if (zf && isRoot && !folded(it)) acts.push(`<button type="button" class="dp-tact" data-resolve>${ICON.check}Resolve</button>`);
      if (acts.length) {
        const bar = ensure(it, 'tbtns', 'span', 'dp-tbtns', null);
        html(bar, acts.join(''));
        bar.onclick = async (e) => {
          e.stopPropagation();
          if (e.target.closest('[data-react]')) { col.__reactOpen = open ? null : idOf(it); schedule(); return; }
          if (e.target.closest('[data-reply]')) { col.__replyTo = keyOf(it); schedule(); col.querySelector(':scope > .dp-composer textarea')?.focus(); return; }
          if (e.target.closest('[data-resolve]')) {
            const ops = [{ type: 'setAttr', id: idOf(it), name: zf.name, value: '' }];
            if (pf) { const me = await needMe(); if (me) ops.push({ type: 'setAttr', id: idOf(it), name: pf.name, value: me }); }
            commit(ops);
          }
        };
      } else it.querySelector(':scope > .dp-tbtns')?.remove();
    });
    // The composer: it knows what a message answers or is about, and it can
    // carry an agent's brief.
    const form = col.querySelector(':scope > .dp-composer');
    if (form) {
      const ta = form.querySelector('textarea'); const btn = form.querySelector('button[type="submit"]');
      if (!form.__v3) {
        form.__v3 = true;
        form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target === ta) { e.preventDefault(); e.stopPropagation(); threadSend(col); } }, true);
        form.onsubmit = (e) => { e.preventDefault(); threadSend(col); };
      }
      if (btn) setA(btn, 'data-marble-run', A('run') || null);
      const replyTo = rf && col.__replyTo ? keyed.get(col.__replyTo) : null;
      if (col.__replyTo && !replyTo) col.__replyTo = null;
      const ph = replyTo ? `Reply to ${whoOf(replyTo) || 'this'}` : A('add') || '';
      if (ta && ta.placeholder !== ph) { ta.placeholder = ph; ta.setAttribute('aria-label', ph); }
      let line = '';
      if (replyTo) line = `Replying to ${whoOf(replyTo) ? whoOf(replyTo) + ': ' : ''}“${snip(words(replyTo), 60)}”`;
      else if (flt && canAdd) line = `On “${snip(anchorWords(of, flt), 60)}”`;
      const rl = ensure(col, 'replyline', 'div', 'dp-replyline', form);
      if (line) {
        html(rl, `<span>${esc(line)}</span><button type="button" class="dp-icon" data-cancel aria-label="${replyTo ? 'Stop replying' : 'Show all comments'}">${ICON3.x}</button>`);
        rl.onclick = (e) => { if (!e.target.closest('[data-cancel]')) return; if (col.__replyTo) col.__replyTo = null; else col.__on = null; schedule(); };
      } else rl.remove();
    }
    // Anchored comments: the filter's line, and a count beside each anchor.
    if (of) {
      const ob = [...col.children].find((c) => c.dataset?.dpK === 'onbar');
      if (flt) {
        const n = order.filter((it) => anchorOf(it) === flt).length;
        const box = ensure(col, 'onbar', 'div', 'dp-onbar', ctx.bar.nextSibling);
        html(box, `<span>${n ? `${n} ${n === 1 ? 'comment' : 'comments'} on` : 'No comments yet on'} “${esc(snip(anchorWords(of, flt), 60))}”</span><button type="button" class="dp-btn" data-all>Show all</button>`);
        box.onclick = (e) => { if (e.target.closest('[data-all]')) { col.__on = null; schedule(); } };
      } else ob?.remove();
      const counts = new Map();
      for (const it of order) { const a = anchorOf(it); if (a) counts.set(a, (counts.get(a) || 0) + 1); }
      paintMarks(col, of, counts, flt, canAdd);
    }
  }
  // A count mark beside each anchored record or block; pressing it shows only
  // those comments. In a document, the focused block offers Comment.
  function paintMarks(col, of, counts, flt, canAdd) {
    const key = 'cm-' + col.dataset.dpKey + '-';
    const kept = new Set();
    const markHTML = (n) => `${ICON3.bubble}<span>${n}</span>`;
    const wire = (m, id, n) => {
      m.type = 'button';
      m.setAttribute('aria-label', `${n} ${n === 1 ? 'comment' : 'comments'}`);
      m.setAttribute('aria-pressed', String(flt === id));
      html(m, markHTML(n));
      m.onmousedown = (e) => e.preventDefault();
      m.onclick = (e) => { e.stopPropagation(); e.preventDefault(); col.__on = col.__on === id ? null : id; col.__replyTo = null; schedule(); if (col.__on) col.scrollIntoView({ block: 'nearest' }); };
      kept.add(m);
    };
    const layers = new Map();
    const layerFor = (doc) => {
      if (!layers.has(doc)) { const lay = ensure(doc, 'cml-' + col.dataset.dpKey, 'div', 'dp-cmarks', null); layers.set(doc, { lay, base: doc.getBoundingClientRect(), used: new Set() }); kept.add(lay); }
      return layers.get(doc);
    };
    const place = (doc, block, k, cls) => {
      const L = layerFor(doc);
      const m = ensure(L.lay, k, 'button', cls, null);
      L.used.add(m);
      const top = block.getBoundingClientRect().top - L.base.top;
      return [m, top];
    };
    if (of.type === 'ref') {
      const target = refCol(of);
      if (target) for (const r of items(target)) {
        const id = counts.has(keyOf(r)) ? keyOf(r) : M()?.id?.(r);
        const n = counts.get(id) || 0;
        if (n) wire(ensure(r, key, 'button', 'dp-cmark', null), id, n);
      }
    } else {
      for (const [id, n] of counts) {
        const el = anchorEl(id); if (!el || isTransient(el)) continue;
        const doc = el.closest('dp-document');
        if (doc) { const [m, top] = place(doc, el, 'm-' + id, 'dp-cmark'); m.style.top = top + 'px'; wire(m, id, n); }
        else if (el.localName === 'dp-item') wire(ensure(el, key, 'button', 'dp-cmark', null), id, n);
        else if (el.parentElement) wire(ensure(el.parentElement, key + id, 'button', 'dp-cmark dp-cmark-after', el.nextSibling), id, n);
      }
      // Comment on the block the caret is in.
      const b = canAdd && focusBlock && focusBlock.isConnected ? focusBlock : null;
      if (b) {
        const doc = b.closest('dp-document'); const id = idOf(b);
        const [m, top] = place(doc, b, 'comment', 'dp-icon dp-cbtn');
        m.type = 'button';
        m.style.top = top + (counts.get(id) ? 34 : 0) + 'px';
        m.setAttribute('aria-label', 'Comment on this');
        m.title = 'Comment';
        html(m, ICON3.bubblePlus);
        m.onmousedown = (e) => e.preventDefault();
        m.onclick = (e) => { e.preventDefault(); e.stopPropagation(); col.__on = id; col.__replyTo = null; schedule(); requestAnimationFrame(() => { const ta = col.querySelector(':scope > .dp-composer textarea'); ta?.focus({ preventScroll: false }); }); };
        kept.add(m);
      }
    }
    for (const L of layers.values()) for (const c of [...L.lay.children]) if (!L.used.has(c)) c.remove();
    for (const m of document.querySelectorAll(`[data-dp-k^="${key}"], [data-dp-k="cml-${col.dataset.dpKey}"]`)) if (!kept.has(m)) m.remove();
  }

  // A collection that stops being a thread or a story takes their chrome
  // away with it.
  COLLECTION_HOOKS.push((ctx) => {
    const col = ctx.col;
    if (ctx.fit !== 'thread' && col.__v3t) {
      col.__v3t = false;
      for (const it of ctx.all) {
        for (const c of [...it.children]) if (['tacts', 'tbtns', 'fold', 'onq'].includes(c.dataset?.dpK)) c.remove();
        setA(it, 'data-dp-reply', null); setA(it, 'data-dp-folded', null);
      }
      for (const c of [...col.children]) if (['replyline', 'onbar'].includes(c.dataset?.dpK)) c.remove();
      for (const m of document.querySelectorAll(`[data-dp-k^="cm-${col.dataset.dpKey}-"], [data-dp-k="cml-${col.dataset.dpKey}"]`)) m.remove();
      setA(col, 'data-dp-threads', null);
    }
    if (ctx.fit !== 'focus' && col.hasAttribute('data-dp-story')) {
      for (const it of ctx.all) it.querySelector(':scope > .dp-segs')?.remove();
      setA(col, 'data-dp-story', null); setA(col, 'data-dp-coverfill', null); setA(col, 'data-dp-paused', null);
    }
  });

  // ================================================================ suggestions
  // <dp-suggest for="#thread">: chips under the composer that fill it, or
  // with send, send at once.
  PAINTERS.push({ sel: 'dp-suggest', paint(el) {
    const col = document.getElementById((el.getAttribute('for') || '').replace(/^#/, ''));
    if (!col || col.localName !== 'dp-collection') return;
    const k = 'sg-' + idOf(el);
    const off = el.hasAttribute('data-dp-off') || el.closest('[data-dp-off]') || attrOf(col, 'add') === null || (!el.hasAttribute('send') && !col.querySelector(':scope > .dp-composer'));
    if (off) { [...col.children].find((c) => c.dataset?.dpK === k)?.remove(); return; }
    const opts = kids(el, 'option');
    const box = ensure(col, k, 'div', 'dp-suggests', null);
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', el.getAttribute('label') || 'Suggestions');
    html(box, opts.map((o, i) => `<button type="button" class="dp-sug" data-i="${i}">${esc(o.textContent.trim() || o.getAttribute('value') || '')}</button>`).join(''));
    box.onclick = (e) => {
      const b = e.target.closest('[data-i]'); if (!b) return;
      const o = opts[+b.dataset.i]; if (!o) return;
      const words = o.getAttribute('value') ?? o.textContent.trim();
      if (el.hasAttribute('send')) { threadSend(col, words); return; }
      const ta = col.querySelector(':scope > .dp-composer textarea');
      if (ta) { ta.value = words; ta.focus(); ta.setSelectionRange(words.length, words.length); }
    };
  } });
})();


  function paintAll() {
    painting = true;
    PAGE = pageLookup();
    try {
      // A part with when shows only while its expression holds.
      for (const el of document.querySelectorAll('[when]')) if (!isTransient(el)) setA(el, 'data-dp-off', evalIn(el, el.getAttribute('when')) ? null : '');
      for (const el of document.querySelectorAll('dp-app')) if (!isTransient(el)) paintApp(el);
      for (const el of document.querySelectorAll('dp-tabs')) if (!isTransient(el)) paintTabs(el);
      for (const el of document.querySelectorAll('dp-dashboard')) if (!isTransient(el)) paintDashboard(el);
      for (const el of document.querySelectorAll('dp-collection')) if (!isTransient(el)) paintCollection(el);
      for (const el of document.querySelectorAll('dp-overview-detail')) if (!isTransient(el)) paintOverviewDetail(el);
      for (const el of document.querySelectorAll('dp-form')) if (!isTransient(el)) paintForm(el);
      for (const el of document.querySelectorAll('dp-stat, dp-value')) if (!isTransient(el)) paintValue(el);
      for (const el of document.querySelectorAll('dp-view')) if (!isTransient(el)) paintView(el);
      for (const el of document.querySelectorAll('dp-steps')) if (!isTransient(el)) paintSteps(el);
      for (const el of document.querySelectorAll('dp-document')) if (!isTransient(el)) paintDocument(el);
      for (const el of document.querySelectorAll('dp-contents')) if (!isTransient(el)) paintContents(el);
      for (const el of document.querySelectorAll('dp-action')) if (!isTransient(el) && !el.closest('dp-collection') && el.parentElement?.localName !== 'dp-field') paintLooseAction(el);
      for (const p of PAINTERS) for (const el of document.querySelectorAll(p.sel)) if (!isTransient(el)) { try { p.paint(el); } catch (e) { console.error('[dpml]', p.sel, e); } }
    } finally {
      mo.takeRecords();
      painting = false;
    }
  }
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; paintAll(); });
  }
  const IGNORE_ATTR = /^(data-dp-|data-marble-id$|contenteditable$|tabindex$|class$|style$|aria-|role$|hidden$)/;
  const mo = new MutationObserver((records) => {
    if (painting) return;
    for (const r of records) {
      const t = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (!t || isTransient(t)) continue;
      if (r.type === 'attributes' && IGNORE_ATTR.test(r.attributeName)) continue;
      if (!t.closest(WATCH.join(', ')) && !(r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].some((n) => n.nodeType === 1 && (n.localName?.startsWith('dp-') || n.querySelector?.('[class],dp-collection'))))) continue;
      schedule();
      return;
    }
  });
  mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  // An action's key acts on the record in front of the person: the one-at-a-
  // time view's current record, or the record open in a detail.
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('[contenteditable],input,textarea,select')) return;
    const k = e.key.toLowerCase();
    for (const col of document.querySelectorAll('dp-collection[data-dp-fit="focus"]')) {
      const cur = col.__cur && byId(col.__cur);
      const a = cur && actionsOf(col).find((x) => x.getAttribute('for') === 'item' && shortcutOf(x).toLowerCase() === k);
      if (a) { e.preventDefault(); focusAct(col, a, cur); return; }
      if (cur && (k === 'j' || k === 'arrowright')) { e.preventDefault(); col.querySelector('.dp-focusbar [data-next]')?.click(); return; }
      if (cur && (k === 'k' || k === 'arrowleft') && !actionsOf(col).some((x) => shortcutOf(x).toLowerCase() === 'k')) { e.preventDefault(); col.querySelector('.dp-focusbar [data-prev]')?.click(); return; }
    }
    for (const od of document.querySelectorAll('dp-overview-detail[data-dp-has-open]')) {
      const col = kids(od, 'dp-collection')[0]; const item = col && items(col).find((i) => idOf(i) === od.getAttribute('open'));
      const a = item && actionsOf(col).find((x) => x.getAttribute('for') === 'item' && shortcutOf(x).toLowerCase() === k && actionOffered(x, item));
      if (a) { e.preventDefault(); runAction(a, [item]); return; }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { for (const od of document.querySelectorAll('dp-overview-detail[data-dp-has-open]')) if (['dialog', 'sheet', 'push'].includes(od.dataset.dpFit)) setAttr(od, 'open', null, { look: true }); }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z' && M() && !e.target.closest?.('[contenteditable],input,textarea,select')) {
      if (e.defaultPrevented) return;
      e.preventDefault();
      if (e.shiftKey) M().redo(); else M().undo();
      schedule();
    }
  });
  window.dpml = { paint: paintAll, schedule, version: VOCAB.VERSION };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paintAll); else paintAll();
})();
