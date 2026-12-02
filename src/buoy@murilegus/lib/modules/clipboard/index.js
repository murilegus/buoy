import {ClipboardSource} from './source.js';
import {ClipboardTab} from './tab.js';
import adapter from './adapter.js';

// The Clipboard tab (SPEC §2b, §6b item 9; FEATURES M5 "Clipboard tab"; design/tabs "Tab
// Clipboard", 2026-12-02): the history, standalone in the strip's slot or pinned. Its one
// kind is feedback (a step through the history from the keyboard), so it stays a standalone
// tab. The copied flash is the `copied` module (split 2026-11-07, Ethan: two switches).
export default {
    id: 'clipboard',
    title: 'Clipboard',
    icon: 'edit-paste-symbolic',
    kinds: ['clipboard'],
    source: ClipboardSource,
    adapter,
    tab: ClipboardTab,
};
