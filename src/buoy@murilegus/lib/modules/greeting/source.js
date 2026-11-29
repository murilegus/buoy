import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as EndSessionDialog from 'resource:///org/gnome/shell/ui/endSessionDialog.js';
import * as LoginManager from 'resource:///org/gnome/shell/misc/loginManager.js';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Source} from '../../kit/services/source.js';
import {readText} from '../../kit/services/files.js';
import {WeatherFeed} from '../../kit/services/weather.js';
import {regionOf, specialDay} from './holidays.js';
import {caseOf, noteFor, updateOf, latestOf, due, countsAsAsked, versionName, LATEST_URL, RELEASES, UPDATE_COMMAND, MARKER, LONG_DAY_S, WEATHER_WAIT_MS, momentOf, nameOf} from './adapter.js';
import notes from './notes.js';

const KIND = 'greeting';
const UPDATE_ID = 'greeting-update';
const MOMENT_ID = 'greeting-moment';
// EndSessionDialog's types (ui/endSessionDialog.js DialogType): a restart for updates says "Updating"
const UPDATE_RESTART = 3;
const TIMEOUT = 15;     // s, the one request

/**
 * The first run and What's new (GREETING.md §11), decided at `enable` from
 * `greeting-intro-shown`, `greeting-version-seen` and the running `metadata.json` `version`:
 *
 * - First run (a fresh install): Bu's introduction. What's new (an update): the running
 *   version's notes (notes.js). Neither: nothing; a newer version without notes still
 *   counts as seen.
 * - It waits for Shell's startup to finish (`Main.layoutManager` `startup-complete`) and
 *   for the island to be seen (stack.whenSeen: not over a fullscreen window), then shows
 *   once — a transient activity, expanded on its own — and writes both keys.
 * - About's "Show Bu's introduction again" sets `greeting-intro-shown` false: the
 *   introduction shows again at once.
 * - "…and more" writes `prefs-page` = `whats-new` and opens prefs, which shows About →
 *   What's new (Shell's OpenExtensionPrefs passes no page on, GREETING.md §11).
 * - No timer of its own: the greeting's time is its ttl, the typing is the kit's.
 *
 * A newer Buoy (GREETING.md §11 "A newer Buoy", `greeting-updates`), on an enable that has
 * no first run or What's new to show:
 *
 * - From extensions.gnome.org: Shell looks itself (ui/extensionSystem.js `init`: at the
 *   session's start and each day) and downloads the update; Buoy only reads the result —
 *   its own entry's `hasUpdate`, and `extension-state-changed` for one found later. No
 *   request of Buoy's.
 * - From install.sh (it leaves MARKER in the folder; an update from EGO replaces the
 *   folder, so the mark goes with it): one GET of GitHub's latest release, at most once a
 *   day (`greeting-update-checked`; a rate limit does not count, adapter.js countsAsAsked),
 *   at enable only — nothing polled. The answer is read as a version-name or dropped
 *   (adapter.js latestOf).
 * - Bu says it once per release (`greeting-update-told`), when the island is seen.
 *
 * Start, Wake, Welcome back, Leaving (GREETING.md §1–§6, FEATURES M4 "Greeting" part 1):
 *
 * - Read at enable, nothing polled: the boot (/proc/sys/kernel/random/boot_id), the time asleep
 *   since boot (/proc/uptime less CLOCK_MONOTONIC, which stops while suspended), this Shell's
 *   logind session (XDG_SESSION_ID); against `greeting-boot`, `greeting-asleep`,
 *   `greeting-session`, written back each time (adapter.js momentOf). A wake while Buoy stays on
 *   (no lock on suspend) is read again on logind's PrepareForSleep(false).
 * - A first run or What's new has the say on that enable; the moment is only written down.
 * - Not over a fullscreen window, no retry; `greeting-style` off: nothing.
 * - The weather (§8, part 2): the kit's feed, the weather plan's (the date menu's client, Buoy's
 *   place and units). Start and Wake ask it for news when old, as the plan does while shown, and
 *   wait up to WEATHER_WAIT_MS for a first reading; one that comes while the hello is up fills its
 *   line in place. Welcome back and Leaving take what it has, no ask. The feed is dropped when the
 *   greeting goes (one timeout at its end) or on disable.
 * - Leaving: EndSessionDialog's `_confirm(signal)` (its confirm buttons, after the dialog
 *   closes) is wrapped by the InjectionManager: Bu says it, the original runs unchanged at once.
 */
