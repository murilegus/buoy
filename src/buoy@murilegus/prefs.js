import Adw from 'gi://Adw';
import Cairo from 'cairo';
import Gdk from 'gi://Gdk';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import GWeather from 'gi://GWeather?version=4.0';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {
    planPrefs, nestedIn, setPinned, addApp, sampleFor, packDict, switchOn, switchValue, GNOME_CLOCK, GNOME_DOCK,
    NESTED, SLIDERS, choiceLabel, dockMonitor, dockMonitorChoices, dockMonitorValue, displaysFromState,
    donationLinks, addFolder, shortPath, MAX_FOLDERS, idleOffNote, weatherNote, placeStatus, LOCATE_WAIT_MS, placeLabel,
    searchPlaces, withPlace, WEATHER_UNITS, PLAN_LINES, withPlan, movePlan, planRows,
} from './lib/kit/model/settings.js';
import {slugOf, profileDir} from './lib/kit/services/registry.js';
import {DAYPARTS, DEFAULT_STARTS, normaliseStarts, startRange, withStart, hourLabel} from './lib/kit/model/daypart.js';
import {SIZE as GRID, cells, helloAt, lampColour} from './lib/kit/model/mascot.js';
import {PATH} from './lib/kit/services/dbus.js';
// the one module file prefs imports: pure, no Shell (CODING-AGENTS.md §8)
import {commandFor, hooksNote, install, installed, uninstall} from './lib/modules/agent/hooks.js';
import {hookAdded, hookLine} from './lib/modules/terminal/finished.js';
import {linesOf, nameOf, releaseLabel} from './lib/modules/greeting/adapter.js';
import notes from './lib/modules/greeting/notes.js';
import {GSCONNECT_PAGE, GSCONNECT_SETTINGS, GSCONNECT_UUID, phoneSetup} from './lib/kit/model/phone.js';

const IFACE = 'org.gnome.Shell.Extensions.Buoy';
const REPOSITORY = 'https://github.com/murilegus/buoy';
const BU = 40;                    // px, a multiple of GRID (MASCOT.md: 40 in prefs)
const TILE = BU * 1.2;            // hello.svg: Bu on a 120 px tile with a 10 px margin
const TILE_RADIUS = TILE / 6;     // hello.svg: rx 20 on 120

/**
 * Buoy's prefs (FEATURES M1 "GSettings schema + prefs.js", 2026-11-03). The schema XML is
 * the source of every key's title and text; lib/kit/model/settings.js says where it goes.
 *
 *   Island    when idle (idle-content), each idle plan's keys, the pill (expanded width,
 *             Super+B, when Bu rests) (was General, 2026-11-04)
 *   Modules   one expander per module: its switch, its own keys, a pin for standalone
 *             tabs, "Show a sample" (Surface over D-Bus, like any script)
 *   Apps      hidden and plain apps (slugged as the registry does), the profiles folder
 *   Panel     the top bar's clusters (M2)
 *   Windows   under the top bar, the dock
 *   About     Bu waving hello, the version, the repository, issues and license, and
 *             developer mode (#102, 2026-11-05; was on Island)
 */
/**
 * An Adw row whose title and subtitle are plain text. Adw rows read them as Pango markup
 * by default, so schema text such as "Date & Time" warned and showed nothing
 * (2026-11-05). use_markup goes first: GObject sets construct properties in no promised
 * order, and a subtitle set before it is still parsed.
 *
 * @template {Adw.PreferencesRow & {subtitle: string}} T
 * @param {new (props: object) => T} Cls  an Adw row class with a subtitle
 * @param {{title?: string, subtitle?: string, [prop: string]: any}} props  its properties;
 *   title and subtitle are set afterwards
 * @returns {T}
 */
function textRow(Cls, {title = '', subtitle, ...props}) {
    const row = new Cls({...props, use_markup: false});
    row.title = title;
    if (subtitle !== undefined)
        row.subtitle = subtitle;
    return row;
}

// GWeather's cities, the database GNOME Weather and the date menu search (a few thousand)
function citiesOf(world) {
    const out = [];
    const walk = loc => {
        for (let c = loc.next_child(null); c; c = loc.next_child(c)) {
            const level = c.get_level();
            if (level === GWeather.LocationLevel.CITY)
                out.push(c);
            else if (level < GWeather.LocationLevel.CITY)
                walk(c);
        }
    };
    walk(world);
    return out;
}

// Open a Settings panel the way Shell does (ui/status/network.js launchSettingsPanel):
// org.gnome.Settings' `launch-panel` action, its parameter `(sav)`, here over D-Bus
// (org.freedesktop.Application.ActivateAction; prefs has no Shell.AppSystem)
function launchPanel(panel) {
    const param = new GLib.Variant('(sav)', [panel, []]);
    Gio.DBus.session.call('org.gnome.Settings', '/org/gnome/Settings', 'org.freedesktop.Application',
        'ActivateAction', new GLib.Variant('(sava{sv})', ['launch-panel', [param], {}]),
        null, Gio.DBusCallFlags.NONE, -1, null, (conn, res) => {
            try {
                conn.call_finish(res);
            } catch (e) {
                console.warn(`Buoy: could not open Settings: ${e.message}`);
            }
        });
}

// A GWeather city as kit/model/settings.js names it: its region when it sits in one (Ontario),
// its country
function describe(loc) {
    const parent = loc.get_parent();
    return {
        name: loc.get_name(),
        region: parent?.get_level() === GWeather.LocationLevel.ADM1 ? parent.get_name() : null,
        country: loc.get_country_name(),
    };
}

const rgb = hex => /** @type {[number, number, number]} */ ([1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255));

function roundedRect(cr, x, y, w, h, r) {
    cr.newSubPath();
    cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
    cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    cr.arc(x + r, y + r, r, Math.PI, 3 * Math.PI / 2);
    cr.closePath();
}

export default class BuoyPreferences extends ExtensionPreferences {
    // @ts-expect-error -- synchronous; Shell's is async, and extensionPrefsDialog.js awaits it (fine on a plain return)
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        this._settings = settings;
        this._window = window;
        // rows listen to the settings; the settings outlive the window. `_ids`: Buoy's
        // handler ids; `_drops`: other settings' (GNOME Weather's), as functions
        this._ids = [];
        this._drops = [];
        // the one-shot idle callbacks go with the window too: one left for a closed
        // window would touch its destroyed rows (EGO review asks every source removed)
        this._openLater = 0;
        this._plansLater = 0;
        this._weatherTick = 0;       // the place row's "2 min ago" and its spinner's end
        window.connect('close-request', () => {
            for (const id of this._ids)
                settings.disconnect(id);
            for (const drop of this._drops)
                drop();
            this._ids = [];
            this._drops = [];
            for (const later of ['_openLater', '_plansLater', '_weatherTick']) {
                if (this[later])
                    GLib.source_remove(this[later]);
                this[later] = 0;
            }
            return false;
        });
        const schema = settings.settings_schema;
        const plan = planPrefs(this._schemaOrder(schema).map(name => ({name})));
        const key = name => schema.get_key(name);

