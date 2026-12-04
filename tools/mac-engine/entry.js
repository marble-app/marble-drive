// The sync engine as Marble for Mac carries it.
//
// A Mac never runs the drive's host. It needs the engine for one job: when it
// is offline, it applies your own edits to the documents you keep offline, so
// a page reopens as you left it. It applies them with the same code the PC
// runs (@bdhmin/marble/sync), bundled by build.mjs into one script that
// JavaScriptCore evaluates. When the PC answers again, its copy replaces the
// Mac's (Marble for Mac, "Offline mode").
//
// Everything here is plain ECMAScript: no Node, no DOM, no timers.

import { applyBatch, fixesFor, mergeText, rebaseBatch, textOfElement } from '@bdhmin/marble/sync';
import { openDocument } from '@bdhmin/marble/patcher';

const api = {
  // Filled in by build.mjs from the package it bundled.
  version: typeof MARBLE_VERSION === 'string' ? MARBLE_VERSION : 'source',
  openDocument,
  applyBatch,
  rebaseBatch,
  fixesFor,
  mergeText,
  textOfElement,

  // What the app calls: one batch of the person's own ops on a kept copy.
  // Returns the new bytes and the ops as the engine settled them, or throws
  // the engine's refusal, with the copy untouched.
  apply(source, ops, options = {}) {
    const doc = openDocument(source);
    const out = applyBatch(doc, ops, options);
    return { source: out.source, ops: out.ops };
  },

  // The same, for the app's bridge, which passes strings across.
  applyJSON(source, opsJSON, optionsJSON) {
    try {
      const out = api.apply(source, JSON.parse(opsJSON), optionsJSON ? JSON.parse(optionsJSON) : {});
      return JSON.stringify({ ok: true, source: out.source, ops: out.ops });
    } catch (error) {
      return JSON.stringify({ ok: false, error: String(error && error.message ? error.message : error) });
    }
  },
};

globalThis.MarbleSync = api;