export class GreetingSource extends Source {
    enable(stack, registry = null, settings = null, opts = {}) {
        super.enable(stack, registry, settings, opts);
        this._ext = opts.extension ?? null;   // extension.js passes itself (EGO review)
        this._version = this._ext?.metadata?.version ?? 0;
        this._id = null;
        this._cancelSeen = null;
        this._writing = false;
        this._updateId = null;
        this._cancelUpdateSeen = null;
        this._cancellable = null;
        this._session = null;
        this._momentId = null;
        this._feed = null;
        this._feedTimer = 0;
        this._waitTimer = 0;
        this._moment = null;             // the event shown, to show again with the weather
        this._injections = new InjectionManager();
        this._cancelRead = new Gio.Cancellable();
        // Shell's one dialog (ui/main.js endSessionDialog), called through it as hud's `osd`
        this._injections.overrideMethod(EndSessionDialog.EndSessionDialog.prototype, '_confirm', original => signal => {
            const dialog = Main.endSessionDialog;
            this._leaving(dialog, signal);
            return original.call(dialog, signal);
        });
        LoginManager.getLoginManager().connectObject('prepare-for-sleep', (_m, sleeping) => {
            if (!sleeping)
                this._readMoment(true);
        }, this);
        this._readMoment(false);
        settings?.connectObject('changed::greeting-intro-shown', () => {
            if (!this._writing && !settings.get_boolean('greeting-intro-shown'))
                this._schedule();          // About asked for the introduction again
        }, 'changed::greeting-updates', () => {
            if (settings.get_boolean('greeting-updates'))
                this._lookForUpdate();
            else
                this._stopUpdate();
        }, this);
        // an update Shell finds while Buoy runs (its daily look)
        Main.extensionManager.connectObject('extension-state-changed', (_m, extension) => {
            if (extension?.uuid === this._ext?.uuid && extension.hasUpdate)
                this._tellUpdate();
        }, this);
        this._schedule();
    }

    disable() {
        this._cancelRead?.cancel();
        this._cancelRead = null;
        this._unwaitStart();
        this._dropFeed();
        this._injections?.clear();
        this._injections = null;
        LoginManager.getLoginManager().disconnectObject(this);
        if (this._momentId && this._stack?.has(this._momentId))
            this._stack.end(this._momentId);
        this._momentId = null;
        this._cancelSeen?.();
        this._cancelSeen = null;
        this._stopUpdate();
        Main.extensionManager.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        this._settings?.disconnectObject(this);
        if (this._id && this._stack?.has(this._id))
            this._stack.end(this._id);
        this._id = null;
        this._ext = null;
        super.disable();
    }

    // --- Start, Wake, Welcome back, Leaving ----------------------------------------------------

    // the facts of this enable (or of a wake while on: `wakeOnly`), the moment, the keys written back
    async _readMoment(wakeOnly) {
        const cancel = this._cancelRead;
        const [boot, uptime] = await Promise.all([
            wakeOnly ? Promise.resolve(null) : readText('/proc/sys/kernel/random/boot_id', cancel),
            readText('/proc/uptime', cancel),
        ]);
        const s = this._settings;
        if (!s || cancel.is_cancelled())
            return;
        const up = Number.parseFloat(uptime ?? '');
        const asleep = Number.isFinite(up) ? Math.max(0, Math.round(up - GLib.get_monotonic_time() / 1e6)) : NaN;
        const facts = {
            boot: wakeOnly ? s.get_string('greeting-boot') : (boot ?? '').trim(),
            lastBoot: s.get_string('greeting-boot'),
            session: wakeOnly ? s.get_string('greeting-session') : GLib.getenv('XDG_SESSION_ID') ?? '',
            lastSession: s.get_string('greeting-session'),
            asleep, lastAsleep: s.get_int('greeting-asleep'),
        };
        // a new boot starts its sleep count again
        if (facts.boot !== facts.lastBoot)
            facts.lastAsleep = 0;
        const moment = momentOf(facts);
        if (facts.boot)
            s.set_string('greeting-boot', facts.boot);
        if (facts.session)
            s.set_string('greeting-session', facts.session);
        if (Number.isFinite(asleep))
            s.set_int('greeting-asleep', asleep);
        if (moment && !this._case())
            this._whenStarted(() => this._showMoment(moment));
    }

