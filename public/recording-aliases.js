// User-confirmed duplicate recordings. Keep the numbered game recording.
const aliases = new Map([
  ['ba-bgm-10032-original', 'ba-bgm-369-original'],
  ['ba-bgm-10023-original', 'ba-bgm-135-original'],
  ['ba-bgm-hue-original', 'ba-bgm-050-original'],
  ['ba-bgm-variant-a3622f92bb35a5fe-original', 'ba-bgm-037-original'],
]);

export function canonicalRecordingId(id) {
  return aliases.get(id) || id;
}

export function isCanonicalRecording(id) {
  return !aliases.has(id);
}
