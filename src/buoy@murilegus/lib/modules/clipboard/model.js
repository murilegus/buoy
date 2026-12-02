/**
 * The Clipboard history (FEATURES M5 "Clipboard tab", SPEC §6b item 9, design/tabs "Tab
 * Clipboard", 2026-12-02, Ethan): what each copy was, the list's order, search, pins and names,
 * the caps, the cache's JSON, Clipboard Indicator's registry. Pure: source.js reads the clipboard
 * and keeps an image's bytes on the entry (`data`, never looked at here); tab.js draws.
 *
 * Entry: {id, kind: 'text'|'link'|'colour'|'image'|'files', text, html: ?string, uris: string[],
 *   image: ?{width, height, size, mime, digest}, data?: (the image's bytes, source.js),
 *   app: string, appName: string, at: number (ms), pinned: boolean, pinnedAt: number,
 *   name: ?string}
 *   text   what is pasted for text, a link, a colour; the uri-list for files; '' for an image
 *   html   the text/html the app offered with it (Shift+Enter pastes it)
 */

import {agoText, agoWords} from '../../kit/model/presentation.js';

/** How many recent entries are kept by default (`clipboard-history-size`); pins do not count. */
export const DEFAULT_SIZE = 50;
/** Longer text is not kept (SPEC §6b "size caps"): a log or a file read as text. */
export const MAX_TEXT = 256 * 1024;
/** Bigger images are not kept: a few hold the memory a long history of text would. */
export const MAX_IMAGE = 8 * 1024 * 1024;
/** `clipboard-keep`: how long an entry that is not pinned stays. */
export const KEEP_MS = Object.freeze({hour: 3600e3, day: 86400e3, week: 7 * 86400e3, forever: Infinity});

const isStr = v => typeof v === 'string';
const isNum = v => typeof v === 'number' && Number.isFinite(v);

// --- what a copy is ---------------------------------------------------------------------------

const LINK = /^(?:(?:https?|ftp|file):\/\/|mailto:)\S+$/i;
const WWW = /^www\.[^\s.]+\.\S+$/i;

/**
 * @param {*} text
 * @returns {?string} the link to open: the text itself, or https:// before a bare www. one;
 *   null when the text is not one link on one line
 */
export function linkOf(text) {
    if (!isStr(text))
        return null;
    const t = text.trim();
    if (t.length > 2048 || /\s/.test(t))
        return null;
    if (LINK.test(t))
        return t;
    return WWW.test(t) ? `https://${t}` : null;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * A CSS colour, as a designer copies one: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(),
 * hsl()/hsla().
 *
 * @param {*} text
 * @returns {?{r: number, g: number, b: number, a: number}} 0–255 each, alpha 0–1; null otherwise
 */
export function colourOf(text) {
    if (!isStr(text))
        return null;
    const t = text.trim().toLowerCase();
    let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t);
    if (m) {
        let h = m[1];
        if (h.length <= 4)
            h = [...h].map(c => c + c).join('');
        const n = i => parseInt(h.slice(i, i + 2), 16);
        return {r: n(0), g: n(2), b: n(4), a: h.length === 8 ? Math.round(n(6) / 255 * 100) / 100 : 1};
    }
    m = /^(rgba?|hsla?)\(\s*([^)]*)\)$/.exec(t);
    if (!m)
        return null;
    const parts = m[2].split(/\s*[,/]\s*|\s+/).filter(Boolean);
    if (parts.length < 3 || parts.length > 4)
        return null;
    const num = (s, pct) => {
        const v = parseFloat(s);
        if (!Number.isFinite(v) || !/^-?[\d.]+(%|deg)?$/.test(s))
            return NaN;
        return s.endsWith('%') ? v / 100 * pct : v;
    };
    const a = parts[3] !== undefined ? num(parts[3], 1) : 1;
    if (m[1].startsWith('rgb')) {
        const [r, g, b] = parts.slice(0, 3).map(s => num(s, 255));
        if ([r, g, b, a].some(v => !Number.isFinite(v)) || [r, g, b].some(v => v < 0 || v > 255) || a < 0 || a > 1)
            return null;
        return {r: Math.round(r), g: Math.round(g), b: Math.round(b), a};
    }
    const h = num(parts[0], 360), s = num(parts[1], 1), l = num(parts[2], 1);
    if (![h, s, l, a].every(Number.isFinite) || !parts[1].endsWith('%') || !parts[2].endsWith('%') || a < 0 || a > 1)
        return null;
    // HSL → RGB (CSS Color 4)
    const f = k => {
        const n = (k + h / 30) % 12;
        return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(n - 3, 9 - n, 1));
    };
    return {r: Math.round(clamp(f(0), 0, 1) * 255), g: Math.round(clamp(f(8), 0, 1) * 255), b: Math.round(clamp(f(4), 0, 1) * 255), a};
}

