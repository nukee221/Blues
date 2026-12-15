package com.golfformatclub.app.dev;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** The vault's key check: only simple names, so no key can reach outside the app's vault folder. */
public class ScoreVaultKeyTest {
    @Test
    public void acceptsTheKeysTheSiteUses() {
        assertTrue(ScoreVaultPlugin.validKey("hgt_queue_ABC123"));
        assertTrue(ScoreVaultPlugin.validKey("hgt_queue_round_0b7c-11aa"));
        assertTrue(ScoreVaultPlugin.validKey("hgt_round_ABC"));
    }

    @Test
    public void refusesPathsAndOddKeys() {
        assertFalse(ScoreVaultPlugin.validKey(null));
        assertFalse(ScoreVaultPlugin.validKey(""));
        assertFalse(ScoreVaultPlugin.validKey("../shared_prefs/x"));
        assertFalse(ScoreVaultPlugin.validKey("a/b"));
        assertFalse(ScoreVaultPlugin.validKey("a.json"));
        assertFalse(ScoreVaultPlugin.validKey(new String(new char[121]).replace('\0', 'a')));
    }
}
