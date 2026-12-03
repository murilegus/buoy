import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {EmptyState, iconProps} from '../../kit/ui/present/elements.js';
import {FillBox} from '../../kit/ui/present/parts.js';
import {kindIcon} from './adapter.js';
import {colourForms, colourOf, factsOf, highlight, namesOf, searched, subtitleOf, titleOf} from './model.js';
import {store} from './store.js';

// the preview's text: what fits its box, the rest is the list's (a megabyte is never laid out)
const PREVIEW_CHARS = 2000;
const ROWS_PER_KEY = 9;

const esc = t => GLib.markup_escape_text(t, -1);

/**
 * The Clipboard tab (FEATURES M5 "Clipboard tab", design/tabs "Tab Clipboard", 2026-12-02,
 * Ethan): two columns as the Calendar tab. Left: the search field with Pause and Clear, then
 * the pinned items and the recent ones, each row its kind's icon (a colour's swatch, an image's
 * thumbnail), one line, app · how long ago, and its number for Ctrl+1…9. Right: the chosen
 * row's preview, its facts and its buttons — Paste (the main one), Copy, Pin, Edit, Delete, and
 * by kind Open (a link, files' folder), Send to Phone (GSConnect), a colour as hex / rgb / hsl.
 * Clear asks first there; Edit shows its fields there.
 *
 * Keys, before the island's (Home.key): ↑/↓ choose · Enter pastes (Shift+Enter with its
 * formatting) · Ctrl+C copies without pasting · Ctrl+P pins · Ctrl+E edits · Delete deletes ·
 * Ctrl+1…9 paste that row · typing searches (←/→ move in the search while it has text) · Esc
 * leaves the edit, the question or the search, then closes.
 *
 * The history is store.js's; a click acts through store.actions (source.js). Redrawn on every
 * change of the store; the search field stays, with the key focus.
 */
export class ClipboardTab {
    /** @param {{close?: function():void, width?: number}} [kit] */
    constructor({close = null, width = 536} = {}) {
        this._close = close;
        this._width = width;
        this._query = '';
        this._chosen = null;        // the chosen entry's id
        this._mode = null;          // null | 'confirm' | 'edit'
        this._focusId = 0;          // the editor's field takes the keys (an idle)
        this.actor = new FillBox({style_class: 'buoy-clipboard', x_expand: true});
        this._left = new St.BoxLayout({
            style_class: 'buoy-clipboard-left', orientation: Clutter.Orientation.VERTICAL, y_expand: true,
        });
        // fixed widths: the right column's buttons (up to seven) must not push the list
        const left = Math.round(width * 0.45);
        this._left.set_width(left);
        this._right = new St.BoxLayout({
            style_class: 'buoy-clipboard-right', orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true,
        });
        this._right.set_width(Math.max(0, width - left - 12 - 4));   // the tab's spacing and padding
        this._left.add_child(this._searchRow());
        this._scroll = new St.ScrollView({
            style_class: 'buoy-clipboard-scroll', x_expand: true, y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC,
        });
        this._left.add_child(this._scroll);
        this._unlisten = store.listen(() => this._render());
        this._render();
    }

    /** The kit's update with this module's activities: its one pill has no tab of its kind. */
    update() {}

    destroy() {
        this._unfocusLater();
        this._unlisten?.();
        this._unlisten = null;
        this._close = null;
        // the two columns live on while an empty state shows: theirs to destroy then
        for (const side of [this._left, this._right]) {
            if (!side.get_parent())
                side.destroy();
        }
        this.actor.destroy();
    }

    // --- the search row ---------------------------------------------------------------------

