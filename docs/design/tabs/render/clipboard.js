// The Clipboard tab (design/tabs "Tab Clipboard", 2026-12-02, Ethan: Clipboard Indicator's features
// in Buoy's tab): two columns as the Calendar tab, the list on the left (search, pinned, recent), the
// chosen row's preview and buttons on the right; Clear asks there; Ctrl+F11/F12's pill; empty.
// gjs -m clipboard.js out.png
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';
import cairo from 'cairo';
import {SCALE as SC, C, COVER, SAMPLE, drawBu, icon, t} from '../../render/lib.js';

const [out] = ARGV;
const IW = 560, IH = 284;
const W = 16 + IW + 32 + IW + 16, H = 940;
const surf = new cairo.ImageSurface(cairo.Format.ARGB32, W * SC, H * SC), cr = new cairo.Context(surf);
cr.scale(SC, SC); cr.setSourceRGB(...C.WALL); cr.paint();
const L = PangoCairo.create_layout(cr); PangoCairo.context_set_resolution(L.get_context(), 96);

function text(s, x, y, {sz = 10, wt = 400, a = 1, rgb = [1, 1, 1], right = false, center = false, max = 0, caps = false, markup = false, wrap = 0, measure = false} = {}) {
    const d = Pango.FontDescription.from_string('SF Pro Display'); d.set_size(sz * Pango.SCALE); d.set_weight(wt);
    L.set_font_description(d);
    if (markup) {
        L.set_markup(s, -1);
    } else {
        L.set_text(caps ? s.toUpperCase() : s, -1);
        const at = new Pango.AttrList(); at.insert(Pango.attr_font_features_new('tnum'));
        if (caps)
            at.insert(Pango.attr_letter_spacing_new(Pango.SCALE * .8));
        L.set_attributes(at);
    }
    L.set_wrap(Pango.WrapMode.WORD_CHAR);
    L.set_width(max > 0 ? max * Pango.SCALE : wrap > 0 ? wrap * Pango.SCALE : -1);
    L.set_ellipsize(max > 0 ? Pango.EllipsizeMode.END : Pango.EllipsizeMode.NONE);
    const e = L.get_pixel_extents()[1];
    if (!measure) {
        cr.setSourceRGBA(...rgb, a); cr.moveTo(right ? x - e.width : center ? x - e.width / 2 : x, y); PangoCairo.show_layout(cr, L);
    }
    L.set_width(-1); L.set_attributes(null);
    return e;
}
function rr(x, y, w, h, r) {
    cr.newSubPath(); cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0); cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI); cr.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI); cr.closePath();
}
const fill = (a, x, y, w, h, r, rgb = [1, 1, 1]) => { cr.newPath(); rr(x, y, w, h, r); cr.setSourceRGBA(...rgb, a); cr.fill(); };
const note = (s, x, y, w = 0) => text(s, x, y, {sz: 8.5, a: .7, wrap: w});
const title = (s, x, y) => text(s, x, y, {sz: 12, wt: 600});
const ACCENT = [.89, .33, .15];       // the sample session's accent (Yaru orange)
function cover(x, y, w, h, r) {
    const g = new cairo.LinearGradient(x, y, x + w, y + h);
    g.addColorStopRGB(0, ...COVER[0]); g.addColorStopRGB(1, ...COVER[1]);
    cr.newPath(); rr(x, y, w, h, r); cr.setSource(g); cr.fill();
}

// the island, its tab strip with Clipboard in the slot
function island(x, y, h = IH) {
    fill(1, x, y, IW, h, 28, [0, 0, 0]);
    cr.newPath(); rr(x + .5, y + .5, IW - 1, h - 1, 28); cr.setLineWidth(1); cr.setSourceRGBA(1, 1, 1, C.BORDER); cr.stroke();
    const tabs = ['house', 'music-note', 'bell', 'calendar', 'display', null, 'ellipsis-vertical'];
    fill(C.FILL1, x + 12, y + 12, 6 * 36 + 112 + 4, 32, 16);
    let tx = x + 16;
    for (const tb of tabs) {
        if (!tb) {
            fill(C.FILL3, tx, y + 14, 108, 28, 14);
            icon(cr, 'clipboard', tx + 12, y + 20, 16);
            text('Clipboard', tx + 34, y + 20, {wt: 500});
            tx += 112;
            continue;
        }
        icon(cr, tb, tx + 6, y + 20, 16, [1, 1, 1], C.FG_MUTED);
        tx += 36;
    }
    fill(C.FILL1, x + IW - 44, y + 12, 32, 32, 16); icon(cr, 'gear', x + IW - 36, y + 20, 16, [1, 1, 1], C.FG_MUTED);
}

