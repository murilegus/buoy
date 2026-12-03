/**
 * clipboard adapter (SPEC §2e, FEATURES M3 "clipboard: copied"): GNOME shows nothing when
 * something is copied; Buoy flashes it on pill 1 for a second — the snippet, an image's
 * thumbnail, the file names. Feedback: minimal only, no compact, no tab of its kind.
 * Pure: the source reads the clipboard's mimetypes and content and asks what they are.
 *
 * Event: {id, what: 'text'|'image'|'files'|'secret'|'hidden', text?, files?, image?}
 *   hidden  `copied-show-preview` off: nothing was read, the pill only says so
 *   secret  a password manager marked it (`x-kde-passwordManagerHint`): never read
 */

/** As long as the other feedback (SPEC §2e; 1 s read too short, Ethan 2026-11-06). */
export const TTL = 1500;

// What the clipboard holds: kit/model/clipboard.js, shared with the Clipboard history (M5)
import {copiedHere, contentOf, imageMime, filesMime, filesOf, oneLine} from '../../kit/model/clipboard.js';

export {copiedHere, contentOf, imageMime, filesMime, filesOf, oneLine};

/**
 * @param {string[]} names
 * @returns {?string} "report.pdf", "3 items"
 */
export function filesText(names) {
    if (!names.length)
        return null;
    return names.length === 1 ? names[0] : `${names.length} items`;
}

const COPY = 'edit-copy-symbolic';

// Every output sets the same fields: a repeat updates the one pill in place
// (stack.update merges), so nothing of an earlier copy may stay.
function pill(leading, text) {
    return {
        leading, text, trailing: null, sizeHint: 'wide', ttl: TTL,
        compact: null, expanded: null, onPress: null,
    };
}

export default {
    copied(ev) {
        switch (ev.what) {
        case 'hidden':
            return pill(COPY, 'Copied');
        case 'secret':
            return pill('dialog-password-symbolic', 'Copied · hidden');
        case 'image':
            return pill(ev.image ? {art: ev.image, icon: 'image-x-generic-symbolic'} : 'image-x-generic-symbolic',
                'Copied image');
        case 'files': {
            const text = filesText(ev.files ?? []);
            return text ? pill(COPY, text) : null;
        }
        case 'text': {
            const text = oneLine(ev.text);
            return text ? pill(COPY, text) : null;   // emptied (a password manager clearing)
        }
        }
        return null;
    },
};