    _searchRow() {
        const row = new St.BoxLayout({style_class: 'buoy-clipboard-search-row', x_expand: true});
        this._entry = new St.Entry({
            style_class: 'buoy-clipboard-search', x_expand: true, can_focus: true,
            primary_icon: new St.Icon({...iconProps('system-search-symbolic'), style_class: 'buoy-clipboard-search-icon'}),
        });
        this._entry.clutter_text.connect('text-changed', () => {
            this._query = this._entry.get_text();
            this._chosen = null;
            this._render();
        });
        row.add_child(this._entry);
        this._pause = this._roundButton('media-playback-pause-symbolic', 'Pause', () =>
            store.actions?.pause(!store.actions.state().paused));
        this._trash = this._roundButton('user-trash-symbolic', 'Clear history', () => this._setMode('confirm'));
        row.add_child(this._pause);
        row.add_child(this._trash);
        return row;
    }

    _roundButton(icon, name, onClick, styleClass = 'buoy-clipboard-round') {
        const b = new St.Button({
            style_class: styleClass, can_focus: true, accessible_name: name,
            child: new St.Icon({...iconProps(icon), icon_size: 16}),
        });
        b.connect('clicked', onClick);
        return b;
    }

    // --- drawing ----------------------------------------------------------------------------

    _render() {
        const actions = store.actions;
        const state = actions?.state() ?? {on: false, paused: false};
        this.actor.remove_all_children();
        if (!actions || !state.on) {
            this._empty('Clipboard history is off', actions ? this._textButton('Turn On', () => actions.turnOn()) : null);
            return;
        }
        if (!store.list.length && !this._query) {
            this._empty(state.paused ? 'Paused: nothing new is kept' : 'Copy something and it shows here',
                state.paused ? this._textButton('Resume', () => actions.pause(false)) : null);
            return;
        }
        this.actor.add_child(this._left);
        this.actor.add_child(this._right);
        this._entry.hint_text = state.paused ? 'Paused' : `Search ${store.list.length} ${store.list.length === 1 ? 'item' : 'items'}`;
        this._pause.child.set({...iconProps(state.paused ? 'media-playback-start-symbolic' : 'media-playback-pause-symbolic')});
        this._pause.accessible_name = state.paused ? 'Resume' : 'Pause';
        this._pause[state.paused ? 'add_style_pseudo_class' : 'remove_style_pseudo_class']('checked');
        this._shown = searched(store.list, this._query);
        if (!this._shown.some(e => e.id === this._chosen))
            this._chosen = this._shown[0]?.id ?? null;
        this._renderList(state.paused);
        this._renderRight();
    }

    _empty(text, below) {
        this.actor.add_child(new EmptyState(text, {pose: 'idle', below}));
    }

    _textButton(text, onClick, styleClass = 'buoy-clipboard-text-button') {
        const b = new St.Button({style_class: styleClass, label: text, can_focus: true});
        b.connect('clicked', onClick);
        return b;
    }

