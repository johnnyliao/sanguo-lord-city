import { ARMORY_SITE } from "shared/mapLayout";
import { openInventoryService } from "./inventory";
import { ARMORY_RANGE, armById, useArm, useSkin } from "shared/armory";
import { generalModel } from "./generalModel";
import { canShop, getProfile, isHolding, updateProfile } from "./profile";
import { sendWeapon } from "./fieldCombatService";
import { isStunned } from "./stealService";

const rgb = Color3.fromHex;
const site = new Vector3(ARMORY_SITE.X, 0.8, ARMORY_SITE.Z);
const facing = CFrame.lookAt(site, new Vector3(0, site.Y, 0));
const shop = new Instance("Model");
shop.Name = "Armory";
const wood = rgb("582529");
const gold = rgb("EFAF49");
const roof = rgb("23354A");

function block(name: string, x: number, y: number, z: number, w: number, h: number, d: number, tint: Color3, angle = 0) {
	const part = new Instance("Part");
	part.Name = name;
	part.Anchored = true;
	part.CanCollide = name === "Counter" || name === "Post" || name === "Wall";
	part.Size = new Vector3(w, h, d);
	part.CFrame = facing.mul(new CFrame(x, y, z)).mul(CFrame.Angles(0, 0, math.rad(angle)));
	part.Color = tint;
	part.Material = tint === gold ? Enum.Material.Metal : Enum.Material.Wood;
	part.Parent = shop;
	return part;
}

block("Wall", 0, 3.3, 2.8, 12, 6.6, 0.4, wood);
block("Counter", 0, 1.05, -2.4, 10, 2.1, 1.25, wood);
block("CounterTop", 0, 2.15, -2.4, 10.6, 0.22, 1.55, gold);
block("Plinth", 0, 0.12, 0, 13, 0.24, 7, roof);
for (const s of [-1, 1]) {
	block("Post", 5.8 * s, 3.55, -2.35, 0.52, 7.1, 0.52, rgb("A32E21"));
	for (const y of [0.45, 5.98, 6.44]) block("Trim", 5.8 * s, y, -2.35, 0.72, 0.24, 0.72, gold);
	block("Eave", 6.5 * s, 7.23, 0, 3, 0.44, 8.5, roof, s * 19);
	block("Edge", 6.5 * s, 7.03, -4.26, 3, 0.12, 0.13, gold, s * 19);
	const lamp = block("Lantern", 5.1 * s, 5.52, -3.62, 1.12, 1.72, 1.12, rgb("FF4825"));
	lamp.Shape = Enum.PartType.Ball;
	lamp.Material = Enum.Material.Neon;
	for (const y of [4.77, 6.26]) block("Cap", 5.1 * s, y, -3.62, 0.74, 0.18, 0.74, gold);
	block("Tassel", 5.1 * s, 4.4, -3.62, 0.12, 0.66, 0.12, gold);
	for (const a of [-38, 38]) {
		block("Blade", s * 3.52, 1.22, -3.08, 0.14, 1.54, 0.08, rgb("CDEBFF"), a);
		block("Hilt", s * 3.52 + math.sin(math.rad(a)) * 0.48, 0.84, -3.15, 0.56, 0.13, 0.08, gold, a);
	}
}
for (let j = 0; j < 4; j++) block("Tiles", 0, 6.89 + j * 0.41, 0, 11.2 - j * 0.62, 0.51, 8.5 - j * 1.96, roof);
block("Ridge", 0, 8.22, 0, 10.3, 0.22, 0.75, gold);
block("Frame", 0, 6.9, -4.35, 6.7, 1.97, 0.22, gold);
const sign = block("Sign", 0, 6.9, -4.49, 6.44, 1.74, 0.15, rgb("271D26"));
const board = new Instance("SurfaceGui");
board.CanvasSize = new Vector2(640, 174);
board.LightInfluence = 0;
board.Parent = sign;
const title = new Instance("TextLabel");
title.Size = UDim2.fromScale(1, 1);
title.BackgroundTransparency = 1;
title.Font = Enum.Font.GothamBold;
title.Text = "兵 器 部";
title.TextColor3 = rgb("FFE39D");
title.TextSize = 134;
title.Parent = board;