const LX = 16, LW = 236;      // the list column (45 % of the body), from the island's left
const RX = 268, RW = 276;     // the preview column

function search(x, y, {query = '', paused = false, count = 24} = {}) {
    fill(C.FILL1, x + LX, y + 56, LW - 72, 32, 16);
    icon(cr, 'magnifier', x + LX + 10, y + 64, 16, [1, 1, 1], C.FG_MUTED);
    if (query) {
        const e = text(query, x + LX + 32, y + 64, {});
        fill(1, x + LX + 33 + e.width, y + 62, 1, 20, 0);
    } else {
        text(paused ? t('Đang tạm dừng', 'Paused') : t(`Tìm trong ${count} mục`, `Search ${count} items`), x + LX + 32, y + 64, {a: C.FG_SUBTLE});
    }
    const bx = x + LX + LW - 68;
    fill(paused ? C.FILL4 : C.FILL1, bx, y + 56, 32, 32, 16);
    icon(cr, paused ? 'play-fill' : 'pause-fill', bx + 8, y + 64, 16, [1, 1, 1], paused ? 1 : C.FG_MUTED);
    fill(C.FILL1, bx + 36, y + 56, 32, 32, 16);
    icon(cr, 'trash-bin', bx + 44, y + 64, 16, [1, 1, 1], C.FG_MUTED);
}

// a row: its kind in a 24 square (a colour's swatch, an image's thumbnail), one line, app · ago,
// its number for Ctrl+1…9
function row(x, y, r, n, {chosen = false, dim = false} = {}) {
    const a = dim ? .45 : 1;
    if (chosen)
        fill(C.FILL2, x + LX, y, LW, 36, 12);
    const lx = x + LX + 8, ly = y + 6;
    if (r.kind === 'colour') {
        fill(a, lx, ly, 24, 24, 6, r.rgb);
    } else if (r.kind === 'image') {
        cover(lx, ly, 24, 24, 6);
    } else {
        fill(C.FILL2 * a, lx, ly, 24, 24, 6);
        icon(cr, r.icon, lx + 4, ly + 4, 16, [1, 1, 1], C.FG_MUTED * a);
    }
    text(r.text, lx + 34, y + 3, {sz: 10, wt: 500, max: LW - 70, a, markup: !!r.markup});
    text(r.sub, lx + 34, y + 19, {sz: 8.5, a: C.FG_MUTED * a, max: LW - 70});
    text(String(n), x + LX + LW - 10, y + 11, {sz: 9, a: C.FG_SUBTLE * a, right: true});
}
const section = (s, x, y) => text(s, x + LX + 8, y, {sz: 8, wt: 600, a: C.FG_SUBTLE, caps: true});
const scrollbar = (x, y, top, h) => fill(C.FILL3, x + LX + LW + 4, y + 96 + top, 3, h, 1.5);

const PINNED = [
    {kind: 'text', icon: 'map-pin', text: '12 Nguyễn Huệ, Quận 1, TP.HCM', sub: t('Đã ghim · Bến Thành', 'Pinned · Bến Thành')},
    {kind: 'text', icon: 'text-align-left', text: t('Chào anh, em gửi lại bảng giá tháng 12…', 'Hi, here is the December price list…'),
        sub: t('Đã ghim · Mẫu trả lời', 'Pinned · Reply')},
];
const RECENT = [
    {kind: 'link', icon: 'link', text: 'https://github.com/murilegus/buoy/pull/306', sub: t('Firefox · 2 phút', 'Firefox · 2 min')},
    {kind: 'image', text: t('Ảnh', 'Image'), sub: t('Screenshot · 1920 × 1080 · 5 phút', 'Screenshot · 1920 × 1080 · 5 min')},
    {kind: 'colour', rgb: C.ACCENT, text: '#3584E4', sub: t('Inkscape · 12 phút', 'Inkscape · 12 min')},
    {kind: 'text', icon: 'text-align-left', text: `${SAMPLE.track} — ${SAMPLE.artist}`, sub: t('Spotify · 20 phút', 'Spotify · 20 min')},
];

