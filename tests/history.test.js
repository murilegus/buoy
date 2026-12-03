// Run: gjs -m tests/history.test.js   (pure: the Clipboard history, FEATURES M5 "Clipboard tab")
import {
    DEFAULT_SIZE, MAX_TEXT, KEEP_MS, linkOf, colourOf, colourForms, textKind, keyOf, ordered, added, trimmed,
    pruned, pinned, named, edited, removed, cleared, stepped, fold, highlight, searched, namesOf, sizeText,
    titleOf, subtitleOf, factsOf, pasteKeys, serialized, deserialized, importedIndicator,
} from '../src/buoy@murilegus/lib/modules/clipboard/model.js';
import {keptInHistory, urisOf, copiedHere} from '../src/buoy@murilegus/lib/kit/model/clipboard.js';

function eq(actual, expected, msg) {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e)
        throw new Error(`${msg}: expected ${e}, got ${a}`);
}

const NOW = 1_800_000_000_000;
let n = 0;
const newId = () => `c${++n}`;
const T = (text, o = {}) => ({
    id: newId(), kind: textKind(text), text, html: null, uris: [], image: null,
    app: 'firefox.desktop', appName: 'Firefox', at: NOW, pinned: false, pinnedAt: 0, name: null, ...o,
});
const IMG = (digest, o = {}) => ({...T('', {kind: 'image', image: {width: 1920, height: 1080, size: 245760, mime: 'image/png', digest}}), ...o});
const FILES = (uris, o = {}) => ({...T(uris.join('\n'), {kind: 'files', uris}), ...o});

// --- owners --------------------------------------------------------------------------------------
eq(['MetaWaylandDataSourceWayland', 'MetaSelectionSourceMemory', 'MetaSelectionSourceRemote', '', null].map(keptInHistory),
    [true, true, false, false, false], 'owners: a copy here and Shell\'s own (a screenshot) kept, another machine\'s not');
eq(copiedHere('MetaSelectionSourceMemory'), false, 'owners: the copied flash still stays silent for Shell\'s own');
eq(urisOf('copy\nfile:///home/e/a%20b.pdf\n# c\nfile:///home/e/x'), ['file:///home/e/a%20b.pdf', 'file:///home/e/x'],
    'uris: the copy line and comments dropped, URIs kept as they are');
eq([urisOf(null), urisOf('not a uri')], [[], []], 'uris: nothing, or text that is no URI');

// --- kinds ---------------------------------------------------------------------------------------
eq(['https://github.com/murilegus/buoy', ' http://x.io/a?b=1 ', 'mailto:an@example.com', 'www.example.com/a', 'file:///tmp/a']
    .map(linkOf), ['https://github.com/murilegus/buoy', 'http://x.io/a?b=1', 'mailto:an@example.com', 'https://www.example.com/a', 'file:///tmp/a'],
'link: http(s), mailto, file; a bare www. opens over https');
eq(['see https://x.io', 'https://a.io\nhttps://b.io', 'www.example', 'example.com', '', null, `https://${'a'.repeat(2050)}`].map(linkOf),
    [null, null, null, null, null, null, null], 'link: words around it, two lines, no dot, no scheme, empty, too long → none');
eq(colourOf('#3584E4'), {r: 53, g: 132, b: 228, a: 1}, 'colour: #rrggbb');
eq([colourOf('#fff'), colourOf('#0008'), colourOf('#3584e480')], [{r: 255, g: 255, b: 255, a: 1}, {r: 0, g: 0, b: 0, a: 0.53},
    {r: 53, g: 132, b: 228, a: 0.5}], 'colour: #rgb, #rgba, #rrggbbaa');
eq([colourOf('rgb(53, 132, 228)'), colourOf('rgba(53,132,228,.5)'), colourOf('rgb(53 132 228 / 50%)')],
    [{r: 53, g: 132, b: 228, a: 1}, {r: 53, g: 132, b: 228, a: 0.5}, {r: 53, g: 132, b: 228, a: 0.5}], 'colour: rgb(), rgba(), space syntax');
