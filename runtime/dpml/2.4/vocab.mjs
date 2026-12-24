// The DPML 2 vocabulary, as data. The web kit, the Swift kit, the validator
// and the guidelines on the DPML 2 page all read this one object, so a value
// the validator accepts is a value both renderers can draw.
//
// `needs` is the room, in CSS pixels or points (the same number on both), that
// a drawn form of a value takes. A renderer walks a dimension's `fits` in
// order and draws the first whose need is met by the pattern's own width.
// Nothing in a DPML file mentions a width; this is where widths live.

export const VERSION = '2.4';

// The three things a device decides. Form factors are combinations of them.
export const CONTEXTS = {
  room: { compact: 'under 600 points of the pattern\'s own width', regular: '600 to 1100', wide: 'over 1100' },
  hand: { pointer: 'a mouse or trackpad, with hover and a keyboard', touch: 'a finger: no hover, 44 point targets, a hold before a drag' },
  host: { web: 'a browser, or Marble for Mac (Electron)', ios: 'Marble for iPhone and iPad, in SwiftUI', macos: 'a native Mac window, in SwiftUI' },
};
export const COMPACT_BELOW = 600;

export const FORM_FACTORS = {
  desk: { room: 'regular or wide', hand: 'pointer', host: 'web or macos', says: 'A desk is a room: panes side by side, hover, menus and keys.' },
  web: { room: 'any, and it changes', hand: 'either', host: 'web', says: 'The browser is any size at any moment, and a link has to land somewhere.' },
  phone: { room: 'compact', hand: 'touch', host: 'ios', says: 'A phone is one thing at a time, held in a hand.' },
};

const TYPES = ['text', 'long-text', 'choice', 'toggle', 'person', 'date', 'number', 'money', 'url', 'image',
  // 2.1: what the expressiveness probe found missing (express/score-r1.json)
  'datetime', 'time', 'email', 'tags', 'color', 'range', 'rating', 'dates', 'ref', 'refs', 'records',
  // 2.2: from the held-out round
  'month', 'referrers',
  // 2.3: the rest of the atlas
  'place', 'code', 'file', 'audio', 'video', 'reactions', 'anchor'];
const WORD_TYPES = new Set(['text', 'long-text', 'code']);
// Fields kept as a child element that is not words: a picture, a file, a sound, a film.
export const MEDIA_TYPES = new Set(['image', 'file', 'audio', 'video']);
export const FIELD_TYPES = TYPES;
export const isWordType = (t) => WORD_TYPES.has(t);
// Types whose value is an attribute on the record (everything but words,
// pictures and nested records).
export const isScalarType = (t) => !WORD_TYPES.has(t) && !MEDIA_TYPES.has(t) && t !== 'records' && t !== 'referrers';
export const GROUPABLE = ['choice', 'person', 'ref', 'date', 'datetime', 'toggle'];

