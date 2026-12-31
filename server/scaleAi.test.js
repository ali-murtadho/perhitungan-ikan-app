import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readScaleWithAi, ScaleAiError } from './scaleAi.js';

const realFetch = globalThis.fetch;
const IMAGE = Buffer.from('fake-jpeg');

function mockGemini(answer, status = 200) {
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify(
        status === 200
          ? { candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }
          : { error: { message: 'boom' } },
      ),
      { status, headers: { 'Content-Type': 'application/json' } },
    );
}

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'test-key';
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.GEMINI_API_KEY;
});

test('membaca angka valid', async () => {
  mockGemini({ status: 'ok', reading: '18.60', unit: 'kg', locked: true });
  assert.deepEqual(await readScaleWithAi(IMAGE, 'image/jpeg'), {
    ok: true, value: 18.6, text: '18.60', unit: 'kg', locked: true,
  });
});

test('menerima koma sebagai pemisah desimal', async () => {
  mockGemini({ status: 'ok', reading: '0,840', unit: null, locked: false });
  const r = await readScaleWithAi(IMAGE, 'image/jpeg');
  assert.equal(r.value, 0.84);
  assert.equal(r.locked, false);
});

test('menolak jawaban yang bukan angka', async () => {
  mockGemini({ status: 'ok', reading: 'sekitar 18 kg', unit: 'kg', locked: true });
  assert.deepEqual(await readScaleWithAi(IMAGE, 'image/jpeg'), { ok: false, reason: 'unreadable' });
});

test('meneruskan status no_display dan unreadable', async () => {
  mockGemini({ status: 'no_display', reading: null, unit: null, locked: false });
  assert.equal((await readScaleWithAi(IMAGE, 'image/jpeg')).reason, 'no_display');
  mockGemini({ status: 'unreadable', reading: null, unit: null, locked: false });
  assert.equal((await readScaleWithAi(IMAGE, 'image/jpeg')).reason, 'unreadable');
});

test('menolak satuan selain kg', async () => {
  mockGemini({ status: 'ok', reading: '41.01', unit: 'lb', locked: true });
  assert.deepEqual(await readScaleWithAi(IMAGE, 'image/jpeg'), { ok: false, reason: 'wrong_unit', unit: 'lb' });
});

test('coba ulang sekali saat Gemini sedang ramai (503)', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return new Response('{}', { status: 503 });
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ status: 'ok', reading: '17.60', unit: 'kg', locked: true }) }] } }] }),
      { status: 200 },
    );
  };
  assert.equal((await readScaleWithAi(IMAGE, 'image/jpeg')).text, '17.60');
  assert.equal(calls, 2);
});

test('error: tanpa API key, kuota habis, dan error server', async () => {
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(readScaleWithAi(IMAGE, 'image/jpeg'), (e) => e instanceof ScaleAiError && e.code === 'ai_unavailable');
  process.env.GEMINI_API_KEY = 'test-key';
  mockGemini(null, 429);
  await assert.rejects(readScaleWithAi(IMAGE, 'image/jpeg'), (e) => e.code === 'ai_quota');
  mockGemini(null, 500);
  await assert.rejects(readScaleWithAi(IMAGE, 'image/jpeg'), (e) => e.code === 'ai_error');
});