eq(colourOf('hsl(213, 76%, 55%)'), {r: 53, g: 132, b: 227, a: 1}, 'colour: hsl() (round trip of #3584E4 within one step)');
eq(['#12', '#ggg', 'rgb(300, 0, 0)', 'rgb(1, 2)', 'hsl(10, 20, 30)', 'red', 'rgb(a, b, c)', null].map(colourOf),
    [null, null, null, null, null, null, null, null], 'colour: bad hex, out of range, too few parts, hsl without %, names → none');
eq(colourForms({r: 53, g: 132, b: 228, a: 1}), {hex: '#3584E4', rgb: 'rgb(53, 132, 228)', hsl: 'hsl(213, 76%, 55%)'},
    'colour forms: hex, rgb, hsl');
eq(colourForms({r: 0, g: 0, b: 0, a: 0.5}), {hex: '#00000080', rgb: 'rgba(0, 0, 0, 0.5)', hsl: 'hsla(0, 0%, 0%, 0.5)'},
    'colour forms: with alpha, a grey has no hue');
eq(['https://x.io', '#3584E4', 'Sóng Ngoài Khơi'].map(textKind), ['link', 'colour', 'text'], 'kind of a text copy');

// --- the list ------------------------------------------------------------------------------------
{
    const a = T('a', {at: NOW - 3000}), b = T('b', {at: NOW - 2000}), p = T('pin', {at: NOW - 9000, pinned: true, pinnedAt: 5});
    const p0 = T('pin0', {at: NOW, pinned: true, pinnedAt: 1});
    eq(ordered([a, p, b, p0]).map(e => e.text), ['pin0', 'pin', 'b', 'a'], 'order: pins in the order pinned, then newest first');
}
{
    let list = [];
    list = added(list, T('a', {at: NOW - 3}));
    list = added(list, T('b', {at: NOW - 2}));
    list = pinned(list, list.find(e => e.text === 'a').id, true, NOW);
    list = named(list, list.find(e => e.text === 'a').id, '  Bến   Thành ');
    list = added(list, T('a', {at: NOW}));
    eq(list.map(e => [e.text, e.pinned, e.name]), [['a', true, 'Bến Thành'], ['b', false, null]],
        'added: the same copy again is one entry, its pin and name kept');
    eq(list.length, 2, 'added: no duplicate');
}
{
    let list = [];
    for (let i = 0; i < 5; i++)
        list = added(list, T(`t${i}`, {at: NOW + i}), {max: 3});
    eq(ordered(list).map(e => e.text), ['t4', 't3', 't2'], 'added: past max the oldest go');
    list = pinned(list, list.find(e => e.text === 't2').id, true, NOW);
    list = added(list, T('t5', {at: NOW + 5}), {max: 3});
    eq(ordered(list).map(e => e.text), ['t2', 't5', 't4', 't3'], 'added: a pin does not count against max');
    eq(trimmed(list, 0).map(e => e.text), ['t2'], 'trimmed to 0: only pins');
}
eq([added([IMG('ab12ab12ab12ab12')], IMG('ab12ab12ab12ab12')).length, added([IMG('ab12ab12ab12ab12')], IMG('cd34cd34cd34cd34')).length],
    [1, 2], 'added: an image is the same by its digest');
