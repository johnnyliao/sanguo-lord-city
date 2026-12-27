import { createGuideTips } from "./guideTips";
import { getCityRemotes } from "shared/cityNet";
import type { CaptureOffer } from "shared/captureRules";
import { createGuideMarker, enemyPlates, type MarkerArea, type MarkerRect } from "./guideMarker";
import { BANDIT_GOLD, ELITE_GOLD } from "shared/city";
import { GUIDE_HEIGHT, NARROW_CARD, narrowWords, placeGuideCard } from "./hudLayout";
import { promptBoxes } from "./promptBoxes";
import { styleMenu } from "./battleHud";
import { noticeNeedsRoom } from "./notice";
import { bossCampPosition, campPositions, marketPadPosition, fieldPadPosition, plotGatePosition, plotCFrame, WILD_ZONES, zoneFirstCampIndex } from "shared/mapLayout";
import type { Country } from "shared/net";
import { ADVISORS } from "shared/tutorialNet";
import { button, frame, GOLD, text } from "./ui";
import { chatLine, voices } from "./guideDialogue";
import { spawnAdvisor } from "./guideActor";

const player = game.GetService("Players").LocalPlayer;
const touch = game.GetService("UserInputService").TouchEnabled;
const market = marketPadPosition();
const camps = campPositions();
const flat = new Vector3(1, 0, 1);
const usePad = touch ? "點「傳送」" : "按 E";

type Step = "stand" | "roster" | "gate" | "market" | "camp" | "hunt" | "wild" | "capture" | "return" | "end";