// Each pattern: its atlas id, the dimensions it takes, their values, how each
// value fits, and what each value is called where a person sees it.
export const PATTERNS = {
  app: {
    atlas: 'app-shell', tag: 'dp-app',
    dims: {
      nav: {
        values: ['sidebar', 'tabs', 'none'], default: 'sidebar',
        names: { sidebar: 'Sidebar', tabs: 'Tabs', none: 'None' },
        fits: { sidebar: [{ as: 'sidebar', needs: 760 }, { as: 'tab-bar', needs: 0 }], tabs: [{ as: 'tabs', needs: 600 }, { as: 'tab-bar', needs: 0 }], none: [{ as: 'none', needs: 0 }] },
      },
    },
    state: { current: 'look' },
    swift: { sidebar: 'NavigationSplitView', 'tab-bar': 'TabView', tabs: 'TabView (.sidebarAdaptable)' },
  },
  'overview-detail': {
    atlas: 'overview-detail', tag: 'dp-overview-detail',
    dims: {
      'open-in': {
        values: ['side-by-side', 'push', 'pop-up', 'in-place'], default: 'side-by-side',
        names: { 'side-by-side': 'Side by side', push: 'Push', 'pop-up': 'Pop-up', 'in-place': 'In place' },
        fits: {
          // Side by side needs what the overview needs in its own first form
          // plus a detail pane, so a board keeps its columns: when both do not
          // fit, the detail opens over the board, and only on a phone does it push.
          'side-by-side': [{ as: 'side-by-side', needs: 'overview' }, { as: 'dialog', needs: 600 }, { as: 'push', needs: 0 }],
          push: [{ as: 'push', needs: 0 }],
          'pop-up': [{ as: 'dialog', needs: 600 }, { as: 'sheet', needs: 0 }],
          'in-place': [{ as: 'in-place', needs: 0 }],
        },
      },
    },
    state: { open: 'look' },
    swift: { 'side-by-side': 'NavigationSplitView', push: 'NavigationStack + navigationDestination', dialog: '.sheet (form sheet)', sheet: '.sheet with detents', 'in-place': 'DisclosureGroup' },
  },
  detail: { atlas: 'property-inspector', tag: 'dp-detail', dims: {}, attrs: ['fields'] },
  tabs: {
    atlas: 'tabs', tag: 'dp-tabs',
    dims: {
      style: {
        values: ['segmented', 'underline'], default: 'segmented',
        names: { segmented: 'Segmented', underline: 'Underline' },
        fits: { segmented: [{ as: 'segmented', needs: 'labels' }, { as: 'menu', needs: 0 }], underline: [{ as: 'underline', needs: 'labels' }, { as: 'menu', needs: 0 }] },
      },
    },
    state: { current: 'look' },
    swift: { segmented: 'Picker(.segmented)', underline: 'Picker(.segmented)', menu: 'Picker(.menu)' },
  },
  dashboard: {
    atlas: 'dashboard', tag: 'dp-dashboard',
    dims: {
      arrangement: {
        values: ['grid', 'column'], default: 'grid',
        names: { grid: 'Grid', column: 'Column' },
        fits: { grid: [{ as: 'grid', needs: 600 }, { as: 'column', needs: 0 }], column: [{ as: 'column', needs: 0 }] },
      },
    },
    swift: { grid: 'LazyVGrid(.adaptive(minimum: 260))', column: 'VStack' },
  },
  form: {
    atlas: 'form', tag: 'dp-form',
    dims: {
      labels: {
        values: ['top', 'left'], default: 'top',
        names: { top: 'Above the field', left: 'Beside the field' },
        fits: { top: [{ as: 'top', needs: 0 }], left: [{ as: 'left', needs: 560 }, { as: 'top', needs: 0 }] },
      },
      commit: { values: ['instant'], default: 'instant', names: { instant: 'As you go' }, fits: { instant: [{ as: 'instant', needs: 0 }] } },
    },
    swift: { top: 'Form', left: 'Form + LabeledContent' },
  },
  collection: {
    atlas: 'browse-collections', tag: 'dp-collection',
    dims: {
      view: {
        values: ['list', 'task-list', 'cards', 'kanban-board', 'data-table', 'calendar', 'timeline', 'chart', 'tree', 'thread', 'focus', 'matrix', 'canvas', 'pivot',
          // 2.3
          'compare', 'graph', 'slots', 'map', 'player'], default: 'list',
        names: { list: 'List', 'task-list': 'Checklist', cards: 'Cards', 'kanban-board': 'Board', 'data-table': 'Table', calendar: 'Calendar', timeline: 'Timeline', chart: 'Chart', tree: 'Tree', thread: 'Thread', focus: 'One at a time', matrix: 'Grid', canvas: 'Plan', pivot: 'Grid by two',
          compare: 'Compare', graph: 'Graph', slots: 'Times', map: 'Map', player: 'Player' },
        atlas: { list: 'feed', 'task-list': 'task-list', cards: 'card', 'kanban-board': 'kanban-board', 'data-table': 'data-table', calendar: 'calendar', timeline: 'gantt-timeline', chart: 'chart', tree: 'tree-view', thread: 'chat-thread', focus: 'carousel', matrix: 'task-list', canvas: 'zoomable-canvas', pivot: 'pivot-table',
          compare: 'comparison-table', graph: 'node-editor', slots: 'availability-picker', map: 'map-explorer', player: 'media-player' },
        fits: {
          list: [{ as: 'list', needs: 0 }],
          'task-list': [{ as: 'task-list', needs: 0 }],
          cards: [{ as: 'cards', needs: 0 }],
          // A board needs a column's width per group; under that it shows one
          // column at a time with a switcher. Never sideways.
          'kanban-board': [{ as: 'columns', needs: 'groups' }, { as: 'paged', needs: 0 }],
          // A table needs its columns; under that each row stacks into a card.
          'data-table': [{ as: 'table', needs: 'columns' }, { as: 'stacked', needs: 0 }],
          // 2.1 views. A month needs seven columns of 64; under that it is an
          // agenda. A timeline needs room for its lanes' labels and a scale;
          // under that it is a list by lane. A plan needs its plane; under that
          // it lists records with their coordinates.
          calendar: [{ as: 'calendar', needs: 0 }],
          timeline: [{ as: 'timeline', needs: 480 }, { as: 'lanes', needs: 0 }],
          chart: [{ as: 'chart', needs: 0 }],
          tree: [{ as: 'tree', needs: 0 }],
          thread: [{ as: 'thread', needs: 0 }],
          focus: [{ as: 'focus', needs: 0 }],
          matrix: [{ as: 'matrix', needs: 'days' }, { as: 'matrix-week', needs: 0 }],
          canvas: [{ as: 'canvas', needs: 420 }, { as: 'placed-list', needs: 0 }],
          // A grid by two fields needs a row label and a cell per column;
          // under that it lists each row's cells.
          pivot: [{ as: 'pivot', needs: 'cells' }, { as: 'pivot-list', needs: 0 }],
          // 2.3. Compare needs a label column and a column per record; under
          // that it shows one record at a time. A graph needs room to lay out
          // its layers; slots a week of day columns; a map a plane worth
          // panning; a player puts its queue beside the stage when both fit.
          compare: [{ as: 'compare', needs: 'compare' }, { as: 'compare-one', needs: 0 }],
          graph: [{ as: 'graph', needs: 480 }, { as: 'graph-list', needs: 0 }],
          slots: [{ as: 'slots', needs: 512 }, { as: 'slots-agenda', needs: 0 }],
          map: [{ as: 'map', needs: 300 }, { as: 'map-list', needs: 0 }],
          player: [{ as: 'player-wide', needs: 720 }, { as: 'player', needs: 0 }],
        },
      },
      span: {
        values: ['month', 'week', 'agenda'], default: 'month',
        names: { month: 'Month', week: 'Week', agenda: 'Agenda' },
        fits: { month: [{ as: 'month', needs: 448 }, { as: 'agenda', needs: 0 }], week: [{ as: 'week', needs: 600 }, { as: 'agenda', needs: 0 }], agenda: [{ as: 'agenda', needs: 0 }] },
      },
      scale: {
        values: ['day', 'week', 'month', 'all'], default: 'all',
        names: { day: 'Day', week: 'Week', month: 'Month', all: 'Whole' },
        fits: { day: [{ as: 'day', needs: 0 }], week: [{ as: 'week', needs: 0 }], month: [{ as: 'month', needs: 0 }], all: [{ as: 'all', needs: 0 }] },
      },
      mark: {
        values: ['bar', 'line', 'table'], default: 'bar',
        names: { bar: 'Bars', line: 'Lines', table: 'Table' },
        fits: { bar: [{ as: 'bar', needs: 0 }], line: [{ as: 'line', needs: 0 }], table: [{ as: 'table', needs: 0 }] },
      },
      density: {
        values: ['compact', 'standard', 'comfortable'], default: 'standard',
        names: { compact: 'Compact', standard: 'Standard', comfortable: 'Comfortable' },
        fits: { compact: [{ as: 'compact', needs: 0 }], standard: [{ as: 'standard', needs: 0 }], comfortable: [{ as: 'comfortable', needs: 0 }] },
      },
      reorder: { values: ['manual', 'none'], default: 'manual', names: { manual: 'By hand', none: 'Fixed' }, fits: { manual: [{ as: 'manual', needs: 0 }], none: [{ as: 'none', needs: 0 }] } },
    },
    attrs: ['group-by', 'sort-by', 'show', 'add', 'removable', 'empty', 'field',
      // 2.1
      'where', 'filter', 'filtered', 'search', 'highlight', 'cover', 'numbered',
      'date-by', 'end-by', 'color-by', 'start-by', 'bucket', 'parent-by', 'author-by', 'time-by', 'me', 'days', 'x-by', 'y-by', 'w-by', 'h-by', 'unit', 'width', 'height', 'background',
      // 2.2
      'rows-by', 'cols-by', 'summary', 'unique',
      // 2.3
      'derive', 'log', 'limit', 'page-size', 'page', 'picked', 'links-by', 'context', 'window', 'advance', 'reply-by', 'resolve-by', 'on-by', 'run',
      'at-by', 'tiles', 'credit', 'center', 'zoom', 'src-by', 'now-by',
      // 2.4: one name for one thing (ALIASES below): a chart's measure, a pivot's value-by
      'measure', 'value-by'],
    // Where a person is looking in a collection: filed as looks, each person's own.
    state: { filtered: 'look', page: 'look', picked: 'look', window: 'look', center: 'look', zoom: 'look' },
    // Which attributes a view reads, so the validator can check them.
    viewAttrs: { calendar: ['date-by'], timeline: ['start-by'], chart: ['x'], tree: ['parent-by'], matrix: ['by'], canvas: ['x-by', 'y-by'], pivot: ['rows-by', 'cols-by'], graph: ['links-by'], slots: ['start-by'], map: ['at-by'], player: ['src-by'] },
    // Choosable attributes that are not dimensions: their values are field names.
    fieldChoices: ['group-by', 'sort-by'],
    // Room a board column and a table column take, for `needs` above.
    room: { boardColumn: 236, boardGap: 10, tableTitle: 220, tableField: 120, tablePad: 24, matrixName: 160, matrixDay: 30, pivotRow: 140, pivotCell: 64, compareRow: 140, compareCol: 170 },
    swift: { list: 'List', 'task-list': 'List + Toggle rows', cards: 'LazyVGrid(.adaptive(minimum: 220))', columns: 'ScrollView { HStack of column Lists }', paged: 'Picker(.segmented) over one column', table: 'Table', stacked: 'List of cards',
      calendar: 'LazyVGrid of 7 days / agenda List', timeline: 'Canvas or GeometryReader bars by lane', lanes: 'List by lane', chart: 'Swift Charts (BarMark, LineMark)', tree: 'OutlineGroup / List(children:)', thread: 'ScrollView of bubbles + composer', focus: 'one record + toolbar keys', matrix: 'Grid of day cells', canvas: 'ZStack positioned by fields',
      compare: 'Grid: a label column and a column per record', 'compare-one': 'TabView(.page) of records, differences marked', graph: 'Canvas edges under positioned nodes', 'graph-list': 'List with linked chips',
      slots: 'Grid of days by times', 'slots-agenda': 'List by day', map: 'MapKit Map with Annotation per record', 'map-list': 'List with coordinates', player: 'AVPlayer stage over a reorderable List', 'player-wide': 'HStack: stage and queue' },
  },
  stat: {
    atlas: 'stat-tile', tag: 'dp-stat',
    dims: { as: { values: ['tile', 'bar', 'ring'], default: 'tile', names: { tile: 'Number', bar: 'Bar', ring: 'Ring' }, fits: { tile: [{ as: 'tile', needs: 0 }], bar: [{ as: 'bar', needs: 0 }], ring: [{ as: 'ring', needs: 0 }] } } },
    attrs: ['of', 'measure', 'where', 'format', 'label', 'max'], swift: { stat: 'LabeledContent / Gauge', bar: 'ProgressView(value:total:)', ring: 'Gauge(.accessoryCircularCapacity)' },
  },
  value: { atlas: 'stat-tile', tag: 'dp-value', dims: {}, attrs: ['of', 'measure', 'where', 'format'] },
  island: { atlas: null, tag: 'dp-island', dims: {}, attrs: ['alt'], swift: { island: 'WKWebView, or the alt text' } },
  // 2.1
  view: { atlas: 'coordinated-views', tag: 'dp-view', dims: {}, attrs: ['of'], borrows: 'collection' },
  action: { atlas: 'bulk-actions', tag: 'dp-action', dims: {}, attrs: ['label', 'set', 'remove', 'confirm', 'shortcut', 'for', 'where', 'run', 'of', 'add', 'with', 'says'] },
  steps: {
    atlas: 'wizard', tag: 'dp-steps',
    dims: { style: { values: ['numbered', 'bar'], default: 'numbered', names: { numbered: 'Numbered', bar: 'Bar' }, fits: { numbered: [{ as: 'numbered', needs: 480 }, { as: 'bar', needs: 0 }], bar: [{ as: 'bar', needs: 0 }] } } },
    state: { current: 'file' }, swift: { numbered: 'step header + NavigationStack', bar: 'ProgressView + title' },
  },
  document: {
    atlas: 'document-editor', tag: 'dp-document',
    // 2.3: a document marked read is a reader, and these two are its open dimensions.
    dims: {
      size: { values: ['small', 'standard', 'large'], default: 'standard', names: { small: 'Small', standard: 'Standard', large: 'Large' }, fits: { small: [{ as: 'small', needs: 0 }], standard: [{ as: 'standard', needs: 0 }], large: [{ as: 'large', needs: 0 }] } },
      line: { values: ['narrow', 'standard', 'wide'], default: 'standard', names: { narrow: 'Narrow', standard: 'Standard', wide: 'Wide' }, fits: { narrow: [{ as: 'narrow', needs: 0 }], standard: [{ as: 'standard', needs: 0 }], wide: [{ as: 'wide', needs: 640 }, { as: 'standard', needs: 0 }] } },
    },
    attrs: ['read', 'at'], state: { at: 'look' }, swift: { document: 'TextEditor per block (AttributedString)', read: 'ScrollView of Text, scrollPosition kept' },
  },
  contents: { atlas: 'contextual-help', tag: 'dp-contents', dims: {}, attrs: ['for'], swift: { contents: 'List of headings, scrollTo on press' } },
  // 2.3
  picture: { atlas: 'card', tag: 'dp-picture', dims: {}, attrs: [], swift: { picture: 'Canvas drawing the SVG subset' } },
  sheet: { atlas: 'spreadsheet', tag: 'dp-sheet', dims: {}, attrs: ['cols', 'rows', 'head', 'widths'], swift: { sheet: 'ScrollView([.horizontal, .vertical]) { Grid }' } },
  cell: { atlas: 'spreadsheet', tag: 'dp-cell', dims: {}, attrs: ['at', 'calc'] },
  banner: {
    atlas: 'banner', tag: 'dp-banner',
    dims: { tone: { values: ['note', 'good', 'warn', 'bad'], default: 'note', names: { note: 'Note', good: 'Good', warn: 'Warning', bad: 'Problem' }, fits: { note: [{ as: 'note', needs: 0 }], good: [{ as: 'good', needs: 0 }], warn: [{ as: 'warn', needs: 0 }], bad: [{ as: 'bad', needs: 0 }] } } },
    attrs: ['dismiss', 'dismissed'], state: { dismissed: 'look' }, swift: { banner: 'a tinted row with its words and actions' },
  },
  tour: { atlas: 'onboarding-tour', tag: 'dp-tour', dims: {}, attrs: ['seen'], state: { seen: 'look' }, swift: { tour: '.popoverTip (TipKit-like) in order' } },
  tip: { atlas: 'onboarding-tour', tag: 'dp-tip', dims: {}, attrs: ['for', 'label'] },
  suggest: { atlas: 'suggestion-chips', tag: 'dp-suggest', dims: {}, attrs: ['for', 'send'], swift: { suggest: 'ScrollView(.horizontal) of Buttons' } },
  rule: { atlas: 'form', tag: 'dp-rule', dims: {}, attrs: ['test', 'says', 'for', 'refuse'] },
};