eq(added([FILES(['file:///a'])], FILES(['file:///a'])).length, 1, 'added: files the same by their URIs');
eq(keyOf(T('#3584E4')) === keyOf(T('#3584E4', {kind: 'text'})), true, 'key: text by its text, whatever its kind');
{
    const old = T('old', {at: NOW - KEEP_MS.day - 1}), fresh = T('new', {at: NOW - 1000}), pin = T('pin', {at: 0, pinned: true});
    eq(pruned([old, fresh, pin], 'day', NOW).map(e => e.text), ['new', 'pin'], 'pruned: older than a day goes, a pin stays');
    eq(pruned([old, fresh], 'forever', NOW).length, 2, 'pruned: forever keeps all');
    eq(pruned([old, fresh], 'nonsense', NOW).length, 2, 'pruned: an unknown window keeps all');
    eq([KEEP_MS.hour, KEEP_MS.week], [3600e3, 604800e3], 'keep windows');
}
{
    const e = T('x', {pinned: true, pinnedAt: 3, name: 'N'});
    eq(pinned([e], e.id, false, NOW)[0], {...e, pinned: false, pinnedAt: 0, name: null}, 'unpinned: its name goes');
    eq(named([T('y')], 'nope', 'Z')[0].name, null, 'named: no such id, nothing');
    const u = T('u');
    eq(named([u], u.id, 'Z')[0].name, null, 'named: only a pin has a name');
    eq(named([e], e.id, '')[0].name, null, 'named: empty clears it');
    eq(named([e], e.id, 'x'.repeat(80))[0].name.length, 60, 'named: at most 60 characters');
}
{
    const e = T('hello', {html: '<b>hello</b>'});
    const [x] = edited([e], e.id, 'https://x.io');
    eq([x.text, x.kind, x.html], ['https://x.io', 'link', null], 'edited: new text, its kind again, the html gone');
    eq(edited([e], e.id, '   ')[0].text, 'hello', 'edited: blank text changes nothing');
    eq(edited([e], e.id, 'x'.repeat(MAX_TEXT + 1))[0].text, 'hello', 'edited: past MAX_TEXT changes nothing');
    const i = IMG('ab12ab12ab12ab12');
    eq(edited([i], i.id, 'text')[0].kind, 'image', 'edited: an image is not text');
}
{
    const a = T('a'), p = T('p', {pinned: true});
    eq(removed([a, p], a.id).map(e => e.text), ['p'], 'removed');
    eq(cleared([a, p]).map(e => e.text), ['p'], 'cleared: the pins stay');
}
{
    const a = T('a', {at: NOW}), b = T('b', {at: NOW - 1}), c = T('c', {at: NOW - 2});
    const list = [a, b, c];
    eq([stepped(list, keyOf(a), 1).entry.text, stepped(list, keyOf(c), 1).entry.text, stepped(list, keyOf(a), -1).entry.text],
        ['b', 'a', 'c'], 'stepped: next is older, wraps both ways');
    eq(stepped(list, keyOf(b), 1), {entry: c, index: 2, count: 3}, 'stepped: its place and the count for the pill');
    eq([stepped(list, 'gone', 1).entry.text, stepped(list, null, -1).entry.text], ['a', 'c'],
        'stepped: the clipboard not in the list → from the top (next) or the end (previous)');
    eq(stepped([], null, 1), null, 'stepped: empty → nothing');
}

// --- search --------------------------------------------------------------------------------------
eq([fold('Nguyễn Huệ'), fold('ĐƯỜNG'), fold(null)], ['nguyen hue', 'duong', ''], 'fold: case and marks, đ');
eq(highlight('12 Nguyễn Huệ, Quận 1', 'nguyen'), [{text: '12 ', match: false}, {text: 'Nguyễn', match: true}, {text: ' Huệ, Quận 1', match: false}],
    'highlight: the match in the original letters');
eq(highlight('Café ☕ menu', 'é ☕'), [{text: 'Caf', match: false}, {text: 'é ☕', match: true}, {text: ' menu', match: false}],
    'highlight: marks and a character outside the BMP');
eq([highlight('abc', ''), highlight('abc', 'zz'), highlight(null, 'a')], [[{text: 'abc', match: false}], [{text: 'abc', match: false}],
    [{text: '', match: false}]], 'highlight: no query or no match → one plain part');
