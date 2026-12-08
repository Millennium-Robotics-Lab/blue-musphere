// Upstream calls this field "composer", but its wiki source is an artist credit.
// Preserve that raw credit and explicitly separate known vocal performers.
export function recordingCredits(source, fallback = '') {
  const sourceCredit = source.composer || fallback || '';
  if (sourceCredit === 'Mitsukiyo, Hina (CV: Hirohashi Ryō)') {
    return {
      composer: 'Mitsukiyo', vocalist: 'Hina (CV: Hirohashi Ryō)', sourceCredit,
      creditSources: [source.source_page, 'https://ototoy.jp/_/default/p/2034835'].filter(Boolean),
    };
  }
  if (sourceCredit === 'Hatsune Miku') {
    return { composer: 'Unknown', vocalist: 'Hatsune Miku', sourceCredit, creditSources: [source.source_page].filter(Boolean) };
  }
  return { composer: sourceCredit || 'Unknown', vocalist: '', sourceCredit, creditSources: [source.source_page].filter(Boolean) };
}