/**
 * The colour's three ways to copy it (the colour row's buttons, design/tabs).
 *
 * @param {{r: number, g: number, b: number, a: number}} c
 * @returns {{hex: string, rgb: string, hsl: string}}
 */
export function colourForms({r, g, b, a = 1}) {
    const hx = v => v.toString(16).padStart(2, '0').toUpperCase();
    const alpha = a < 1;
    const R = r / 255, G = g / 255, B = b / 255;
    const max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2, d = max - min;
    let h = 0, s = 0;
    if (d) {
        s = d / (1 - Math.abs(2 * l - 1));
        if (max === R)
            h = ((G - B) / d) % 6;
        else if (max === G)
            h = (B - R) / d + 2;
        else
            h = (R - G) / d + 4;
        h = Math.round(h * 60 + 360) % 360;
    }
    const pct = v => `${Math.round(v * 100)}%`;
    return {
        hex: `#${hx(r)}${hx(g)}${hx(b)}${alpha ? hx(Math.round(a * 255)) : ''}`,
        rgb: alpha ? `rgba(${r}, ${g}, ${b}, ${a})` : `rgb(${r}, ${g}, ${b})`,
        hsl: alpha ? `hsla(${h}, ${pct(s)}, ${pct(l)}, ${a})` : `hsl(${h}, ${pct(s)}, ${pct(l)})`,
    };
}

/**
 * @param {*} text
 * @returns {'link'|'colour'|'text'} a text copy's kind
 */
export function textKind(text) {
    if (linkOf(text))
        return 'link';
    return colourOf(text) ? 'colour' : 'text';
}

/**
 * @param {object} e  an entry
 * @returns {string} what makes two copies the same one (copied again: it moves up, keeps its pin)
 */
export function keyOf(e) {
    if (e.kind === 'image')
        return `image:${e.image?.digest ?? e.id}`;
    if (e.kind === 'files')
        return `files:${(e.uris ?? []).join('\n')}`;
    return `text:${e.text}`;
}

/**
 * An image's size from its PNG header (IHDR), without decoding it: every app that copies an
 * image offers PNG (kit/model/clipboard.js imageMime).
 *
 * @param {*} head  the first 24 bytes or more (Uint8Array)
 * @returns {?{width: number, height: number}} null for anything that is not a PNG
 */
export function pngSize(head) {
    if (!(head instanceof Uint8Array) || head.length < 24)
        return null;
    const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
    if (SIG.some((b, i) => head[i] !== b) || String.fromCharCode(...head.slice(12, 16)) !== 'IHDR')
        return null;
    const u32 = i => head[i] * 2 ** 24 + (head[i + 1] << 16) + (head[i + 2] << 8) + head[i + 3];
    const width = u32(16), height = u32(20);
    return width && height ? {width, height} : null;
}

// --- the list ---------------------------------------------------------------------------------

/**
 * @param {object[]} list
 * @returns {object[]} pinned first in the order they were pinned, then the rest newest first
 */
export function ordered(list) {
    const pins = list.filter(e => e.pinned).sort((a, b) => (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0));
    const rest = list.filter(e => !e.pinned).sort((a, b) => b.at - a.at);
    return [...pins, ...rest];
}

/**
 * A new copy (or one copied again).
 *
 * @param {object[]} list
 * @param {object} entry  a new entry (its own id)
 * @param {object} [opts]
 * @param {number} [opts.max]  recent entries kept, pins aside
 * @returns {object[]} a new list: the entry first among the recent ones; the same copy already
 *   there is taken out, its pin and name carried over; the oldest past `max` dropped
 */
export function added(list, entry, {max = DEFAULT_SIZE} = {}) {
    const key = keyOf(entry);
    const old = list.find(e => keyOf(e) === key);
    const e = old ? {...entry, pinned: old.pinned, pinnedAt: old.pinnedAt, name: old.name} : entry;
    const rest = list.filter(x => x !== old);
    return trimmed([e, ...rest], max);
}