    // its own handler: the first run's and the update's wait on the same signal and let theirs go
    _whenStarted(fn) {
        if (!Main.layoutManager._startingUp) {
            fn();
            return;
        }
        this._unwaitStart();
        this._startId = Main.layoutManager.connect('startup-complete', () => {
            this._unwaitStart();
            fn();
        });
    }

    _unwaitStart() {
        if (this._startId)
            Main.layoutManager.disconnect(this._startId);
        this._startId = 0;
    }

    // the facts the adapter builds a moment's lines from
    _momentEvent(kind, extra = {}) {
        const s = this._settings;
        return {
            id: MOMENT_ID, case: kind, now: Date.now(), style: s.get_string('greeting-style'),
            starts: s.get_value('daypart-starts').deepUnpack(),
            clock: new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).get_string('clock-format'),
            name: nameOf(s.get_string('greeting-name'), GLib.get_real_name(), GLib.get_user_name()),
            animations: St.Settings.get().enable_animations,
            // a birthday, a celebration, an observance (§7, part 3): the region by the time zone
            special: specialDay(new Date(), {
                region: regionOf(GLib.TimeZone.new_local().get_identifier()),
                holidays: s.get_string('greeting-holidays'), birthday: s.get_string('greeting-birthday'),
            }),
            ...extra,
        };
    }

    _showMoment(kind) {
        const s = this._settings;
        if (!this._stack || !s || s.get_string('greeting-style') === 'off')
            return;
        // over a fullscreen window: nothing, and no retry later (GREETING.md §1)
        if (global.display.focus_window?.is_fullscreen())
            return;
        const feed = this._weather(kind === 'start' || kind === 'wake');
        const show = () => {
            this._clearWait();
            this._moment = this._momentEvent(kind, {weather: feed?.state ?? null});
            this._put(this._registry?.build(KIND, 'buoy', this._moment));
        };
        // Start, Wake: a first reading may be on its way (§2: wait ~3 s, then show without it)
        if (feed && !feed.state && (kind === 'start' || kind === 'wake')) {
            this._onWeather = show;
            this._waitTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WEATHER_WAIT_MS, () => {
                this._waitTimer = 0;
                show();
                return GLib.SOURCE_REMOVE;
            });
            return;
        }
        show();
    }

    // the kit's weather feed, the plan's own (kit/services/weather.js); `ask`: news when old
    _weather(ask) {
        this._dropFeed();
        try {
            this._feed = new WeatherFeed(() => this._weatherChanged());
        } catch (e) {
            console.warn(`Buoy: greeting: no weather: ${e.message}`);
            return null;
        }
        if (ask) {
            const s = this._settings;
            this._feed.shown(true, {
                'idle-weather-automatic': s.get_boolean('idle-weather-automatic'),
                'idle-weather-refresh': s.get_string('idle-weather-refresh'),
            });
        }
        return this._feed;
    }

    _weatherChanged() {
        const state = this._feed?.state ?? null;
        if (!state)
            return;
        if (this._waitTimer) {
            this._onWeather?.();          // it came within the wait
            return;
        }
        // it came while the hello is up: its line in place
        const m = this._moment;
        if (!m || !this._momentId || !this._stack?.has(this._momentId) || m.weather)
            return;
        this._moment = {...m, weather: state, animations: false};
        const a = this._registry?.build(KIND, 'buoy', this._moment);
        if (a)
            this._stack.update(this._momentId, a);
    }

    _clearWait() {
        if (this._waitTimer)
            GLib.source_remove(this._waitTimer);
        this._waitTimer = 0;
        this._onWeather = null;
    }

    _dropFeed() {
        this._clearWait();
        if (this._feedTimer)
            GLib.source_remove(this._feedTimer);
        this._feedTimer = 0;
        this._feed?.shown(false);
        this._feed?.destroy();
        this._feed = null;
    }

    // Shell's dialog confirmed (its own `_confirm`, which goes on unchanged)
    _leaving(dialog, signal) {
        try {
            const s = this._settings;
            if (!this._stack || !s?.get_boolean('greeting-farewell'))
                return;
            let leave = 'shutdown';
            if (signal === 'ConfirmedLogout')
                leave = 'logout';
            else if (signal === 'ConfirmedReboot')
                leave = dialog?._type === UPDATE_RESTART || (dialog?._checkBox?.visible && dialog._checkBox.checked) ? 'update' : 'restart';
            // CLOCK_MONOTONIC stops while asleep: the time awake on this boot
            const longDay = GLib.get_monotonic_time() / 1e6 > LONG_DAY_S;
            const feed = this._weather(false);
            this._put(this._registry?.build(KIND, 'buoy', this._momentEvent('leaving', {leave, longDay, weather: feed?.state ?? null})));
        } catch (e) {
            console.warn(`Buoy: greeting: ${e.message}`);
        }
    }

    _put(a) {
        if (!a)
            return;
        if (this._momentId && this._stack.has(this._momentId))
            this._stack.end(this._momentId);
        this._momentId = this._stack.surface(a);
        // the feed goes with the greeting: no ask, no timer of the plan's left behind (rule 8)
        if (this._feedTimer)
            GLib.source_remove(this._feedTimer);
        this._feedTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, (a.ttl || 0) + 2000, () => {
            this._feedTimer = 0;
            this._dropFeed();
            return GLib.SOURCE_REMOVE;
        });
    }

    _case() {
        return caseOf({
            introShown: this._settings.get_boolean('greeting-intro-shown'),
            versionSeen: this._settings.get_int('greeting-version-seen'),
            version: this._version,
        });
    }

    // Once Shell has started and the island is seen
    _schedule() {
        this._cancelSeen?.();
        this._cancelSeen = null;
        Main.layoutManager.disconnectObject(this);
        if (!this._case()) {
            this._markSeen();              // a newer version with nothing to say, or a downgrade
            this._lookForUpdate();         // nothing of Buoy's own to say: is a newer one out?
            return;
        }
        if (Main.layoutManager._startingUp) {
            Main.layoutManager.connectObject('startup-complete', () => {
                Main.layoutManager.disconnectObject(this);
                this._schedule();
            }, this);
            return;
        }
        this._cancelSeen = this._stack.whenSeen(() => {
            this._cancelSeen = null;
            this._show();
        });
    }

    _show() {
        if (!this._stack)
            return;
        const kind = this._case();
        const note = kind === 'whats-new' ? noteFor(notes, this._version) : null;
        if (!kind || (kind === 'whats-new' && !note)) {
            this._markSeen();
            return;
        }
        const a = this._registry?.build(KIND, 'buoy', {
            id: 'greeting',
            case: kind,
            note,
            animations: St.Settings.get().enable_animations,
            shortcut: this._settings.get_strv('keybind-focus')[0] ?? '',
            onMore: () => this._openWhatsNew(),
        });
        if (a)
            this._id = this._stack.surface(a);
        this._markSeen();
    }

    // Both keys once it showed: the first run counts as this version seen, so a later
    // update speaks only of what came after it (GREETING.md §11)
    _markSeen() {
        const s = this._settings;
        if (!s)
            return;
        this._writing = true;
        try {
            if (!s.get_boolean('greeting-intro-shown'))
                s.set_boolean('greeting-intro-shown', true);
            if (Number.isInteger(this._version) && s.get_int('greeting-version-seen') < this._version)
                s.set_int('greeting-version-seen', this._version);
        } finally {
            this._writing = false;
        }
    }

    // --- a newer Buoy ---------------------------------------------------------------------

    _stopUpdate() {
        this._cancelUpdateSeen?.();
        this._cancelUpdateSeen = null;
        this._cancellable?.cancel();
        this._cancellable = null;
        this._session?.abort();
        this._session = null;
        if (this._updateId && this._stack?.has(this._updateId))
            this._stack.end(this._updateId);
        this._updateId = null;
    }

    // Shell's answer first (it costs nothing); GitHub's only for an install.sh install,
    // once a day
    _lookForUpdate() {
        const s = this._settings;
        if (!s?.get_boolean('greeting-updates') || !this._ext)
            return;
        if (Main.layoutManager._startingUp) {
            Main.layoutManager.connectObject('startup-complete', () => {
                Main.layoutManager.disconnectObject(this);
                this._lookForUpdate();
            }, this);
            return;
        }
        if (Main.extensionManager.lookup(this._ext.uuid)?.hasUpdate) {
            this._tellUpdate();
            return;
        }
        if (this._cancellable || !due(GLib.get_real_time() / 1e6, s.get_int64('greeting-update-checked')))
            return;
        const cancellable = this._cancellable = new Gio.Cancellable();
        const done = () => {
            if (this._cancellable === cancellable)
                this._cancellable = null;
        };
        this._ext.dir.get_child(MARKER).query_info_async('standard::type', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, cancellable, (file, res) => {
                try {
                    file.query_info_finish(res);
                } catch {
                    done();                // no mark: not install.sh's, or cancelled
                    return;
                }
                this._askGitHub(cancellable, done);
            });
    }

    _askGitHub(cancellable, done) {
        const session = this._session = new Soup.Session({user_agent: 'Buoy', timeout: TIMEOUT});
        const message = Soup.Message.new('GET', LATEST_URL);
        message.get_request_headers().append('Accept', 'application/vnd.github+json');
        session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, cancellable, (_s, res) => {
            let latest = null;
            let answered = false;
            try {
                const bytes = session.send_and_read_finish(res);
                answered = countsAsAsked(message.get_status());
                if (message.get_status() === Soup.Status.OK)
                    latest = latestOf(new TextDecoder().decode(bytes.get_data() ?? new Uint8Array()));
            } catch (e) {
                if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.debug(`Buoy: no word of a newer version: ${e.message}`);
            }
            if (this._session === session)
                this._session = null;
            done();
            if (cancellable.is_cancelled() || !this._settings)
                return;
            // an answer counts as asked today; offline or rate-limited, the next enable asks again
            if (answered)
                this._settings.set_int64('greeting-update-checked', Math.floor(GLib.get_real_time() / 1e6));
            if (latest)
                this._tellUpdate(latest);
        });
    }

    // Once per release, when the island is seen
    _tellUpdate(latest = null) {
        const state = () => updateOf({
            shell: Main.extensionManager.lookup(this._ext?.uuid)?.hasUpdate === true,
            latest,
            running: String(this._ext?.metadata?.['version-name'] ?? ''),
            version: this._version,
            told: this._settings?.get_string('greeting-update-told') ?? '',
        });
        if (!this._stack || !this._settings?.get_boolean('greeting-updates') || !state() ||
            this._cancelUpdateSeen || (this._id && this._stack.has(this._id)))
            return;
        this._cancelUpdateSeen = this._stack.whenSeen(() => {
            this._cancelUpdateSeen = null;
            const update = state();
            if (!update || !this._stack)
                return;
            const a = this._registry?.build(KIND, 'buoy', {
                id: UPDATE_ID,
                case: 'update',
                update,
                running: String(this._ext?.metadata?.['version-name'] ?? ''),
                animations: St.Settings.get().enable_animations,
                onCopy: () => {
                    St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, UPDATE_COMMAND);
                    this._endUpdate();
                },
                onNotes: () => {
                    const name = versionName(update.name);
                    if (name)
                        Gio.AppInfo.launch_default_for_uri(`${RELEASES}/tag/v${name}`, global.create_app_launch_context(0, -1));
                    this._endUpdate();
                },
            });
            if (!a)
                return;
            if (this._updateId && this._stack.has(this._updateId))
                this._stack.end(this._updateId);
            this._updateId = this._stack.surface(a);
            this._settings.set_string('greeting-update-told', update.key);
        });
    }

    _endUpdate() {
        if (this._updateId && this._stack?.has(this._updateId))
            this._stack.end(this._updateId);
        this._updateId = null;
    }

    _openWhatsNew() {
        this._settings?.set_string('prefs-page', 'whats-new');
        if (this._id && this._stack?.has(this._id))
            this._stack.end(this._id);
        this._ext?.openPreferences();
    }
}
