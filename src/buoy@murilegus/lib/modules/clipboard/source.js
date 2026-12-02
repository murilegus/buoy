import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Source} from '../../kit/services/source.js';
import {listNames, readText} from '../../kit/services/files.js';
import {Phones} from '../../kit/services/gsconnect.js';
import {slugOf} from '../../kit/services/registry.js';
import {contentOf, filesMime, imageMime, keptInHistory, urisOf} from '../../kit/model/clipboard.js';
import {
    DEFAULT_SIZE, MAX_IMAGE, MAX_TEXT, added, cleared, colourForms, colourOf, deserialized, edited, importedIndicator,
    keyOf, linkOf, named, pasteKeys, pinned, pngSize, pruned, removed, serialized, stepped, textKind, titleOf, trimmed,
} from './model.js';
import {store} from './store.js';

const CLIPBOARD = St.ClipboardType.CLIPBOARD;
const ID = 'clipboard';
const FILES_MIME = 'x-special/gnome-copied-files';
// how long after the island closes before the paste keys go: the window has the keyboard
// back by then (Clipboard Indicator waits 50 ms, extension.js #pasteItem)
const PASTE_DELAY_MS = 60;
const KEYBINDINGS = {
    'clipboard-keybind-open': s => s._open(),
    'clipboard-keybind-next': s => s._step(1),
    'clipboard-keybind-previous': s => s._step(-1),
    'clipboard-keybind-pause': s => s._togglePause(),
};
const KEYS = {Control_L: Clutter.KEY_Control_L, Shift_L: Clutter.KEY_Shift_L, Insert: Clutter.KEY_Insert};
const INDICATOR_REGISTRY = ['clipboard-indicator@tudmotu.com', 'registry.txt'];

const cacheDir = () => Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_cache_dir(), 'buoy', 'clipboard']));
const encode = text => new GLib.Bytes(new TextEncoder().encode(text));

/**
 * The Clipboard history (FEATURES M5 "Clipboard tab", SPEC §6b item 9, design/tabs "Tab
 * Clipboard", 2026-12-02, Ethan): Clipboard Indicator's features in Buoy's tab.
 *
 * - Watches mutter's MetaSelection `owner-changed` (core/meta-selection.c) on its own, as the
 *   copied flash does: the clipboard only, never PRIMARY. Kept: a copy here and what Shell set
 *   (a screenshot); not another machine's (MetaSelectionSourceRemote), a password manager's
 *   secret (`x-kde-passwordManagerHint`), a copy in an excluded app, anything while paused,
 *   text past MAX_TEXT or an image past MAX_IMAGE.
 * - Buoy's own sets (a row put back, a paste, an app's content restored) are known by a flag
 *   around St.Clipboard.set_*: st-clipboard.c st_clipboard_set_content calls
 *   meta_selection_set_owner, which emits `owner-changed` before it returns.
 * - Keep after an app closes: when the app that owned the clipboard goes, mutter unsets it
 *   (wayland/meta-wayland-data-device.c unset_selection_source → owner-changed with no owner);
 *   the entry that was on it is set again (Klipper, GPaste do the same).
 * - Paste: the entry is set as the clipboard, the island closes, and Shift+Insert (or
 *   Ctrl+Shift+Insert where the input says it is a terminal) is pressed on a virtual keyboard
 *   (Clutter seat create_virtual_device), as Clipboard Indicator (keyboard.js). One type per
 *   set: St.Clipboard offers one mimetype (a GJS subclass of Meta.SelectionSource cannot
 *   override read_async: its callback parameter is not supported), so text goes as plain text
 *   and Shift+Enter as its text/html.
 * - In memory (store.js); `clipboard-save` writes the pinned ones or all to
 *   ~/.cache/buoy/clipboard (history.json and each image as <digest>.png). No timer but the
 *   paste's.
 */
