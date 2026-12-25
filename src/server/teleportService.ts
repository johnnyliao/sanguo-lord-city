// Server: teleport pads (傳送陣). One big pad in the market and one small pad in each wild zone, built into World/TeleportPads
// when this module loads (after worldMap has built the map). A player on a pad asks for its menu (RequestMenu) and sends one
// destination id (Go). The server decides where it lands (never the client): the camp and boss spots of the wild zones, the
// market pad, or the player's own plot. A Go is refused when the player carries a stolen general (profile.ts isHolding), was hit
// in the last DAMAGE_LOCK_SECONDS, is not standing on the pad, or is in the tutorial (tutorial arenas are far off the map).
// An accepted Go starts a CHANNEL_SECONDS channel (a rising ring and brighter sparkles). Taking damage, stepping off the pad,
// starting to carry, dying or leaving cancels it and leaves no effect behind. The arrival puts a burst at the destination.
import { getTutorialRemotes } from "shared/tutorialNet";
import {
	BOSS_RADIUS,
	BOSS_SPOT_DISTANCE,
	bossCampPosition,
	CAMP_RADIUS,
	CAMP_SPOT_OFFSET,
	campPositions,
	FIELD_PAD_SIZE,
	fieldPadPosition,
	GROUND_Y,
	MAP_RADIUS,
	MARKET_PAD_SIZE,
	marketPadPosition,
	PLOT_DEPTH,
	PLOT_WIDTH,
	PLOT_SPOT_INSET,
	plotCFrame,
	polarAt,
	TELEPORT_LIFT,
	WILD_ZONES,
	zoneCenterDeg,
	zoneFirstCampDeg,
	zoneFirstCampIndex,
	type ZoneId,
} from "shared/mapLayout";
import { getTeleportRemotes, PAD_MENU_SLACK, PAD_STAND_SLACK, type TeleportEntry } from "shared/teleportNet";
import { CITY_PROPS_GROUP } from "./collisionGroups";
import { getPlotOf } from "./plotService";
import { isHolding } from "./profile";
import { IN_DUNGEON } from "shared/dungeonNet";
import { banditCampCounts } from "./worldMap";
import { wildCampStatus } from "./wildGenerals";
import { attachStarGate } from "./portalArt";

const Players = game.GetService("Players");
const CollectionService = game.GetService("CollectionService");
const TweenService = game.GetService("TweenService");
const guide = getTutorialRemotes().Guide;
const Workspace = game.GetService("Workspace");

const remotes = getTeleportRemotes();

/** Length of the channel (seconds). */
const CHANNEL_SECONDS = 1.5;
/** A return scroll breaks when the player moves this far from where it was opened. */
const SCROLL_SLACK = 3;
/** Seconds between channel checks. */
const CHANNEL_TICK = 0.1;
/** A player hit within this many seconds cannot start a channel (and a channel is cancelled by any hit). */
const DAMAGE_LOCK_SECONDS = 5;
/** Minimum seconds between two menu requests, and between two Go requests, from one player. */
const REQUEST_GAP = 0.5;
/** Tutorial arenas sit this far beyond the map edge (tutorial.ts ARENA_ORIGIN_X); pads cannot be used there. */
const OFF_MAP_MARGIN = 50;
/** Sparkle rate of a resting pad, and the rate while a channel runs on it (x4). */
const SPARKLE_RATE = 12;
const CHANNEL_RATE_MULT = 4;

const GOLD = Color3.fromRGB(255, 200, 80);
const GOLD_BRIGHT = Color3.fromRGB(255, 236, 170);
const CYAN = Color3.fromRGB(120, 220, 255);
const CYAN_BRIGHT = Color3.fromRGB(210, 250, 255);
const RUNE = Color3.fromRGB(255, 240, 200);
const COLUMN = Color3.fromRGB(255, 220, 140);
const LABEL = Color3.fromRGB(255, 226, 150);
const SPARKLE_TEXTURE = "rbxasset://textures/particles/sparkles_main.dds";
const LIGHT_RANGE = 18;
const LIGHT_BRIGHTNESS = 3;
const MARKET_ID = "market";
const PLOT_ID = "plot";

