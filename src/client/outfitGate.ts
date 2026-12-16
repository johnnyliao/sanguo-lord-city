/**
 * The fitting room (F8) is open to every player: it is a preview, so any outfit can be tried on there. Which outfit may be
 * worn for battle is decided by the server (the SetOutfit remote takes owned outfits only; Studio takes all). previewUi.ts
 * checks ownership only to decide whether to send the outfit.
 */
export function canPickOutfit(): boolean {
	return true;
}