// Attributes every dp element may carry, beside its dimensions.
export const COMMON_ATTRS = ['id', 'class', 'choose', 'compact', 'data-marble-id', 'style', 'hidden', 'lang', 'dir', 'when', 'help'];
// 2.4: one name for one thing. Six attributes changed names so that an
// attribute ending in -by always names the field a view reads, `measure` is
// always an aggregate (count, sum:field …) and `key` is always a record's
// name for references. The 2.3 spellings are still read: a reader turns an
// old name into the new one when the new one is absent (tree.mjs, the web
// kit), and the validator asks a file that declares 2.4 or later to write
// the new one. Per element: old name -> new name.
export const ALIASES = {
  'dp-collection': { x: 'x-by', y: 'measure', by: 'date-by', value: 'value-by' },
  'dp-view': { x: 'x-by', y: 'measure', by: 'date-by', value: 'value-by' },
  'dp-action': { key: 'shortcut' },
  'dp-document': { measure: 'line' },
};
// The new name for an attribute of an element, or the name as it is.
export const canonicalName = (tag, name) => ALIASES[tag]?.[name] || name;
// The old name an element may still carry for a new one, or null.
export const olderName = (tag, name) => { const a = ALIASES[tag]; if (!a) return null; for (const [o, n] of Object.entries(a)) if (n === name) return o; return null; };