/** How one kind of pad is drawn: the ring block counts, label height and prompt reach. */
interface PadStyle {
	size: number;
	outer: number;
	inner: number;
	rune: number;
	halo: number;
	labelY: number;
	promptDistance: number;
}
const MARKET_STYLE: PadStyle = { size: MARKET_PAD_SIZE, outer: 24, inner: 24, rune: 24, halo: 32, labelY: 7, promptDistance: 10 };
const FIELD_STYLE: PadStyle = { size: FIELD_PAD_SIZE, outer: 12, inner: 12, rune: 16, halo: 0, labelY: 5, promptDistance: 7 };

interface PadDef {
	id: string;
	kind: "market" | "field";
	position: Vector3;
	radius: number;
	/** Destination ids this pad offers, in menu order (a plot destination is hidden for a player without a plot). */
	dests: string[];
}

interface DestDef {
	id: string;
	kind: "camp" | "boss" | "market" | "plot";
	zone: ZoneId | undefined;
	label: string;
}

/** Every destination the server knows. */
const DESTS: DestDef[] = [];
for (const zone of WILD_ZONES) {
	DESTS.push({ id: `camp:${zone.id}`, kind: "camp", zone: zone.id, label: `${zone.name} 黃巾營地` });
	DESTS.push({ id: `boss:${zone.id}`, kind: "boss", zone: zone.id, label: `${zone.name} 魔王據點` });
}
DESTS.push({ id: MARKET_ID, kind: "market", zone: undefined, label: "中央市集" });
DESTS.push({ id: PLOT_ID, kind: "plot", zone: undefined, label: "回我的城" });

const marketDests: string[] = [];
for (const zone of WILD_ZONES) {
	marketDests.push(`camp:${zone.id}`);
	marketDests.push(`boss:${zone.id}`);
}

/** The pads: the market pad (camp and boss destinations) and one field pad per zone (market and plot destinations). */
const PADS: PadDef[] = [{ id: MARKET_ID, kind: "market", position: marketPadPosition(), radius: MARKET_PAD_SIZE / 2, dests: marketDests }];
for (const zone of WILD_ZONES) {
	PADS.push({
		id: zone.id,
		kind: "field",
		position: fieldPadPosition(zone.id),
		radius: FIELD_PAD_SIZE / 2,
		dests: [MARKET_ID, PLOT_ID],
	});
}

/** Glow visuals of one pad: the rings that brighten during a channel, and the sparkle emitter. */
interface PadVisual {
	outer: Part[];
	inner: Part[];
	emitter: ParticleEmitter;
}
const visuals = new Map<string, PadVisual>();
/** Channels running per pad id (the rings brighten while one is above 0). */
const channelsOn = new Map<string, number>();

/** A running channel: the player, where, and the effect parts that are destroyed when it ends. */
interface Channel {
	player: Player;
	character: Model;
	/** Undefined for a return scroll. */
	pad?: PadDef;
	origin: Vector3;
	seconds: number;
	/** Pays for the trip on arrival; false cancels it. */
	pay?: () => boolean;
	dest: DestDef;
	startedAt: number;
	effect: Model;
	ring: Part;
}
const channels = new Map<Player, Channel>();

/** os.clock() of the last hit taken by each player (Humanoid health decreases). */
const lastHurt = new Map<Player, number>();
const lastMenuAt = new Map<Player, number>();
const lastGoAt = new Map<Player, number>();

// ---------- helpers ----------

function flatDistance(a: Vector3, b: Vector3): number {
	return new Vector3(a.X - b.X, 0, a.Z - b.Z).Magnitude;
}

function contains(list: string[], value: string): boolean {
	for (const v of list) {
		if (v === value) return true;
	}
	return false;
}

function padById(id: string): PadDef | undefined {
	for (const pad of PADS) {
		if (pad.id === id) return pad;
	}
	return undefined;
}

function destById(id: string): DestDef | undefined {
	for (const dest of DESTS) {
		if (dest.id === id) return dest;
	}
	return undefined;
}

function rootOf(player: Player): BasePart | undefined {
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	if (root === undefined || !root.IsA("BasePart")) return undefined;
	return root;
}

