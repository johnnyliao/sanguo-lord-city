import { placeShopkeeper } from "./shopkeeper";
import { ITEM_SHOP_SITE } from "shared/mapLayout";
import { healLord } from "./contribution";
import {
	ARMORY_RANGE, ITEMS, validQuantity, SHOP_IDS, HEALS, cooldownKey, isPotion, QUICK_SLOTS, SCROLL, addItem, armById, itemCount, itemId, placeQuick, useArm, type ItemId,
} from "shared/armory";
import { startBuff } from "./itemBuffs";
import { startScroll } from "./teleportService";
import { canShop, getProfile, isHolding, updateProfile } from "./profile";
import { sendWeapon } from "./fieldCombatService";
import { isStunned } from "./stealService";

export function openInventoryService(shop: Model, origin: CFrame) {
	shop.Name = "ItemShop";
	const target = CFrame.lookAt(new Vector3(ITEM_SHOP_SITE.X, 0.8, ITEM_SHOP_SITE.Z), new Vector3(0, 0.8, 0));
	for (const part of shop.GetChildren()) {
		if (!part.IsA("BasePart")) continue;
		part.CFrame = target.mul(origin.ToObjectSpace(part.CFrame));
		if (part.Name === "Blade" || part.Name === "Hilt") part.Destroy();
		if (part.Name === "Wall" || part.Name === "Counter") part.Color = Color3.fromHex("185451");
	}
	shop.FindFirstChild("Sign")!.FindFirstChildOfClass("SurfaceGui")!.FindFirstChildOfClass("TextLabel")!.Text = "道具商店";
	for (const x of [-3.6, -2, 3]) {
		for (const [y, w, h, color] of [[2.95, 1.55, 1.55, "DF3450"], [3.68, 0.74, 0.65, "DC2542"], [4, 0.9, 0.27, "FFCA5B"]] as const) {
			const bottle = new Instance("Part");
			bottle.Anchored = true;
			bottle.CanCollide = false;
			bottle.Shape = w === h ? Enum.PartType.Ball : Enum.PartType.Block;
			bottle.Size = new Vector3(w, h, w);
			bottle.CFrame = target.mul(new CFrame(x, y, -2.4));
			bottle.Color = Color3.fromHex(color);
			bottle.Parent = shop;
		}
	}
	placeShopkeeper(shop, target, "herbalist");
	const counter = shop.FindFirstChild("CounterTop") as BasePart;
	const prompt = new Instance("ProximityPrompt");
	prompt.ObjectText = "道具商店・阿杏";
	prompt.ActionText = "購買道具";
	prompt.RequiresLineOfSight = false;
	prompt.MaxActivationDistance = ARMORY_RANGE;
	prompt.Parent = counter;
	shop.Parent = game.Workspace.WaitForChild("World");

	const remote = new Instance("RemoteEvent");
	remote.Name = "LordInventory";
	remote.Parent = game.GetService("ReplicatedStorage");
	const ready = new Map<Player, Partial<Record<ItemId, number>>>();
	const last = new Map<Player, number>();
	function nearby(player: Player) {
		const root = player.Character?.FindFirstChild("HumanoidRootPart");
		return root?.IsA("BasePart") && root.Position.sub(counter.Position).Magnitude <= ARMORY_RANGE;
	}
	prompt.Triggered.Connect((player) => {
		if (nearby(player) && getProfile(player)?.lordClass) remote.FireClient(player, "shop", counter.Position);
	});
	const reply = (player: Player, message: string, sound = "knock") =>
		remote.FireClient(player, message, ready.get(player) ?? {}, sound);

	/** Takes one item and starts its cooldown. False when none is left. */
	function spend(player: Player, id: ItemId): boolean {
		const p = getProfile(player);
		if (!p || !canShop(player) || itemCount(p.armory, id) < 1) return false;
		ready.set(player, { ...ready.get(player), [cooldownKey(id)]: game.Workspace.GetServerTimeNow() + ITEMS[id].cooldown });
		updateProfile(player, (profile) => addItem(profile.armory, id, -1));
		return true;
	}

	function use(player: Player, hum: Humanoid, id: ItemId): void {
		const info = ITEMS[id];
		if (game.Workspace.GetServerTimeNow() < (ready.get(player)?.[cooldownKey(id)] ?? 0)) return reply(player, info.name + "冷卻中");
		if (itemCount(getProfile(player)!.armory, id) < 1) return reply(player, "請到主城道具商店購買" + info.name);
		if (id === "scroll") {
			const refusal = startScroll(player, SCROLL.channel, () => {
				if (isStunned(player) || !spend(player, id)) return false;
				reply(player, "已回到自己的城", "travel");
				return true;
			});
			return refusal !== undefined ? reply(player, refusal) : reply(player, "展開回城卷軸，站穩別動", "ready");
		}
		const root = player.Character?.FindFirstChild("HumanoidRootPart");
		if (!root?.IsA("BasePart")) return;
		if (isPotion(id) && hum.Health >= hum.MaxHealth) return reply(player, "生命已滿");
		if (!spend(player, id)) return reply(player, "現在無法操作，請稍後再試");
		if (isPotion(id)) {
			healLord(player, hum, hum.MaxHealth * HEALS[id] * (player.GetAttribute("CompanionChar") === "xiaoqiao" ? 1.2 : 1));
		} else startBuff(player, hum, root, id === "speedPotion" ? "swift" : id);
		reply(player, "已使用" + info.name, cooldownKey(id) === "swift" ? "travel" : "heal");
	}

	remote.OnServerEvent.Connect((player, action: unknown, id: unknown, slot: unknown) => {
		const now = game.Workspace.GetServerTimeNow();
		if (now < (last.get(player) ?? 0)) return;
		last.set(player, now + 0.18);
		const p = getProfile(player);
		const hum = player.Character?.FindFirstChildOfClass("Humanoid");
		if (!p?.lordClass || !canShop(player) || !hum || hum.Health <= 0 || isHolding(player.UserId) || isStunned(player)) {
			return reply(player, "現在無法操作，請稍後再試");
		}
		const item = itemId(id);
		if (action === "equip") {
			const arm = armById(id);
			if (!arm || !p.armory.owned.includes(arm.id)) return reply(player, "尚未擁有這把兵器");
			updateProfile(player, (profile) => { useArm(profile, arm, false); });
			sendWeapon(player);
			reply(player, "已裝備 " + arm.name, "equip");
		} else if (action === "quick") {
			if (!typeIs(slot, "number") || slot % 1 !== 0 || slot < 0 || slot >= QUICK_SLOTS || (item === undefined && id !== "")) return;
			updateProfile(player, (profile) => { profile.armory.quick = placeQuick(profile.armory.quick, slot, item ?? ""); });
			reply(player, item ? ITEMS[item].name + " 放到快捷 " + (slot + 1) : "已取下快捷 " + (slot + 1), "click");
		} else if (action === "buy" && item) {
			if (!nearby(player)) return reply(player, "請靠近道具商店");
			const count = slot === undefined ? 1 : slot;
			if (!validQuantity(count) || !SHOP_IDS.some((id) => id === item)) return;
			const total = ITEMS[item].price * count;
			if (p.coins < total) return reply(player, "金幣不足");
			updateProfile(player, (profile) => {
				profile.coins -= total;
				addItem(profile.armory, item, count);
			});
			reply(player, ITEMS[item].name + " +" + count, "coin");
		} else if (action === "use" && item) use(player, hum, item);
	});
	game.GetService("Players").PlayerRemoving.Connect((player) => {
		ready.delete(player);
		last.delete(player);
	});
}