export class ClipboardSource extends Source {
    enable(stack, registry = null, settings = null, opts = {}) {
        super.enable(stack, registry, settings);
        this._ext = opts.extension ?? null;
        this._clipboard = St.Clipboard.get_default();
        this._self = false;            // inside our own set_*
        this._serial = 0;              // a later copy wins over a read still running
        this._pasteId = 0;
        this._restoreId = 0;
        this._keyboard = null;
        this._writing = false;
        this._dirty = false;
        this._cancellable = new Gio.Cancellable();
        this._shown = null;
        // GSConnect's phones, for Send to Phone: signals only; the tab redraws when one can take it or not
        this._canShare = false;
        this._phones = new Phones(() => {
            const can = this._phones?.canShare() ?? false;
            if (can !== this._canShare) {
                this._canShare = can;
                store.changed();
            }
        });
        store.actions = {
            paste: (id, o) => this._paste(id, o), copy: (id, as) => this._copy(id, as),
            pin: (id, on) => this._change(l => pinned(l, id, on, Date.now())),
            rename: (id, name) => this._change(l => named(l, id, name)),
            edit: (id, text) => this._change(l => edited(l, id, text)),
            remove: id => this._change(l => removed(l, id)),
            clear: () => this._clear(), pause: on => this._settings?.set_boolean('clipboard-paused', on),
            turnOn: () => this._settings?.set_boolean('clipboard-history', true),
            open: id => this._openEntry(id), send: id => this._send(id), canSend: () => this._canSend(),
            imageIcon: id => this._imageIcon(id), openImage: id => this._openImage(id),
            state: () => ({
                on: this._settings?.get_boolean('clipboard-history') ?? false,
                paused: this._settings?.get_boolean('clipboard-paused') ?? false,
            }),
        };
        global.display.get_selection().connectObject('owner-changed',
            (_s, type, owner) => this._changed(type, owner), this);
        this._settings?.connectObject('changed', (_s, key) => this._setting(key), this);
        for (const [name, fn] of Object.entries(KEYBINDINGS)) {
            Main.wm.addKeybinding(name, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP, () => fn(this));
        }
        if (!store.loaded) {
            store.loaded = true;
            this._load();
        } else {
            this._tidy();
        }
        store.changed();
    }

    // --- watching -------------------------------------------------------------------------

    _on() {
        return this._settings?.get_boolean('clipboard-history') === true;
    }

