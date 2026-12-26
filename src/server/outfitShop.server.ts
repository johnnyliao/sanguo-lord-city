// Game Pass purchases: the outfits (套裝) and 新手主公包. A Game Pass grants its content into the save: checked when the player joins (passes
// bought elsewhere, or a save that missed a grant) and right after a purchase made in game. The client opens the
// purchase prompt itself (MarketplaceService.PromptGamePassPurchase); only the server writes ownership.
import { SKIN_OFFERS, grantSkins, ownsSkins } from "shared/armory";
import { STARTER_PACK, grantStarterPack } from "shared/starterPack";
import { canShop, loadProfile, saveProfile, updateProfile } from "./profile";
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

/** The mark in the save decides, so a login check and a purchase at the same moment pay once. */
function grantPack(player: Player, why: string): void {
	loadProfile(player);
	// A read-only save pays nothing now; the pass is checked again at the next login.
	if (!canShop(player)) return;
	let paid = false;
	updateProfile(player, (p) => { paid = grantStarterPack(p); });
	if (!paid) return;
	saveProfile(player);
	print(`[pack] grant ${player.Name} (${why})`);
}

/** Every pass on sale and what it grants. */
const passes = new Array<{ passId: number; grant: (player: Player, why: string) => void }>();
for (const id of OUTFIT_IDS) passes.push({ passId: OUTFITS[id].gamePassId, grant: (player, why) => grantOutfit(player, id, why) });
passes.push({ passId: STARTER_PACK.gamePassId, grant: grantPack });

for (const offer of SKIN_OFFERS) {
	passes.push({ passId: offer.gamePassId, grant: player => {
		if (player.Parent !== Players || ownsSkins(loadProfile(player).armory, offer) || !canShop(player)) return;
		let granted = false;
		updateProfile(player, p => { granted = grantSkins(p.armory, offer); });
		if (!granted) return;
		saveProfile(player);
	} });
}

/** Grants the content of every Game Pass the player owns. Yields (web calls, profile load). */
function checkPasses(player: Player): void {
	for (const { passId, grant } of passes) {
		if (passId <= 0) continue;
		const [ok, owns] = pcall(() => MarketplaceService.UserOwnsGamePassAsync(player.UserId as unknown as User, passId));
		if (!ok) {
			warn(`[pass] check failed ${player.Name} ${passId}: ${owns}`);
			continue;
		}
		if (owns === true) grant(player, "pass owned");
	}
}

Players.PlayerAdded.Connect((player) => task.spawn(checkPasses, player));
for (const player of Players.GetPlayers()) task.spawn(checkPasses, player);

MarketplaceService.PromptGamePassPurchaseFinished.Connect((player, passId, purchased) => {
	if (!purchased) return;
	for (const pass of passes) {
		if (pass.passId > 0 && pass.passId === passId) task.spawn(pass.grant, player, "purchase");
	}
});