function nearPad(player: Player, pad: PadDef, slack: number): boolean {
	const root = rootOf(player);
	return root !== undefined && flatDistance(root.Position, pad.position) <= pad.radius + slack;
}

/** Tutorial players play in private arenas far outside the map: no pad works there. */
function offMap(root: BasePart): boolean {
	return flatDistance(root.Position, Vector3.zero) > MAP_RADIUS + OFF_MAP_MARGIN;
}

/** True once `player` has passed the request gap; records the time when it has. */
function gapPassed(last: Map<Player, number>, player: Player): boolean {
	const now = os.clock();
	const prev = last.get(player);
	if (prev !== undefined && now - prev < REQUEST_GAP) return false;
	last.set(player, now);
	return true;
}

function clockText(seconds: number): string {
	const total = math.max(0, math.ceil(seconds));
	return string.format("%d:%02d", math.floor(total / 60), total % 60);
}

// ---------- destinations ----------

/** Where a destination puts a player (CFrame, standing TELEPORT_LIFT above the ground, facing its look point), or undefined when it is not open to this player. */
function landingOf(userId: number, dest: DestDef): CFrame | undefined {
	const zone = dest.zone;
	let spot: Vector3 | undefined;
	let look = Vector3.zero;
	if (dest.kind === "camp" && zone !== undefined) {
		spot = polarAt(CAMP_RADIUS + CAMP_SPOT_OFFSET, zoneFirstCampDeg(zone));
		look = campPositions()[zoneFirstCampIndex(zone)];
	} else if (dest.kind === "boss" && zone !== undefined) {
		spot = polarAt(BOSS_RADIUS - BOSS_SPOT_DISTANCE, zoneCenterDeg(zone));
		look = bossCampPosition(zone);
	} else if (dest.kind === "market") {
		spot = marketPadPosition();
	} else if (dest.kind === "plot") {
		const plot = getPlotOf(userId);
		if (plot !== undefined) spot = plotCFrame(plot - 1).PointToWorldSpace(new Vector3(0, 0, -(PLOT_DEPTH / 2 - PLOT_SPOT_INSET)));
	}
	if (spot === undefined) return undefined;
	const at = new Vector3(spot.X, GROUND_Y + TELEPORT_LIFT, spot.Z);
	return CFrame.lookAt(at, new Vector3(look.X, at.Y, look.Z));
}

/** The live status line of a destination ("" when it has none). */
function statusOf(dest: DestDef): string {
	const zone = dest.zone;
	if (zone === undefined) return "";
	if (dest.kind === "camp") {
		const counts = banditCampCounts(zoneFirstCampIndex(zone));
		return `黃巾賊 ${counts.normal}・精英 ${counts.elite}`;
	}
	if (dest.kind === "boss") {
		const status = wildCampStatus(zone);
		if (status.name !== undefined) return `野生 ${status.name} 出現中`;
		if (status.respawnIn !== undefined) return `下一位 ${clockText(status.respawnIn)} 後出現`;
		return "即將出現";
	}
	return "";
}

function entryOf(userId: number, dest: DestDef): TeleportEntry | undefined {
	if (landingOf(userId, dest) === undefined) return undefined;
	return { id: dest.id, label: dest.label, status: statusOf(dest) };
}

function menuFor(player: Player, pad: PadDef): TeleportEntry[] {
	const out: TeleportEntry[] = [];
	for (const id of pad.dests) {
		const dest = destById(id);
		if (dest === undefined) continue;
		const entry = entryOf(player.UserId, dest);
		if (entry !== undefined) out.push(entry);
	}
	return out;
}

