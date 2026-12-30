// A previously visited speech test can control this URL on first visit.
// Only our nested registration makes this page available for offline reopening.
const status = document.querySelector('[role="status"]');
try {
  const scope = new URL('./', location.href).href;
  const existing = await navigator.serviceWorker.getRegistration(scope);
  if (!existing?.active || existing.scope !== scope) {
    const registration = await navigator.serviceWorker.register('./sw.js');
    if (!registration.active) {
      const worker = registration.installing || registration.waiting;
      await new Promise((resolve, reject) => {
        function check() {
          if (worker?.state === 'activated') resolve();
          if (!worker || worker.state === 'redundant') reject();
        }
        worker?.addEventListener('statechange', check);
        check();
      });
    }
  }
  status.textContent = 'Role Play saved for offline use';
} catch {
  status.textContent = 'Keep this tab open to use offline';
}
