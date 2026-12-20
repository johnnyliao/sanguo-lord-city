import { merge, quote, type Quote } from "shared/merge";
import { canShop, getProfile, isCarried, updateProfile, saveProfile } from "./profile";
import { pushRoster } from "./displayService";
import { mutationDef } from "shared/mutationRules";
import { RAW_CHARACTERS } from "shared/combat/data";

const remote = new Instance("RemoteFunction");
remote.Name = "CityMerge";
const offers = new Map<Player, Quote>();
const last = new Map<Player, number>();
game.GetService("Players").PlayerRemoving.Connect((player) => {
	offers.delete(player);
	last.delete(player);
});

function preview(player: Player, id: string) {
	const gui = player.FindFirstChildOfClass("PlayerGui");
	if (!gui) return;
	const old = gui.FindFirstChild("MergeAvatar");
	if (old?.GetAttribute("CharId") === id) return;
	old?.Destroy();
	const model = game.GetService("ServerStorage").FindFirstChild("Avatars")?.FindFirstChild(id);
	if (!model?.IsA("Model")) return;
	const copy = model.Clone();
	for (const d of copy.GetDescendants()) if (d.IsA("LuaSourceContainer")) d.Destroy();
	copy.Name = "MergeAvatar";
	copy.SetAttribute("CharId", id);
	copy.Parent = gui;
}

remote.OnServerInvoke = (player, action: unknown, uid: unknown, token: unknown) => {
	const p = getProfile(player);
	if (!typeIs(uid, "string") || !p || !canShop(player)) return "存檔尚未就緒";
	if (action === "preview") {
		const now = os.clock();
		if (now - (last.get(player) ?? -1) < 0.25) return "請稍後再試";
		last.set(player, now);
		const q = quote(p, uid, os.time(), isCarried);
		if (!q) return "找不到這位武將";
		offers.set(player, q);
		preview(player, q.charId);
		return q;
	}
	const shown = offers.get(player);
	if (action !== "merge" || !shown || shown.uid !== uid || shown.from !== token || shown.block) return "請重新預覽";
	offers.delete(player);
	let done = false;
	updateProfile(player, (data) => { done = merge(data, shown, os.time(), isCarried); }, true);
	if (!done) return "材料或狀態已變更，請重新預覽";
	pushRoster(player);
	if (shown.to === "thunder" || shown.to === "demon") {
		const name = RAW_CHARACTERS.find((d) => d.id === shown.charId)?.name ?? shown.charId;
		notice.FireAllClients(`${player.DisplayName} 的${name}異變為${mutationDef(shown.to).name}！`);
	}
	task.spawn(saveProfile, player);
	return "ok";
};
const notice = new Instance("RemoteEvent");
notice.Name = "Notice";
notice.Parent = remote;
remote.Parent = game.GetService("ReplicatedStorage");