        window.set_default_size(620, 640);
        window.search_enabled = true;
        window.add(this._islandPage(plan, key));
        window.add(this._modulesPage(plan, key));
        window.add(this._appsPage(plan, key));
        window.add(this._panelPage(plan, key));
        window.add(this._windowsPage(plan, key));
        this._about = this._aboutPage(plan, key);
        window.add(this._about);
        // "…and more" in Bu's What's new opens prefs here (GREETING.md §11): the Shell side
        // writes `prefs-page`, since OpenExtensionPrefs passes no page on
        this._ids.push(settings.connect('changed::prefs-page', () => this._openRequested()));
        this._openLater = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._openLater = 0;
            this._openRequested();
            return GLib.SOURCE_REMOVE;
        });
    }

    _openRequested() {
        if (this._settings.get_string('prefs-page') !== 'whats-new')
            return;
        this._settings.set_string('prefs-page', '');
        this._window.set_visible_page(this._about);
        this._window.pop_subpage();
        this._window.push_subpage(this._whatsNewPage());
    }

    // About → What's new (GREETING.md §11): every version's notes, the running one first;
    // v0.1's is the introduction. The same notes.js and words Bu says.
    _whatsNewPage() {
        const page = new Adw.PreferencesPage();
        const running = this.metadata.version;
        for (const note of [...notes].reverse()) {
            const text = linesOf(note, {max: Infinity, shortcut: this._settings.get_strv('keybind-focus')[0] ?? ''});
            const group = new Adw.PreferencesGroup({
                title: releaseLabel(note, running),
                description: note.intro ? text.title : '',
            });
            for (const line of text.lines.length ? text.lines : ['Small fixes.'])
                group.add(new Adw.ActionRow({title: line, title_lines: 0}));
            page.add(group);
        }
        const view = new Adw.ToolbarView({content: page});
        view.add_top_bar(new Adw.HeaderBar());
        return new Adw.NavigationPage({title: 'What\'s New', child: view});
    }

    // Bu: What's new, and the introduction again (GREETING.md §11)
    _buGroup() {
        const group = new Adw.PreferencesGroup({title: 'Bu'});
        const news = new Adw.ActionRow({
            title: 'What\'s New', subtitle: 'What each version brought', activatable: true,
        });
        news.add_suffix(new Gtk.Image({icon_name: 'go-next-symbolic'}));
        news.connect('activated', () => this._window.push_subpage(this._whatsNewPage()));
        group.add(news);
        const again = new Adw.ButtonRow({title: 'Show Bu\'s Introduction Again'});
        // Bu says it on the pill at once: the greeting watches the key (GREETING.md §11)
        again.connect('activated', () => this._settings.set_boolean('greeting-intro-shown', false));
        this._settings.bind('modules-greeting', again, 'sensitive', Gio.SettingsBindFlags.GET);
        group.add(again);
        return group;
    }

    // Keys in the order the XML lists them (list_keys() sorts by name).
    _schemaOrder(schema) {
        const path = `${this.path}/schemas/org.gnome.shell.extensions.buoy.gschema.xml`;
        try {
            const [, bytes] = GLib.file_get_contents(path);
            const names = [...new TextDecoder().decode(bytes).matchAll(/<key name="([^"]+)"/g)].map(m => m[1]);
            return names.filter(n => schema.has_key(n));
        } catch {
            return schema.list_keys(); // installed without the XML: alphabetical is fine
        }
    }

    // --- Island -------------------------------------------------------------------------

    // Island (ARCHITECTURE rule 9, SPEC §2a-iii; was General until 2026-11-04): what the
    // idle pill shows and each idle plan's own keys under it, then the pill's size and
    // shortcut. #101 adds Automatic and the plans' order. Developer and the version are
    // on About (#102).
    _islandPage(plan, key) {
        const page = new Adw.PreferencesPage({title: 'Island', icon_name: 'focus-top-bar-symbolic'});

        const idle = new Adw.PreferencesGroup({title: 'When Idle'});
        for (const name of plan.idle) {
            const row = this._row(key(name));
            if (name === 'idle-content')
                this._followPlanSwitches(row, key(name).get_description(), plan.plans);
            if (name === 'idle-auto-switch')
                this._onlyWithAuto(row);
            idle.add(row);
        }
        page.add(idle);

        // the smart stack's plans (SPEC §2a-iii): each row's switch puts it in
        // `idle-auto-plans`, dragging one onto another sets the tie order (2026-11-08)
        const plans = plan.plans.filter(p => p.keys.length || p.enableKey);
        if (plans.length) {
            const group = new Adw.PreferencesGroup({
                title: 'Plans',
                description: 'Automatic shows them in turn, in this order. Drag to reorder.',
            });
            this._plans = {group, list: plans, key, rows: []};
            this._fillPlans();
            this._ids.push(this._settings.connect('changed::idle-auto-plans', () => this._fillPlansLater()));
            page.add(group);
        }

        const island = new Adw.PreferencesGroup({title: 'Pill'});
        for (const name of plan.general)
            island.add(this._row(key(name)));
        page.add(island);
        return page;
    }

    // --- About (FEATURES M3 "Prefs: About page", #102) ---------------------------------

    _aboutPage(plan, key) {
        const page = new Adw.PreferencesPage({title: 'About', icon_name: 'help-about-symbolic'});

        const head = new Adw.PreferencesGroup();
        const box = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL, spacing: 6, halign: Gtk.Align.CENTER,
            margin_top: 12, margin_bottom: 12,
        });
        box.append(this._helloBu());
        box.append(new Gtk.Label({label: 'Buoy', css_classes: ['title-1'], margin_top: 6}));
        box.append(new Gtk.Label({
            label: 'A living pill for the top bar.', css_classes: ['dim-label'],
            wrap: true, justify: Gtk.Justification.CENTER,
        }));
        const version = String(this.metadata['version-name'] ?? this.metadata.version ?? 'dev');
        box.append(new Gtk.Label({label: `Version ${version}`, css_classes: ['caption', 'dim-label']}));
        head.add(box);
        page.add(head);
        page.add(this._buGroup());

        const repo = this.metadata.url || REPOSITORY;
        const links = new Adw.PreferencesGroup();
        links.add(this._linkRow('Source code', repo, repo.replace(/^https:\/\//, '')));
        links.add(this._linkRow('Report an issue', `${repo}/issues`));
        links.add(this._linkRow('License', `${repo}/blob/main/LICENSE`, 'GNU GPL v2 or later'));
        page.add(links);

        // metadata.json `donations`, as EGO shows them; no rows until there is one
        const support = donationLinks(this.metadata.donations);
        if (support.length) {
            const group = new Adw.PreferencesGroup({title: 'Support Buoy'});
            for (const d of support)
                group.add(this._linkRow(d.label, d.uri));
            page.add(group);
        }

        if (plan.developer.length) {
            const dev = new Adw.PreferencesGroup({title: 'Developer'});
            for (const name of plan.developer)
                dev.add(this._row(key(name)));
            page.add(dev);
        }

        const credit = new Adw.PreferencesGroup();
        credit.add(new Gtk.Label({label: 'From Murilegus with ♥', css_classes: ['dim-label'], margin_top: 6}));
        page.add(credit);
        return page;
    }

    // A row that opens a web page in the default browser.
    _linkRow(title, uri, subtitle) {
        const row = new Adw.ActionRow({title, subtitle: subtitle ?? '', activatable: true, tooltip_text: uri});
        row.add_suffix(new Gtk.Image({icon_name: 'adw-external-link-symbolic'}));
        row.connect('activated', () => new Gtk.UriLauncher({uri}).launch(this._window, null, null));
        return row;
    }

    // Bu on his tile, the island's surface #000 (MASCOT.md: never on a light background), drawn from
    // kit/model/mascot.js's grid — no image file ships. The first time the page shows, Bu waves
    // hello for HELLO_MS (helloAt, as the README's hello.svg), then rests on idle; with
    // GTK animations off it is idle from the start. One timer, only while waving and
    // mapped; leaving the page mid-wave settles on idle.
    _helloBu() {
        const area = new Gtk.DrawingArea({
            content_width: TILE, content_height: TILE, halign: Gtk.Align.CENTER,
            accessible_role: Gtk.AccessibleRole.IMG,
        });
        area.update_property([Gtk.AccessibleProperty.LABEL], ['Bu, the Buoy mascot, waving hello']);
        let start = 0, timer = 0, done = false;
        let shown = helloAt(0, {still: true});
        const stop = () => {
            if (timer)
                GLib.source_remove(timer);
            timer = 0;
        };
        const step = () => {
            stop();
            const still = done || !Gtk.Settings.get_default().gtk_enable_animations;
            const f = helloAt((GLib.get_monotonic_time() - start) / 1000, {still});
            if (f.frame !== shown.frame) {
                shown = f;
                area.queue_draw();
            }
            if (f.nextIn === null) {
                done = true;
                return;
            }
            timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(1, Math.ceil(f.nextIn)), () => {
                timer = 0;
                step();
                return GLib.SOURCE_REMOVE;
            });
        };
        area.connect('map', () => {
            if (done)
                return;
            start = GLib.get_monotonic_time();
            step();
        });
        area.connect('unmap', () => {
            stop();
            if (!done) {
                done = true;
                shown = helloAt(0, {still: true});
                area.queue_draw();
            }
        });
        area.connect('destroy', stop);
        area.set_draw_func((_a, cr, w, h) => {
            const x0 = (w - TILE) / 2, y0 = (h - TILE) / 2;
            cr.setSourceRGB(...rgb('#000000'));
            roundedRect(cr, x0, y0, TILE, TILE, TILE_RADIUS);
            cr.fill();
            const cell = BU / GRID, inset = (TILE - BU) / 2;
            cr.setAntialias(Cairo.Antialias.NONE);   // crisp cells (MASCOT.md: no partial opacity)
            for (const c of cells(shown.frame, lampColour(shown.pose))) {
                cr.setSourceRGB(...rgb(c.colour));
                cr.rectangle(x0 + inset + c.x * cell, y0 + inset + c.y * cell, c.w * cell, cell);
                cr.fill();
            }
            cr.$dispose();
        });
        return area;
    }

    // A row for one key, by its type and name. Rows built from schema text are plain
    // text (textRow).
    _row(k) {
        const name = k.get_name();
        const title = k.get_summary(), subtitle = k.get_description();
        const type = k.get_value_type().dup_string();
        if (name.startsWith('keybind-') || name.includes('-keybind-'))
            return this._shortcutRow(k);
        if (name === 'daypart-starts')
            return this._daypartRow(k);
        if (type === 'b') {
            const row = textRow(Adw.SwitchRow, {title, subtitle});
            this._settings.bind(name, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            return row;
        }
        if (type === 'i' && name in SLIDERS)
            return this._sliderRow(k, SLIDERS[name]);
        if (type === 'i') {
            const [kind, range] = k.get_range().recursiveUnpack();
            const [lo, hi] = kind === 'range' ? range : [0, 10000];
            const row = textRow(Adw.SpinRow, {
                title, subtitle,
                adjustment: new Gtk.Adjustment({lower: lo, upper: hi, step_increment: 10, page_increment: 50}),
            });
            this._settings.bind(name, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            if (lo === 0) {
                // 0 means "derive it" for these keys (expanded-width): say so
                row.connect('output', () => {
                    if (row.value !== 0)
                        return false;
                    row.text = 'Auto'; // the entry is as wide as the range's digits
                    return true;
                });
            }
            return row;
        }
        if (type === 's' && k.get_range().recursiveUnpack()[0] === 'enum')
            return this._choiceRow(k);
        if (name === 'greeting-name')
            return this._nameRow(k);
        if (name === 'greeting-birthday')
            return this._birthdayRow(k);
        if (type === 'as' && name.endsWith('-folders'))
            return this._folderList(k);
        if (type === 'as' && name.endsWith('-apps'))
            return this._appRows(k);
        throw new Error(`prefs.js has no row for ${name} (${type})`);
    }

    // `greeting-name` (GREETING.md §9): an entry prefilled with what Bu calls you now (your first
    // name while the key is empty); Apply writes it, the first name itself keeps the key empty
    _nameRow(k) {
        const name = k.get_name();
        const first = nameOf('', GLib.get_real_name(), GLib.get_user_name());
        const row = new Adw.EntryRow({title: k.get_summary(), show_apply_button: true, use_markup: false});
        row.text = this._settings.get_string(name) || first;
        row.connect('apply', () => {
            const t = row.text.trim();
            this._settings.set_string(name, t === first ? '' : t);
            if (!t)
                row.text = first;
        });
        return row;
    }

    // `greeting-birthday` (GREETING.md §9): a month and a day, "MM-DD"; None leaves it empty
    _birthdayRow(k) {
        const name = k.get_name();
        const months = ['None', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
            'September', 'October', 'November', 'December'];
        const row = new Adw.ActionRow({title: k.get_summary(), subtitle: k.get_description(), use_markup: false});
        const month = Gtk.DropDown.new_from_strings(months);
        month.valign = Gtk.Align.CENTER;
        const day = new Gtk.SpinButton({valign: Gtk.Align.CENTER, adjustment: new Gtk.Adjustment({lower: 1, upper: 31, step_increment: 1}), numeric: true});
        row.add_suffix(month);
        row.add_suffix(day);
        let syncing = false;
        const read = () => {
            const m = /^(\d{2})-(\d{2})$/.exec(this._settings.get_string(name));
            syncing = true;
            month.selected = m ? Number(m[1]) : 0;
            day.value = m ? Number(m[2]) : 1;
            day.sensitive = !!m;
            syncing = false;
        };
        const write = () => {
            if (syncing)
                return;
            const mm = month.selected;
            // the longest each month can be (February: 29, a leap year's birthday)
            const max = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mm] ?? 31;
            const dd = Math.min(Math.round(day.value), max);
            day.sensitive = mm > 0;
            this._settings.set_string(name, mm ? `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}` : '');
        };
        month.connect('notify::selected', write);
        day.connect('value-changed', write);
        read();
        return row;
    }

    // `daypart-starts` (FEATURES M3, kit/model/daypart.js): an expander with the six parts,
    // each its colour icon (the clock's, icons/color) and a drop-down of the hours it may
    // start at: from the hour after the part before it to the hour before the part after it,
    // round midnight (startRange), so no part is ever empty or out of order. The hours as
    // GNOME's clock writes them (`clock-format`). Reset in the header while they are not the
    // defaults.
    _daypartRow(k) {
        const name = k.get_name();
        const row = textRow(Adw.ExpanderRow, {title: k.get_summary(), subtitle: k.get_description()});
        const reset = new Gtk.Button({
            icon_name: 'edit-undo-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'],
            tooltip_text: 'Reset to the defaults',
        });
        reset.update_property([Gtk.AccessibleProperty.LABEL], ['Reset the parts of the day']);
        reset.connect('clicked', () => this._settings.reset(name));
        row.add_suffix(reset);
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const read = () => this._settings.get_value(name).deepUnpack();
        let syncing = false;
        const parts = DAYPARTS.map((part, i) => {
            const combo = textRow(Adw.ComboRow, {title: part[0].toUpperCase() + part.slice(1)});
            const file = Gio.File.new_for_path(GLib.build_filenamev([this.path, 'icons', 'color', `daypart-${part}.svg`]));
            combo.add_prefix(new Gtk.Image({gicon: new Gio.FileIcon({file}), pixel_size: 24, accessible_role: Gtk.AccessibleRole.PRESENTATION}));
            const entry = {combo, lo: 0, hi: -1, format: ''};
            combo.connect('notify::selected', () => {
                if (syncing || combo.selected === Gtk.INVALID_LIST_POSITION)
                    return;
                const next = withStart(read(), i, entry.lo + combo.selected);
                if (next)
                    this._settings.set_value(name, new GLib.Variant('ai', next));
            });
            row.add_row(combo);
            return entry;
        });
        const sync = () => {
            const starts = read();
            const format = iface.get_string('clock-format');
            syncing = true;
            parts.forEach((entry, i) => {
                const r = startRange(starts, i);
                // a new list only where the hours it offers changed: never the one just
                // chosen from (its own range does not move with it), whose popover is still
                // closing — replacing that model takes the prefs process down
                if (r.lo !== entry.lo || r.hi !== entry.hi || format !== entry.format) {
                    const hours = [];
                    for (let h = r.lo; h <= r.hi; h++)
                        hours.push(hourLabel(h, format));
                    Object.assign(entry, {lo: r.lo, hi: r.hi, format});
                    entry.combo.model = Gtk.StringList.new(hours);
                }
                if (entry.combo.selected !== r.value - r.lo)
                    entry.combo.selected = r.value - r.lo;
            });
            syncing = false;
            const now = normaliseStarts(starts).starts;
            reset.visible = now.some((h, i) => h !== DEFAULT_STARTS[i]);
        };
        this._ids.push(this._settings.connect(`changed::${name}`, sync));
        const fmt = iface.connect('changed::clock-format', sync);
        this._drops.push(() => iface.disconnect(fmt));
        sync();
        return row;
    }

    // A string key with <choices>: one drop-down entry per choice, in schema order. With
    // nested keys (settings.js NESTED) it is an expander: the drop-down in its header, the
    // nested rows inside, insensitive while the choice leaves them without effect.
    _choiceRow(k) {
        const name = k.get_name();
        const nested = nestedIn(name);
        if (!nested.length) {
            const row = textRow(Adw.ComboRow, {title: k.get_summary(), subtitle: k.get_description()});
            this._bindChoice(name, k, row);
            return row;
        }
        const row = textRow(Adw.ExpanderRow, {title: k.get_summary(), subtitle: k.get_description()});
        const drop = new Gtk.DropDown({valign: Gtk.Align.CENTER});
        drop.update_property([Gtk.AccessibleProperty.LABEL], [k.get_summary()]);
        this._bindChoice(name, k, drop);
        row.add_suffix(drop);
        const schema = this._settings.settings_schema;
        const children = nested.map(n => {
            const child = this._row(schema.get_key(n));
            row.add_row(child);
            return /** @type {[string, Gtk.Widget]} */ ([n, child]);
        });
        const sync = () => {
            const value = this._settings.get_string(name);
            for (const [n, child] of children)
                child.sensitive = value !== NESTED[n].idleWhen;
        };
        this._ids.push(this._settings.connect(`changed::${name}`, sync));
        sync();
        return row;
    }

    // `widget` is an Adw.ComboRow or a Gtk.DropDown: both have `model` and `selected`.
    _bindChoice(name, k, widget) {
        const [, choices] = k.get_range().recursiveUnpack();
        widget.model = Gtk.StringList.new(choices.map(c => choiceLabel(name, c)));
        const sync = () => {
            const i = choices.indexOf(this._settings.get_string(name));
            if (i >= 0 && widget.selected !== i)
                widget.selected = i;
        };
        sync();
        widget.connect('notify::selected', () => {
            const value = choices[widget.selected];
            if (value && this._settings.get_string(name) !== value)
                this._settings.set_string(name, value);
        });
        this._ids.push(this._settings.connect(`changed::${name}`, sync));
    }

    // An integer key with a <range> as a slider, its value printed with the unit. The
    // slider and the value have fixed widths, so sliders on neighbouring rows line up
    // whatever their subtitles and values are.
    _sliderRow(k, unit) {
        const [, [lo, hi]] = k.get_range().recursiveUnpack();
        const row = textRow(Adw.ActionRow, {title: k.get_summary(), subtitle: k.get_description()});
        const value = new Gtk.Label({
            width_chars: 6, xalign: 1, valign: Gtk.Align.CENTER, css_classes: ['dim-label', 'numeric'],
        });
        const scale = new Gtk.Scale({
            adjustment: new Gtk.Adjustment({lower: lo, upper: hi, step_increment: 1, page_increment: 5}),
            digits: 0, round_digits: 0, draw_value: false,
            width_request: 180, valign: Gtk.Align.CENTER,
        });
        scale.update_property([Gtk.AccessibleProperty.LABEL], [k.get_summary()]);
        this._settings.bind(k.get_name(), scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
        const show = () => {
            value.label = `${Math.round(scale.adjustment.value)} ${unit}`;
        };
        scale.adjustment.connect('value-changed', show);
        show();
        row.add_suffix(value);
        row.add_suffix(scale);
        return row;
    }

    // Super+B: shows the accelerator; click to record a new one (Esc cancels, Backspace
    // disables), Reset puts the default back.
    _shortcutRow(k) {
        const name = k.get_name();
        const row = textRow(Adw.ActionRow, {title: k.get_summary(), subtitle: k.get_description(), activatable: true});
        const label = new Gtk.ShortcutLabel({disabled_text: 'Disabled', valign: Gtk.Align.CENTER});
        const reset = new Gtk.Button({
            icon_name: 'edit-undo-symbolic', valign: Gtk.Align.CENTER,
            tooltip_text: 'Reset', css_classes: ['flat'],
        });
        reset.update_property([Gtk.AccessibleProperty.LABEL], ['Reset the shortcut']);
        reset.connect('clicked', () => this._settings.reset(name));
        row.add_suffix(label);
        row.add_suffix(reset);
        const sync = () => {
            label.accelerator = this._settings.get_strv(name)[0] ?? '';
            reset.sensitive = this._settings.get_user_value(name) !== null;
        };
        this._ids.push(this._settings.connect(`changed::${name}`, sync));
        sync();
        row.connect('activated', () => this._recordShortcut(name, k.get_summary()));
        return row;
    }

    _recordShortcut(name, title) {
        const dialog = new Adw.Dialog({title, content_width: 360});
        const view = new Adw.ToolbarView();
        view.add_top_bar(new Adw.HeaderBar());
        view.set_content(new Adw.StatusPage({
            icon_name: 'preferences-desktop-keyboard-shortcuts-symbolic',
            title: 'Press the new shortcut',
            description: 'Esc cancels · Backspace disables it',
        }));
        dialog.set_child(view);
        const keys = new Gtk.EventControllerKey();
        keys.connect('key-pressed', (_c, keyval, _code, state) => {
            const mods = state & Gtk.accelerator_get_default_mod_mask() & ~Gdk.ModifierType.LOCK_MASK;
            if (!mods && keyval === Gdk.KEY_Escape) {
                dialog.close();
            } else if (!mods && keyval === Gdk.KEY_BackSpace) {
                this._settings.set_strv(name, []);
                dialog.close();
            } else if (mods && Gtk.accelerator_valid(keyval, mods)) {
                // a shortcut needs a modifier: a bare letter would steal typing everywhere
                this._settings.set_strv(name, [Gtk.accelerator_name(Gdk.keyval_to_lower(keyval), mods)]);
                dialog.close();
            }
            return Gdk.EVENT_STOP;
        });
        dialog.add_controller(keys);
        dialog.present(this._window);
    }

    // --- Modules ------------------------------------------------------------------------

    // One group per way a module shows (kit/model/settings.js MODULE_GROUPS, 2026-11-06): live
    // in the pill, quick feedback, tabs, at rest. Group text is markup (no use-markup on
    // Adw.PreferencesGroup): it is Buoy's own, with nothing to escape.
    _modulesPage(plan, key) {
        // no page-wide line: it stood alone above the groups (Ethan 2026-11-06); a switch
        // says enough
        const page = new Adw.PreferencesPage({title: 'Modules', icon_name: 'view-grid-symbolic'});
        for (const g of plan.groups) {
            const group = new Adw.PreferencesGroup({title: g.title, description: g.description});
            for (const m of g.modules)
                group.add(this._moduleRow(m, key));
            page.add(group);
        }
        return page;
    }

    // Show names a plan whose module is off (turned off from gsettings, or calendar's on
    // Modules): the pill falls back to nothing, and the row says why under it ("Clock is off, so the pill shows nothing") until the plan is back (kit/model/settings.js
    // idleOffNote, 2026-11-06).
    _followPlanSwitches(row, description, plans) {
        // picking a plan whose module is only that plan turns it on, as its row's switch
        // does (a module that is only a plan has no switch of its own, 2026-11-14)
        this._ids.push(this._settings.connect('changed::idle-content', () => {
            const p = plans.find(x => x.id === this._settings.get_string('idle-content'));
            if (p?.planOnly && p.enableKey && !this._settings.get_boolean(p.enableKey))
                this._settings.set_boolean(p.enableKey, true);
        }));
        const sync = () => {
            row.subtitle = idleOffNote(this._settings.get_string('idle-content'), plans,
                k => this._settings.get_boolean(k)) ?? description;
        };
        const keys = ['idle-content', ...plans.map(p => p.enableKey).filter(Boolean)];
        for (const k of keys)
            this._ids.push(this._settings.connect(`changed::${k}`, sync));
        sync();
    }

    // The weather plan's place (2026-11-06, Ethan: GNOME Weather is not on Ubuntu, so Buoy
    // picks it): the first of Shell's own `org.gnome.shell.weather` `locations`, which the
    // date menu's client shows. "Use my location" (a row from the schema) has the pill
    // write it from Geoclue; Place shows it, and a city picked from the search below goes
    // first there and turns "Use my location" off. The plan row's subtitle says when the
    // pill cannot show (kit/model/settings.js weatherNote).
    _weatherPlace(row, description) {
        const source = Gio.SettingsSchemaSource.get_default();
        if (!source?.lookup('org.gnome.shell.weather', true))
            return;
        const weather = new Gio.Settings({schema_id: 'org.gnome.shell.weather'});
        const location = source.lookup('org.gnome.system.location', true)
            ? new Gio.Settings({schema_id: 'org.gnome.system.location'}) : null;
        const world = GWeather.Location.get_world();

        // the place, with a refresh button (2026-11-12, Ethan: A): "Current location" while
        // "Use my location" is on, "City" off; Buoy in the Shell answers the button (the weather
        // module's source.js: it locates, Wi-Fi first, and fetches), and its subtitle says how
        // that went (kit/model/settings.js placeStatus)
        const place = new Adw.ActionRow({title: 'Current location'});
        const warn = new Gtk.Image({icon_name: 'dialog-warning-symbolic', valign: Gtk.Align.CENTER, visible: false});
        warn.add_css_class('warning');
        const refreshIcon = new Gtk.Image({icon_name: 'view-refresh-symbolic'});
        const spinner = new Gtk.Spinner({spinning: true});
        const refresh = new Gtk.Button({child: refreshIcon, valign: Gtk.Align.CENTER});
        refresh.add_css_class('flat');
        refresh.add_css_class('circular');
        refresh.connect('clicked', () => {
            this._settings.set_int64('idle-weather-locate-now', GLib.get_real_time());
            sync();
        });
        place.add_suffix(warn);
        place.add_suffix(refresh);
        // "Use my location" with Location Services off: say so where it is switched on
        const off = new Adw.ActionRow({
            title: 'Location Services is off', subtitle: 'Turn it on to follow where you are',
        });
        const open = new Gtk.Button({label: 'Open Settings', valign: Gtk.Align.CENTER});
        open.connect('clicked', () => launchPanel('privacy'));
        off.add_suffix(open);
        const search = new Adw.EntryRow({title: 'Search for a city'});
        row.add_row(place);
        row.add_row(off);
        row.add_row(search);
        // the units: GNOME Weather's own keys, which the plan reads (Automatic: the locale's)
        if (source.lookup('org.gnome.GWeather4', true)) {
            const units = new Gio.Settings({schema_id: 'org.gnome.GWeather4'});
            for (const [key, title] of [['temperature-unit', 'Temperature'], ['speed-unit', 'Wind speed']])
                row.add_row(this._unitRow(units, key, title));
        }

        const sync = () => {
            const locations = /** @type {GLib.Variant[]} */ (weather.get_value('locations').deepUnpack());
            const first = locations.length ? world.deserialize(locations[0]) : null;
            const automatic = this._settings.get_boolean('idle-weather-automatic');
            const locating = location?.get_boolean('enabled') ?? false;
            const st = placeStatus({
                automatic, locating, place: first ? placeLabel(describe(first)) : null,
                located: this._settings.get_string('idle-weather-located'),
                locatedAt: this._settings.get_int64('idle-weather-located-at'),
                updatedAt: this._settings.get_int64('idle-weather-updated-at'),
                asked: this._settings.get_int64('idle-weather-locate-now') / 1000, now: Date.now(),
            });
            place.title = st.title;
            place.subtitle = st.subtitle;
            warn.visible = st.warn;
            refresh.visible = st.button;
            refresh.sensitive = !st.busy;
            refresh.child = st.busy ? spinner : refreshIcon;
            refresh.tooltip_text = automatic ? 'Find where you are again and refresh the weather' : 'Refresh the weather';
            refresh.update_property([Gtk.AccessibleProperty.LABEL], [refresh.tooltip_text]);
            off.visible = automatic && !locating;
            row.subtitle = weatherNote({automatic, locating, locations}) ?? description;
        };
        for (const [settings, signal] of /** @type {Array<[?Gio.Settings, string]>} */ (
            [[weather, 'changed::locations'], [location, 'changed::enabled']])) {
            const id = settings?.connect(signal, sync);
            if (id)
                this._drops.push(() => settings.disconnect(id));
        }
        for (const key of ['idle-weather-automatic', 'idle-weather-locate-now', 'idle-weather-located-at', 'idle-weather-updated-at'])
            this._ids.push(this._settings.connect(`changed::${key}`, sync));
        sync();
        // "2 min ago" moves, and a refresh nobody answers (Buoy off) stops spinning after
        // LOCATE_WAIT_MS: one tick while the window is open, removed with it
        if (!this._weatherTick) {
            this._weatherTick = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, Math.ceil(LOCATE_WAIT_MS / 4000), () => {
                sync();
                return GLib.SOURCE_CONTINUE;
            });
        }

        // GWeather's cities, read once on the first search (some 4000, a few ms)
        let cities = null;
        let shown = [];
        const pick = city => {
            const key = v => v.print(true);
            const list = /** @type {GLib.Variant[]} */ (weather.get_value('locations').deepUnpack());
            weather.set_value('locations', new GLib.Variant('av', withPlace(list, city.serialize(), key)));
            this._settings.set_boolean('idle-weather-automatic', false);
            search.text = '';
        };
        // The results go right under the field (#170): add_row appends after the unit rows,
        // so they are inserted into the expander's own Gtk.ListBox — the field's parent
        // (adw-expander-row.c `adw_expander_row_add_row` appends there) — after the field.
        search.connect('changed', () => {
            cities ??= citiesOf(world).map(loc => ({loc, ...describe(loc)}));
            const list = /** @type {Gtk.ListBox} the expander's, see above */ (search.get_parent());
            for (const r of shown)
                list.remove(r);
            shown = searchPlaces(cities, search.text).map((c, i) => {
                const r = new Adw.ActionRow({title: c.name, subtitle: placeLabel({...c, name: null}), activatable: true});
                r.connect('activated', () => pick(c.loc));
                list.insert(r, search.get_index() + 1 + i);
                return r;
            });
        });
    }

    // A drop-down over one of GNOME Weather's unit keys (kit/model/settings.js WEATHER_UNITS)
    _unitRow(settings, key, title) {
        const choices = WEATHER_UNITS[key];
        const row = new Adw.ComboRow({
            title, subtitle: 'Shared with GNOME Weather. Automatic follows the region formats.',
            model: Gtk.StringList.new(choices.map(([, label]) => label)),
        });
        // Automatic is `default`: the locale's units, as GWeather guesses them
        const auto = choices.findIndex(([v]) => v === 'default');
        const indexOf = value => {
            const i = choices.findIndex(([v]) => v === value);
            return i < 0 ? auto : i;
        };
        const sync = () => {
            const i = indexOf(settings.get_string(key));
            if (row.selected !== i)
                row.selected = i;
        };
        row.connect('notify::selected', () => {
            const value = choices[row.selected]?.[0];
            if (value && value !== settings.get_string(key))
                settings.set_string(key, value);
        });
        const id = settings.connect(`changed::${key}`, sync);
        this._drops.push(() => settings.disconnect(id));
        sync();
        return row;
    }

    // "Switch every" only matters with Show on Automatic (SPEC §2a-iii)
    _onlyWithAuto(row) {
        const sync = () => {
            row.visible = this._settings.get_string('idle-content') === 'auto';
        };
        this._ids.push(this._settings.connect('changed::idle-content', sync));
        sync();
    }

    // The plan rows in the stack's order, then the plans out of it (kit/model/settings.js planRows)
    _fillPlans() {
        const {group, list, key, rows} = this._plans;
        rows.splice(0).forEach(r => group.remove(r));
        const order = planRows(list.map(p => p.id), this._settings.get_strv('idle-auto-plans'));
        for (const id of order) {
            const row = this._planRow(list.find(p => p.id === id), key);
            rows.push(row);
            group.add(row);
        }
    }

    // after the change that asked for it: a switch or a drop rebuilds the rows it is in
    _fillPlansLater() {
        if (this._plansLater)
            return;
        this._plansLater = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._plansLater = 0;
            if (this._plans)
                this._fillPlans();
            return GLib.SOURCE_REMOVE;
        });
    }

    // One idle plan (SPEC §2a-iii, 2026-11-08, Ethan): its switch is its place in the smart
    // stack (`idle-auto-plans`), its handle drags it onto another to set the tie order, its
    // own keys inside. A module that is only this plan (clock, weather) has no switch of its
    // own: unused it costs nothing, its feed runs only while its plan is in use — turning
    // the plan on turns such a module on too, should it have been off. A module that is
    // more (calendar) keeps its switch on Modules; while it is off the plan does not exist
    // (rule 6), so the row says where to turn it on.
    _planRow(p, key) {
        const k = p.enableKey ? key(p.enableKey) : null;
        const description = p.planOnly ? k.get_description() : PLAN_LINES[p.id] ?? '';
        // a plan with keys opens to them; one without (the next event) is a plain row. Typed
        // as the expander: the plain row never reaches add_row or `expanded` below.
        const row = textRow(/** @type {typeof Adw.ExpanderRow} */ (p.keys.length ? Adw.ExpanderRow : Adw.ActionRow), {
            title: k ? k.get_summary() : p.id, subtitle: description,
        });
        for (const name of p.keys)
            row.add_row(this._row(key(name)));
        if (p.id === 'weather')
            this._weatherPlace(row, description);
        if (p.id === 'calendar')
            row.add_row(this._accountsRow());    // its calendars come from Online Accounts

        const stack = () => this._settings.get_strv('idle-auto-plans');
        const isOn = () => stack().includes(p.id) && (!p.planOnly || this._settings.get_boolean(p.enableKey));
        const toggle = new Gtk.Switch({valign: Gtk.Align.CENTER, active: isOn()});
        toggle.update_property([Gtk.AccessibleProperty.LABEL], [`${row.title} in Automatic`]);
        toggle.connect('notify::active', () => {
            if (toggle.active === isOn())
                return;
            if (toggle.active && p.planOnly)
                this._settings.set_boolean(p.enableKey, true);
            this._settings.set_strv('idle-auto-plans', withPlan(stack(), p.id, toggle.active));
        });
        row.add_suffix(toggle);

        // the handle: drag this plan onto another, it takes that one's place
        const handle = new Gtk.Image({icon_name: 'list-drag-handle-symbolic', css_classes: ['dim-label']});
        const drag = new Gtk.DragSource({actions: Gdk.DragAction.MOVE});
        drag.connect('prepare', () => Gdk.ContentProvider.new_for_value(p.id));
        drag.connect('drag-begin', source => source.set_icon(Gtk.WidgetPaintable.new(row), 0, 0));
        handle.add_controller(drag);
        row.add_prefix(handle);
        const drop = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE);
        drop.connect('drop', (_t, id) => {
            const next = movePlan(stack(), /** @type {string} a TYPE_STRING target's */ (id), p.id);
            if (next.join() !== stack().join())
                this._settings.set_strv('idle-auto-plans', next);
            return true;
        });
        row.add_controller(drop);

        if (p.enableKey && !p.planOnly) {
            const sync = () => {
                const on = this._settings.get_boolean(p.enableKey);
                row.sensitive = on;
                row.subtitle = on ? description : 'Turn on in Modules';
                if (!on && p.keys.length)
                    row.expanded = false;
            };
            this._ids.push(this._settings.connect(`changed::${p.enableKey}`, sync));
            sync();
        }
        return row;
    }

    // The calendars are every one EDS knows: Online Accounts adds Google, Microsoft 365,
    // Nextcloud… with no code of Buoy's (SPEC §3, 2026-11-06, Ethan)
    // Buoy's shell hook (design/compact "Lệnh terminal xong", 2026-11-21, Ethan): the line to add
    // to ~/.zshrc or ~/.bashrc and a button to copy it; Buoy never edits a shell's files. Whether
    // one has it is read when the row shows.
    _shellHookRow() {
        const home = GLib.get_home_dir();
        const line = hookLine(`${this.path}/hooks/shell.sh`, home);
        const row = new Adw.ActionRow({title: 'Exit code and time', subtitle_selectable: true, use_markup: false});
        const copy = new Gtk.Button({icon_name: 'edit-copy-symbolic', valign: Gtk.Align.CENTER, tooltip_text: 'Copy', css_classes: ['flat']});
        copy.connect('clicked', () => Gdk.Display.get_default()?.get_clipboard().set(line));
        row.add_suffix(copy);
        const sync = () => {
            const rc = ['.zshrc', '.bashrc'].find(name => {
                try {
                    const [, bytes] = Gio.File.new_for_path(GLib.build_filenamev([home, name])).load_contents(null);
                    return hookAdded(new TextDecoder().decode(bytes));
                } catch {
                    return false;
                }
            });
            row.subtitle = rc ? `In ~/${rc}: ${line}` : `Add this line to ~/.zshrc or ~/.bashrc:\n${line}`;
        };
        row.connect('map', sync);
        sync();
        return row;
    }

    _accountsRow() {
        const row = new Adw.ButtonRow({title: 'Online Accounts', end_icon_name: 'adw-external-link-symbolic'});
        row.connect('activated', () => launchPanel('online-accounts'));
        return row;
    }

    // The phone (FEATURES M4 "Phone via GSConnect", 2026-11-17, Ethan): where setting it up stands
    // and what helps — GSConnect missing (its page on extensions.gnome.org), off (Shell's
    // EnableExtension), no phone paired (its own prefs). Read over D-Bus: Shell's
    // org.gnome.Shell.Extensions (GetExtensionInfo, ExtensionStateChanged), GSConnect's
    // ObjectManager for the phones paired. Never a flash nor a pill.
    _phoneRow() {
        const row = new Adw.ActionRow({title: 'Phone', subtitle: '…'});
        const button = new Gtk.Button({valign: Gtk.Align.CENTER, visible: false});
        row.add_suffix(button);
        const shell = (method, args, type) => new Promise(resolve => {
            Gio.DBus.session.call('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions', method,
                args, type ? new GLib.VariantType(type) : null, Gio.DBusCallFlags.NONE, -1, null, (c, res) => {
                    try {
                        resolve(c.call_finish(res).deepUnpack());
                    } catch {
                        resolve(null);
                    }
                });
        });
        const paired = () => new Promise(resolve => {
            Gio.DBus.session.call('org.gnome.Shell.Extensions.GSConnect', '/org/gnome/Shell/Extensions/GSConnect',
                'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects', null, new GLib.VariantType('(a{oa{sa{sv}}})'),
                Gio.DBusCallFlags.NONE, -1, null, (c, res) => {
                    try {
                        const [objects] = /** @type {[{[path: string]: any}]} */ (c.call_finish(res).recursiveUnpack());
                        resolve(Object.values(objects).map(o => o['org.gnome.Shell.Extensions.GSConnect.Device'])
                            .filter(d => d?.Paired).map(d => ({name: d.Name, connected: d.Connected === true})));
                    } catch {
                        resolve([]);
                    }
                });
        });
        // GSConnect's own settings app (its "Mobile Settings"): Shell's OpenExtensionPrefs is refused
        // while Buoy's prefs dialog shows (one at a time, extensionsService.js)
        const openGsconnectSettings = () => {
            const app = Gio.AppInfo.get_all().find(a => a.get_id() === GSCONNECT_SETTINGS) ?? null;
            try {
                if (app) {
                    app.launch([], Gdk.Display.get_default()?.get_app_launch_context() ?? null);
                    return;
                }
            } catch (e) {
                console.debug(`Buoy: GSConnect settings: ${e.message}`);
            }
            shell('OpenExtensionPrefs', new GLib.Variant('(ssa{sv})', [GSCONNECT_UUID, '', {}]), null);
        };
        let status = null;
        const sync = async () => {
            const [info] = await shell('GetExtensionInfo', new GLib.Variant('(s)', [GSCONNECT_UUID]), '(a{sv})') ?? [{}];
            const there = Object.keys(info ?? {}).length > 0;
            const state = there ? info.state?.unpack?.() ?? info.state : null;
            const s = phoneSetup({installed: there, state, paired: there && state === 1 ? await paired() : []});
            status = s.status;
            row.subtitle = s.text;
            button.label = s.button ?? '';
            button.visible = !!s.button;
        };
        button.connect('clicked', () => {
            if (status === 'missing')
                new Gtk.UriLauncher({uri: GSCONNECT_PAGE}).launch(this._window ?? null, null, null);
            else if (status === 'off')
                shell('EnableExtension', new GLib.Variant('(s)', [GSCONNECT_UUID]), '(b)').then(sync);
            else if (status === 'unpaired' || status === 'away')
                openGsconnectSettings();
        });
        const id = Gio.DBus.session.signal_subscribe('org.gnome.Shell', 'org.gnome.Shell.Extensions', 'ExtensionStateChanged',
            '/org/gnome/Shell', null, Gio.DBusSignalFlags.NONE, (_c, _s, _p, _i, _n, params) => {
                if (params.deepUnpack()[0] === GSCONNECT_UUID)
                    sync();
            });
        // a phone connecting or going while prefs is open (GSConnect's device properties)
        const devices = Gio.DBus.session.signal_subscribe('org.gnome.Shell.Extensions.GSConnect', 'org.freedesktop.DBus.Properties',
            'PropertiesChanged', null, 'org.gnome.Shell.Extensions.GSConnect.Device', Gio.DBusSignalFlags.MATCH_ARG0_NAMESPACE, () => sync());
        row.connect('destroy', () => {
            Gio.DBus.session.signal_unsubscribe(id);
            Gio.DBus.session.signal_unsubscribe(devices);
        });
        row.connect('map', () => sync());     // GSConnect may have changed while prefs was elsewhere
        sync();
        return row;
    }

    _moduleRow(m, key) {
        const k = key(m.enableKey);
        const row = textRow(Adw.ExpanderRow, {title: k.get_summary(), subtitle: k.get_description(), show_enable_switch: true});
        this._settings.bind(m.enableKey, row, 'enable-expansion', Gio.SettingsBindFlags.DEFAULT);
        for (const name of m.keys)
            row.add_row(this._row(key(name)));
        if (m.id === 'agent')
            row.add_row(this._claudeHooksRow(m.enableKey));
        if (m.id === 'terminal')
            row.add_row(this._shellHookRow());
        if (m.id === 'calendar')
            row.add_row(this._accountsRow());
        if (m.id === 'phone')
            row.add_row(this._phoneRow());
        if (m.id === 'clipboard')
            row.add_row(this._importRow());
        if (m.standalone)
            row.add_row(this._pinRow(m.id));
        if (m.sample) {
            const sample = new Adw.ButtonRow({title: 'Show a sample', start_icon_name: 'media-playback-start-symbolic'});
            sample.connect('activated', () => this._showSample(m.id));
            row.add_row(sample);
        }
        return row;
    }

    // Claude Code's hooks (CODING-AGENTS.md §8): the switch reflects ~/.claude/settings.json,
    // not a key — read on open and whenever the file changes while prefs is open. On adds
    // Buoy's entries, off removes exactly them; the rest of the file is kept. The first
    // write keeps the old file as settings.json.bak.
    _claudeHooksRow(enableKey) {
        const dir = GLib.getenv('CLAUDE_CONFIG_DIR') || GLib.build_filenamev([GLib.get_home_dir(), '.claude']);
        const file = Gio.File.new_for_path(GLib.build_filenamev([dir, 'settings.json']));
        const shown = file.get_path().replace(GLib.get_home_dir(), '~');
        const command = commandFor(`${this.path}/hooks/claude.js`);
        const row = new Adw.SwitchRow({title: 'Show my Claude Code sessions'});
        let current = null, error = null, syncing = false;
        const read = () => {
            current = null;
            error = null;
            try {
                const [, bytes] = file.load_contents(null);
                const text = new TextDecoder().decode(bytes);
                current = text.trim() ? JSON.parse(text) : {};
                if (current === null || typeof current !== 'object' || Array.isArray(current))
                    throw new Error('not a JSON object');
            } catch (e) {
                current = null;
                if (e instanceof SyntaxError)
                    error = 'not valid JSON';
                else if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                    error = e.message;
                else
                    current = {};
            }
        };
        const sync = () => {
            read();
            const state = error ? 'none' : installed(current);
            syncing = true;
            row.active = state === 'all';
            syncing = false;
            row.sensitive = !error;
            row.subtitle = hooksNote({
                state, error, file: shown, moduleOn: this._settings.get_boolean(enableKey),
                found: GLib.file_test(dir, GLib.FileTest.IS_DIR) || GLib.find_program_in_path('claude') !== null,
            });
        };
        row.connect('notify::active', () => {
            if (syncing)
                return;
            read();
            if (error) {
                sync();
                return;
            }
            try {
                const next = row.active ? install(current, command) : uninstall(current);
                GLib.mkdir_with_parents(dir, 0o700);
                const backup = Gio.File.new_for_path(`${file.get_path()}.bak`);
                if (file.query_exists(null) && !backup.query_exists(null))
                    file.copy(backup, Gio.FileCopyFlags.NONE, null, null);
                file.replace_contents(new TextEncoder().encode(`${JSON.stringify(next, null, 2)}\n`), null, false,
                    Gio.FileCreateFlags.NONE, null);
            } catch (e) {
                this._toast(`Could not change ${shown}: ${e.message}`);
            }
            sync();
        });
        const monitor = file.monitor_file(Gio.FileMonitorFlags.NONE, null);
        monitor.connect('changed', (_m, _f, _o, event) => {
            if (event === Gio.FileMonitorEvent.CHANGES_DONE_HINT || event === Gio.FileMonitorEvent.DELETED ||
                event === Gio.FileMonitorEvent.CREATED)
                sync();
        });
        this._drops.push(() => monitor.cancel());
        this._ids.push(this._settings.connect(`changed::${enableKey}`, sync));
        sync();
        return row;
    }

    _pinRow(id) {
        const row = new Adw.SwitchRow({
            title: 'Pin to the strip',
            subtitle: 'Always shown as its own tab, besides the slot.',
        });
        const sync = () => {
            row.active = this._settings.get_strv('tabs-pinned').includes(id);
        };
        this._ids.push(this._settings.connect('changed::tabs-pinned', sync));
        sync();
        row.connect('notify::active', () => {
            const now = this._settings.get_strv('tabs-pinned');
            const next = setPinned(now, id, row.active);
            if (next.join() !== now.join())
                this._settings.set_strv('tabs-pinned', next);
        });
        return row;
    }

    // The same path a script takes (docs/DBUS.md), so it shows what the island really draws.
    _showSample(id) {
        Gio.DBus.session.call(
            'org.gnome.Shell', PATH, IFACE, 'Surface',
            new GLib.Variant('(a{sv})', [packDict(sampleFor(id))]),
            new GLib.VariantType('(s)'), Gio.DBusCallFlags.NONE, 2000, null,
            (conn, res) => {
                try {
                    conn.call_finish(res);
                } catch (e) {
                    // not exported: the extension is off (or the Shell is not ours)
                    const gone = ['UnknownMethod', 'UnknownObject', 'UnknownInterface']
                        .some(n => Gio.DBusError.get_remote_error(e) === `org.freedesktop.DBus.Error.${n}`);
                    this._toast(gone ? 'Buoy is not running: turn the extension on first' : `No sample: ${e.message}`);
                }
            });
    }

    _toast(title) {
        this._window.add_toast(new Adw.Toast({title, timeout: 4}));
    }

    // --- Apps ---------------------------------------------------------------------------

    // --- Panel --------------------------------------------------------------------------

    _panelPage(plan, key) {
        const page = new Adw.PreferencesPage({title: 'Panel', icon_name: 'preferences-desktop-display-symbolic'});
        const clusters = new Adw.PreferencesGroup({
            title: 'Clusters',
            description: 'The app on the left, the system indicators and clock on the right.',
        });
        for (const name of plan.panel)
            clusters.add(this._row(key(name)));
        page.add(clusters);
        const clock = this._clockGroup();
        if (clock)
            page.add(clock);
        const dock = this._dockGroup();
        if (dock)
            page.add(dock);
        return page;
    }

    // --- Windows ------------------------------------------------------------------------

    // window-corners* (SPEC §1a): the switch, then the radius, which does nothing while the
    // switch is off.
    _windowsPage(plan, key) {
        const page = new Adw.PreferencesPage({title: 'Windows', icon_name: 'window-maximize-symbolic'});
        const group = new Adw.PreferencesGroup({
            title: 'Under the Top Bar',
            description: 'Maximized, tiled, or moved up against the bar.',
        });
        const rows = new Map(plan.windows.map(name => [name, this._row(key(name))]));
        rows.forEach(row => group.add(row));
        const radius = rows.get('window-corners-radius');
        if (radius && rows.has('window-corners'))
            this._settings.bind('window-corners', radius, 'sensitive', Gio.SettingsBindFlags.GET);
        page.add(group);
        return page;
    }

    // Ubuntu Dock's own keys (kit/model/settings.js GNOME_DOCK): the rows of Settings → Ubuntu
    // Desktop → Dock, on the same keys, so each side follows the other's changes. Shown only
    // where the dock's schema is installed.
    _dockGroup() {
        const source = Gio.SettingsSchemaSource.get_default();
        const entries = GNOME_DOCK.filter(e => source?.lookup(e.schema, true)?.has_key(e.key));
        if (!entries.length)
            return null;
        const group = new Adw.PreferencesGroup({
            title: 'Dock',
            description: 'The same settings as Ubuntu\'s Dock: synced both ways.',
        });
        const gs = new Gio.Settings({schema_id: entries[0].schema});
        const watch = (keys, fn) => {
            const ids = keys.map(k => gs.connect(`changed::${k}`, fn));
            this._window.connect('close-request', () => {
                ids.forEach(id => gs.disconnect(id));
                return false;
            });
        };
        let monitor = false;
        for (const e of entries) {
            if (e.row === 'monitor') {
                if (!monitor)
                    group.add(this._dockMonitorRow(gs, watch));
                monitor = true;
            } else if (e.min !== undefined) {
                group.add(this._dockSliderRow(gs, e));
            } else if (e.choices) {
                group.add(this._dockChoiceRow(gs, e, watch));
            } else {
                const row = new Adw.SwitchRow({title: e.title, subtitle: e.subtitle ?? ''});
                gs.bind(e.key, row, 'active',
                    e.invert ? Gio.SettingsBindFlags.INVERT_BOOLEAN : Gio.SettingsBindFlags.DEFAULT);
                group.add(row);
            }
        }
        return group;
    }

    // As _sliderRow, on a dock key with GNOME_DOCK's bounds.
    _dockSliderRow(gs, e) {
        const row = new Adw.ActionRow({title: e.title});
        const value = new Gtk.Label({
            width_chars: 6, xalign: 1, valign: Gtk.Align.CENTER, css_classes: ['dim-label', 'numeric'],
        });
        const scale = new Gtk.Scale({
            adjustment: new Gtk.Adjustment({lower: e.min, upper: e.max, step_increment: 1, page_increment: 4}),
            digits: 0, round_digits: 0, draw_value: false,
            width_request: 180, valign: Gtk.Align.CENTER,
        });
        scale.update_property([Gtk.AccessibleProperty.LABEL], [e.title]);
        gs.bind(e.key, scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
        const show = () => {
            value.label = `${Math.round(scale.adjustment.value)} ${e.unit}`;
        };
        scale.adjustment.connect('value-changed', show);
        show();
        row.add_suffix(value);
        row.add_suffix(scale);
        return row;
    }

    // A dock enum as a drop-down with GNOME_DOCK's labels; a value set elsewhere that the
    // list lacks (TOP) is shown as it is rather than changed.
    _dockChoiceRow(gs, e, watch) {
        const row = new Adw.ComboRow({title: e.title});
        let values = [];
        let syncing = false;     // a new model resets the selection: not the user's
        const sync = () => {
            syncing = true;
            const current = gs.get_string(e.key);
            const next = Object.keys(e.choices).includes(current) ? Object.keys(e.choices) : [...Object.keys(e.choices), current];
            if (next.join() !== values.join()) {
                values = next;
                row.model = Gtk.StringList.new(values.map(v => e.choices[v] ?? v));
            }
            if (row.selected !== values.indexOf(current))
                row.selected = values.indexOf(current);
            syncing = false;
        };
        sync();
        row.connect('notify::selected', () => {
            if (syncing)
                return;
            const value = values[row.selected];
            if (value && gs.get_string(e.key) !== value)
                gs.set_string(e.key, value);
        });
        watch([e.key], sync);
        return row;
    }

    // "Show on": all displays, the primary one, or one by its connector — two dock keys
    // behind one drop-down (kit/model/settings.js dockMonitor*). Displays are named and numbered
    // from Mutter, as Settings does (org.gnome.Mutter.DisplayConfig GetCurrentState, asked
    // again on MonitorsChanged); Gdk's connectors stand in until it answers.
    _dockMonitorRow(gs, watch) {
        const row = new Adw.ComboRow({title: 'Show on'});
        let choices = [];
        let displays = [];
        const list = Gdk.Display.get_default()?.get_monitors();
        for (let i = 0; i < (list?.get_n_items() ?? 0); i++) {
            const connector = /** @type {Gdk.Monitor} */ (list.get_item(i)).get_connector();
            if (connector)
                displays.push({connector, name: connector, builtin: false, primary: false});
        }
        /** @type {[string, string, string]} bus name, object path, interface */
        const DC = ['org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig'];
        const ask = () => Gio.DBus.session.call(...DC, 'GetCurrentState', null, null,
            Gio.DBusCallFlags.NONE, -1, null, (bus, res) => {
                try {
                    const [, monitors, logical] = /** @type {[number, any[], any[], object]} */ (
                        bus.call_finish(res).recursiveUnpack());
                    displays = displaysFromState(monitors, logical);
                    sync();
                } catch (e) {
                    console.debug(`Buoy prefs: no display names from Mutter: ${e.message}`);
                }
            });
        const changed = Gio.DBus.session.signal_subscribe(DC[0], DC[2], 'MonitorsChanged', DC[1], null,
            Gio.DBusSignalFlags.NONE, ask);
        this._window.connect('close-request', () => {
            Gio.DBus.session.signal_unsubscribe(changed);
            return false;
        });
        // replacing the model resets the selection: that is not the user choosing
        let syncing = false;
        const sync = () => {
            syncing = true;
            const current = dockMonitor(gs.get_boolean('multi-monitor'), gs.get_string('preferred-monitor-by-connector'));
            const next = dockMonitorChoices(displays, current);
            if (next.map(c => c.join()).join() !== choices.map(c => c.join()).join()) {
                choices = next;
                row.model = Gtk.StringList.new(choices.map(c => c[1]));
            }
            const i = choices.findIndex(c => c[0] === current);
            if (row.selected !== i)
                row.selected = i;
            syncing = false;
        };
        sync();
        row.connect('notify::selected', () => {
            if (syncing)
                return;
            const choice = choices[row.selected]?.[0];
            if (!choice || choice === dockMonitor(gs.get_boolean('multi-monitor'), gs.get_string('preferred-monitor-by-connector')))
                return;
            const {multi, connector} = dockMonitorValue(choice);
            gs.set_boolean('multi-monitor', multi);
            if (connector !== null)
                gs.set_string('preferred-monitor-by-connector', connector);
        });
        watch(['multi-monitor', 'preferred-monitor-by-connector'], sync);
        ask();
        return row;
    }

    // GNOME's own clock keys (kit/model/settings.js GNOME_CLOCK): one set of values for this
    // page and Settings → Date & Time, each side follows the other's changes.
    _clockGroup() {
        const source = Gio.SettingsSchemaSource.get_default();
        const entries = GNOME_CLOCK.filter(e => source?.lookup(e.schema, true)?.has_key(e.key));
        if (!entries.length)
            return null;
        const group = new Adw.PreferencesGroup({
            title: 'Clock',
            description: 'The same settings as GNOME\'s Date &amp; Time: synced both ways.',
        });
        const schemas = new Map();
        for (const e of entries) {
            if (!schemas.has(e.schema))
                schemas.set(e.schema, new Gio.Settings({schema_id: e.schema}));
            const gs = schemas.get(e.schema);
            const row = new Adw.SwitchRow({title: e.title, subtitle: e.subtitle ?? ''});
            if (!e.on) {
                gs.bind(e.key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            } else {
                const sync = () => {
                    const on = switchOn(e, gs.get_string(e.key));
                    if (row.active !== on)
                        row.active = on;
                };
                sync();
                row.connect('notify::active', () => {
                    const value = switchValue(e, row.active);
                    if (gs.get_string(e.key) !== value)
                        gs.set_string(e.key, value);
                });
                const id = gs.connect(`changed::${e.key}`, sync);
                this._window.connect('close-request', () => {
                    gs.disconnect(id);
                    return false;
                });
            }
            group.add(row);
        }
        return group;
    }

    _appsPage(plan, key) {
        const page = new Adw.PreferencesPage({title: 'Apps', icon_name: 'application-x-executable-symbolic'});
        for (const name of plan.apps)
            page.add(this._appList(key(name)));

        const profiles = new Adw.PreferencesGroup({
            title: 'App profiles',
            description: 'One JSON file per app changes its icon, title, priority or what it shows. Saved files apply at once.',
        });
        const dir = profileDir();
        const row = new Adw.ActionRow({title: 'Profiles folder', subtitle: dir});
        const open = new Gtk.Button({label: 'Open', valign: Gtk.Align.CENTER});
        open.connect('clicked', () => {
            const file = Gio.File.new_for_path(dir);
            try {
                file.make_directory_with_parents(null);
            } catch (e) {
                if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
                    return this._toast(`Cannot create ${dir}: ${e.message}`);
            }
            new Gtk.FileLauncher({file}).launch(this._window, null, null);
            return undefined;
        });
        row.add_suffix(open);
        profiles.add(row);
        page.add(profiles);
        return page;
    }

    // progress-folders: an expander listing the Downloads folder (always watched, not
    // removable), each added folder with a remove button, and "Add Folder…" (a portal
    // folder chooser) until the list is full.
    _folderList(k) {
        const name = k.get_name();
        const row = textRow(Adw.ExpanderRow, {title: k.get_summary(), subtitle: k.get_description()});
        const downloads = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD);
        if (downloads) {
            const fixed = textRow(Adw.ActionRow, {
                title: GLib.filename_display_basename(downloads), subtitle: shortPath(downloads, GLib.get_home_dir()),
            });
            fixed.add_suffix(new Gtk.Label({label: 'Always', css_classes: ['dim-label']}));
            row.add_row(fixed);
        }
        const add = new Adw.ButtonRow({title: 'Add Folder…', start_icon_name: 'list-add-symbolic'});
        add.connect('activated', () => {
            new Gtk.FileDialog({title: 'Watch a Folder for Downloads', modal: true})
                .select_folder(this._window, null, (dialog, res) => {
                    let folder;
                    try {
                        folder = dialog.select_folder_finish(res);
                    } catch {
                        return;           // dismissed
                    }
                    const now = this._settings.get_strv(name);
                    const next = addFolder(now, folder?.get_path() ?? null, downloads);
                    if (next !== now)
                        this._settings.set_strv(name, next);
                    else if (folder?.get_path() === null)
                        this._toast('Only local folders can be watched');
                });
        });
        let rows = [];
        const sync = () => {
            for (const r of rows)
                row.remove(r);
            const list = this._settings.get_strv(name);
            rows = list.map(path => {
                const r = textRow(Adw.ActionRow, {
                    title: GLib.filename_display_basename(path), subtitle: shortPath(path, GLib.get_home_dir()),
                });
                const remove = new Gtk.Button({
                    icon_name: 'list-remove-symbolic', valign: Gtk.Align.CENTER,
                    tooltip_text: 'Remove', css_classes: ['flat'],
                });
                remove.update_property([Gtk.AccessibleProperty.LABEL], [`Remove ${path}`]);
                remove.connect('clicked', () => this._settings.set_strv(name,
                    this._settings.get_strv(name).filter(p => p !== path)));
                r.add_suffix(remove);
                row.add_row(r);
                return r;
            });
            row.remove(add);
            row.add_row(add);
            add.sensitive = list.length < MAX_FOLDERS;
        };
        row.add_row(add);
        this._ids.push(this._settings.connect(`changed::${name}`, sync));
        sync();
        return row;
    }

    // clipboard-excluded-apps (FEATURES M5): the apps list of the Apps page as rows inside a
    // module's row — an expander, one row per app with a remove button, an entry to add one
    _appRows(k) {
        const name = k.get_name();
        const expander = textRow(Adw.ExpanderRow, {title: k.get_summary(), subtitle: k.get_description()});
        const entry = new Adw.EntryRow({title: 'Add an app (name or desktop id)', show_apply_button: true});
        entry.connect('apply', () => {
            const text = entry.text.trim();
            if (text)
                this._settings.set_strv(name, addApp(this._settings.get_strv(name), slugOf(text)));
            entry.text = '';
        });
        let rows = [];
        const sync = () => {
            for (const r of rows)
                expander.remove(r);
            rows = this._settings.get_strv(name).map(slug => {
                const row = new Adw.ActionRow({title: slug});
                const remove = new Gtk.Button({
                    icon_name: 'list-remove-symbolic', valign: Gtk.Align.CENTER,
                    tooltip_text: 'Remove', css_classes: ['flat'],
                });
                remove.update_property([Gtk.AccessibleProperty.LABEL], [`Remove ${slug}`]);
                remove.connect('clicked', () => this._settings.set_strv(name,
                    this._settings.get_strv(name).filter(s => s !== slug)));
                row.add_suffix(remove);
                expander.add_row(row);
                return row;
            });
            expander.subtitle = rows.length ? rows.map(r => r.title).join(', ') : k.get_description();
            expander.remove(entry);
            expander.add_row(entry);
        };
        expander.add_row(entry);
        this._ids.push(this._settings.connect(`changed::${name}`, sync));
        sync();
        return expander;
    }

    // Import from Clipboard Indicator (FEATURES M5): its history once, read by Buoy in the Shell
    // (`clipboard-import-now`, as the weather's refresh); offered only when its file is there
    _importRow() {
        const registry = GLib.build_filenamev([GLib.get_user_cache_dir(), 'clipboard-indicator@tudmotu.com', 'registry.txt']);
        const row = new Adw.ButtonRow({title: 'Import from Clipboard Indicator', start_icon_name: 'document-open-symbolic'});
        row.sensitive = GLib.file_test(registry, GLib.FileTest.EXISTS);
        row.connect('activated', () => {
            this._settings.set_int64('clipboard-import-now', Date.now());
            this._toast('Its history is now in the Clipboard tab');
        });
        return row;
    }

    // apps-hidden / apps-plain: one row per app with a remove button, an entry to add one.
    // What is saved is the slug (the registry compares slugs), shown as the row's subtitle.
    _appList(k) {
        const name = k.get_name();
        // a group's title and description are always markup (no use-markup on
        // Adw.PreferencesGroup): escape the schema text
        const group = new Adw.PreferencesGroup({
            title: GLib.markup_escape_text(k.get_summary(), -1),
            description: GLib.markup_escape_text(k.get_description(), -1),
        });
        const entry = new Adw.EntryRow({title: 'Add an app (name, desktop id or MPRIS name)', show_apply_button: true});
        entry.connect('apply', () => {
            const slug = slugOf(entry.text.trim());
            if (entry.text.trim())
                this._settings.set_strv(name, addApp(this._settings.get_strv(name), slug));
            entry.text = '';
        });
        let rows = [];
        const sync = () => {
            for (const r of rows)
                group.remove(r);
            rows = this._settings.get_strv(name).map(slug => {
                const row = new Adw.ActionRow({title: slug});
                const remove = new Gtk.Button({
                    icon_name: 'list-remove-symbolic', valign: Gtk.Align.CENTER,
                    tooltip_text: 'Remove', css_classes: ['flat'],
                });
                remove.update_property([Gtk.AccessibleProperty.LABEL], [`Remove ${slug}`]);
                remove.connect('clicked', () => this._settings.set_strv(name,
                    this._settings.get_strv(name).filter(s => s !== slug)));
                row.add_suffix(remove);
                group.add(row);
                return row;
            });
            group.remove(entry);
            group.add(entry);
        };
        group.add(entry);
        this._ids.push(this._settings.connect(`changed::${name}`, sync));
        sync();
        return group;
    }
}