    _changed(type, owner) {
        if (type !== Meta.SelectionType.SELECTION_CLIPBOARD || this._self || !this._settings)
            return;
        if (!owner) {
            this._keepOnClose();
            return;
        }
        const serial = ++this._serial;
        store.current = null;          // whatever it is, it is not one of ours until kept
        if (!this._on() || this._settings.get_boolean('clipboard-paused'))
            return;
        const typeName = owner.constructor.$gtype?.name ?? null;
        if (!keptInHistory(typeName))
            return;
        const focus = Shell.WindowTracker.get_default().focus_app;
        const appId = focus && !focus.is_window_backed() ? focus.get_id() : 'system';
        if (this._settings.get_strv('clipboard-excluded-apps').includes(slugOf(appId)))
            return;
        const mimetypes = owner.get_mimetypes() ?? [];
        const what = contentOf(mimetypes);
        if (!what || what === 'secret')
            return;
        // Shell's own image is a screenshot (its notification says so); else the focused app
        const shellsOwn = typeName === 'MetaSelectionSourceMemory';
        const base = {
            id: store.newId(), html: null, uris: [], image: null,
            app: shellsOwn ? 'org.gnome.Screenshot' : appId,
            appName: shellsOwn && what === 'image' ? 'Screenshot' : focus?.get_name() ?? '',
            at: Date.now(), pinned: false, pinnedAt: 0, name: null,
        };
        const keep = e => {
            if (serial === this._serial && this._settings)
                this._keep(e);
        };
        if (what === 'text') {
            this._clipboard.get_text(CLIPBOARD, (_c, text) => {
                if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT)
                    return;
                const e = {...base, kind: textKind(text), text};
                if (!mimetypes.includes('text/html')) {
                    keep(e);
                    return;
                }
                this._clipboard.get_content(CLIPBOARD, 'text/html', (_c2, bytes) => {
                    const html = bytes?.get_size() && bytes.get_size() <= MAX_TEXT ? decode(bytes) : null;
                    keep({...e, html});
                });
            });
        } else if (what === 'files') {
            this._clipboard.get_content(CLIPBOARD, filesMime(mimetypes), (_c, bytes) => {
                const uris = urisOf(decode(bytes));
                if (uris.length)
                    keep({...base, kind: 'files', uris, text: uris.join('\n')});
            });
        } else if (what === 'image') {
            const mime = imageMime(mimetypes);
            this._clipboard.get_content(CLIPBOARD, mime, (_c, bytes) => {
                const size = bytes?.get_size() ?? 0;
                if (!size || size > MAX_IMAGE)
                    return;
                const head = GLib.Bytes.new_from_bytes(bytes, 0, Math.min(size, 32)).get_data() ?? new Uint8Array();
                const dims = pngSize(head) ?? {width: 0, height: 0};
                const digest = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
                keep({...base, kind: 'image', text: '', image: {...dims, size, mime, digest}, data: bytes});
            });
        }
    }

    _keep(e) {
        store.list = added(store.list, e, {max: this._size()});
        store.current = keyOf(e);
        this._saved();
        store.changed();
    }

    // the app that owned the clipboard went: what it held comes back
    _keepOnClose() {
        if (!this._on() || !this._settings.get_boolean('clipboard-keep-on-close') || !store.current)
            return;
        const e = store.list.find(x => keyOf(x) === store.current);
        if (e)
            this._put(e);
    }

    _size() {
        return this._settings?.get_int('clipboard-history-size') ?? DEFAULT_SIZE;
    }

    // the caps after a change of setting or at enable
    _tidy() {
        const before = store.list;
        store.list = trimmed(pruned(store.list, this._settings?.get_string('clipboard-keep') ?? 'forever', Date.now()), this._size());
        if (store.list.length !== before.length) {
            this._saved();
            store.changed();
        }
    }

    _setting(key) {
        if (key === 'clipboard-history') {
            if (!this._on()) {
                // off: nothing is kept (SPEC §2e), on disk neither
                store.list = [];
                store.current = null;
                this._saved();
            }
            store.changed();
        } else if (key === 'clipboard-paused') {
            this._flash(this._settings.get_boolean('clipboard-paused') ? 'paused' : 'resumed');
            store.changed();
        } else if (key === 'clipboard-history-size' || key === 'clipboard-keep') {
            this._tidy();
        } else if (key === 'clipboard-save') {
            this._saved();
        } else if (key === 'clipboard-import-now') {
            this._importIndicator();
        }
    }

    // --- acting on an entry ---------------------------------------------------------------

    _find(id) {
        return store.list.find(e => e.id === id) ?? null;
    }

    // set it as the clipboard, as Buoy: our own owner-changed is passed by
    _put(e, {html = false, text = null} = {}) {
        this._self = true;
        try {
            if (text !== null)
                this._clipboard.set_text(CLIPBOARD, text);
            else if (e.kind === 'image' && e.data)
                this._clipboard.set_content(CLIPBOARD, e.image?.mime ?? 'image/png', e.data);
            else if (e.kind === 'files')
                this._clipboard.set_content(CLIPBOARD, FILES_MIME, encode(`copy\n${e.uris.join('\n')}`));
            else if (html && e.html)
                this._clipboard.set_content(CLIPBOARD, 'text/html', encode(e.html));
            else if (e.kind !== 'image')
                this._clipboard.set_text(CLIPBOARD, e.text);
            else
                return false;          // an image whose bytes did not come back from disk
        } finally {
            this._self = false;
        }
        store.current = keyOf(e);
        return true;
    }

    // used now: first among the recent ones
    _used(e) {
        if (!e.pinned) {
            store.list = store.list.map(x => x === e ? {...x, at: Date.now()} : x);
            this._saved();
        }
        store.changed();
    }

    _copy(id, as = null) {
        const e = this._find(id);
        if (!e)
            return;
        const colour = as && e.kind === 'colour' ? colourOf(e.text) : null;
        if (this._put(e, colour ? {text: colourForms(colour)[as] ?? e.text} : {}))
            this._used(e);
    }

    // the tab has closed the island already (tab.js): set, then the keys once the window has
    // the keyboard back
    _paste(id, {html = false} = {}) {
        const e = this._find(id);
        if (!e)
            return;
        const before = this._settings?.get_boolean('clipboard-restore-after-paste')
            ? store.list.find(x => keyOf(x) === store.current) ?? null : null;
        if (!this._put(e, {html}))
            return;
        if (!before)
            this._used(e);
        this._clearPaste();
        this._pasteId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PASTE_DELAY_MS, () => {
            this._pasteId = 0;
            this._pressPaste();
            if (before && before !== e) {
                this._restoreId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PASTE_DELAY_MS, () => {
                    this._restoreId = 0;
                    if (store.list.includes(before))
                        this._put(before);
                    return GLib.SOURCE_REMOVE;
                });
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _pressPaste() {
        if (!this._keyboard) {
            const seat = Clutter.get_default_backend().get_default_seat();
            this._keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        }
        const terminal = Main.inputMethod.content_purpose === Clutter.InputContentPurpose.TERMINAL;
        const keys = pasteKeys(terminal).map(k => KEYS[k]);
        const press = (k, state) => this._keyboard.notify_keyval(GLib.get_monotonic_time(), k, state);
        keys.forEach(k => press(k, Clutter.KeyState.PRESSED));
        [...keys].reverse().forEach(k => press(k, Clutter.KeyState.RELEASED));
    }

    _clearPaste() {
        if (this._pasteId)
            GLib.source_remove(this._pasteId);
        if (this._restoreId)
            GLib.source_remove(this._restoreId);
        this._pasteId = this._restoreId = 0;
    }

    _change(fn) {
        const next = fn(store.list);
        if (next === store.list)
            return;
        store.list = next;
        this._saved();
        store.changed();
    }

    _clear() {
        store.list = cleared(store.list);
        if (!store.list.some(e => keyOf(e) === store.current))
            store.current = null;
        this._saved();
        this._flash('cleared');
        store.changed();
    }

    // a link in the browser, files' folder in Files
    _openEntry(id) {
        const e = this._find(id);
        if (!e)
            return;
        try {
            if (e.kind === 'link') {
                Gio.AppInfo.launch_default_for_uri(linkOf(e.text), global.create_app_launch_context(0, -1));
            } else if (e.kind === 'files') {
                // org.freedesktop.FileManager1 ShowItems: Files opens the folder with them selected
                Gio.DBus.session.call('org.freedesktop.FileManager1', '/org/freedesktop/FileManager1',
                    'org.freedesktop.FileManager1', 'ShowItems', new GLib.Variant('(ass)', [e.uris, '']),
                    null, Gio.DBusCallFlags.NONE, -1, null, null);
            }
        } catch (err) {
            console.warn(`Buoy: could not open the clipboard item: ${err.message}`);
        }
    }

    // GSConnect (kit/services/gsconnect.js share): a link as a link, files and an image as files
    _canSend() {
        return this._canShare;
    }

    _send(id) {
        const e = this._find(id);
        if (!e || !this._phones)
            return;
        const file = p => this._phones?.share('shareFile', new GLib.Variant('(sb)', [p, false]));
        if (e.kind === 'link') {
            this._phones.share('shareUri', new GLib.Variant('s', linkOf(e.text)));
        } else if (e.kind === 'files') {
            for (const p of e.uris.map(u => Gio.File.new_for_uri(u).get_path()).filter(Boolean))
                file(p);
        } else if (e.kind === 'image') {
            this._tempImage(e).then(p => p && file(p));
        } else {
            this._phones.share('shareText', new GLib.Variant('s', e.text));
        }
    }

    _imageIcon(id) {
        const e = this._find(id);
        return e?.kind === 'image' && e.data ? Gio.BytesIcon.new(e.data) : null;
    }

    // the image at full size in the image viewer: written to $XDG_RUNTIME_DIR/buoy first
    _openImage(id) {
        const e = this._find(id);
        if (!e)
            return;
        this._tempImage(e).then(p => {
            if (p)
                Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(p).get_uri(), global.create_app_launch_context(0, -1));
        });
    }

    async _tempImage(e) {
        if (!e.data || !e.image?.digest)
            return null;
        const dir = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_runtime_dir(), 'buoy']));
        await makeDir(dir);
        const file = dir.get_child(`clipboard-${e.image.digest.slice(0, 16)}.png`);
        return await writeBytes(file, e.data) ? file.get_path() : null;
    }

    // --- the keys ---------------------------------------------------------------------------

    _open() {
        this._ext?.openTab?.(ID);
    }

    _step(dir) {
        if (!this._on())
            return;
        const s = stepped(store.list, store.current, dir);
        if (!s || !this._put(s.entry))
            return;
        store.changed();
        this._flash('step', {
            kind: s.entry.kind, title: titleOf(s.entry), index: s.index, count: s.count,
            image: s.entry.kind === 'image' && s.entry.data ? Gio.BytesIcon.new(s.entry.data) : null,
        });
    }

    _togglePause() {
        if (this._on())
            this._settings.set_boolean('clipboard-paused', !this._settings.get_boolean('clipboard-paused'));
    }

    // the one pill (adapter.js): a step, paused, resumed, cleared
    _flash(what, ev = {}) {
        const a = this._registry?.build('clipboard', 'buoy', {id: ID, what, ...ev});
        if (!a || !this._stack)
            return;
        if (this._stack.has(a.id) && this._stack.update(a.id, a))
            return;
        this._shown = this._stack.surface(a);
    }

    // --- on disk ----------------------------------------------------------------------------

    async _load() {
        const save = this._settings?.get_string('clipboard-save') ?? 'off';
        const dir = cacheDir();
        if (save === 'off' || !this._on()) {
            this._saved();          // turned off while Buoy was not running: the files go
            return;
        }
        const text = await readText(dir.get_child('history.json'), this._cancellable);
        if (!this._settings || text === null)
            return;
        const entries = deserialized(text, () => store.newId());
        for (const e of entries.filter(x => x.kind === 'image')) {
            // eslint-disable-next-line no-await-in-loop -- one small file after another, at enable only
            e.data = await readBytes(dir.get_child(`${e.image.digest}.png`), this._cancellable);
        }
        if (!this._settings)
            return;
        // what was copied meanwhile stays first
        const loaded = entries.filter(e => e.kind !== 'image' || e.data);
        let list = store.list;
        for (const e of [...loaded].reverse())
            list = list.some(x => keyOf(x) === keyOf(e)) ? list : [...list, e];
        store.list = list;
        this._tidy();
        store.changed();
    }

    // `clipboard-save`: write what is kept (once more after a write in flight), or the files go
    _saved() {
        if (this._writing) {
            this._dirty = true;
            return;
        }
        this._writing = true;
        this._write().finally(() => {
            this._writing = false;
            if (this._dirty && this._settings) {
                this._dirty = false;
                this._saved();
            }
        });
    }

    async _write() {
        const save = this._on() ? this._settings?.get_string('clipboard-save') ?? 'off' : 'off';
        const dir = cacheDir();
        const json = serialized(store.list, save);
        const keep = new Set();
        const there = new Set(await listNames(dir).catch(() => []));
        if (json !== null) {
            await makeDir(dir.get_parent());
            await makeDir(dir);
            for (const k of JSON.parse(json).entries.filter(e => e.kind === 'image'))
                keep.add(`${k.image.digest}.png`);
            for (const e of store.list.filter(x => x.kind === 'image' && x.data)) {
                const name = `${e.image.digest}.png`;
                if (keep.has(name) && !there.has(name))
                    // eslint-disable-next-line no-await-in-loop -- a new image now and then
                    await writeBytes(dir.get_child(name), e.data);
            }
            await writeBytes(dir.get_child('history.json'), encode(json));
        } else if (there.has('history.json')) {
            await deleteFile(dir.get_child('history.json'));
        }
        // images no longer kept go
        for (const name of [...there].filter(n => n.endsWith('.png') && !keep.has(n)))
            // eslint-disable-next-line no-await-in-loop -- a handful of files
            await deleteFile(dir.get_child(name));
    }

    // prefs' Import from Clipboard Indicator: its registry, once per click
    async _importIndicator() {
        const file = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_cache_dir(), ...INDICATOR_REGISTRY]));
        const text = await readText(file, this._cancellable);
        if (!this._settings || text === null)
            return;
        const {entries, images} = importedIndicator(text, Date.now(), () => store.newId());
        for (const {id, path} of images) {
            const e = entries.find(x => x.id === id);
            // eslint-disable-next-line no-await-in-loop -- at most the history's size, once
            const bytes = await readBytes(Gio.File.new_for_path(path), this._cancellable);
            if (!bytes || bytes.get_size() > MAX_IMAGE)
                continue;
            const head = GLib.Bytes.new_from_bytes(bytes, 0, Math.min(bytes.get_size(), 32)).get_data() ?? new Uint8Array();
            e.data = bytes;
            e.image = {
                ...pngSize(head) ?? {width: 0, height: 0}, size: bytes.get_size(), mime: 'image/png',
                digest: GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes),
            };
        }
        if (!this._settings)
            return;
        let list = store.list;
        for (const e of entries.filter(x => x.kind !== 'image' || x.data)) {
            if (!list.some(x => keyOf(x) === keyOf(e)))
                list = [...list, e];
        }
        // the pins all kept; the recent ones as far as the size allows
        store.list = trimmed(list, this._size());
        this._saved();
        store.changed();
    }

    disable() {
        global.display.get_selection().disconnectObject(this);
        this._settings?.disconnectObject(this);
        for (const name of Object.keys(KEYBINDINGS))
            Main.wm.removeKeybinding(name);
        this._cancellable.cancel();
        this._clearPaste();
        this._serial++;
        this._keyboard = null;
        this._phones?.destroy();
        this._phones = null;
        if (this._shown && this._stack?.has(this._shown))
            this._stack.end(this._shown);
        this._shown = null;
        store.actions = null;
        store.changed();
        this._clipboard = null;
        this._ext = null;
        super.disable();
    }
}

