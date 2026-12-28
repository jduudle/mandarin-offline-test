export const assets = [
  {
    name: 'model', path: './vendor/mandarin.bin', bytes: 20853909,
    sha256: '87be6e1b3dd78b7594425ff9f2ea9a3676888da229a8c0544c06f98c04a0d424',
  },
  {
    name: 'engine', path: './vendor/runtime.bin', bytes: 3160153,
    sha256: '03aa157ff6d9e8458bc51dc0da048a5834cfc2771b33216d153a537a46683957',
  },
];

export const total = assets.reduce((sum, file) => sum + file.bytes, 0);

export function openStore() {
  return caches.open('mandarin-offline-test:assets:' + new URL('./', import.meta.url).href);
}

export async function cachedFiles(cache) {
  const keys = await cache.keys();
  const urls = new Set(keys.map(key => key.url));
  return new Set(assets.filter(file => urls.has(new URL(file.path, import.meta.url).href)));
}

// Count delivered payload bytes, not Content-Length or estimates of wire traffic.
export async function readBytes(response, bytes, progress) {
  if (!response.ok || !response.body) throw Error('File unavailable (' + response.status + ').');
  const buffer = new Uint8Array(bytes);
  const reader = response.body.getReader();
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > bytes) {
      await reader.cancel();
      throw Error('Unexpected file size.');
    }
    buffer.set(value, offset);
    offset += value.length;
    progress(offset);
  }
  if (offset !== bytes) throw Error('Incomplete file.');
  return buffer;
}

export async function verify(buffer, file) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== file.sha256) throw Error('File verification failed.');
}

export async function loadFile(cache, file, local, progress, measured) {
  const start = performance.now();
  const response = local
    ? await cache.match(file.path)
    : await fetch(file.path, { cache: 'no-store', signal: AbortSignal.timeout(180000) });
  if (!response) throw Error('Local file missing.');
  let buffer;
  try {
    buffer = await readBytes(response, file.bytes, progress);
    const elapsed = performance.now() - start;
    await verify(buffer, file);
    measured(elapsed);
  } catch (error) {
    if (local) await cache.delete(file.path);
    throw error;
  }
  if (!local) await cache.put(file.path, new Response(buffer));
  return buffer;
}
