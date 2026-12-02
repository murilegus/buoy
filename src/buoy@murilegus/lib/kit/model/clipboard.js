/**
 * What the clipboard holds, by its owner and mimetypes — shared by the copied flash and the
 * Clipboard history (SPEC §2e, §6b item 9). Pure: the sources hand over the owner's GType name
 * and its mimetypes (Meta.SelectionSource get_mimetypes), and the text they read.
 */

// Owners that are not a copy made here, by their GType name (mutter core/):
//   MetaSelectionSourceMemory  Shell set it (st_clipboard_set_content): a screenshot,
//                              Looking Glass, a clipboard-manager extension restoring
//   MetaSelectionSourceRemote  another machine's clipboard through RemoteDesktop:
//                              mutter-devkit syncing the host's (mdk-session.c, at start
//                              and on each host copy), gnome-remote-desktop's RDP/VNC
const NOT_HERE = new Set(['MetaSelectionSourceMemory', 'MetaSelectionSourceRemote']);

/**
 * @param {*} typeName  the new owner's GType name
 * @returns {boolean} a copy made by an app on this machine (Wayland or X11 client)
 */
export function copiedHere(typeName) {
    return typeof typeName === 'string' && typeName !== '' && !NOT_HERE.has(typeName);
}

/**
 * @param {*} typeName  the new owner's GType name
 * @returns {boolean} the history keeps it: a copy made here or one Shell set (a screenshot,
 *   another clipboard tool); not another machine's (RemoteDesktop). Buoy's own sets (a row put
 *   back, a paste) are told apart by the source, not by type.
 */
export function keptInHistory(typeName) {
    return typeof typeName === 'string' && typeName !== '' && typeName !== 'MetaSelectionSourceRemote';
}

// KeePassXC, KDE's and other password managers offer this with the secret (value
// "secret"): the clipboard is not read and nothing of it shows
const SECRET = 'x-kde-passwordManagerHint';
// Files (and Nemo, Caja) put copied files as `x-special/gnome-copied-files`
// ("copy\nfile:///…"); others offer `text/uri-list` (one URI per line, # comments)
const FILES = ['x-special/gnome-copied-files', 'text/uri-list'];
const TEXT = ['text/plain;charset=utf-8', 'text/plain', 'UTF8_STRING', 'STRING', 'TEXT'];

/**
 * What the new clipboard holds, by its mimetypes; the first that applies wins: a secret,
 * files (Files also offers their paths as text), an image, text.
 *
 * @param {*} mimetypes  the owner's (Meta.SelectionSource get_mimetypes)
 * @returns {?string} 'secret' | 'files' | 'image' | 'text' | null (nothing to show)
 */
export function contentOf(mimetypes) {
    const m = Array.isArray(mimetypes) ? mimetypes.filter(t => typeof t === 'string') : [];
    if (m.includes(SECRET))
        return 'secret';
    if (FILES.some(t => m.includes(t)))
        return 'files';
    if (m.some(t => t.startsWith('image/')))
        return 'image';
    if (m.some(t => TEXT.includes(t) || t.startsWith('text/')))
        return 'text';
    return null;
}

/**
 * @param {string[]} mimetypes
 * @returns {?string} the image type to read: PNG when offered (every app that copies an
 *   image offers it), else the first image type
 */
export function imageMime(mimetypes) {
    if (mimetypes.includes('image/png'))
        return 'image/png';
    return mimetypes.find(t => t.startsWith('image/')) ?? null;
}

/**
 * @param {string[]} mimetypes
 * @returns {?string} the files type to read, Files' own first
 */
export function filesMime(mimetypes) {
    return FILES.find(t => mimetypes.includes(t)) ?? null;
}

/**
 * The names of copied files, from either files type.
 *
 * @param {*} text  `copy\nfile:///…` or a uri-list
 * @returns {string[]} each file's name, decoded; the `copy` / `cut` line and comments
 *   dropped
 */
export function filesOf(text) {
    if (typeof text !== 'string')
        return [];
    return text.split(/\r?\n/).map(l => l.trim())
        .filter(l => l && !l.startsWith('#') && l !== 'copy' && l !== 'cut')
        .map(uri => {
            const last = uri.replace(/\/+$/, '').split('/').pop() ?? '';
            try {
                return decodeURIComponent(last);
            } catch {
                return last;
            }
        })
        .filter(Boolean);
}

/**
 * @param {*} text  `copy\nfile:///…` or a uri-list
 * @returns {string[]} the URIs themselves, in order (the `copy` / `cut` line and comments
 *   dropped): what the history keeps to put the files back
 */
export function urisOf(text) {
    if (typeof text !== 'string')
        return [];
    return text.split(/\r?\n/).map(l => l.trim())
        .filter(l => l && !l.startsWith('#') && l !== 'copy' && l !== 'cut' && /^[a-z][a-z0-9+.-]*:/i.test(l));
}

/**
 * @param {*} text
 * @returns {string} on one line: every run of whitespace (newlines, tabs) one space,
 *   trimmed; the renderer ellipsizes it, nothing is cut here
 */
export function oneLine(text) {
    return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
}