function decode(bytes) {
    const data = bytes?.get_data?.();
    return data ? new TextDecoder().decode(data) : null;
}

function readBytes(file, cancellable) {
    return new Promise(resolve => {
        file.load_bytes_async(cancellable, (f, res) => {
            try {
                resolve(f.load_bytes_finish(res)[0]);
            } catch {
                resolve(null);
            }
        });
    });
}

function writeBytes(file, bytes) {
    return new Promise(resolve => {
        file.replace_contents_bytes_async(bytes, null, false, Gio.FileCreateFlags.PRIVATE, null, (f, res) => {
            try {
                f.replace_contents_finish(res);
                resolve(true);
            } catch (e) {
                console.warn(`Buoy: could not write ${f.get_basename()}: ${e.message}`);
                resolve(false);
            }
        });
    });
}

function deleteFile(file) {
    return new Promise(resolve => {
        file.delete_async(GLib.PRIORITY_DEFAULT, null, (f, res) => {
            try {
                f.delete_finish(res);
            } catch {}
            resolve();
        });
    });
}

function makeDir(dir) {
    return new Promise(resolve => {
        dir.make_directory_async(GLib.PRIORITY_DEFAULT, null, (d, res) => {
            try {
                d.make_directory_finish(res);
            } catch {}         // there already, or the next write says why
            resolve();
        });
    });
}
