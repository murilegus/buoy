// The path the install.sh of 0.1 and later imports on --uninstall, from whatever Buoy is
// installed (gnomeDefaults, GNOME_CLOCK, GNOME_DOCK, GNOME_WEATHER): keep it
// (ARCHITECTURE "Outside the extension", 2026-11-12). extension.js imports through it, so
// EGO's review sees it used (Shexli EGO-P-007).
export * from './model/settings.js';
