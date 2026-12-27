import { isCreator } from "shared/creator";
import { addGeneral } from "shared/city";
import { RAW_CHARACTERS } from "shared/combat/data";
import { defaultProfile } from "shared/profileTypes";
import { LORD_MAX_LEVEL } from "shared/rank";
import { grantStarterPack } from "shared/starterPack";
import { canShop, getProfile, isCarried, isHolding, saveProfile, updateProfile } from "./profile";
import { pushRoster } from "./displayService";

const players = game.GetService("Players");
// Unpublished local file has no CreatorId. Limit this fallback to the local Studio test account.
const localStudio = game.GetService("RunService").IsStudio() && game.CreatorId === 0;
// Extra accounts allowed to use the GM panel (on their own save only). They do not get the creator's item grants.
const GM_USER_IDS = new Set<number>([
	12057104072, // tim0515vcd
	12264132985, // Rblx_Sharp7568
	12064414497, // Powerharry4
]);
const remote = new Instance("RemoteFunction");
remote.Name = "LordCityGM";
const cooldown = new Map<Player, number>();
const busy = new Set<Player>();
players.PlayerRemoving.Connect((player) => {
	cooldown.delete(player);
	busy.delete(player);
});

function execute(player: Player, action: unknown, value: unknown): string {
	if (!(localStudio && player.UserId === 9485349596) && !GM_USER_IDS.has(player.UserId) && !isCreator(player)) return "無權限";
	if (action === "access") return "ok";
	const p = getProfile(player);
	if (!p || !canShop(player) || player.Parent !== players) return "存檔尚未就緒或唯讀";
	let message: string;
	if (action === "reset") {
		if (value !== "重置我的存檔") return "請輸入「重置我的存檔」";
		if (isHolding(player.UserId) || p.generals.some((g) => isCarried(g.uid))) return "請等押送結束";
		updateProfile(player, (data) => {
			data.country = undefined;
			data.starter = undefined;
			data.companionId = undefined;
			data.lordClass = undefined;
			data.lordWeapon = undefined;
			for (const [key, v] of pairs(defaultProfile())) {
				// The transfer ledger outlives a reset: without its receipts the next login would grant stolen generals again.
				if (key !== "receipts") rawset(data, key, v);
			}
		});
		saveProfile(player);
		player.Kick("已重置個人進度，請重新加入。");
		return "已重置";
	} else if (action === "pack") {
		// A second press takes only the mark and the title away, so buying can be tried again.
		const had = p.starterPack;
		updateProfile(player, (data) => {
			if (had) data.starterPack = false;
			else grantStarterPack(data);
		});
		message = had ? "已取消新手包資格，內容不收回" : "已發放新手主公包";
	} else if (action === "general") {
		const def = RAW_CHARACTERS.find((d) => d.name === value || d.id === value);
		if (!def) return "查無武將，請輸入完整姓名";
		if (p.generals.some((g) => g.charId === def.id)) return "已有這位武將";
		const list = addGeneral(p.generals, def.id, game.GetService("HttpService").GenerateGUID(false), os.time(), false);
		if (!list) return "武將庫存已滿";
		updateProfile(player, (data) => { data.generals = list; });
		message = def.name + " 已加入庫存";
	} else {
		if (!typeIs(value, "number") || !(value >= 0 && value <= 999999999 && math.floor(value) === value)) return "請輸入 0～999999999 的整數";
		if (action === "add" || action === "set") {
			const total = action === "add" ? p.coins + value : value;
			if (total > 999999999) return "超過 GM 金幣上限";
			updateProfile(player, (data) => { data.coins = total; });
			message = "金幣現有 " + total;
		} else if (action === "level") {
			if (value < 1 || value > LORD_MAX_LEVEL) return "等級須為 1～" + LORD_MAX_LEVEL;
			updateProfile(player, (data) => { data.lordLevel = value; data.lordXp = 0; });
			message = "主公等級 " + value + "，經驗已歸零";
		} else if (action === "potions") {
			updateProfile(player, (data) => { data.armory.potions = (data.armory.potions ?? 0) + value; });
			message = "藥水現有 " + p.armory.potions;
		} else if (action === "common" || action === "rare" || action === "legendary") {
			updateProfile(player, (data) => { data.shards[action] += value; });
			message = "該類碎片現有 " + p.shards[action];
		} else return "未知操作";
	}
	pushRoster(player);
	saveProfile(player);
	return message;
}

remote.OnServerInvoke = (player, action: unknown, value: unknown) => {
	if (busy.has(player) || (cooldown.get(player) ?? 0) > os.clock()) return "請稍後再試";
	busy.add(player);
	cooldown.set(player, os.clock() + 0.5);
	const [ok, result] = pcall(() => execute(player, action, value));
	busy.delete(player);
	if (!ok) warn("[GM]", result);
	return ok ? result : "操作中斷，請先檢查存檔";
};
remote.Parent = game.GetService("ReplicatedStorage");
