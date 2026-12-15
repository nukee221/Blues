// Fails before any native build if the trial would open the live site.
import { trialServerUrl } from './trial-url.mjs';
try {
  console.log(`Trial app opens: ${trialServerUrl(process.env.GFC_TRIAL_URL)}`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