/** The reason a Go is refused now, or undefined when the player may start (or finish) a channel to dest. */
function refusalOf(player: Player, pad: PadDef | undefined, dest: DestDef): string | undefined {
	const root = rootOf(player);
	if (root === undefined) return "現在不能傳送";
	// 試煉場地（x ≈ 3000）和教學場地一樣在地圖外，所以先看副本屬性，副本中不能用傳送陣或回城卷軸離開。
	if (player.GetAttribute(IN_DUNGEON) === true) return "副本中不能傳送";
	if (offMap(root)) return "新手教學中不能傳送";
	if (player.GetAttribute("Capturing")) return "捕捉中不能傳送";
	if (isHolding(player.UserId)) return "搬運中不能傳送";
	const hurt = lastHurt.get(player);
	if (hurt !== undefined && os.clock() - hurt < DAMAGE_LOCK_SECONDS) return "剛被攻擊，5 秒後才能傳送";
	if (pad && !nearPad(player, pad, PAD_STAND_SLACK)) return "請站在傳送陣上";
	if (landingOf(player.UserId, dest) === undefined) return "還沒有自己的城";
	return undefined;
}

// ---------- effects ----------

/** An anchored decoration part: no collision, no query, no touch, in the CityProps group. */
function decor(parent: Instance, name: string, shape: Enum.PartType, size: Vector3, cf: CFrame, color: Color3, transparency: number, neon: boolean): Part {
	const part = new Instance("Part");
	part.Name = name;
	part.Shape = shape;
	part.Anchored = true;
	part.CanCollide = false;
	part.CanQuery = false;
	part.CanTouch = false;
	part.CastShadow = false;
	part.Size = size;
	part.CFrame = cf;
	part.Color = color;
	part.Material = neon ? Enum.Material.Neon : Enum.Material.SmoothPlastic;
	part.Transparency = transparency;
	part.TopSurface = Enum.SurfaceType.Smooth;
	part.BottomSurface = Enum.SurfaceType.Smooth;
	part.CollisionGroup = CITY_PROPS_GROUP;
	part.Parent = parent;
	return part;
}

/** Sparkle emitter: soft light motes rising from its part, gold to cyan. */
function sparkle(parent: Instance, rate: number): ParticleEmitter {
	const e = new Instance("ParticleEmitter");
	e.Texture = SPARKLE_TEXTURE;
	e.Color = new ColorSequence([new ColorSequenceKeypoint(0, GOLD), new ColorSequenceKeypoint(1, CYAN)]);
	e.LightEmission = 1;
	e.Rate = rate;
	e.Lifetime = new NumberRange(1.5, 2.5);
	e.Speed = new NumberRange(3, 6);
	e.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.4), new NumberSequenceKeypoint(1, 0)]);
	e.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.1), new NumberSequenceKeypoint(1, 1)]);
	e.SpreadAngle = new Vector2(25, 25);
	e.EmissionDirection = Enum.NormalId.Top;
	e.Parent = parent;
	return e;
}

/**
 * A ring of `count` small blocks around `center` (a horizontal circle of `radius`), each block tangent to the circle.
 * spin: the rune ring. Its blocks carry SpinCenter / SpinRadius / SpinAngle and the TeleportPadSpin tag, which the client turns.
 */
function ringBlocks(parent: Instance, prefix: string, center: Vector3, radius: number, count: number, width: number, color: Color3, transparency: number, spin: boolean): Part[] {
	const out: Part[] = [];
	const arc = ((math.pi * 2 * radius) / count) * 1.15;
	for (let i = 0; i < count; i++) {
		const a = (i * math.pi * 2) / count;
		const pos = new Vector3(center.X + math.cos(a) * radius, center.Y, center.Z + math.sin(a) * radius);
		const part = decor(parent, `${prefix}${i + 1}`, Enum.PartType.Block, new Vector3(width, 0.25, arc), new CFrame(pos).mul(CFrame.Angles(0, -a, 0)), color, transparency, true);
		if (spin) {
			part.SetAttribute("SpinCenter", center);
			part.SetAttribute("SpinRadius", radius);
			part.SetAttribute("SpinAngle", a);
			CollectionService.AddTag(part, "TeleportPadSpin");
		}
		out.push(part);
	}
	return out;
}

/** Sets the channel look of a pad: rings brighter and sparkles x4 while at least one channel runs on it. */
function markChannel(padId: string, delta: number): void {
	const n = (channelsOn.get(padId) ?? 0) + delta;
	channelsOn.set(padId, n);
	const v = visuals.get(padId);
	if (v === undefined) return;
	const on = n > 0;
	v.emitter.Rate = on ? SPARKLE_RATE * CHANNEL_RATE_MULT : SPARKLE_RATE;
	for (const p of v.outer) p.Color = on ? GOLD_BRIGHT : GOLD;
	for (const p of v.inner) p.Color = on ? CYAN_BRIGHT : CYAN;
}

