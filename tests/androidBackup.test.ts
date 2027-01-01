import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path: string) => readFileSync(new URL(`../android/app/src/main/${path}`, import.meta.url), 'utf8');
const manifest = read('AndroidManifest.xml');
const legacyRules = read('res/xml/backup_rules.xml');
const modernRules = read('res/xml/data_extraction_rules.xml');

/** Reads `String NAME = "value"` from a Java source, so a renamed prefs file breaks this test. */
function javaConstant(file: string, name: string): string {
  const match = read(`java/app/pore/notes/${file}`).match(new RegExp(`String ${name} = "([^"]+)"`));
  assert.ok(match, `${name} not found in ${file}`);
  return match[1];
}

// Per-device state that must not come back on another phone or after a reinstall.
const deviceOnly = [
  javaConstant('PoreGoogleAuthPlugin.java', 'PREFS_NAME'),
  javaConstant('PoreNativePlugin.java', 'BIO_PREFS'),
  javaConstant('PoreReminderScheduler.java', 'PREFS'),
  javaConstant('PoreWidgetStore.java', 'PREFS'),
];

const excludes = (xml: string) =>
  new Set([...xml.matchAll(/<exclude domain="sharedpref" path="([^"]+)"/g)].map((m) => m[1]));

describe('Android backup rules', () => {
  it('keep Auto Backup on, with rules for old and new Android versions', () => {
    assert.match(manifest, /android:allowBackup="true"/);
    assert.match(manifest, /android:fullBackupContent="@xml\/backup_rules"/);
    assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
  });

  it('include everything by default, so the notes in IndexedDB are kept', () => {
    for (const xml of [legacyRules, modernRules]) assert.doesNotMatch(xml, /<include\b/);
  });

  for (const [label, xml] of [
    ['Android 6-11', legacyRules],
    ['cloud backup', modernRules.slice(modernRules.indexOf('<cloud-backup>'), modernRules.indexOf('</cloud-backup>'))],
    ['device transfer', modernRules.slice(modernRules.indexOf('<device-transfer>'), modernRules.indexOf('</device-transfer>'))],
  ] as const) {
    it(`leave out per-device preferences (${label})`, () => {
      const excluded = excludes(xml);
      for (const prefs of deviceOnly) assert.ok(excluded.has(`${prefs}.xml`), `${prefs}.xml is backed up`);
    });
  }
});
