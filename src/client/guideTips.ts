import { ARMS, POTION, ITEMS, HEALS, ITEM_IDS, isPotion, itemCount, cleanQuick } from "shared/armory";
import { CITY_SLOTS, FOURTH_SLOT_COST, STRUGGLE_HITS } from "shared/city";
import { getCityRemotes } from "shared/cityNet";
import { GUIDE_TIPS, getProfileRemotes, type GuideTip, type Profile } from "shared/profileTypes";
import { ADVISORS } from "shared/tutorialNet";
import { voices } from "./guideDialogue";
import { NARROW_CARD, narrowWords, placeGuideCard } from "./hudLayout";
import { styleMenu } from "./battleHud";
import { noticeNeedsRoom } from "./notice";
import { button, frame, GOLD, text } from "./ui";

const player = game.GetService("Players").LocalPlayer;
const touch = game.GetService("UserInputService").TouchEnabled;
const seen = new Set<GuideTip>();
const pending = new Set<GuideTip>();
let healItem: keyof typeof HEALS | undefined;
let potionSlot = 0;
let upgrade = "";
let loaded = false;

function condition(id: GuideTip, eligible: boolean) {
	if (!eligible) pending.delete(id);
	else if (!seen.has(id)) pending.add(id);
}

// Use the same snapshots as the backpack. Don't give returning lords a queue of old milestones.
export function updateGuideTips(p: Profile) {
	for (const id of p.seenTips ?? []) seen.add(id);
	const held = ITEM_IDS.find((id) => isPotion(id) && itemCount(p.armory, id) > 0);
	healItem = held && isPotion(held) ? held : undefined;
	potionSlot = healItem ? cleanQuick(p.armory.quick).indexOf(healItem) + 1 : 0;
	const count = p.generals.size();
	const versions = new Set<string>();
	const duplicate = p.generals.some((g) => {
		const key = g.charId + "/" + g.mutationId;
		if (versions.has(key)) return true;
		versions.add(key);
		return false;
	});
	let tier = 0;
	for (const arm of ARMS) if (p.armory.owned.includes(arm.id)) tier = math.max(tier, arm.tier);
	const better = ARMS.find((arm) => arm.tier === tier + 1);
	upgrade = better ? better.label + "兵器要 " + better.price + " 金" : "";
	const eligible = {
		second: count >= 2,
		duplicate,
		full: p.slotCapacity === CITY_SLOTS && p.city.slots.size() === CITY_SLOTS,
		weapon: tier > 0 && better !== undefined && p.coins >= better.price,
	};
	for (const id of ["second", "duplicate", "full", "weapon"] as const) {
		if (!loaded && eligible[id]) seen.add(id);
		condition(id, eligible[id]);
	}
	loaded = true;
}

function message(id: GuideTip): [string, string] {
	switch (id) {
		case "rescue": return ["快救武將！", `跟著箭頭追！打中押送的人 ${STRUGGLE_HITS} 次，武將就回家。`];
		case "heal": return healItem
			? ["快補血！", (potionSlot === 0 ? "打開背包用藥水" : touch ? "點下方藥水" : `按 ${potionSlot} 或點藥水`) + `，${ITEMS[healItem].name}補 ${HEALS[healItem] * 100}% 血。等 ${POTION.cooldown} 秒能再喝。`]
			: ["血量低了！", `先退開！回市集找道具商店，${POTION.price} 金買一瓶補血藥水。`];
		case "second": return ["有新夥伴了！", "點「武將」打開。選「守城」或「隨行」，一次只能做一件事。"];
		case "duplicate": return ["有同名同階的武將！", "在武將庫點「異變」。可用重複武將升階或拆成碎片。先看會用掉誰！"];
		case "full": return ["守城滿了！", `在武將庫點「換人」，再選要換下誰。想多放一位，也能花 ${FOURTH_SLOT_COST} 金開第 4 格。`];
		case "weapon": return ["可以換更強的兵器了！", `${upgrade}。去市集的兵器部（石師傅）比一比，買了再到背包按「換上」。`];
	}
}