/** Ring CFrame for a channel at progress p (0..1): flat, rising from the feet to above the head. */
function channelRingCFrame(root: Vector3, p: number): CFrame {
	return new CFrame(root.X, root.Y - 2.8 + 5.3 * p, root.Z).mul(CFrame.Angles(0, 0, math.pi / 2));
}

/** A burst of sparkles and an expanding flash where a player arrives; cleaned up by itself. */
function arrivalFlash(at: Vector3): void {
	const holder = new Instance("Model");
	holder.Name = "TeleportArrival";
	holder.Parent = Workspace;
	const flash = decor(holder, "Flash", Enum.PartType.Ball, new Vector3(2, 2, 2), new CFrame(at.X, at.Y + 1.5, at.Z), GOLD_BRIGHT, 0.1, true);
	const burst = sparkle(flash, 0);
	burst.Speed = new NumberRange(6, 12);
	burst.Emit(30);
	TweenService.Create(flash, new TweenInfo(0.6, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Size: new Vector3(12, 12, 12), Transparency: 1 }).Play();
	task.delay(2, () => holder.Destroy());
}

/** Builds one pad model: glow disc, two neon rings, the rune ring, the halo (market only), core light, column, label and prompt. */
function buildPad(folder: Folder, pad: PadDef): void {
	const style = pad.kind === "market" ? MARKET_STYLE : FIELD_STYLE;
	const r = style.size / 2;
	const model = new Instance("Model");
	model.Name = `TeleportPad_${pad.id}`;
	model.Parent = folder;

	const center = new Vector3(pad.position.X, GROUND_Y + 0.5, pad.position.Z);
	const base = decor(model, "Base", Enum.PartType.Cylinder, new Vector3(0.2, style.size, style.size), new CFrame(center).mul(CFrame.Angles(0, 0, math.pi / 2)), GOLD, 0.55, true);
	base.SetAttribute("PadId", pad.id);
	base.SetAttribute("PadRadius", pad.radius);

	const outer = ringBlocks(model, "Outer", center, r * 0.92, style.outer, 0.35, GOLD, 0, false);
	const inner = ringBlocks(model, "Inner", center, r * 0.6, style.inner, 0.3, CYAN, 0, false);
	ringBlocks(model, "Rune", center, r * 0.76, style.rune, 0.35, RUNE, 0.1, true);
	if (style.halo > 0) ringBlocks(model, "Halo", center, r * 1.1, style.halo, 0.25, GOLD, 0.3, false);

	const core = decor(model, "Core", Enum.PartType.Ball, new Vector3(1, 1, 1), new CFrame(pad.position.X, GROUND_Y + 1, pad.position.Z), GOLD, 1, false);
	const light = new Instance("PointLight");
	light.Color = GOLD;
	light.Brightness = LIGHT_BRIGHTNESS;
	light.Range = LIGHT_RANGE;
	light.Shadows = false;
	light.Parent = core;
	CollectionService.AddTag(light, "TeleportPadLight");
	const emitter = sparkle(core, SPARKLE_RATE);

	decor(model, "Column", Enum.PartType.Cylinder, new Vector3(10, style.size * 0.3, style.size * 0.3), new CFrame(pad.position.X, GROUND_Y + 5, pad.position.Z).mul(CFrame.Angles(0, 0, math.pi / 2)), COLUMN, 0.85, true);

	const tag = new Instance("BillboardGui");
	tag.Name = "PadLabel";
	CollectionService.AddTag(tag, "PlaceLabel");
	tag.Size = UDim2.fromOffset(160, 36);
	tag.StudsOffset = new Vector3(0, style.labelY, 0);
	tag.MaxDistance = 155;
	tag.AlwaysOnTop = false;
	tag.Adornee = core;
	tag.Parent = core;
	const label = new Instance("TextLabel");
	label.Size = new UDim2(1, 0, 1, 0);
	label.BackgroundTransparency = 1;
	label.Text = "傳送陣";
	label.TextScaled = true;
	label.Font = Enum.Font.GothamBold;
	label.TextColor3 = LABEL;
	label.TextStrokeTransparency = 0.3;
	label.Parent = tag;

	const prompt = new Instance("ProximityPrompt");
	prompt.Name = "TeleportPrompt";
	prompt.ActionText = "傳送";
	prompt.ObjectText = "傳送陣";
	prompt.KeyboardKeyCode = Enum.KeyCode.E;
	prompt.HoldDuration = 0;
	prompt.RequiresLineOfSight = false;
	prompt.MaxActivationDistance = style.promptDistance;
	prompt.Parent = base;
	CollectionService.AddTag(prompt, "TeleportPrompt");

	visuals.set(pad.id, { outer, inner, emitter });
	// 市集傳送陣（半徑 40、15°）正外側 14 格就是異變祭壇（半徑 54、15°）：星紋之門原本立在傳送陣背向主城的外側邊緣，
	// 門環背面幾乎貼著祭壇圓盤邊緣，看起來像套在異變祭壇上，所以市集傳送陣不掛星紋之門；只掛在野外傳送陣。
	// （主城四象限重排後異變祭壇移到西側 r 54、135°，東側傳送樞紐不再有祭壇；市集傳送陣外觀維持不變。）
	if (pad.kind !== "market") attachStarGate(model, pad.position, pad.radius, false);
}