/**
 * @param {object[]} list
 * @param {number} max  recent entries kept
 * @returns {object[]} the oldest ones that are not pinned past `max` dropped
 */
export function trimmed(list, max) {
    const keep = new Set(list.filter(e => !e.pinned).sort((a, b) => b.at - a.at).slice(0, Math.max(0, max)));
    return list.filter(e => e.pinned || keep.has(e));
}

/**
 * @param {object[]} list
 * @param {string} keep  `clipboard-keep`
 * @param {number} now  ms
 * @returns {object[]} entries older than the window dropped; pins stay
 */
export function pruned(list, keep, now) {
    const ms = KEEP_MS[keep] ?? Infinity;
    return ms === Infinity ? list : list.filter(e => e.pinned || now - e.at < ms);
}

const change = (list, id, fn) => list.map(e => e.id === id ? fn(e) : e);

/**
 * @param {object[]} list
 * @param {string} id
 * @param {boolean} on
 * @param {number} now  ms
 * @returns {object[]} pinned at the end of the pins, or back among the recent ones (its name goes)
 */
export function pinned(list, id, on, now) {
    return change(list, id, e => on ? {...e, pinned: true, pinnedAt: now} : {...e, pinned: false, pinnedAt: 0, name: null});
}

/**
 * @param {object[]} list
 * @param {string} id
 * @param {*} name  a pinned entry's name; empty clears it
 * @returns {object[]}
 */
export function named(list, id, name) {
    const n = isStr(name) ? name.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    return change(list, id, e => e.pinned ? {...e, name: n || null} : e);
}

/**
 * Edit (design/tabs: Sửa): text, a link or a colour gets new text and its kind again; the html
 * goes (it was the old text's).
 *
 * @param {object[]} list
 * @param {string} id
 * @param {*} text
 * @returns {object[]} unchanged for an image or files, empty text, or text past MAX_TEXT
 */
export function edited(list, id, text) {
    if (!isStr(text) || !text.trim() || text.length > MAX_TEXT)
        return list;
    return change(list, id, e => e.kind === 'image' || e.kind === 'files' ? e : {...e, text, kind: textKind(text), html: null});
}

/**
 * @param {object[]} list
 * @param {string} id
 * @returns {object[]}
 */
export function removed(list, id) {
    return list.filter(e => e.id !== id);
}

/**
 * Clear (design/tabs: Xoá hỏi lại, mục ghim giữ nguyên).
 *
 * @param {object[]} list
 * @returns {object[]} the pinned ones
 */
export function cleared(list) {
    return list.filter(e => e.pinned);
}

/**
 * Ctrl+F11 / Ctrl+F12 (design/tabs cảnh 5): the entry before or after the one on the clipboard.
 *
 * @param {object[]} list
 * @param {?string} current  keyOf the entry on the clipboard now
 * @param {number} dir  +1 the next (older), -1 the previous
 * @returns {?{entry: object, index: number, count: number}} index 0-based in ordered(); null
 *   for an empty list
 */
export function stepped(list, current, dir) {
    const all = ordered(list);
    if (!all.length)
        return null;
    const at = all.findIndex(e => keyOf(e) === current);
    let index = (at + dir + all.length) % all.length;
    if (at < 0)
        index = dir > 0 ? 0 : all.length - 1;
    return {entry: all[index], index, count: all.length};
}

// --- search -----------------------------------------------------------------------------------

// one character as search compares it: lower case, no marks (ế → e), đ → d
const foldChar = c => c.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();

/**
 * @param {*} text
 * @returns {string} folded for search: case and Vietnamese (and other) marks ignored
 */
export function fold(text) {
    return isStr(text) ? [...text].map(foldChar).join('') : '';
}

/**
 * The parts of a line to draw, the match in bold (design/tabs cảnh 3).
 *
 * @param {*} text  what the row shows
 * @param {*} query
 * @returns {{text: string, match: boolean}[]} the whole text as one part when nothing matches
 */
