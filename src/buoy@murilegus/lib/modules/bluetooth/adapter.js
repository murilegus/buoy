import {PRIORITY} from '../../kit/model/activity.js';
import {batteryOf, kindIcon} from '../../kit/model/bluetooth.js';

/**
 * A Bluetooth device connected or gone (FEATURES M4 "Bluetooth device", design/device "Không
 * dây", 2026-11-17, Ethan): a 3 s flash, the device's kind as its icon, its name, its battery
 * drawn at its level with its number (a volume is a bar: the two read apart). Pure: the source
 * reads Quick Settings' Bluetooth client.
 *
 * Event: {what: 'connected'|'disconnected', name, kind, battery?: {percentage?, level?}, open?}
 */

// every flash that only tells is 3 s (Ethan, 2026-11-16)
export const TTL = 3000;
const PANEL = 'gnome-bluetooth-panel.desktop';

export default {
    bluetooth(event) {
        if (event?.what !== 'connected' && event?.what !== 'disconnected')
            return null;
        const name = typeof event.name === 'string' && event.name.trim() ? event.name.trim() : 'Bluetooth device';
        const connected = event.what === 'connected';
        // a phone tells its battery in steps of 20 % (model/bluetooth.js bluetoothBattery) or not at
        // all: its name only then (GSConnect brings it)
        const battery = connected ? batteryOf(event.battery) : null;
        return {
            leading: kindIcon(event.kind),
            text: connected ? name : `Disconnected ${name}`,
            trailing: battery ? {battery: battery.value, ...battery.label ? {label: battery.label} : {}} : null,
            sizeHint: 'wide',
            ttl: TTL,
            priority: PRIORITY.device,
            compact: null,
            expanded: null,
            attributes: {what: event.what, kind: typeof event.kind === 'string' ? event.kind : 'other'},
            onPress: typeof event.open === 'function' ? () => event.open(PANEL) : null,
        };
    },
};
