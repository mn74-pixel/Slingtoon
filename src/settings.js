// The choices that belong to the device, not to the campaign: wiping the
// adventure must not turn the music back on.
export const SETTINGS_KEY = "slingtoon-settings-v1";
const SOUNDS = ["all", "effects", "off"];

// `open` returns the storage. Reading `localStorage` itself can throw when a
// browser blocks it, so the access has to happen inside the try.
export function readSettings(open) {
  const settings = { sound: "all", personality: null };
  try {
    const saved = JSON.parse(open().getItem(SETTINGS_KEY) ?? "null");
    if (SOUNDS.includes(saved?.sound)) settings.sound = saved.sound;
    if (typeof saved?.personality === "string") settings.personality = saved.personality;
  } catch { /* Defaults are a complete game. */ }
  return settings;
}

export function saveSettings(open, settings) {
  try { open().setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* Optional. */ }
}