export function highlight(text, query) {
    const t = isStr(text) ? text : '';
    const q = fold(isStr(query) ? query.trim() : '');
    if (!q)
        return [{text: t, match: false}];
    // the folded text, and for each folded character the original one it came from
    let folded = '';
    const from = [];
    const chars = [...t];
    let pos = 0;
    for (const c of chars) {
        const f = foldChar(c);
        for (let i = 0; i < f.length; i++)
            from.push(pos);
        folded += f;
        pos += c.length;
    }
    const at = folded.indexOf(q);
    if (at < 0)
        return [{text: t, match: false}];
    const start = from[at];
    const lastChar = from[at + q.length - 1];
    const end = lastChar + (t.codePointAt(lastChar) > 0xffff ? 2 : 1);
    return [{text: t.slice(0, start), match: false}, {text: t.slice(start, end), match: true}, {text: t.slice(end), match: false}]
        .filter(p => p.text);
}

/**
 * @param {object[]} list
 * @param {*} query
 * @returns {object[]} ordered() entries whose text, name, file names or app match; all of them
 *   for an empty query
 */
export function searched(list, query) {
    const q = fold(isStr(query) ? query.trim() : '');
    const all = ordered(list);
    if (!q)
        return all;
    return all.filter(e => [e.kind === 'files' ? namesOf(e).join(' ') : e.text, e.name, e.appName]
        .some(s => fold(s).includes(q)));
}

// --- words ------------------------------------------------------------------------------------

/**
 * @param {object} e  a files entry
 * @returns {string[]} the files' names, decoded
 */
export function namesOf(e) {
    return (e.uris ?? []).map(u => {
        const last = u.replace(/\/+$/, '').split('/').pop() ?? '';
        try {
            return decodeURIComponent(last);
        } catch {
            return last;
        }
    }).filter(Boolean);
}

/**
 * @param {number} bytes
 * @returns {string} "240 KB", "1.2 MB"
 */