export function createGuideTips(parent: Instance) {
	const gui = new Instance("ScreenGui");
	gui.Name = "GuideTips";
	gui.ResetOnSpawn = false;
	gui.DisplayOrder = 25;
	gui.Enabled = false;
	gui.Parent = parent;
	const card = frame(gui, UDim2.fromOffset(480, 84), UDim2.fromScale(0, 1), Color3.fromRGB(19, 28, 43), 0.04);
	new Instance("UICorner", card);
	new Instance("UIStroke", card).Color = GOLD;
	const title = text(card, "", new UDim2(1, -104, 0, 21), UDim2.fromOffset(12, 7));
	const line = text(card, "", new UDim2(1, -104, 0, 46), UDim2.fromOffset(12, 33));
	title.TextXAlignment = line.TextXAlignment = Enum.TextXAlignment.Left;
	line.TextWrapped = true;
	new Instance("UITextSizeConstraint", line).MaxTextSize = 17;
	const dismiss = button(card, "知道了", UDim2.fromOffset(76, 52), new UDim2(1, -84, 0, 16), Color3.fromRGB(57, 75, 98));
	styleMenu(dismiss);
	/** Narrow phone cards: a smaller button at the bottom corner, wrapped words, and as tall as they need. */
	function fitCard() {
		const size = gui.AbsoluteSize;
		placeGuideCard(card, size, touch, 84);
		const width = card.Size.X.Offset;
		const narrow = touch && size.X > 0 && width < NARROW_CARD;
		title.TextScaled = line.TextScaled = !narrow;
		title.TextWrapped = narrow ? true : title.TextScaled;
		if (narrow) {
			// The button (52 wide) stands beside the body only, so the title gets the whole width.
			const words = narrowWords(size, title.Text, line.Text, width - 16, width - 72, 18, 84);
			const height = math.max(words.height, words.titleHeight + 60);
			placeGuideCard(card, size, touch, height);
			title.TextSize = 13;
			line.TextSize = words.textSize;
			title.Size = new UDim2(1, -16, 0, words.titleHeight);
			title.Position = UDim2.fromOffset(8, 6);
			line.Size = new UDim2(1, -72, 0, height - words.titleHeight - 18);
			line.Position = UDim2.fromOffset(8, words.titleHeight + 10);
			dismiss.Size = UDim2.fromOffset(52, 44);
			dismiss.Position = new UDim2(1, -58, 1, -50);
			return;
		}
		title.Size = new UDim2(1, -104, 0, 21);
		title.Position = UDim2.fromOffset(12, 7);
		line.Size = new UDim2(1, -104, 0, 46);
		line.Position = UDim2.fromOffset(12, 33);
		dismiss.Size = UDim2.fromOffset(76, 52);
		dismiss.Position = new UDim2(1, -84, 0, 16);
	}
	gui.GetPropertyChangedSignal("AbsoluteSize").Connect(fitCard);
	for (const words of [title, line]) words.GetPropertyChangedSignal("Text").Connect(fitCard);
	fitCard();
	const ack = getProfileRemotes().TipSeen;
	let current: GuideTip | undefined;
	let elapsed = 0;
	let pause = 0;
	function finish() {
		if (current) pending.delete(current);
		current = undefined;
		gui.Enabled = false;
		pause = os.clock() + 3;
	}
	dismiss.Activated.Connect(finish);
	getCityRemotes().StealAlert.OnClientEvent.Connect((tone: string, _msg: string, track: string) => {
		if (track !== "-") condition("rescue", tone === "bad" && track !== "" && track !== "gate");
	});

	let country: Profile["country"];
	let last = 0;
	game.GetService("RunService").Heartbeat.Connect(() => {
		const now = os.clock();
		if (!country || !loaded || now - last < 0.15) return;
		const dt = now - last;
		last = now;
		const hum = player.Character?.FindFirstChildOfClass("Humanoid");
		condition("heal", hum !== undefined && hum.Health > 0 && hum.Health <= hum.MaxHealth * 0.35);
		if (pending.size() === 0) {
			gui.Enabled = false;
			current = undefined;
			return;
		}
		const capture = parent.FindFirstChild("CaptureShow");
		if (noticeNeedsRoom() || !hum || hum.Health <= 0 || player.GetAttribute("FieldInputLocked") || player.GetAttribute("RosterOpen")
			|| player.GetAttribute("InventoryOpen") || player.GetAttribute("DailyOpen") || player.GetAttribute("StarterPackOpen") || player.GetAttribute("ArmoryOpen") || player.GetAttribute("Capturing")
			|| parent.FindFirstChild("TeleportUi")?.FindFirstChild("TeleportPanel") || game.Workspace.GetAttribute("LookPreviewActive")
			|| parent.FindFirstChild("RecruitShowUi")?.FindFirstChildOfClass("Frame") || capture?.GetAttribute("Playing")
			|| capture?.GetChildren().some((child) => child.IsA("TextButton") && child.Visible)) {
			gui.Enabled = false;
			return;
		}
		const id = GUIDE_TIPS.find((key) => pending.has(key));
		if (!id || (now < pause && id !== "rescue" && id !== "heal")) {
			gui.Enabled = false;
			current = undefined;
			return;
		}
		if (current !== id) {
			current = id;
			elapsed = 0;
			// A quick heal or rescue can end the hint before the timeout.
			if (!seen.has(id)) {
				seen.add(id);
				ack.FireServer(id);
			}
		} else if (gui.Enabled) elapsed += dt;
		if (elapsed >= 9) return finish();
		const [heading, body] = message(id);
		title.Text = ADVISORS[country].name + "  ·  " + heading;
		title.TextColor3 = voices[country].color;
		line.Text = body;
		gui.Enabled = true;
	});
	return {
		visible: () => gui.Enabled,
		/** Fires as the hint box opens or closes. */
		changed: gui.GetPropertyChangedSignal("Enabled"),
		setCountry: (value?: Profile["country"]) => {
			country = value;
			gui.Enabled = false;
		},
	};
}