// Share the roof, counter and lanterns, before adding the smith.
openInventoryService(shop.Clone(), facing);
const smith = generalModel("zhangfei", wood);
smith.Name = "軍械官";
const root = smith.FindFirstChild("HumanoidRootPart") as BasePart;
const hum = smith.FindFirstChildOfClass("Humanoid")!;
hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
root.Anchored = true;
for (const part of smith.GetDescendants()) {
	if (part.IsA("BasePart")) part.CanCollide = part.CanTouch = false;
	if (part.IsA("BaseScript")) part.Disabled = true;
}
smith.PivotTo(facing.mul(new CFrame(0, 0, -0.6)));
const [center, size] = smith.GetBoundingBox();
smith.PivotTo(smith.GetPivot().add(new Vector3(0, site.Y + 0.24 + size.Y / 2 - center.Y, 0)));
smith.Parent = shop;
const prompt = new Instance("ProximityPrompt");
prompt.Name = "TalkSmith";
prompt.ObjectText = "兵器部・張飛";
prompt.ActionText = "交談";
prompt.MaxActivationDistance = ARMORY_RANGE;
prompt.RequiresLineOfSight = false;
prompt.Parent = root;
shop.Parent = game.Workspace.WaitForChild("World");

const remote = new Instance("RemoteEvent");
remote.Name = "ArmoryTalk";
remote.Parent = game.GetService("ReplicatedStorage");
const visitors = new Set<Player>();
const last = new Map<Player, number>();
function nearby(player: Player) {
	const ch = player.Character;
	const pos = ch?.FindFirstChild("HumanoidRootPart");
	return pos?.IsA("BasePart") && pos.Position.sub(root.Position).Magnitude <= ARMORY_RANGE &&
		(ch?.FindFirstChildOfClass("Humanoid")?.Health ?? 0) > 0;
}
function reply(player: Player, text: string) {
	const p = getProfile(player);
	if (p) remote.FireClient(player, text, p.coins, p.armory, root.Position);
}
prompt.Triggered.Connect((player) => {
	if (!nearby(player) || !getProfile(player)?.lordClass) return;
	visitors.add(player);
	reply(player, "主公，挑把趁手的兵器吧！");
});
remote.OnServerEvent.Connect((player, id: unknown, buy: unknown, skinId: unknown) => {
	const skinRequest = id === "wearSkin" || id === "skins";
	if (!skinRequest && !visitors.has(player)) return;
	if (id === "close" || (!skinRequest && !nearby(player))) {
		visitors.delete(player);
		remote.FireClient(player, "close");
		return;
	}
	const now = os.clock();
	if (now - (last.get(player) ?? -1) < 0.25) return;
	last.set(player, now);
	const p = getProfile(player);
	if (!canShop(player) || !p?.lordClass || isHolding(player.UserId) || isStunned(player)) {
		reply(player, "現在不能換兵器，請稍後再試。");
		return;
	}
	if (id === "skins") return reply(player, "skins");
	if (id === "wearSkin" && (buy === "sword" || buy === "spear" || buy === "fan")) {
		let note = "";
		updateProfile(player, profile => { note = useSkin(profile.armory, buy, skinId); });
		sendWeapon(player);
		reply(player, note);
		return;
	}
	const item = armById(id);
	if (!item || !typeIs(buy, "boolean")) return;
	let result = "";
	updateProfile(player, (profile) => { result = useArm(profile, item, buy); });
	sendWeapon(player);
	reply(player, result);
});
game.GetService("Players").PlayerRemoving.Connect((p) => {
	visitors.delete(p);
	last.delete(p);
});