export function createWorldGuide(parent: ScreenGui, events: RemoteEvent) {
	const tips = createGuideTips(parent.Parent!);
	const gui = new Instance("ScreenGui");
	gui.Name = "WorldGuide";
	gui.ResetOnSpawn = false;
	gui.DisplayOrder = 24;
	gui.IgnoreGuiInset = true;
	gui.Enabled = false;
	gui.Parent = parent.Parent;
	const card = frame(gui, UDim2.fromOffset(480, GUIDE_HEIGHT), UDim2.fromScale(0, 1), Color3.fromRGB(19, 28, 43), 0.04);
	// Placed before the marker is made; fitCard below also lays out the inside.
	placeGuideCard(card, gui.AbsoluteSize, touch, GUIDE_HEIGHT);
	new Instance("UICorner", card);
	const edge = new Instance("UIStroke", card);
	edge.Color = GOLD;
	/** The screen minus the card, the menu and fight controls and the enemies' plates, with the lord's whole body. */
	function cityArea(): MarkerArea {
		const size = gui.AbsoluteSize;
		const origin = gui.AbsolutePosition;
		const blocked: MarkerRect[] = enemyPlates(origin);
		const add = (item: Instance | undefined) => {
			if (item === undefined || !item.IsA("GuiObject") || !item.Visible) return;
			const at = item.AbsolutePosition.sub(origin);
			blocked.push({ x0: at.X - 4, y0: at.Y - 4, x1: at.X + item.AbsoluteSize.X + 4, y1: at.Y + item.AbsoluteSize.Y + 4 });
		};
		add(card);
		const screens = gui.Parent;
		for (const item of screens?.FindFirstChild("CityMenu")?.GetChildren() ?? []) if (item.IsA("GuiButton")) add(item);
		const hud = screens?.FindFirstChild("FieldCombatHud");
		add(hud?.FindFirstChild("Status")?.FindFirstChild("Lord"));
		add(hud?.FindFirstChild("AttackButton"));
		add(hud?.FindFirstChild("UltimateButton"));
		add(screens?.FindFirstChild("TouchGui")?.FindFirstChild("JumpButton", true));
		if (touch) {
			add(hud?.FindFirstChild("DodgeButton"));
			add(hud?.FindFirstChild("LockButton"));
			const radar = screens?.FindFirstChild("RadarMinimap");
			if (radar?.IsA("ScreenGui") && radar.Enabled) {
				add(radar.FindFirstChild("Radar"));
				add(radar.FindFirstChild("RadarPill"));
			}
		}
		add(screens?.FindFirstChild("InventoryGui")?.FindFirstChild("QuickSlots"));
		add(screens?.FindFirstChild("WorldEvents")?.FindFirstChild("Pill"));
		add(screens?.FindFirstChild("NoticeUi")?.FindFirstChild("Notice"));
		if (touch) {
			blocked.push({ x0: 0, y0: size.Y - 170, x1: 170, y1: size.Y });
			// The arrow gives way to the prompts, never the other way round.
			for (const [, box] of promptBoxes) blocked.push({ x0: box.x - box.w - 4, y0: box.y - box.h - 4, x1: box.x + box.w + 4, y1: box.y + box.h + 4 });
		}
		const head = player.Character?.FindFirstChild("Head");
		const root = player.Character?.FindFirstChild("HumanoidRootPart");
		return {
			x0: 8, y0: 4 - origin.Y, x1: size.X - 8, y1: size.Y - 8, blocked,
			lord: head?.IsA("BasePart") ? head.Position : undefined,
			feet: root?.IsA("BasePart") ? root.Position.sub(Vector3.yAxis.mul(3)) : undefined,
		};
	}
	const marker = createGuideMarker(gui, card, cityArea, true);
	const title = text(card, "", new UDim2(1, -26, 0, 18), UDim2.fromOffset(13, 4));
	title.TextXAlignment = Enum.TextXAlignment.Left;
	const line = text(card, "", new UDim2(1, -26, 0, 34), UDim2.fromOffset(13, 23));
	line.TextWrapped = true;
	line.TextXAlignment = Enum.TextXAlignment.Left;
	new Instance("UITextSizeConstraint", line).MaxTextSize = 17;
	const skip = button(card, "跳過", UDim2.fromOffset(60, 48), UDim2.fromOffset(8, 60), Color3.fromRGB(83, 70, 78));
	const chat = button(card, "聊聊", UDim2.fromOffset(60, 48), UDim2.fromOffset(74, 60), Color3.fromRGB(57, 75, 98));
	const reply = button(card, "", new UDim2(1, -148, 0, 48), UDim2.fromOffset(140, 60), Color3.fromRGB(32, 111, 100));
	for (const b of [skip, reply, chat]) styleMenu(b);
	/** Narrow phone cards: smaller padding and buttons, wrapped words, and as tall as they need. */
	function fitCard() {
		const size = gui.AbsoluteSize;
		placeGuideCard(card, size, touch, GUIDE_HEIGHT);
		const width = card.Size.X.Offset;
		const narrow = touch && size.X > 0 && width < NARROW_CARD;
		const pad = narrow ? 8 : 13;
		title.TextScaled = line.TextScaled = !narrow;
		title.TextWrapped = true;
		let titleHeight = 18;
		let lineHeight = 34;
		let row = 60;
		if (narrow) {
			const words = narrowWords(size, title.Text, line.Text, width - pad * 2, width - pad * 2, 58, GUIDE_HEIGHT);
			placeGuideCard(card, size, touch, words.height);
			title.TextSize = 13;
			line.TextSize = words.textSize;
			titleHeight = words.titleHeight;
			lineHeight = words.height - titleHeight - 58;
			row = words.height - 48;
		}
		title.Size = new UDim2(1, -pad * 2, 0, titleHeight);
		title.Position = UDim2.fromOffset(pad, 4);
		line.Size = new UDim2(1, -pad * 2, 0, lineHeight);
		line.Position = UDim2.fromOffset(pad, titleHeight + (narrow ? 6 : 5));
		const side = narrow ? 46 : 60;
		const tall = narrow ? 44 : 48;
		const left = narrow ? 6 : 8;
		skip.Size = chat.Size = UDim2.fromOffset(side, tall);
		skip.Position = UDim2.fromOffset(left, row);
		chat.Position = UDim2.fromOffset(left + side + (narrow ? 4 : 6), row);
		const replyAt = narrow ? 106 : 140;
		reply.Size = new UDim2(1, -replyAt - left, 0, tall);
		reply.Position = UDim2.fromOffset(replyAt, row);
	}
	gui.GetPropertyChangedSignal("AbsoluteSize").Connect(fitCard);
	for (const words of [title, line]) words.GetPropertyChangedSignal("Text").Connect(fitCard);
	fitCard();

	let country: Country = "shu";
	let plot: number | undefined;
	let actor: ReturnType<typeof spawnAdvisor> | undefined;
	let loop: RBXScriptConnection | undefined;
	let generation = 0;
	let step: Step = "stand";
	let zone = WILD_ZONES[0];
	let target: Vector3 | undefined;
	let turn = 0;
	let smallTalk = 0;
	let earned = 0;
	let hint = false;
	let offer: CaptureOffer | undefined;
	let recruited = false;
	let atMarket = false;
	let rosterSeen = false;
	let parked = false;
	let idleTime = 0;

	function set(value: Step) {
		step = value;
		smallTalk = 0;
		hint = false;
		target = undefined;
	}
	function close() {
		if (gui.Enabled && step === "end") player.SetAttribute("GuideNpcTheft", true);
		marker.hide();
		gui.Enabled = false;
		parked = true;
		target = undefined;
		if (actor) actor.prompt.Enabled = true;
	}
	function start() {
		if (!actor) return;
		actor.prompt.Enabled = false;
		gui.Enabled = true;
		parked = false;
		offer = undefined;
		recruited = false;
		atMarket = false;
		rosterSeen = false;
		earned = 0;
		set(plot ? "stand" : "market");
	}
	function rootPart() {
		const root = player.Character?.FindFirstChild("HumanoidRootPart");
		return root?.IsA("BasePart") ? root : undefined;
	}
	function render(root: BasePart) {
		if (tips.visible()) {
			card.Visible = false;
			marker.hide();
			return;
		}
		const voice = voices[country];
		const here = root.Position.mul(flat);
		const gate = plot !== undefined ? plotGatePosition(plot - 1) : undefined;
		const platform = plot !== undefined ? game.Workspace.FindFirstChild("World")?.FindFirstChild(string.format("Plot%02d", plot)) : undefined;
		const displays = platform?.FindFirstChild("Displays")?.GetChildren() ?? [];
		const starter = displays.find((m) => m.GetAttribute("Bound") === true);
		const slot = (starter ?? displays[0])?.GetAttribute("Slot") ?? 1;
		const index = typeIs(slot, "number") ? slot : 1;
		const base = platform?.FindFirstChild("Stand" + index);
		const stand = base?.IsA("BasePart") ? base.CFrame.PointToWorldSpace(new Vector3(0, 0, -7)).mul(flat)
			: plot !== undefined ? plotCFrame(plot - 1).PointToWorldSpace(new Vector3((index - 2) * 20, 0, 1)) : undefined;
		const camp = camps[zoneFirstCampIndex(zone.id)];
		const boss = bossCampPosition(zone.id);
		const field = fieldPadPosition(zone.id);
		const near = (p: Vector3, r: number) => p.sub(here).Magnitude <= r;
		const roster = player.GetAttribute("RosterOpen") === true;
		if (step === "stand" && stand && near(stand, 9)) set("roster");
		if (step === "roster" && roster) rosterSeen = true;
		if (step === "roster" && rosterSeen && !roster) set("gate");
		const lock = platform?.GetAttribute("GateKind");
		if (step === "gate" && (lock === "locked" || lock === "forcedOpen" || !gate)) set("market");
		if (step === "hunt" && near(boss, 34)) set("wild");
		const remaining = offer ? math.ceil(offer.expires - game.Workspace.GetServerTimeNow()) : 0;
		if (step === "capture" && remaining <= 0) set("wild");

		let heading = "";
		let message = "";
		let choice = "";
		let tip = "";
		let goal: Vector3 | undefined;
		chat.Text = "聊聊";
		if (step === "stand") {
			heading = "1/3  認識你的城";
			goal = stand;
			message = starter ? "跟著金箭頭，去找幫你賺錢的本命武將。" : "跟著金箭頭，走到展示台前。";
			tip = "本命武將偷不走，也不能分解。";
		} else if (step === "roster") {
			heading = "1/3  找到每分鐘收入";
			message = "點左上「武將」，看看守城每分鐘賺幾金。";
			tip = "看完關掉武將庫，我們就出發。";
		} else if (step === "gate") {
			heading = "1/3  守城";
			goal = gate;
			message = voice.gate;
			choice = "直接出發";
		} else if (step === "market") {
			heading = "2/3  去賺第一筆戰利品";
			goal = market;
			message = near(market, 8) ? `${usePad}，選「黃巾營地」。站穩等傳送！` : "走進市集的發光圓圈，準備去打黃巾賊。";
			tip = lock === "locked" ? "城門已鎖！跟著箭頭走，站進傳送陣。" : "跟著箭頭走，傳送時別跑出圓圈。";
		} else if (step === "camp") {
			heading = `2/3  ${zone.name}黃巾營地`;
			goal = camp;
			message = touch ? "按住攻擊打倒黃巾賊。敵人多就點「必殺」！" : "按 J 或左鍵打倒黃巾賊。敵人多就按 L 放必殺！";
			tip = `普通賊給 ${BANDIT_GOLD} 金，精英給 ${ELITE_GOLD} 金。打贏還有經驗！`;
		} else if (step === "hunt" || step === "wild") {
			heading = earned > 0 ? `入帳 +${earned} 金  ·  加碼挑戰` : "加碼挑戰";
			goal = boss;
			message = step === "hunt" ? "跟箭頭去挑戰野將，或直接回城。" : "打到出現「打倒就能捕捉」！沒看到武將就先回城。";
			choice = "帶我回城";
		} else if (step === "capture" && offer) {
			heading = `捕捉機會  ·  剩 ${remaining} 秒`;
			goal = offer.position.mul(flat);
			message = "靠近虛弱武將按「捕捉」！看成功率，沒抓到也能回家。";
			choice = "帶我回城";
		} else if (step === "return") {
			heading = "3/3  平安回家";
			goal = field;
			message = near(field, 6) ? `${usePad}，選「${plot ? "回我的城" : "中央市集"}」。` : "跟著箭頭走進野外傳送陣。";
			tip = "剛挨打要等五秒。押送武將時不能傳送。";
		} else {
			heading = "3/3  出征完成";
			message = recruited ? "點「武將」！選「守城」讓武將賺金幣，收回後就能選「隨行」。" : atMarket ? "回到市集了！想換兵器就去找石師傅。" : voice.end;
			choice = "我自己來！";
		}
		if (smallTalk > 0) {
			const pair = chatLine(country, turn);
			heading = "軍師閒聊";
			message = smallTalk === 1 ? "主公，想問我什麼？" : pair[1];
			choice = smallTalk === 1 ? pair[0] : "繼續冒險";
			chat.Text = "回去";
			goal = undefined;
		} else if (hint && tip !== "") {
			message = tip;
		}
		target = goal;
		const delta = goal?.sub(here);
		const rosterButton = step === "roster" && !roster && smallTalk === 0
			? gui.Parent?.FindFirstChild("CityMenu")?.FindFirstChild("RosterButton") : undefined;
		const destination = step === "stand" ? (starter ? "本命武將" : "展示台")
			: step === "gate" ? "城門" : step === "hunt" || step === "wild" ? "野生武將" : step === "capture" ? "捕捉"
			: step === "camp" ? "黃巾營地" : step === "roster" ? "點武將" : step === "market" ? "市集傳送陣" : "野外傳送陣";
		const inMenu = gui.Parent?.FindFirstChild("TeleportUi")?.FindFirstChild("TeleportPanel") !== undefined;
		const captureGui = gui.Parent?.FindFirstChild("CaptureShow");
		const captureButton = captureGui?.GetChildren().some((child) => child.IsA("TextButton") && child.Visible);
		card.Visible = !(noticeNeedsRoom() || roster || inMenu || player.GetAttribute("InventoryOpen") || player.GetAttribute("DailyOpen") || player.GetAttribute("StarterPackOpen") || player.GetAttribute("ArmoryOpen")
			|| player.GetAttribute("Capturing") || gui.Parent?.FindFirstChild("RecruitShowUi")?.FindFirstChildOfClass("Frame")
			|| game.Workspace.GetAttribute("LookPreviewActive") || captureButton || captureGui?.GetAttribute("Playing"));
		if (!card.Visible) marker.hide();
		else marker.show(goal?.add(Vector3.yAxis.mul(1.5)), destination, rosterButton?.IsA("GuiObject") ? rosterButton : undefined);
		title.Text = `${ADVISORS[country].name}  ·  ${heading}` + (delta && delta.Magnitude > 6 ? `  ${math.floor(delta.Magnitude)} 步` : "");
		title.TextColor3 = voice.color;
		line.Text = message;
		reply.Text = choice !== "" ? choice : hint ? "知道了" : "怎麼做？";
	}
	function refresh() {
		const root = rootPart();
		if (root && gui.Enabled) render(root);
	}
	// One advisor box at a time: ours steps aside the moment a hint opens, and returns when it closes.
	tips.changed.Connect(refresh);

	skip.Activated.Connect(close);
	chat.Activated.Connect(() => {
		smallTalk = smallTalk === 0 ? 1 : 0;
		refresh();
	});
	reply.Activated.Connect(() => {
		if (smallTalk === 1) smallTalk = 2;
		else if (smallTalk === 2) {
			turn++;
			smallTalk = 0;
		} else if (step === "gate") set("market");
		else if (step === "hunt" || step === "wild" || step === "capture") set("return");
		else if (step === "end") close();
		else hint = !hint;
		refresh();
	});
	const city = getCityRemotes();
	city.Capture.OnClientEvent.Connect((action: string, battle: CaptureOffer) => {
		if (!gui.Enabled || (step !== "hunt" && step !== "wild" && step !== "camp" && step !== "capture")) return;
		if (action === "offer") {
			offer = battle;
			set("capture");
		} else if (action === "start") set("return");
		refresh();
	});
	city.RecruitShow.OnClientEvent.Connect(() => {
		if (gui.Enabled) recruited = true;
	});
	events.OnClientEvent.Connect((kind: string, value?: string | number) => {
		if (!gui.Enabled || step === "end") return;
		if (kind === "gold") {
			if (step !== "camp" || !typeIs(value, "number")) return;
			earned = value;
			set("hunt");
		} else {
			const dest = WILD_ZONES.find((z) => z.id === value);
			if (dest) {
				zone = dest;
				set(kind === "boss" || earned > 0 ? "hunt" : "camp");
			} else if (kind === "plot" || step === "return" || earned > 0) {
				atMarket = kind === "market";
				set("end");
			} else set("market");
		}
		refresh();
	});

	function leave() {
		tips.setCountry();
		marker.hide();
		generation++;
		loop?.Disconnect();
		loop = undefined;
		actor?.destroy();
		actor = undefined;
		gui.Enabled = false;
	}
	function enter(faction: Country, ownerPlot: number | undefined, auto: boolean) {
		leave();
		tips.setCountry(faction);
		const ticket = generation;
		country = faction;
		plot = ownerPlot;
		turn = 0;
		task.spawn(() => {
			const holder = parent.Parent?.WaitForChild("AdvisorTemplate", 10);
			const template = holder?.WaitForChild(ADVISORS[faction].id, 10);
			if (!template?.IsA("Model") || generation !== ticket) return;
			let root = rootPart();
			while (!root && generation === ticket && player.Parent !== undefined) {
				task.wait(0.2);
				root = rootPart();
			}
			if (!root || generation !== ticket) return;
			const npc = spawnAdvisor(template, ADVISORS[faction].name, voices[faction].color, root);
			if (generation !== ticket) return npc.destroy();
			actor = npc;
			npc.prompt.Triggered.Connect(() => { start(); refresh(); });
			if (auto) start();
			else close();
			npc.tick(0, root);
			let elapsed = 1;
			loop = game.GetService("RunService").Heartbeat.Connect((dt) => {
				const current = rootPart();
				if (!current) { marker.hide(); return; }
				if (parked) {
					idleTime += dt;
					if (idleTime < 0.1) return;
					idleTime = 0;
				}
				elapsed += dt;
				if (elapsed >= 0.12 && gui.Enabled) {
					elapsed = 0;
					render(current);
				}
				npc.tick(dt, current, target, parked);
			});
		});
	}
	return { enter, leave };
}
