import { polarAt, MARKET_PAD_RADIUS, MARKET_PAD_DEG } from "shared/mapLayout";
import { merge, salvage, quote, type Quote } from "shared/merge";
import { canShop, getProfile, isCarried, updateProfile, saveProfile } from "./profile";
import { pushRoster } from "./displayService";
import { offStand } from "./garrisonState";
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

/** Being stolen, or fighting for the city. */
function busy(uid: string): boolean {
	return isCarried(uid) || offStand.has(uid);
}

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
		const q = quote(p, uid, os.time(), busy);
		if (!q) return "找不到這位武將";
		offers.set(player, q);
		preview(player, q.charId);
		return q;
	}
	const shown = offers.get(player);
	if ((action !== "merge" && action !== "salvage") || !shown || shown.uid !== uid || shown.from !== token || (action === "merge" ? shown.block : shown.salvageBlock)) return "請重新預覽";
	offers.delete(player);
	let done = false;
	updateProfile(player, (data) => { done = (action === "merge" ? merge : salvage)(data, shown, os.time(), busy); }, true);
	if (!done) return "材料或狀態已變更，請重新預覽";
	pushRoster(player);
	if (action === "merge" && (shown.to === "thunder" || shown.to === "demon")) {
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

const altar = new Instance("Model");
altar.Name = "MutationAltar";
const center = polarAt(MARKET_PAD_RADIUS + 14, MARKET_PAD_DEG);
function disc(radius: number, height: number, y: number, color: string, glow = false) {
	const part = new Instance("Part");
	part.Shape = Enum.PartType.Cylinder;
	part.Anchored = true;
	part.Material = glow ? Enum.Material.Neon : Enum.Material.Slate;
	part.Size = new Vector3(height, radius * 2, radius * 2);
	part.Color = Color3.fromHex(color);
	part.CFrame = new CFrame(center.add(new Vector3(0, y, 0))).mul(CFrame.Angles(0, 0, math.pi / 2));
	part.Parent = altar;
	return part;
}
disc(4.5, 0.55, 0.25, "323047");
disc(3.9, 0.18, 0.59, "e0b76a", true);
disc(3.6, 0.34, 0.8, "322952");
const ring = disc(2, 0.08, 1, "995aff", true);
disc(1.75, 0.12, 1.02, "413568");
const prompt = new Instance("ProximityPrompt");
prompt.Name = "MutationAltar";
prompt.ActionText = "選擇武將";
prompt.ObjectText = "異變祭壇";
prompt.RequiresLineOfSight = false;
prompt.Parent = ring;
altar.Parent = game.GetService("Workspace");