    _renderList(paused) {
        const keep = this._scroll.vadjustment?.value ?? 0;
        const box = new St.BoxLayout({style_class: 'buoy-clipboard-list', orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        const now = Date.now();
        this._rows = new Map();
        if (this._query) {
            const n = this._shown.length;
            box.add_child(this._header(n ? `${n} ${n === 1 ? 'result' : 'results'}` : 'No results'));
        }
        let pinnedHead = false, recentHead = false;
        this._shown.forEach((e, i) => {
            if (!this._query && e.pinned && !pinnedHead) {
                box.add_child(this._header('Pinned'));
                pinnedHead = true;
            } else if (!this._query && !e.pinned && !recentHead) {
                box.add_child(this._header('Recent'));
                recentHead = true;
            }
            const row = this._row(e, i, now, paused);
            this._rows.set(e.id, row);
            box.add_child(row);
        });
        this._scroll.set_child(box);
        this._scroll.vadjustment.value = keep;
    }

    _header(text) {
        return new St.Label({text: text.toUpperCase(), style_class: 'buoy-clipboard-header'});
    }

    _leading(e) {
        if (e.kind === 'colour') {
            const c = colourOf(e.text);
            const w = new St.Widget({style_class: 'buoy-clipboard-swatch', y_align: Clutter.ActorAlign.CENTER});
            if (c)
                w.set_style(`background-color: rgba(${c.r}, ${c.g}, ${c.b}, ${c.a});`);
            return w;
        }
        if (e.kind === 'image') {
            const gicon = store.actions?.imageIcon(e.id);
            if (gicon)
                return new St.Icon({gicon, icon_size: 24, style_class: 'buoy-clipboard-thumb', y_align: Clutter.ActorAlign.CENTER});
        }
        return new St.Bin({
            style_class: 'buoy-clipboard-kind', y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({...iconProps(kindIcon(e.kind)), icon_size: 16}),
        });
    }

    _row(e, i, now, paused) {
        const title = titleOf(e);
        const button = new St.Button({
            style_class: 'buoy-clipboard-row', can_focus: true, x_expand: true,
            accessible_name: `${title}, ${subtitleOf(e, now)}`,
        });
        if (e.id === this._chosen)
            button.add_style_pseudo_class('checked');
        if (paused)
            button.add_style_class_name('buoy-clipboard-paused');
        const line = new St.BoxLayout({style_class: 'buoy-clipboard-line', x_expand: true});
        line.add_child(this._leading(e));
        const words = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        const titleLabel = new St.Label({style_class: 'buoy-clipboard-title', x_expand: true});
        titleLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        // the first characters are plenty for one line; the search's match drawn in bold
        const shown = title.length > 300 ? title.slice(0, 300) : title;
        titleLabel.clutter_text.set_markup(highlight(shown, this._query)
            .map(p => p.match ? `<b>${esc(p.text)}</b>` : esc(p.text)).join(''));
        words.add_child(titleLabel);
        const sub = new St.Label({text: subtitleOf(e, now), style_class: 'buoy-clipboard-sub'});
        sub.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        words.add_child(sub);
        line.add_child(words);
        if (i < ROWS_PER_KEY)
            line.add_child(new St.Label({text: String(i + 1), style_class: 'buoy-clipboard-number', y_align: Clutter.ActorAlign.CENTER}));
        button.set_child(line);
        // the first click chooses it, a click on the chosen one pastes it
        button.connect('clicked', () => {
            if (this._chosen === e.id && !this._mode)
                this._paste(e.id);
            else
                this._choose(e.id);
        });
        return button;
    }

    _choose(id) {
        this._chosen = id;
        this._mode = null;
        for (const [rid, row] of this._rows ?? [])
            row[rid === id ? 'add_style_pseudo_class' : 'remove_style_pseudo_class']('checked');
        const row = this._rows?.get(id);
        if (row)
            ensureVisible(this._scroll, row);
        this._renderRight();
    }

    _setMode(mode) {
        this._mode = mode;
        this._renderRight();
    }

    // --- the right column -------------------------------------------------------------------

    _unfocusLater() {
        if (this._focusId)
            GLib.source_remove(this._focusId);
        this._focusId = 0;
    }

    _renderRight() {
        this._unfocusLater();
        this._editing = null;
        this._right.destroy_all_children();
        if (this._mode === 'confirm') {
            this._right.add_child(this._confirm());
            return;
        }
        const e = store.list.find(x => x.id === this._chosen);
        if (!e) {
            this._right.add_child(new St.Label({text: 'Nothing matches', style_class: 'buoy-clipboard-facts', y_expand: true}));
            return;
        }
        if (this._mode === 'edit') {
            this._right.add_child(this._editor(e));
            return;
        }
        this._right.add_child(this._preview(e));
        const facts = new St.Label({text: factsOf(e, Date.now()), style_class: 'buoy-clipboard-facts'});
        facts.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._right.add_child(facts);
        this._right.add_child(this._buttons(e));
    }

    _preview(e) {
        const box = new St.BoxLayout({
            style_class: 'buoy-clipboard-preview', orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true,
        });
        if (e.kind === 'image') {
            const gicon = store.actions?.imageIcon(e.id);
            const pic = new St.Button({
                style_class: 'buoy-clipboard-picture', accessible_name: 'Open at full size', x_expand: true, y_expand: true,
                child: gicon ? new St.Icon({gicon, icon_size: 120}) : new St.Icon({...iconProps(kindIcon('image')), icon_size: 32}),
            });
            pic.connect('clicked', () => {
                this._close?.();
                store.actions?.openImage(e.id);
            });
            box.add_child(pic);
            return box;
        }
        if (e.kind === 'colour') {
            const c = colourOf(e.text);
            const swatch = new St.Widget({style_class: 'buoy-clipboard-big-swatch', x_expand: true});
            if (c)
                swatch.set_style(`background-color: rgba(${c.r}, ${c.g}, ${c.b}, ${c.a});`);
            box.add_child(swatch);
            // one per line: rgb() and hsl() do not fit side by side in the column
            const forms = new St.BoxLayout({style_class: 'buoy-clipboard-forms', orientation: Clutter.Orientation.VERTICAL});
            if (c) {
                for (const [as, text] of Object.entries(colourForms(c))) {
                    const b = this._textButton(text, () => store.actions?.copy(e.id, as), 'buoy-clipboard-form');
                    b.x_align = Clutter.ActorAlign.START;
                    b.accessible_name = `Copy as ${as}`;
                    forms.add_child(b);
                }
            }
            box.add_child(forms);
            return box;
        }
        const text = e.kind === 'files' ? namesOf(e).join('\n') : e.text.slice(0, PREVIEW_CHARS);
        const label = new St.Label({
            text, style_class: e.kind === 'link' ? 'buoy-clipboard-body buoy-clipboard-link' : 'buoy-clipboard-body',
            x_expand: true, y_expand: true, y_align: Clutter.ActorAlign.START,
        });
        label.clutter_text.line_wrap = true;
        label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        box.add_child(label);
        return box;
    }

    _buttons(e) {
        const row = new St.BoxLayout({style_class: 'buoy-clipboard-buttons', x_expand: true});
        const paste = this._textButton('Paste', () => this._paste(e.id), 'buoy-clipboard-paste');
        paste.accessible_name = e.html ? 'Paste (Shift+Enter: with its formatting)' : 'Paste';
        row.add_child(paste);
        const a = store.actions;
        row.add_child(this._roundButton('edit-copy-symbolic', 'Copy', () => a?.copy(e.id)));
        row.add_child(this._roundButton(e.pinned ? 'view-unpin-symbolic' : 'view-pin-symbolic', e.pinned ? 'Unpin' : 'Pin',
            () => a?.pin(e.id, !e.pinned)));
        if (e.kind !== 'image' && e.kind !== 'files' || e.pinned)
            row.add_child(this._roundButton('document-edit-symbolic', 'Edit', () => this._setMode('edit')));
        if (e.kind === 'link' || e.kind === 'files') {
            row.add_child(this._roundButton(e.kind === 'link' ? 'external-link-symbolic' : 'folder-open-symbolic',
                e.kind === 'link' ? 'Open' : 'Show in Files', () => {
                    this._close?.();
                    a?.open(e.id);
                }));
        }
        if (a?.canSend())
            row.add_child(this._roundButton('send-to-symbolic', 'Send to Phone', () => a.send(e.id)));
        row.add_child(this._roundButton('user-trash-symbolic', 'Delete', () => a?.remove(e.id)));
        return row;
    }

    // Clear asks first (design/tabs cảnh 4): the pinned ones stay
    _confirm() {
        const pins = store.list.filter(e => e.pinned).length;
        const recent = store.list.length - pins;
        const box = new St.BoxLayout({
            style_class: 'buoy-clipboard-preview', orientation: Clutter.Orientation.VERTICAL, x_expand: true, y_expand: true,
        });
        const head = new St.BoxLayout({style_class: 'buoy-clipboard-confirm-head'});
        head.add_child(new St.Icon({...iconProps('user-trash-symbolic'), icon_size: 16}));
        head.add_child(new St.Label({
            text: recent ? `Clear ${recent} recent ${recent === 1 ? 'item' : 'items'}?` : 'Nothing to clear',
            style_class: 'buoy-clipboard-confirm-title',
        }));
        box.add_child(head);
        const note = new St.Label({
            text: [pins ? `${pins} pinned ${pins === 1 ? 'item stays' : 'items stay'}.` : null, 'This cannot be undone.']
                .filter(Boolean).join(' '),
            style_class: 'buoy-clipboard-confirm-text',
        });
        note.clutter_text.line_wrap = true;
        box.add_child(note);
        const buttons = new St.BoxLayout({style_class: 'buoy-clipboard-buttons', y_expand: true, y_align: Clutter.ActorAlign.END});
        if (recent) {
            buttons.add_child(this._textButton('Clear', () => {
                this._mode = null;
                store.actions?.clear();
            }, 'buoy-clipboard-danger'));
        }
        buttons.add_child(this._textButton('Cancel', () => this._setMode(null)));
        box.add_child(buttons);
        return box;
    }

    // Edit: its text (text, a link, a colour) and a pinned item's name
    _editor(e) {
        const box = new St.BoxLayout({
            style_class: 'buoy-clipboard-preview buoy-clipboard-editor', orientation: Clutter.Orientation.VERTICAL,
            x_expand: true, y_expand: true,
        });
        let text = null, name = null;
        if (e.kind !== 'image' && e.kind !== 'files') {
            text = new St.Entry({style_class: 'buoy-clipboard-edit', x_expand: true, y_expand: true, can_focus: true});
            text.clutter_text.single_line_mode = false;
            text.clutter_text.activatable = false;
            text.clutter_text.line_wrap = true;
            text.set_text(e.text.slice(0, 20000));
            box.add_child(text);
        }
        if (e.pinned) {
            name = new St.Entry({style_class: 'buoy-clipboard-name', hint_text: 'Name (optional)', x_expand: true, can_focus: true});
            name.set_text(e.name ?? '');
            box.add_child(name);
        }
        const save = () => {
            if (text && text.get_text() !== e.text)
                store.actions?.edit(e.id, text.get_text());
            if (name)
                store.actions?.rename(e.id, name.get_text());
            this._mode = null;
            this._renderRight();
        };
        name?.clutter_text.connect('activate', save);
        const buttons = new St.BoxLayout({style_class: 'buoy-clipboard-buttons'});
        buttons.add_child(this._textButton('Save', save, 'buoy-clipboard-paste'));
        buttons.add_child(this._textButton('Cancel', () => this._setMode(null)));
        box.add_child(buttons);
        this._editing = {text, name, save};
        // the field takes the keys once it is on the stage
        this._unfocusLater();
        this._focusId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._focusId = 0;
            (text ?? name)?.clutter_text.grab_key_focus();
            return GLib.SOURCE_REMOVE;
        });
        return box;
    }

