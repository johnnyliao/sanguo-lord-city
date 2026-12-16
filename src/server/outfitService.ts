// Outfit / gear wearing. Moved from the football match.server.ts: the SetOutfit remote and the ownership gates.
// "none" takes everything off; an outfit id or a gear id puts it on (one at a time). A gear id wears that item on every
// gear slot (saved as gear.pieces). Owned outfits are saved as worn.
import { isCreator } from "shared/creator";
import { allPieces, parseGearId } from "shared/equipment";
import { getRemotes } from "shared/net";
import { parseOutfitId, type OutfitId } from "shared/outfits";
import { loadProfile, updateProfile } from "./profile";

const RunService = game.GetService("RunService");

/** Owned in the save (earned or bought), or the creator (who is never granted paid outfits into the save). */
function ownsOutfit(player: Player, outfit: OutfitId): boolean {
	return isCreator(player) || loadProfile(player).outfits.owned.includes(outfit);
}

/** Ownership gate for the outfits (套裝). Studio may wear any outfit for testing. */
function canWearOutfit(player: Player, outfit: OutfitId): boolean {
	return RunService.IsStudio() || ownsOutfit(player, outfit);
}

/** Studio may wear every gear item; a live game needs ownership. */
function canWearGear(player: Player, id: string): boolean {
	return RunService.IsStudio() || loadProfile(player).gear.owned.includes(id);
}

const remotes = getRemotes();

remotes.SetOutfit.OnServerEvent.Connect((player, raw) => {
	if (raw === "none") {
		player.SetAttribute("Outfit", undefined);
		updateProfile(player, (p) => {
			p.outfits.wear = undefined;
			p.gear.pieces = {};
		});
		return;
	}
	const gearId = parseGearId(raw);
	if (gearId !== undefined) {
		if (!canWearGear(player, gearId)) return;
		player.SetAttribute("Outfit", undefined);
		updateProfile(player, (p) => {
			p.outfits.wear = undefined;
			p.gear.pieces = allPieces(gearId);
		});
		return;
	}
	const id = parseOutfitId(raw);
	if (id === undefined || !canWearOutfit(player, id)) return;
	player.SetAttribute("Outfit", id);
	updateProfile(player, (p) => {
		p.gear.pieces = {};
	});
	if (ownsOutfit(player, id)) {
		updateProfile(player, (p) => {
			p.outfits.wear = id;
		});
	}
});
