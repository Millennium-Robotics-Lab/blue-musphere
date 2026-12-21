// One cookieless pageview per load. Never send the track hash, search terms or referrer.
(async () => {
  if (location.origin !== 'https://millennium-robotics-lab.github.io' ||
      window !== window.top || navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;

  const config = 'https://raw.githubusercontent.com/Millennium-Robotics-Lab/blue-musphere/counter-config/origin.txt';
  const options = { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' };
  try {
    // A new tunnel gets a new URL. Keep stale configuration to one minute.
    const response = await fetch(config + '?minute=' + Math.floor(Date.now() / 60000), {
      ...options, signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return;
    const origin = (await response.text()).trim();
    if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(origin)) return;
    const path = document.getElementById('local-audio-sources') ? '/blue-musphere/listen-local/' : '/blue-musphere/';
    await fetch(origin + '/count?p=' + path, {
      ...options, cache: 'no-store', keepalive: true, signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Analytics is optional. Offline clients and blocked requests need no retry.
  }
})();
