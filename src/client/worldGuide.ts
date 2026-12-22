import { createGuideTips } from "./guideTips";
import { createGuideMarker } from "./guideMarker";
import { BANDIT_GOLD, ELITE_GOLD } from "shared/city";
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

type Step = "intro" | "answer" | "stand" | "roster" | "gate" | "market" | "camp" | "hunt" | "wild" | "mutation" | "quiz" | "return" | "home" | "end";

export function createWorldGuide(parent: ScreenGui, events: RemoteEvent) {
	const tips = createGuideTips(parent.Parent!);
	const gui = new Instance("ScreenGui");
	gui.Name = "WorldGuide";
	gui.ResetOnSpawn = false;
	gui.DisplayOrder = 24;
	gui.IgnoreGuiInset = true;
	gui.Enabled = false;
	gui.Parent = parent.Parent;
	const card = frame(gui, new UDim2(touch ? 0.49 : 0.56, 0, 0, 122), new UDim2(touch ? 0.45 : 0.5, 0, 1, -78), Color3.fromRGB(19, 28, 43), 0.04);
	card.AnchorPoint = new Vector2(0.5, 1);
	const limit = new Instance("UISizeConstraint", card);
	limit.MaxSize = new Vector2(540, 122);
	new Instance("UICorner", card);
	const edge = new Instance("UIStroke", card);
	edge.Color = GOLD;
	const marker = createGuideMarker(gui, card);
	const title = text(card, "", new UDim2(1, -88, 0, 21), UDim2.fromOffset(13, 7));
	title.TextXAlignment = Enum.TextXAlignment.Left;
	const line = text(card, "", new UDim2(1, -26, 0, 46), UDim2.fromOffset(13, 30));
	line.TextWrapped = true;
	line.TextXAlignment = Enum.TextXAlignment.Left;
	new Instance("UITextSizeConstraint", line).MaxTextSize = 19;
	const skip = button(card, "結束", UDim2.fromOffset(55, 25), new UDim2(1, -64, 0, 6), Color3.fromRGB(83, 70, 78));
	const chat = button(card, "聊聊", new UDim2(0.32, -10, 0, 34), UDim2.fromOffset(10, 80), Color3.fromRGB(57, 75, 98));
	const reply = button(card, "", new UDim2(0.68, -16, 0, 34), new UDim2(0.32, 6, 0, 80), Color3.fromRGB(32, 111, 100));
	for (const b of [reply, chat]) new Instance("UITextSizeConstraint", b).MaxTextSize = 18;

	let country: Country = "shu";
	let plot: number | undefined;
	let actor: ReturnType<typeof spawnAdvisor> | undefined;
	let loop: RBXScriptConnection | undefined;
	let generation = 0;
	let step: Step = "intro";
	let zone = WILD_ZONES[0];
	let target: Vector3 | undefined;
	let turn = 0;
	let smallTalk = 0;
	let earned = 0;
	let hint = false;
	let returning = false;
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
		returning = false;
		rosterSeen = false;
		earned = 0;
		set("intro");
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
		if (step === "gate" && gate && near(gate, 9)) set("market");
		if (step === "hunt" && near(boss, 34)) set("wild");
		if (step === "home" && stand && near(stand, 10)) set("end");

		let heading = "";
		let message = "";
		let choice = "";
		let tip = "";
		let goal: Vector3 | undefined;
		chat.Text = "聊聊";
		if (step === "intro") {
			heading = "軍師報到";
			message = voice.hello;
			choice = voice.reply;
		} else if (step === "answer") {
			heading = "今天的冒險";
			message = voice.answer;
			choice = "軍師，帶路！";
		} else if (step === "stand") {
			heading = "我的城池";
			goal = stand;
			message = starter ? "這座城歸你管啦！跟著金色箭頭，走到本命武將的展示台前。" : "這座城歸你管啦！跟著金色箭頭，走到展示台前。";
			tip = "往城裡走，靠近站著武將的高台。";
		} else if (step === "roster") {
			heading = "駐城賺金幣";
			message = "看武將頭上的數字！他駐城就會幫你賺錢。點「武將庫」看看，再關起來。";
			tip = "打開武將庫，找找誰在駐城。今天不用換人！";
		} else if (step === "gate") {
			heading = "守好城門";
			goal = gate;
			message = voice.gate;
			tip = "跟我走到城門。靠近門口時，按「鎖門」能暫時保護城池。";
		} else if (step === "market") {
			heading = "市集傳送陣";
			goal = market;
			message = near(market, 8) ? `${usePad}，選任一「黃巾營地」。站穩，別提前跑出去！` : "跟我走進市集的發光圓圈。這次不用跑到鞋底冒煙啦！";
			tip = `進發光圓圈，${usePad}選「黃巾營地」，等傳送完成。`;
		} else if (step === "camp") {
			heading = zone.name + "黃巾營地";
			goal = camp;
			message = `打倒黃巾賊賺 ${BANDIT_GOLD} 金，精英賺 ${ELITE_GOLD} 金。主公，${touch ? "按住攻擊" : "按 J 或左鍵"}試試！`;
			tip = "找戴黃頭巾的敵人。剛被打完的話，等一會兒就會再出現。";
		} else if (step === "hunt") {
			heading = "尋找野生武將";
			goal = boss;
			message = `叮！賺到 ${earned} 金。接下來跟我到${zone.name}魔王據點，看誰在那裡！`;
			tip = "跟著箭頭往據點走。野生武將比黃巾賊強，先站遠一點看。";
		} else if (step === "wild") {
			heading = "野生武將";
			message = voice.wild;
			choice = "如果沒看到人呢？";
		} else if (step === "mutation") {
			heading = "武將異變";
			message = "被收服的武將過一陣子才再出現。收服時還可能異變！黃金多賺一半，雷霆賺兩倍。";
			choice = "考考我！";
		} else if (step === "quiz") {
			heading = "軍師小考";
			message = hint ? "差一點！黃金多一半，雷霆才是兩倍。再猜一次！" : "同一位武將，哪種異變能賺到一般版的兩倍金幣？";
			chat.Text = "黃金";
			choice = "雷霆";
		} else if (step === "return") {
			heading = "野外傳送陣";
			goal = field;
			message = near(field, 6) ? `${usePad}，選「${plot ? "回我的城" : "中央市集"}」。剛挨打就等五秒！` : "答對啦！跟我到野外傳送陣，咱們抄近路回家。";
			tip = "離開戰鬥，站到發光圓圈裡。野外傳送陣可以直接送你回家。";
		} else if (step === "home") {
			heading = "回城點兵";
			goal = stand;
			message = "回家啦！再到展示台看看。新收服的武將可以在武將庫安排駐城。";
			tip = "如果沒空位了，可以在武將庫調整駐城人選。";
		} else {
			heading = "主公出師啦";
			message = voice.end;
			choice = "謝啦，軍師！";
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
		const destination = step === "stand" || step === "home" ? (starter ? "本命武將" : "展示台")
			: step === "gate" ? "城門" : step === "hunt" ? "野生武將"
			: step === "camp" ? "黃巾營地" : step === "roster" ? "點武將庫" : heading;
		const inMenu = gui.Parent?.FindFirstChild("TeleportUi")?.FindFirstChild("TeleportPanel") !== undefined;
		if (roster || inMenu) marker.hide();
		else marker.show(goal?.add(Vector3.yAxis.mul(1.5)), destination, rosterButton?.IsA("GuiObject") ? rosterButton : undefined);
		title.Text = `${ADVISORS[country].name}  ·  ${heading}` + (delta && delta.Magnitude > 6 ? `  ${math.floor(delta.Magnitude)} 步` : "");
		title.TextColor3 = voice.color;
		line.Text = message;
		reply.Text = choice !== "" ? choice : hint ? "知道了" : "怎麼做？";
		card.Visible = !roster;
	}
	function refresh() {
		const root = rootPart();
		if (root && gui.Enabled) render(root);
	}

	skip.Activated.Connect(close);
	chat.Activated.Connect(() => {
		if (step === "quiz") hint = true;
		else smallTalk = smallTalk === 0 ? 1 : 0;
		refresh();
	});
	reply.Activated.Connect(() => {
		if (smallTalk === 1) smallTalk = 2;
		else if (smallTalk === 2) {
			turn++;
			smallTalk = 0;
		} else if (step === "intro") set("answer");
		else if (step === "answer") set(plot ? "stand" : "market");
		else if (step === "wild") set("mutation");
		else if (step === "mutation") set("quiz");
		else if (step === "quiz") {
			returning = true;
			set("return");
		} else if (step === "end") close();
		else hint = !hint;
		refresh();
	});
	events.OnClientEvent.Connect((kind: string, value?: string | number) => {
		if (!gui.Enabled) return;
		if (kind === "gold") {
			if (step !== "camp" || !typeIs(value, "number")) return;
			earned = value;
			set("hunt");
		} else {
			const dest = WILD_ZONES.find((z) => z.id === value);
			if (dest) {
				zone = dest;
				set(returning ? "return" : earned > 0 ? "hunt" : "camp");
			} else if (returning) {
				set(plot ? "home" : "end");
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