// State kept on the page itself rather than on a pattern: who the person is
// (2.3, §12.1), a look on <body>, so the owner and each visitor keep their own.
export const BODY_STATE = { me: 'look' };

export const OTHER_ATTRS = {
  'dp-app': ['current', 'label', 'palette'],
  'dp-place': ['label', 'icon', 'badge'],
  'dp-overview-detail': ['open'],
  'dp-detail': ['fields'],
  'dp-tabs': ['current'],
  'dp-tab': ['label', 'badge'],
  'dp-field': ['name', 'type', 'label', 'role', 'value', 'hint', 'currency', 'required', 'min', 'max', 'step', 'placeholder',
    'calc', 'one', 'pattern', 'of', 'format', 'view', 'show', 'add', 'removable', 'sort-by', 'reorder', 'numbered', 'author-by', 'time-by', 'me', 'by', 'where',
    // 2.3
    'as', 'suggest', 'lang', 'reply-by', 'resolve-by', 'on-by', 'links-by', 'limit'],
  'dp-form': ['search'],
  'dp-step': ['label', 'badge'],
  // Kept in the file, not as a look: how far the work has got (SPEC §4).
  'dp-steps': ['current'],
  'dp-stat': ['calc', 'shown'],
  'dp-value': ['calc', 'shown'],
};