// ---------- channels ----------

/** Why a running channel must stop now (a hit, stepping off, carrying, dying, leaving), or false. */
function interrupted(ch: Channel): boolean {
	if (ch.player.Parent === undefined) return true;
	if (ch.player.Character !== ch.character) return true;
	const humanoid = ch.character.FindFirstChildOfClass("Humanoid");
	if (humanoid === undefined || humanoid.Health <= 0) return true;
	const hurt = lastHurt.get(ch.player);
	if (hurt !== undefined && hurt >= ch.startedAt) return true;
	if (ch.player.GetAttribute("Capturing") || isHolding(ch.player.UserId)) return true;
	if (ch.pad) return !nearPad(ch.player, ch.pad, PAD_STAND_SLACK);
	const root = rootOf(ch.player);
	return root === undefined || flatDistance(root.Position, ch.origin) > SCROLL_SLACK;
}

/** Removes the channel: its effect is destroyed, the pad's look is restored. Safe to call once per channel. */
function endChannel(ch: Channel): void {
	if (channels.get(ch.player) === ch) channels.delete(ch.player);
	ch.effect.Destroy();
	if (ch.pad) markChannel(ch.pad.id, -1);
}

function cancelChannel(ch: Channel): void {
	endChannel(ch);
	if (ch.player.Parent !== undefined) remotes.Toast.FireClient(ch.player, "傳送中斷");
}

function completeChannel(ch: Channel): void {
	const reason = refusalOf(ch.player, ch.pad, ch.dest);
	const landing = landingOf(ch.player.UserId, ch.dest);
	if (reason !== undefined || landing === undefined || (ch.pay && !ch.pay())) {
		cancelChannel(ch);
		return;
	}
	endChannel(ch);
	const root = ch.character.FindFirstChild("HumanoidRootPart");
	if (root !== undefined && root.IsA("BasePart")) root.AssemblyLinearVelocity = Vector3.zero;
	ch.character.PivotTo(landing);
	arrivalFlash(landing.Position);
	guide.FireClient(ch.player, ch.dest.kind, ch.dest.zone);
}

function runChannel(ch: Channel): void {
	task.spawn(() => {
		while (true) {
			task.wait(CHANNEL_TICK);
			if (channels.get(ch.player) !== ch) return;
			if (interrupted(ch)) {
				cancelChannel(ch);
				return;
			}
			const p = (os.clock() - ch.startedAt) / ch.seconds;
			if (p >= 1) {
				completeChannel(ch);
				return;
			}
			const root = rootOf(ch.player);
			if (root === undefined) {
				cancelChannel(ch);
				return;
			}
			ch.ring.CFrame = channelRingCFrame(root.Position, p);
			ch.ring.Transparency = 0.2 + 0.6 * p;
		}
	});
}

