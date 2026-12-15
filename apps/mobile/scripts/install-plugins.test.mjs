import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patchCapacitorView, patchInfoPlist, patchMainActivity } from './install-plugins.mjs';

const MAIN = `package com.golfformatclub.app.dev;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {}
`;

test('registers both plugins before Capacitor starts, once', () => {
  const out = patchMainActivity(MAIN);
  assert.ok(out.indexOf('registerPlugin(ScoreVaultPlugin.class)') < out.indexOf('super.onCreate'));
  assert.ok(out.includes('registerPlugin(TabBarPlugin.class)'));
  assert.equal(patchMainActivity(out), out);
});
test('refuses a MainActivity it does not recognise', () =>
  assert.throws(() => patchMainActivity('public class MainActivity extends BridgeActivity { void x() {} }'), /by hand/));
const VIEW_V9 = `import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        CAPBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
`;
test('iPhone: the app view uses the controller that registers the plugins, and their code is in the same file', () => {
  const plugins = 'class TrialViewController: CAPBridgeViewController {}\nclass ScoreVaultPlugin {}';
  const out = patchCapacitorView(VIEW_V9, plugins);
  assert.match(out, /makeUIViewController\(context: Context\) -> CAPBridgeViewController \{\s*TrialViewController\(\)/);
  assert.ok(out.includes('class ScoreVaultPlugin {}'));
  assert.equal(patchCapacitorView(out, plugins), out);
});
test('iPhone: refuses a view file it does not recognise', () =>
  assert.throws(() => patchCapacitorView('struct X {}', ''), /by hand/));
test('lists the test site and localhost as app-bound domains', () => {
  const out = patchInfoPlist('<plist><dict>\n\t<key>A</key><string>b</string>\n</dict></plist>', 'gfc-staging.vercel.app');
  assert.match(out, /<key>WKAppBoundDomains<\/key>\s*<array>\s*<string>gfc-staging\.vercel\.app<\/string>\s*<string>localhost<\/string>/);
  assert.ok(out.trimEnd().endsWith('</dict></plist>'));
  assert.equal(patchInfoPlist(out, 'x'), out);
});

const MAIN_V9 = `package com.golfformatclub.app.dev;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
`;
test('Capacitor 9 starter: registers before super.onCreate and keeps edge-to-edge', () => {
  const out = patchMainActivity(MAIN_V9);
  assert.ok(out.indexOf('registerPlugin(ScoreVaultPlugin.class)') < out.indexOf('super.onCreate'));
  assert.ok(out.indexOf('registerPlugin(TabBarPlugin.class)') < out.indexOf('super.onCreate'));
  assert.ok(out.includes('EdgeToEdge.enable(this);'));
  assert.equal(patchMainActivity(out), out);
});
