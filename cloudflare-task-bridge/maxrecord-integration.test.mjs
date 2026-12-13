import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from './worker.mjs';

test('retired bridge has no schedule, OAuth endpoints or log subscription', async () => {
  const config = await readFile(new URL('./wrangler.toml', import.meta.url), 'utf8');
  assert.match(config, /^crons = \[\]$/m);
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /voice_task_logs|voiceLogs|音声結果/);
  for (const path of ['/','/oauth/start','/oauth/callback','/run','/sync','/status']) {
    const res = await worker.fetch(new Request('https://example.com' + path));
    assert.equal(res.status, 410);
  }
  await worker.scheduled();
});