function startChannel(player: Player, pad: PadDef | undefined, dest: DestDef, seconds = CHANNEL_SECONDS, pay?: () => boolean): void {
	const character = player.Character;
	const root = rootOf(player);
	if (character === undefined || root === undefined) return;
	const effect = new Instance("Model");
	effect.Name = "TeleportChannel";
	effect.Parent = Workspace;
	const ring = decor(effect, "Ring", Enum.PartType.Cylinder, new Vector3(0.2, 5, 5), channelRingCFrame(root.Position, 0), GOLD_BRIGHT, 0.2, true);
	const ch: Channel = { player, character, pad, origin: root.Position, seconds, pay, dest, startedAt: os.clock(), effect, ring };
	channels.set(player, ch);
	if (pad) markChannel(pad.id, 1);
	runChannel(ch);
}

/** Opens a return scroll where the player stands. Returns why it cannot start; `pay` runs only when the trip succeeds. */
export function startScroll(player: Player, seconds: number, pay: () => boolean): string | undefined {
	if (channels.has(player)) return "正在傳送中";
	const dest = destById(PLOT_ID)!;
	const reason = refusalOf(player, undefined, dest);
	if (reason !== undefined) return reason;
	const plot = getPlotOf(player.UserId);
	const root = rootOf(player);
	if (plot === undefined || root === undefined) return "現在不能傳送";
	const at = plotCFrame(plot - 1).PointToObjectSpace(root.Position);
	if (math.abs(at.X) <= PLOT_WIDTH / 2 && math.abs(at.Z) <= PLOT_DEPTH / 2) return "已經在自己的城裡";
	startChannel(player, undefined, dest, seconds, pay);
	return undefined;
}

// ---------- remotes and player tracking ----------

remotes.RequestMenu.OnServerEvent.Connect((player, padId) => {
	if (!typeIs(padId, "string")) return;
	const pad = padById(padId);
	if (pad === undefined || !gapPassed(lastMenuAt, player)) return;
	const root = rootOf(player);
	const open = root !== undefined && !offMap(root) && nearPad(player, pad, PAD_MENU_SLACK);
	remotes.Menu.FireClient(player, padId, open ? menuFor(player, pad) : []);
});

remotes.Go.OnServerEvent.Connect((player, padId, destId) => {
	if (!typeIs(padId, "string") || !typeIs(destId, "string")) return;
	const pad = padById(padId);
	const dest = destById(destId);
	if (pad === undefined || dest === undefined || !contains(pad.dests, destId)) return;
	if (channels.has(player) || !gapPassed(lastGoAt, player)) return;
	const reason = refusalOf(player, pad, dest);
	if (reason !== undefined) {
		remotes.Toast.FireClient(player, reason);
		return;
	}
	startChannel(player, pad, dest);
});

function watchCharacter(player: Player, character: Model): void {
	task.spawn(() => {
		const humanoid = character.WaitForChild("Humanoid") as Humanoid;
		let prev = humanoid.Health;
		humanoid.HealthChanged.Connect((health) => {
			if (health < prev) lastHurt.set(player, os.clock());
			prev = health;
		});
	});
}

function watchPlayer(player: Player): void {
	player.CharacterAdded.Connect((character) => watchCharacter(player, character));
	if (player.Character !== undefined) watchCharacter(player, player.Character);
}

Players.PlayerAdded.Connect(watchPlayer);
for (const p of Players.GetPlayers()) watchPlayer(p);

Players.PlayerRemoving.Connect((player) => {
	const ch = channels.get(player);
	if (ch !== undefined) endChannel(ch);
	lastHurt.delete(player);
	lastMenuAt.delete(player);
	lastGoAt.delete(player);
});

// ---------- build ----------

function buildPads(): void {
	const world = Workspace.WaitForChild("World") as Folder;
	const folder = new Instance("Folder");
	folder.Name = "TeleportPads";
	folder.Parent = world;
	for (const pad of PADS) buildPad(folder, pad);
	print(`[teleport] pads=${PADS.size()} destinations=${DESTS.size()}`);
}

buildPads();
