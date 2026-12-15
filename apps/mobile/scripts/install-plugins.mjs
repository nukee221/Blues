/**
 * After `cap add android|ios`: copy the trial's own plugins into the generated phone project and register them.
 * Run by `pnpm add:android` / `pnpm add:ios`. The edits are small, checked text changes; each fails loudly if the
 * generated file doesn't look as expected, rather than guessing.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { trialServerUrl } from './trial-url.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PKG = 'com.golfformatclub.app.dev';

export function patchMainActivity(src) {
  if (src.includes('registerPlugin(ScoreVaultPlugin.class)')) return src;
  const register = 'registerPlugin(ScoreVaultPlugin.class);\n        registerPlugin(TabBarPlugin.class);\n        ';
  // Capacitor 9 starter: an onCreate that calls super.onCreate first. Plugins must be registered before it.
  const sup = /(\n([ \t]*)super\.onCreate\(savedInstanceState\);)/;
  if (/void onCreate\(Bundle savedInstanceState\)/.test(src) && sup.test(src)) {
    return src.replace(sup, (_all, _line, indent) => `\n${indent}${register.replaceAll('        ', indent)}super.onCreate(savedInstanceState);`);
  }
  // Older starters: an empty class.
  const m = /public class MainActivity extends BridgeActivity \{\s*\}/.exec(src);
  if (!m) throw new Error('MainActivity.java is not the plain Capacitor one; register the plugins by hand.');
  const body = `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(ScoreVaultPlugin.class);
        registerPlugin(TabBarPlugin.class);
        super.onCreate(savedInstanceState);
    }
}`;
  return src.replace(m[0], body);
}

const MARK = '// ---- Trial plugins (added by scripts/install-plugins.mjs) ----';

/**
 * Capacitor 9's iPhone starter is SwiftUI: CapacitorView makes the bridge's view controller. Use the trial's
 * controller (it registers the plugins) and append the plugin code to this file, which is already in the Xcode
 * target, so no project-file editing is needed.
 */
export function patchCapacitorView(src, pluginSwift) {
  if (src.includes(MARK)) return src;
  const make = /(makeUIViewController\(context: Context\) -> CAPBridgeViewController \{\s*)CAPBridgeViewController\(\)/;
  if (!make.test(src)) throw new Error('CapacitorView.swift is not the plain Capacitor one; set TrialViewController by hand.');
  return `${src.replace(make, '$1TrialViewController()').trimEnd()}\n\n${MARK}\n${pluginSwift.trim()}\n`;
}

/** WKAppBoundDomains: the test site, so its offline copy (service worker) works in the iPhone app. */
export function patchInfoPlist(src, host) {
  if (src.includes('<key>WKAppBoundDomains</key>')) return src;
  const end = src.lastIndexOf('</dict>');
  if (end < 0) throw new Error('Info.plist has no </dict>.');
  const entry = `\t<key>WKAppBoundDomains</key>\n\t<array>\n\t\t<string>${host}</string>\n\t\t<string>localhost</string>\n\t</array>\n`;
  return src.slice(0, end) + entry + src.slice(end);
}

function edit(path, fn) {
  if (!existsSync(path)) throw new Error(`Missing ${path}: run cap add first.`);
  writeFileSync(path, fn(readFileSync(path, 'utf8')));
}

function android() {
  const dest = join(root, 'android/app/src/main/java', ...PKG.split('.'));
  mkdirSync(dest, { recursive: true });
  for (const f of ['ScoreVaultPlugin.java', 'TabBarPlugin.java']) copyFileSync(join(root, 'native/android', f), join(dest, f));
  edit(join(dest, 'MainActivity.java'), patchMainActivity);
  const testDest = join(root, 'android/app/src/test/java', ...PKG.split('.'));
  mkdirSync(testDest, { recursive: true });
  copyFileSync(join(root, 'native/android/test/ScoreVaultKeyTest.java'), join(testDest, 'ScoreVaultKeyTest.java'));
  console.log('Android: plugins copied and registered.');
}

function ios() {
  const app = join(root, 'ios/App/App');
  const swift = ['TrialViewController.swift', 'ScoreVaultPlugin.swift', 'TabBarPlugin.swift']
    .map((f) => readFileSync(join(root, 'native/ios', f), 'utf8'))
    .join('\n');
  edit(join(app, 'CapacitorView.swift'), (s) => patchCapacitorView(s, swift));
  const host = new URL(trialServerUrl(process.env.GFC_TRIAL_URL)).hostname;
  edit(join(app, 'Info.plist'), (s) => patchInfoPlist(s, host));
  console.log('iOS: plugins added to CapacitorView.swift and the test site listed as an app-bound domain.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const which = process.argv[2];
  if (which === 'android') android();
  else if (which === 'ios') ios();
  else {
    console.error('Usage: node scripts/install-plugins.mjs android|ios');
    process.exit(1);
  }
}
