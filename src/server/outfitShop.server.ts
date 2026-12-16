// Outfit (套裝) Game Pass purchases. A Game Pass grants its outfit into the save: checked when the player joins (passes
// bought elsewhere, or a save that missed a grant) and right after a purchase made in game. The client opens the
// purchase prompt itself (MarketplaceService.PromptGamePassPurchase); only the server writes ownership.
import { loadProfile, updateProfile } from "./profile";
import { OUTFIT_IDS, OUTFITS, type OutfitId } from "shared/outfits";

const Players = game.GetService("Players");
const MarketplaceService = game.GetService("MarketplaceService");

function grantOutfit(player: Player, id: OutfitId, why: string): void {
	if (player.Parent === undefined) return;
	if (loadProfile(player).outfits.owned.includes(id)) return;
	updateProfile(player, (p) => {
		if (!p.outfits.owned.includes(id)) p.outfits.owned.push(id);
	});
	print(`[outfit] grant ${player.Name} ${id} (${why})`);
}

/** Grants every outfit whose Game Pass the player owns. Yields (web calls, profile load). */
function checkPasses(player: Player): void {
	for (const id of OUTFIT_IDS) {
		const passId = OUTFITS[id].gamePassId;
		if (passId <= 0) continue;
		const [ok, owns] = pcall(() => MarketplaceService.UserOwnsGamePassAsync(player.UserId as unknown as User, passId));
		if (!ok) {
			warn(`[outfit] pass check failed ${player.Name} ${id}: ${owns}`);
			continue;
		}
		if (owns === true) grantOutfit(player, id, "pass owned");
	}
}

Players.PlayerAdded.Connect((player) => task.spawn(checkPasses, player));
for (const player of Players.GetPlayers()) task.spawn(checkPasses, player);

MarketplaceService.PromptGamePassPurchaseFinished.Connect((player, passId, purchased) => {
	if (!purchased) return;
	for (const id of OUTFIT_IDS) {
		if (OUTFITS[id].gamePassId === passId) task.spawn(grantOutfit, player, id, "purchase");
	}
});