// the right column: the preview, its facts, Paste and the round buttons
function preview(x, y, {kind, body, facts, pinned = false, buttons}) {
    const px = x + RX, py = y + 56;
    fill(C.FILL1, px, py, RW, 140, 16);
    if (kind === 'image') {
        cover(px + 60, py + 12, 156, 116, 8);
    } else if (kind === 'colour') {
        fill(1, px + 14, py + 12, RW - 28, 40, 10, C.ACCENT);
        ['#3584E4', 'rgb(53, 132, 228)', 'hsl(213, 76%, 55%)'].forEach((f, i) => {
            const w = text(f, 0, 0, {sz: 8.5, measure: true}).width + 16;
            fill(C.FILL2, px + 14, py + 60 + i * 24, w, 22, 8);
            text(f, px + 22, py + 64 + i * 24, {sz: 8.5});
        });
    } else {
        text(body, px + 14, py + 12, {sz: 10.5, wrap: RW - 28, rgb: kind === 'link' ? ACCENT : [1, 1, 1]});
    }
    text(facts, px + 2, py + 150, {sz: 8.5, a: C.FG_MUTED, max: RW});
    const by = py + 172;
    fill(1, px, by, 70, 30, 15, C.CREAM);
    text(t('Dán', 'Paste'), px + 35, by + 7, {wt: 600, rgb: [0, 0, 0], center: true});
    const names = {copy: 'copy', pin: pinned ? 'pin-slash' : 'pin', edit: 'pencil', open: 'arrow-up-right-from-square', send: 'paper-plane', delete: 'trash-bin'};
    buttons.forEach((b, i) => {
        const bx = px + 74 + i * 34;
        fill(C.FILL2, bx, by, 30, 30, 15); icon(cr, names[b], bx + 7, by + 7, 16);
    });
}

// --- 1 · a link chosen ------------------------------------------------------------------------
let ox = 16, oy = 40;
title(t('1 · Mở tab: danh sách bên trái, mục đang chọn bên phải', '1 · The tab: the list on the left, the chosen item on the right'), ox, oy - 26);
island(ox, oy); search(ox, oy);
section(t('Đã ghim', 'Pinned'), ox, oy + 98);
row(ox, oy + 112, PINNED[0], 1); row(ox, oy + 148, PINNED[1], 2);
section(t('Gần đây', 'Recent'), ox, oy + 190);
row(ox, oy + 204, RECENT[0], 3, {chosen: true}); row(ox, oy + 240, RECENT[1], 4);
scrollbar(ox, oy, 0, 60);
preview(ox, oy, {kind: 'link', body: 'https://github.com/murilegus/buoy/pull/306', facts: t('Firefox · 2 phút trước · 42 ký tự', 'Firefox · 2 min ago · 42 characters'),
    buttons: ['copy', 'pin', 'edit', 'open', 'send', 'delete']});

// --- 2 · a colour chosen ----------------------------------------------------------------------
ox = 16 + IW + 32;
title(t('2 · Màu: chép dạng hex, rgb hay hsl; ảnh: bấm để mở cỡ thật', '2 · A colour: copy it as hex, rgb or hsl; an image: click for full size'), ox, oy - 26);
island(ox, oy); search(ox, oy);
section(t('Gần đây', 'Recent'), ox, oy + 98);
row(ox, oy + 112, RECENT[0], 3); row(ox, oy + 148, RECENT[1], 4); row(ox, oy + 184, RECENT[2], 5, {chosen: true});
row(ox, oy + 220, RECENT[3], 6);
scrollbar(ox, oy, 70, 60);
preview(ox, oy, {kind: 'colour', facts: t('Inkscape · 12 phút trước · 7 ký tự', 'Inkscape · 12 min ago · 7 characters'),
    buttons: ['copy', 'pin', 'edit', 'delete']});

// --- 3 · search -------------------------------------------------------------------------------
ox = 16; oy = 40 + IH + 60;
title(t('3 · Gõ là tìm: không phân biệt hoa thường và dấu', '3 · Type to search: case and accents ignored'), ox, oy - 26);
island(ox, oy); search(ox, oy, {query: 'nguyen'});
section(t('2 kết quả', '2 results'), ox, oy + 98);
row(ox, oy + 112, {...PINNED[0], text: '12 <b>Nguyễn</b> Huệ, Quận 1, TP.HCM', markup: true}, 1, {chosen: true});
row(ox, oy + 148, {kind: 'text', icon: 'text-align-left', text: '<b>nguyen</b>.van.an@example.com', markup: true,
    sub: t('Thunderbird · hôm qua', 'Thunderbird · 1 day')}, 2);
preview(ox, oy, {kind: 'text', body: '12 Nguyễn Huệ, Quận 1, TP.HCM', facts: t('Đã ghim · Bến Thành · 29 ký tự', 'Pinned · Bến Thành · 29 characters'),
    pinned: true, buttons: ['copy', 'pin', 'edit', 'delete']});

