/**
 * The Clipboard history, shared by the source (watching, pasting, the cache) and the tab
 * (FEATURES M5 "Clipboard tab"). Kept at module level as the timers are: a screen lock disables
 * and enables Buoy (session-mode) and must not lose it. In memory only unless `clipboard-save`
 * (source.js). No GLib here.
 */
export const store = {
    loaded: false,          // the cache read once in this Shell
    list: [],               // model.js entries
    current: null,          // keyOf the entry on the clipboard now (null: none of ours)
    serial: 0,              // ids: `c<serial>`
    /** @type {?object} the source's actions, while it runs (source.js) */
    actions: null,
    _listeners: new Set(),

    /** @returns {string} a new entry id */
    newId() {
        return `c${++this.serial}`;
    },

    /**
     * @param {function():void} fn  called on every change
     * @returns {function():void} to stop listening
     */
    listen(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    },

    changed() {
        for (const fn of [...this._listeners])
            fn();
    },
};