export const MEASURES = ['count', 'sum', 'avg', 'min', 'max', 'share'];
export const FORMATS = ['number', 'money', 'percent', 'date', 'ago', 'days'];
export const OPTION_ATTRS = ['value', 'limit', 'to', 'when'];

// The gesture each pattern offers, and the op it files.
export const GESTURES = [
  { on: 'collection', gesture: 'Type in a word field', op: 'setText the field element, on blur or a pause' },
  { on: 'list, task-list, cards', gesture: 'Drag to reorder (touch: hold, then drag)', op: 'move' },
  { on: 'task-list', gesture: 'Tick', op: 'setAttr the toggle field ("" or null)' },
  { on: 'kanban-board', gesture: 'Drag to another column', op: 'setAttr the group field, then move' },
  { on: 'kanban-board on touch', gesture: 'Move to …', op: 'setAttr the group field' },
  { on: 'data-table', gesture: 'Edit a cell', op: 'setText or setAttr' },
  { on: 'collection with add', gesture: 'Add', op: 'insert a dp-item with defaults' },
  { on: 'collection with removable', gesture: 'Remove (touch: swipe)', op: 'remove, offered back' },
  { on: 'overview-detail', gesture: 'Open a record', op: 'setAttr open, as a look' },
  { on: 'tabs, app', gesture: 'Switch', op: 'setAttr current, as a look' },
  { on: 'form', gesture: 'Change a value', op: 'setAttr value' },
  { on: 'an open dimension', gesture: 'Choose', op: 'setAttr on the pattern' },
  // 2.1
  { on: 'a one toggle', gesture: 'Turn on', op: 'setAttr on this record, setAttr null on the one that had it' },
  { on: 'tags, refs', gesture: 'Add or remove a value', op: 'setAttr the whole list' },
  { on: 'nested records', gesture: 'Add, remove, edit, reorder', op: 'the same ops, inside the record' },
  { on: 'calendar', gesture: 'Press a day; drag an event to a day', op: 'insert with that date; setAttr the date' },
  { on: 'timeline', gesture: 'Drag a bar', op: 'setAttr start and end' },
  { on: 'canvas', gesture: 'Drag a record', op: 'setAttr x and y' },
  { on: 'matrix', gesture: 'Press a cell', op: 'setAttr the dates field' },
  { on: 'action', gesture: 'Press, or its key', op: 'its set as setAttrs, or remove; confirm first if it says so' },
  { on: 'steps', gesture: 'Next, Back', op: 'setAttr current' },
  { on: 'filter', gesture: 'Choose a value', op: 'setAttr filtered, as a look' },
  { on: 'document', gesture: 'Type; Enter; Mod+B', op: 'setText or setInner on the block; insert a block' },
  // 2.3
  { on: 'the first need for me', gesture: 'Say who you are', op: 'setAttr me on body, as a look' },
  { on: 'action with add', gesture: 'Press', op: 'insert the new record, with any set and remove, in one step' },
  { on: 'a logged collection', gesture: 'Any change', op: 'the change, then insert into the log' },
  { on: 'unique, a rule with refuse', gesture: 'A change that breaks it', op: 'nothing; the words say why' },
  { on: 'compare', gesture: 'Add to compare, take out', op: 'setAttr picked, as a look' },
  { on: 'graph', gesture: 'Drag from one record onto another', op: 'setAttr the links field' },
  { on: 'map', gesture: 'Drag a pin; press the map', op: 'setAttr the place; insert' },
  { on: 'player', gesture: 'Play another', op: 'setAttr the now toggle (one)' },
  { on: 'reactions', gesture: 'Press', op: 'setAttr the reactions field' },
  { on: 'thread', gesture: 'Reply; resolve', op: 'insert with the reply field; setAttr the resolve field' },
  { on: 'file, audio, video', gesture: 'Choose or drop a file', op: 'upload, then insert or setAttr the field element' },
  { on: 'sheet', gesture: 'Type in a cell; type =…', op: 'setText (or insert the cell); setAttr calc' },
  { on: 'canvas', gesture: 'Drag a handle', op: 'setAttr the width and height fields' },
  { on: 'timeline', gesture: 'Drag an end', op: 'setAttr the end' },
  { on: 'banner', gesture: 'Dismiss', op: 'setAttr dismissed, as a look' },
  { on: 'tour', gesture: 'Next, Done', op: 'setAttr seen, as a look' },
  { on: 'page-size', gesture: 'Next, previous page', op: 'setAttr page, as a look' },
];

