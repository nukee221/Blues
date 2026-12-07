import { ActionError } from '@/lib/actionResult';
import { ACT } from '@/lib/actionCodes';

/** Tour actions: refuse someone who signed up on their own and is not on the tour roster (0064). */
export function assertOnTour(player: { on_tour?: boolean }): void {
  if (player.on_tour === false) throw new ActionError(ACT.notOnTour, 'Only players on the tour roster can do that');
}
