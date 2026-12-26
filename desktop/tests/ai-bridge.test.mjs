import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateAiBaseUrl } from '../ai-bridge.mjs';
import { isPrivateOrReservedIp } from '../web-bridge.mjs';

describe('validateAiBaseUrl SSRF and credential hardening', () => {
  const blockedPublic = [
    'https://169.254.169.254/latest/meta-data',
    'https://[::ffff:169.254.169.254]/v1',
    'https://[::ffff:7f00:1]/v1',
    'https://[fd00:ec2::254]/v1',
    'https://[fe80::1]/v1',
    'https://metadata.google.internal./v1',
    'https://metadata.google.internal/v1',
    'https://127.0.0.1/v1',
    'https://localhost/v1',
    'https://10.0.0.1/v1',
    'https://192.168.1.5/v1',
    'https://172.16.0.1/v1',
    'https://user:secret@api.openai.com/v1',
    'http://api.openai.com/v1',
    'file:///etc/passwd',
  ];

  for (const url of blockedPublic) {
    it(`blocks ${url} when allowLocalHttp is false`, () => {
      const res = validateAiBaseUrl(url, false);
      assert.equal(res.ok, false, `expected blocked for ${url}, got ${JSON.stringify(res)}`);
    });
  }

  const blockedEvenLocal = [
    'http://127.0.0.1:45771/v1',
    'http://localhost:45771/v1',
    'http://[::1]:45771/v1',
    'http://169.254.169.254/v1',
    'http://[::ffff:169.254.169.254]/v1',
    'http://[fd00:ec2::254]/v1',
    'http://metadata.google.internal./v1',
    'http://user:pass@127.0.0.1:11434',
  ];

  for (const url of blockedEvenLocal) {
    it(`blocks ${url} even when allowLocalHttp is true`, () => {
      const res = validateAiBaseUrl(url, true);
      assert.equal(res.ok, false, `expected blocked for ${url}, got ${JSON.stringify(res)}`);
    });
  }

  it('allows legitimate public HTTPS and local Ollama/LM Studio endpoints', () => {
    assert.deepEqual(validateAiBaseUrl('https://api.openai.com/v1/', false), {
      ok: true,
      url: 'https://api.openai.com/v1',
    });
    assert.deepEqual(validateAiBaseUrl('http://127.0.0.1:11434/', true), {
      ok: true,
      url: 'http://127.0.0.1:11434',
    });
    assert.deepEqual(validateAiBaseUrl('http://localhost:1234/v1/', true), {
      ok: true,
      url: 'http://localhost:1234/v1',
    });
  });
});

describe('web-bridge IPv6 special-use range hardening', () => {
  for (const ip of ['::ffff:0:127.0.0.1', '::ffff:0:169.254.169.254', '2001:2::1', '2001:10::1', '2001:20::1']) {
    it(`blocks special-use IPv6 ${ip}`, () => {
      assert.equal(isPrivateOrReservedIp(ip), true);
    });
  }
});