export function sizeText(bytes) {
    if (!isNum(bytes) || bytes < 0)
        return '';
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 * 1024)
        return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`;
}

/**
 * @param {object} e
 * @returns {string} the row's line: the text on one line, "3 files: a.pdf, b.xlsx", "Image"
 */
export function titleOf(e) {
    if (e.kind === 'image')
        return 'Image';
    if (e.kind === 'files') {
        const names = namesOf(e);
        return names.length === 1 ? names[0] : `${names.length} files: ${names.slice(0, 3).join(', ')}`;
    }
    return e.text.replace(/\s+/g, ' ').trim();
}

/**
 * @param {object} e
 * @param {number} now  ms
 * @returns {string} under the row's line: "Firefox · 2 min", "Screenshot · 1920 × 1080 · 5 min",
 *   "Pinned · Office" (its name), "Pinned · Firefox"
 */
export function subtitleOf(e, now) {
    if (e.pinned)
        return `Pinned · ${e.name ?? e.appName}`;
    const dims = e.kind === 'image' && e.image?.width ? `${e.image.width} × ${e.image.height}` : null;
    return [e.appName, dims, agoText(e.at, now)].filter(Boolean).join(' · ');
}

/**
 * @param {object} e
 * @param {number} now  ms
 * @returns {string} the preview's line of facts: "Firefox · 2 min ago · 41 characters",
 *   "Screenshot · 5 min ago · 1920 × 1080 · 240 KB", "Files · 1 h ago · 3 files"
 */
export function factsOf(e, now) {
    const head = e.pinned ? ['Pinned', e.name] : [e.appName, agoWords(e.at, now)];
    let tail;
    if (e.kind === 'image')
        tail = e.image ? [e.image.width ? `${e.image.width} × ${e.image.height}` : null, sizeText(e.image.size)] : [];
    else if (e.kind === 'files')
        tail = [`${e.uris.length} ${e.uris.length === 1 ? 'file' : 'files'}`];
    else
        tail = [`${[...e.text].length} characters`];
    return [...head, ...tail].filter(Boolean).join(' · ');
}

/**
 * @param {boolean} terminal  the focused input says it is a terminal (Main.inputMethod
 *   content-purpose TERMINAL)
 * @returns {string[]} the keys to press, in order, then let go backwards: Shift+Insert, which
 *   pastes the clipboard in GTK, Qt, Electron and Firefox, Ctrl+Shift+Insert in a terminal (as
 *   Clipboard Indicator, keyboard.js)
 */
export function pasteKeys(terminal) {
    return terminal ? ['Control_L', 'Shift_L', 'Insert'] : ['Shift_L', 'Insert'];
}

// --- on disk ----------------------------------------------------------------------------------

const KINDS = new Set(['text', 'link', 'colour', 'image', 'files']);

/**
 * `clipboard-save` (SPEC §6b: in memory; under ~/.cache/buoy/ only if chosen).
 *
 * @param {object[]} list
 * @param {string} save  'off' | 'pinned' | 'all'
 * @returns {?string} the cache's JSON (an image by its digest: source.js writes `<digest>.png`
 *   beside it), null for 'off'
 */
export function serialized(list, save) {
    if (save !== 'pinned' && save !== 'all')
        return null;
    const entries = ordered(list).filter(e => save === 'all' || e.pinned).map(e => ({
        kind: e.kind, text: e.text, html: e.html ?? null, uris: e.uris ?? [], image: e.image ?? null,
        app: e.app, appName: e.appName, at: e.at, pinned: !!e.pinned, pinnedAt: e.pinnedAt ?? 0, name: e.name ?? null,
    }));
    return JSON.stringify({version: 1, entries});
}

/**
 * @param {*} text  the cache's JSON
 * @param {function(): string} newId
 * @returns {object[]} the entries that read right (an image still needs its bytes: source.js);
 *   anything else dropped
 */
export function deserialized(text, newId) {
    let json;
    try {
        json = JSON.parse(isStr(text) ? text : '');
    } catch {
        return [];
    }
    if (!json || json.version !== 1 || !Array.isArray(json.entries))
        return [];
    return json.entries.filter(e => e && KINDS.has(e.kind) && isNum(e.at) && isStr(e.text) &&
        (e.kind !== 'image' || (e.image && isStr(e.image.digest) && /^[0-9a-f]{16,128}$/.test(e.image.digest))) &&
        (e.kind !== 'files' || (Array.isArray(e.uris) && e.uris.length && e.uris.every(isStr))))
        .map(e => ({
            id: newId(), kind: e.kind, text: e.text, html: isStr(e.html) ? e.html : null,
            uris: e.kind === 'files' ? e.uris : [], image: e.kind === 'image' ? e.image : null,
            app: isStr(e.app) ? e.app : 'system', appName: isStr(e.appName) ? e.appName : '',
            at: e.at, pinned: e.pinned === true, pinnedAt: isNum(e.pinnedAt) ? e.pinnedAt : 0,
            name: e.pinned === true && isStr(e.name) && e.name ? e.name : null,
        }));
}

/**
 * Clipboard Indicator's history, once (prefs: Import from Clipboard Indicator): its
 * `~/.cache/clipboard-indicator@tudmotu.com/registry.txt`, a JSON list of {mimetype, contents,
 * favorite, tag?} oldest first (registry.js write); an image's contents is its file's path.
 *
 * @param {*} text  registry.txt
 * @param {number} now  ms: the imported entries get times just before it, in their order
 * @param {function(): string} newId
 * @returns {{entries: object[], images: {id: string, path: string}[]}} text entries ready; images
 *   still to read from their paths (source.js), each entry's id with its path
 */
export function importedIndicator(text, now, newId) {
    let json;
    try {
        json = JSON.parse(isStr(text) ? text : '');
    } catch {
        return {entries: [], images: []};
    }
    if (!Array.isArray(json))
        return {entries: [], images: []};
    const entries = [], images = [];
    json.forEach((item, i) => {
        if (!item || !isStr(item.contents) || !item.contents)
            return;
        const mime = isStr(item.mimetype) ? item.mimetype : 'text/plain;charset=utf-8';
        const pinnedNow = item.favorite === true;
        const base = {
            id: newId(), html: null, uris: [], image: null, app: 'clipboard-indicator',
            appName: 'Clipboard Indicator', at: now - (json.length - i) * 1000,
            pinned: pinnedNow, pinnedAt: pinnedNow ? i : 0,
            name: pinnedNow && isStr(item.tag) && item.tag.trim() ? item.tag.trim().slice(0, 60) : null,
        };
        if (mime.startsWith('image/')) {
            if (!item.contents.startsWith('/'))
                return;
            const e = {...base, kind: 'image', text: ''};
            entries.push(e);
            images.push({id: e.id, path: item.contents});
            return;
        }
        if (!mime.startsWith('text/') && mime !== 'UTF8_STRING' && mime !== 'STRING')
            return;
        if (item.contents.length > MAX_TEXT)
            return;
        entries.push({...base, kind: textKind(item.contents), text: item.contents});
    });
    return {entries, images};
}