eq(highlight('nguyen.van.an', 'NGUYEN'), [{text: 'nguyen', match: true}, {text: '.van.an', match: false}], 'highlight: at the start');
{
    const a = T('12 Nguyễn Huệ', {pinned: true, pinnedAt: 1}), b = T('nguyen.van.an@example.com', {at: NOW - 5}),
        c = T('other', {appName: 'Nguyen App'}), f = FILES(['file:///home/e/H%E1%BB%A3p%20%C4%91%E1%BB%93ng.pdf']),
        d = T('zzz', {pinned: true, name: 'Nguyên quán', pinnedAt: 2});
    eq(searched([b, c, a, f, d], 'nguyen').map(e => e.text.slice(0, 6)), ['12 Ngu', 'zzz', 'other', 'nguyen'],
        'search: text, a pin\'s name, the app; pins first');
    eq(searched([f], 'hop dong').length, 1, 'search: a file\'s decoded name');
    eq(searched([a, b], '  ').length, 2, 'search: empty → all');
}

// --- words ---------------------------------------------------------------------------------------
eq([sizeText(500), sizeText(245760), sizeText(1288490), sizeText(2 * 1024 * 1024), sizeText(-1), sizeText('x')],
    ['500 B', '240 KB', '1.2 MB', '2 MB', '', ''], 'size words');
eq(namesOf(FILES(['file:///a/b%20c.pdf', 'file:///a/dir/'])), ['b c.pdf', 'dir'], 'names: decoded, a folder\'s trailing slash');
eq([titleOf(T('  a\n\tb  ')), titleOf(IMG('ab12ab12ab12ab12')), titleOf(FILES(['file:///x/one.pdf'])),
    titleOf(FILES(['file:///a', 'file:///b', 'file:///c', 'file:///d']))],
['a b', 'Image', 'one.pdf', '4 files: a, b, c'], 'title: one line, Image, a file, files');
eq(titleOf(T('x'.repeat(5000))).length, 5000, 'title: long text is not cut (the label ellipsizes)');
eq([subtitleOf(T('a', {at: NOW - 120000}), NOW), subtitleOf(IMG('ab12ab12ab12ab12', {appName: 'Screenshot', at: NOW - 300000}), NOW),
    subtitleOf(T('a', {pinned: true, name: 'Office'}), NOW), subtitleOf(T('a', {pinned: true}), NOW), subtitleOf(T('a', {appName: ''}), NOW)],
['Firefox · 2 min', 'Screenshot · 1920 × 1080 · 5 min', 'Pinned · Office', 'Pinned · Firefox', 'now'], 'subtitle');
eq([factsOf(T('https://github.com/murilegus/buoy/pull/306', {at: NOW - 120000}), NOW),
    factsOf(IMG('ab12ab12ab12ab12', {appName: 'Screenshot', at: NOW - 300000}), NOW),
    factsOf(FILES(['file:///a', 'file:///b'], {appName: 'Files'}), NOW), factsOf(FILES(['file:///a'], {appName: 'Files'}), NOW),
    factsOf(T('Huệ', {pinned: true, name: 'Bến Thành'}), NOW)],
['Firefox · 2 min ago · 42 characters', 'Screenshot · 5 min ago · 1920 × 1080 · 240 KB', 'Files · now · 2 files', 'Files · now · 1 file',
    'Pinned · Bến Thành · 3 characters'], 'facts');
eq([pasteKeys(false), pasteKeys(true)], [['Shift_L', 'Insert'], ['Control_L', 'Shift_L', 'Insert']], 'paste keys: Shift+Insert, Ctrl+Shift+Insert in a terminal');
eq(DEFAULT_SIZE, 50, 'default size');

