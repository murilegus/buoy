/**
 * The Clipboard history's one pill (design/tabs "Tab Clipboard", cảnh 5): Ctrl+F12 / Ctrl+F11 put
 * the next or previous item on the clipboard and the pill shows which, "1 / 24", for as long as
 * the copied flash (feedback, SPEC §2e). Pure: the source says which entry.
 *
 * Event: {id, what: 'step', kind, title, index, count, image?: Gio.BytesIcon}
 *        {id, what: 'paused' | 'resumed' | 'cleared'}
 */

/** As the copied flash (SPEC §2e). */
export const TTL = 1500;

const ICONS = {
    text: 'format-justify-left-symbolic', link: 'insert-link-symbolic', colour: 'color-select-symbolic',
    image: 'image-x-generic-symbolic', files: 'document-open-symbolic',
};

// Every output sets the same fields: a repeat updates the one pill in place
function pill(leading, text, trailing = null) {
    return {leading, text, trailing, sizeHint: 'wide', ttl: TTL, compact: null, expanded: null, onPress: null};
}

/**
 * @param {*} kind  a model.js entry kind
 * @returns {string} its symbolic icon in the pill and the rows
 */
export function kindIcon(kind) {
    return ICONS[kind] ?? ICONS.text;
}

export default {
    clipboard(ev) {
        switch (ev?.what) {
        case 'step': {
            if (typeof ev.title !== 'string' || !ev.title.trim() || !(ev.count > 0))
                return null;
            const leading = ev.kind === 'image' && ev.image ? {art: ev.image, icon: kindIcon('image')} : kindIcon(ev.kind);
            return pill(leading, ev.title.replace(/\s+/g, ' ').trim(), {text: `${ev.index + 1} / ${ev.count}`});
        }
        case 'paused':
            return pill('media-playback-pause-symbolic', 'Clipboard history paused');
        case 'resumed':
            return pill('edit-paste-symbolic', 'Clipboard history on');
        case 'cleared':
            return pill('user-trash-symbolic', 'Clipboard history cleared');
        }
        return null;
    },
};