// The per-pattern guideline for each form factor. The DPML 2 page draws its
// guideline table from this, and both kits do what it says.
export const GUIDE = {
  app: {
    desk: 'A sidebar one shade back, its places as words. Mod+1…9 go to places; the current one is derived, never stored.',
    web: 'Each place has a URL, so a link lands there. Under 760 points the sidebar becomes a tab bar.',
    phone: 'A tab bar at the sill for up to five places, a More place after that. Each place keeps its own scroll and stack.',
  },
  'overview-detail': {
    desk: 'Side by side with a seam that can be dragged. Arrow keys move the open record; Return edits its title.',
    web: 'Side by side while the overview\'s own form and a 360 point detail both fit; then the detail opens over the overview as a dialog; under 600 points it pushes.',
    phone: 'Push: the detail slides in over the list and the top bar carries the way back. Pop-up opens as a sheet with a medium detent.',
  },
  'kanban-board': {
    desk: 'Columns side by side, 236 points each. Drag between them; the card follows the pointer one to one and springs on release.',
    web: 'When the columns no longer fit, one column at a time with a switcher. Never a sideways scroll.',
    phone: 'One column at a time, switched by a segmented control. Hold a card to drag it within its column; Move to … in its menu to change column.',
  },
  'data-table': {
    desk: 'Columns with a sticky header and tabular figures. Click a header to sort, for this look only. Tab moves between cells.',
    web: 'When the columns no longer fit, each row stacks into a card that leads with its title and two fields.',
    phone: 'Stacked cards. A tap opens the record; fields edit in its detail, not in a cell.',
  },
  list: {
    desk: 'Rows of 36 points, the meta inline after the title. Hover shows the row\'s actions, and focus shows them too.',
    web: 'Under 520 points the meta wraps under the title.',
    phone: 'Rows of 48 points. Swipe to remove where removal is allowed; hold for the row\'s menu.',
  },
  'task-list': {
    desk: 'A check box at the start of each row; Space ticks the focused row.',
    web: 'The same, with the tick a 44 point target on a coarse pointer.',
    phone: 'The whole circle is the target. A ticked row stays where it is until the list is next opened.',
  },
  cards: {
    desk: 'A grid of cards at least 220 points wide.',
    web: 'As many columns as fit, down to one.',
    phone: 'One column of cards, or two for pictures.',
  },
  form: {
    desk: 'Labels beside fields when 560 points fit. Changes apply as they are made; there is no Save.',
    web: 'Labels above fields under 560 points.',
    phone: 'Labels above, fields typed at 17 points, the keyboard\'s return says what it does, and the field in use stays above the keyboard.',
  },
  tabs: {
    desk: 'A segmented control or underlined words, Mod+Shift+[ and ] to move.',
    web: 'When the labels no longer fit, a menu that names the current tab.',
    phone: 'A segmented control for up to four short labels, a menu after that.',
  },
  calendar: {
    desk: 'A month of seven columns, events as one-line chips; press a day to add, drag a chip to move it.',
    web: 'Under 448 points a month becomes an agenda of days with events; a week under 600.',
    phone: 'The agenda, today first; a long press on a day adds an event there.',
  },
  timeline: {
    desk: 'Lanes down the side, time across; bars drag to move. Day, week, month or the whole span.',
    web: 'Under 480 points the timeline becomes a list by lane, each segment with its dates.',
    phone: 'The list by lane, next item first; a segment opens as a sheet.',
  },
  chart: {
    desk: 'Bars or lines over the records, the measure on the side; press a bar to filter by it.',
    web: 'The same chart at any width; labels thin out before marks shrink.',
    phone: 'Swift Charts on iOS; the table mark is a list of rows.',
  },
  thread: {
    desk: 'Messages in order, the person\'s own on the right; a composer at the end, Return sends.',
    web: 'The same; the composer stays in view as the thread scrolls.',
    phone: 'The composer rides the keyboard; the thread keeps its last message in view.',
  },
  focus: {
    desk: 'One record, large; actions with keys act and move on; J and K step.',
    web: 'The same, with the actions as buttons too.',
    phone: 'One record a screen; the actions sit at the thumb.',
  },
  compare: {
    desk: 'A label column and a column of 170 points per record; rows whose values differ are marked; a column head chooses.',
    web: 'When the columns no longer fit, one record at a time with a switcher, the differing rows still marked.',
    phone: 'One record a page, swiped; the differences stay marked.',
  },
  graph: {
    desk: 'Nodes laid out in layers by their links, or where the file places them; drag from a node onto another to link them.',
    web: 'Under 480 points a list, each record with chips for what it leads to.',
    phone: 'The list; a record opens to change its links.',
  },
  slots: {
    desk: 'A week of day columns by times; each free time is a button that books or opens.',
    web: 'Under 512 points an agenda: each day with its times in a row that wraps.',
    phone: 'The agenda, today first; a time is a 44 point target.',
  },
  map: {
    desk: 'Pins over tiles the file names, or over a plain plane with a scale; drag a pin to move it.',
    web: 'Under 300 points a list of places with their coordinates.',
    phone: 'MapKit, with the person’s own map; a pin opens its record as a sheet.',
  },
  player: {
    desk: 'The stage, and the queue beside it over 720 points; Space plays and pauses.',
    web: 'The stage over the queue under 720 points.',
    phone: 'The stage at the top, the queue under it; the system’s Now Playing controls.',
  },
  dashboard: {
    desk: 'A grid of tiles 260 points or wider.',
    web: 'One column under 600 points, in the order the file gives.',
    phone: 'One column; a stat tile is a row with its number at the end.',
  },
};

export function patternByTag(tag) {
  for (const [k, p] of Object.entries(PATTERNS)) if (p.tag === tag) return [k, p];
  return [null, null];
}

// Which drawn form a value takes in a given room. `ctx` supplies the numbers a
// `needs` of 'groups', 'columns' or 'labels' depends on.
export function fitFor(patternKey, dim, value, width, ctx = {}) {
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