// --- on disk -------------------------------------------------------------------------------------
{
    const p = T('pin', {pinned: true, pinnedAt: 1, name: 'N', html: '<i>pin</i>'}), r = T('recent'), i = IMG('ab12ab12ab12ab12', {data: {bytes: true}});
    eq([serialized([p, r], 'off'), serialized([p, r], 'nonsense')], [null, null], 'save off: nothing written');
    const pins = JSON.parse(serialized([p, r, i], 'pinned'));
    eq([pins.version, pins.entries.map(e => e.text)], [1, ['pin']], 'save pinned: only pins');
    const all = serialized([p, r, i], 'all');
    eq(JSON.parse(all).entries.map(e => e.kind), ['text', 'text', 'image'], 'save all: everything, in order');
    eq(all.includes('bytes'), false, 'save: an image\'s bytes are not in the JSON');
    let k = 0;
    const back = deserialized(all, () => `r${++k}`);
    eq(back.map(e => [e.id, e.kind, e.text, e.pinned, e.name, e.html]), [['r1', 'text', 'pin', true, 'N', '<i>pin</i>'],
        ['r2', 'text', 'recent', false, null, null], ['r3', 'image', '', false, null, null]], 'read back: fresh ids, the rest as written');
    eq(back[2].image.digest, 'ab12ab12ab12ab12', 'read back: the image by its digest');
}
eq([deserialized('{', newId), deserialized('{"version":2,"entries":[]}', newId), deserialized(null, newId), deserialized('[]', newId)],
    [[], [], [], []], 'read back: broken JSON, another version, nothing');
{
    const bad = JSON.stringify({
        version: 1, entries: [
            {kind: 'video', text: 'x', at: 1}, {kind: 'text', text: 3, at: 1}, {kind: 'text', text: 'x'},
            {kind: 'image', text: '', at: 1, image: {digest: '../../etc/passwd'}}, {kind: 'files', text: '', at: 1, uris: []},
            null, {kind: 'text', text: 'ok', at: 1, name: 'only for pins'},
        ],
    });
    eq(deserialized(bad, newId).map(e => [e.text, e.name]), [['ok', null]],
        'read back: an unknown kind, bad text or time, a digest that is a path, files without URIs dropped; a name only on a pin');
}

// --- Clipboard Indicator -------------------------------------------------------------------------
{
    let k = 0;
    const reg = JSON.stringify([
        {contents: 'oldest', favorite: false, mimetype: 'text/plain;charset=utf-8'},
        {contents: 'https://x.io', favorite: true, mimetype: 'text/plain;charset=utf-8', tag: ' Work '},
        {contents: '/home/e/.cache/clipboard-indicator@tudmotu.com/abc', favorite: false, mimetype: 'image/png'},
        {contents: 'relative/path', favorite: false, mimetype: 'image/png'},
        {contents: '<b>x</b>', mimetype: 'text/html'},
        {contents: 'x', mimetype: 'application/octet-stream'},
        {contents: '', mimetype: 'text/plain'},
        {contents: 'no mimetype'},
        null,
    ]);
    const {entries, images} = importedIndicator(reg, NOW, () => `i${++k}`);
    eq(entries.map(e => [e.kind, e.text, e.pinned, e.name]), [['text', 'oldest', false, null], ['link', 'https://x.io', true, 'Work'],
        ['image', '', false, null], ['text', '<b>x</b>', false, null], ['text', 'no mimetype', false, null]],
    'import: text (its kind), favourites pinned with their tag as name, an image by its absolute path; others dropped');
    eq(images, [{id: 'i3', path: '/home/e/.cache/clipboard-indicator@tudmotu.com/abc'}], 'import: the image to read');
    eq(entries[0].at < entries[1].at && entries[1].at < NOW, true, 'import: oldest first, all before now');
    eq(entries[0].appName, 'Clipboard Indicator', 'import: the app says where they came from');
}
eq([importedIndicator('{}', NOW, newId), importedIndicator('nope', NOW, newId)], [{entries: [], images: []}, {entries: [], images: []}],
    'import: not a list → nothing');

print('history: ok');