// --- 4 · paused, and clearing -----------------------------------------------------------------
ox = 16 + IW + 32;
title(t('4 · Tạm dừng; Xoá hỏi lại, mục ghim giữ nguyên', '4 · Paused; Clear asks first, pinned items stay'), ox, oy - 26);
island(ox, oy); search(ox, oy, {paused: true});
section(t('Đã ghim', 'Pinned'), ox, oy + 98);
row(ox, oy + 112, PINNED[0], 1, {dim: true}); row(ox, oy + 148, PINNED[1], 2, {dim: true});
section(t('Gần đây', 'Recent'), ox, oy + 190);
row(ox, oy + 204, RECENT[0], 3, {dim: true}); row(ox, oy + 240, RECENT[1], 4, {dim: true});
{
    const px = ox + RX, py = oy + 56;
    fill(C.FILL1, px, py, RW, 208, 16);
    icon(cr, 'trash-bin', px + 14, py + 14, 16);
    text(t('Xoá 22 mục gần đây?', 'Clear 22 recent items?'), px + 38, py + 13, {sz: 11, wt: 600});
    text(t('2 mục đã ghim vẫn giữ. Không hoàn tác được.', '2 pinned items stay. This cannot be undone.'), px + 14, py + 40, {sz: 9.5, a: C.FG_MUTED, wrap: RW - 28});
    fill(1, px + 14, py + 164, 70, 30, 15, C.CREAM);
    text(t('Xoá', 'Clear'), px + 49, py + 171, {wt: 600, rgb: [0, 0, 0], center: true});
    fill(C.FILL2, px + 92, py + 164, 76, 30, 15);
    text(t('Thôi', 'Cancel'), px + 130, py + 171, {wt: 500, center: true});
}

// --- 5 · the pill, 6 · empty ------------------------------------------------------------------
ox = 16; oy = 40 + 2 * (IH + 60);
title(t('5 · Ctrl+F12 / Ctrl+F11: mục sau / trước thành clipboard', '5 · Ctrl+F12 / Ctrl+F11: the next / previous item becomes the clipboard'), ox, oy - 26);
{
    const pw = 320, ph = 36, px = ox + 40, py = oy + 6;
    fill(1, px, py, pw, ph, ph / 2, [0, 0, 0]);
    icon(cr, 'link', px + 12, py + 10, 16);
    text('https://github.com/murilegus/buoy/pull/306', px + 36, py + 10, {sz: 10, wt: 500, max: pw - 96});
    text('3 / 24', px + pw - 14, py + 11, {sz: 9, right: true});
    note(t('Pill 1,5 s như "Đã chép"; Ctrl+F8 tạm dừng, Ctrl+F9 mở tab (đổi được trong prefs)',
        'A 1.5 s pill as the copied flash; Ctrl+F8 pauses, Ctrl+F9 opens the tab (changeable in prefs)'), px, py + 46, 500);
    const ex = ox + IW + 32;
    title(t('6 · Chưa có gì', '6 · Nothing yet'), ex, oy - 26);
    fill(1, ex, oy, IW, 120, 28, [0, 0, 0]);
    drawBu(cr, 'idle', ex + IW / 2 - 20, oy + 18, 4);
    text(t('Chép gì đó, nó sẽ ở đây', 'Copy something and it shows here'), ex + IW / 2, oy + 80, {a: C.FG_MUTED, center: true});
}

// --- notes ------------------------------------------------------------------------------------
{
    const nx = 16, ny = 40 + 2 * (IH + 60) + 140;
    note(t('Phím: ↑↓ chọn · Enter dán (Shift+Enter dán bản html) · Ctrl+1…9 dán hàng đó · Ctrl+C chép · Ctrl+P ghim · Ctrl+E sửa · Delete xoá · gõ là tìm · Esc lùi lại.',
        'Keys: ↑↓ choose · Enter pastes (Shift+Enter its html) · Ctrl+1…9 paste that row · Ctrl+C copies · Ctrl+P pins · Ctrl+E edits · Delete · type to search · Esc steps back.'), nx, ny, 1100);
    note(t('Bấm một hàng là chọn, bấm lại là dán. Dán: đặt clipboard, đóng island, bấm Shift+Insert (Ctrl+Shift+Insert trong terminal), như Clipboard Indicator.',
        'A click chooses a row, a second one pastes it. Paste sets the clipboard, closes the island and presses Shift+Insert (Ctrl+Shift+Insert in a terminal), as Clipboard Indicator.'), nx, ny + 20, 1100);
    note(t('Không lưu: mật khẩu (x-kde-passwordManagerHint), app loại trừ, lúc tạm dừng. Trong bộ nhớ; mục ghim lưu trong ~/.cache/buoy/clipboard (đổi được: không, tất cả).',
        'Never kept: secrets (x-kde-passwordManagerHint), excluded apps, while paused. In memory; pinned items saved in ~/.cache/buoy/clipboard (or none, or all).'), nx, ny + 40, 1100);
}

surf.writeToPNG(out);