    // --- acting -----------------------------------------------------------------------------

    _paste(id, html = false) {
        this._close?.();
        store.actions?.paste(id, {html});
    }

    /**
     * Esc (Home.back): the edit, the question, the search; false when there is none of them.
     *
     * @returns {boolean}
     */
    back() {
        if (this._mode) {
            this._setMode(null);
            return true;
        }
        if (this._query) {
            this._entry.set_text('');
            return true;
        }
        return false;
    }

    /**
     * A key before the island's (Home.key).
     *
     * @param {Clutter.Event} ev
     * @returns {boolean|string} true taken, 'pass' to the focused entry, false the island's
     */
    key(ev) {
        const actions = store.actions;
        if (!actions?.state().on || !this._shown)
            return false;
        const sym = ev.get_key_symbol();
        const mods = ev.get_state();
        const ctrl = (mods & Clutter.ModifierType.CONTROL_MASK) !== 0;
        const shift = (mods & Clutter.ModifierType.SHIFT_MASK) !== 0;
        const focus = global.stage.key_focus;
        if (this._mode === 'edit') {
            // the editor's fields have their keys; Ctrl+Enter saves
            if (ctrl && (sym === Clutter.KEY_Return || sym === Clutter.KEY_KP_Enter)) {
                this._editing?.save();
                return true;
            }
            return 'pass';
        }
        const inSearch = focus === this._entry.clutter_text;
        const chosen = this._shown.findIndex(e => e.id === this._chosen);
        if (sym === Clutter.KEY_Down || sym === Clutter.KEY_Up) {
            const next = this._shown[Math.max(0, Math.min(this._shown.length - 1, chosen + (sym === Clutter.KEY_Down ? 1 : -1)))];
            if (next)
                this._choose(next.id);
            return true;
        }
        if (sym === Clutter.KEY_Return || sym === Clutter.KEY_KP_Enter || sym === Clutter.KEY_ISO_Enter) {
            if (this._mode === 'confirm')
                return 'pass';     // a focused button's own
            if (this._chosen)
                this._paste(this._chosen, shift);
            return true;
        }
        if (ctrl) {
            const digit = sym >= Clutter.KEY_1 && sym <= Clutter.KEY_9 ? sym - Clutter.KEY_1 : -1;
            if (digit >= 0) {
                const e = this._shown[digit];
                if (e)
                    this._paste(e.id);
                return true;
            }
            const letter = String.fromCharCode(Clutter.keysym_to_unicode(sym)).toLowerCase();
            if (letter === 'c' && this._chosen && !(inSearch && this._entry.clutter_text.get_selection())) {
                actions.copy(this._chosen);
                return true;
            }
            if (letter === 'p' && this._chosen) {
                const e = store.list.find(x => x.id === this._chosen);
                actions.pin(this._chosen, !e?.pinned);
                return true;
            }
            if (letter === 'e' && this._chosen) {
                this._setMode('edit');
                return true;
            }
            return inSearch ? 'pass' : false;
        }
        if (sym === Clutter.KEY_Delete && !this._query && this._chosen) {
            const at = chosen;
            actions.remove(this._chosen);
            this._chosen = this._shown[at]?.id ?? this._shown[at - 1]?.id ?? null;
            this._render();
            return true;
        }
        if (sym === Clutter.KEY_Left || sym === Clutter.KEY_Right)
            return this._query && inSearch ? 'pass' : false;
        if (sym === Clutter.KEY_BackSpace) {
            if (!this._query)
                return true;
            if (inSearch)
                return 'pass';
            this._entry.set_text(this._query.slice(0, -1));
            this._focusSearch();
            return true;
        }
        // typing searches: the first key focuses the field and goes in by hand (the event
        // already has its target), the next ones are the field's
        const uc = ev.get_key_unicode();
        if (uc && uc >= ' ' && !(mods & (Clutter.ModifierType.MOD1_MASK | Clutter.ModifierType.SUPER_MASK))) {
            if (inSearch)
                return 'pass';
            this._focusSearch();
            this._entry.clutter_text.insert_text(uc, -1);
            return true;
        }
        return inSearch ? 'pass' : false;
    }

    _focusSearch() {
        this._entry.clutter_text.grab_key_focus();
        this._entry.clutter_text.set_cursor_position(-1);
    }
}

// the row in the scroll view's sight, as St's own focus scrolling does (st-scroll-view ensure)
function ensureVisible(scroll, actor) {
    const adj = scroll.vadjustment;
    if (!adj)
        return;
    const box = actor.get_allocation_box();
    const [top, bottom] = [box.y1, box.y2];
    if (top < adj.value)
        adj.value = top;
    else if (bottom > adj.value + adj.page_size)
        adj.value = bottom - adj.page_size;
}
