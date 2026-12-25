// Client: the looks of the arrow tower (防禦塔) in action. TowerShot flies an arrow from the tower to the thief; StealHit with kind
// "arrow" (the server's word that it landed) adds the burst, the impact sound and the slow mark. A shot without that word ends in
// the ground beside the thief. The hit clip, red flash and knock are stealHitFx.ts. Also the tower's health bar, wood chips, the
// collapse and the building sparkle, all read from the attributes of the tagged model (towerService.ts).
import { getCityRemotes } from "shared/cityNet";
import { TOWER, TOWER_SIZE, TOWER_TAG } from "shared/defenseRules";
import { OUTLINE, outlined, slimBar, WHITE } from "./hudArt";
import * as sfx from "./sfx";

const CollectionService = game.GetService("CollectionService");
const Debris = game.GetService("Debris");
const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");
const Workspace = game.GetService("Workspace");

const SPARKLE = "rbxasset://textures/particles/sparkles_main.dds";
const SMOKE = "rbxasset://textures/particles/smoke_main.dds";
const TIMBER = Color3.fromRGB(139, 98, 58);
const STEEL = Color3.fromRGB(198, 206, 218);
const FLETCH = Color3.fromRGB(196, 40, 36);
const WARM = Color3.fromRGB(255, 196, 120);
const DUST = Color3.fromRGB(176, 156, 128);
const GOLD = Color3.fromRGB(255, 208, 74);
const COLD = Color3.fromRGB(120, 195, 255);
const BAR_RED = Color3.fromRGB(235, 55, 45);
/** How far the bow and the impact are heard. */
const HEAR_RADIUS = 90;
/** An arrow nobody confirmed flies on into the ground, stays there and fades. */
const DROP_SECONDS = 0.18;
const STUCK_SECONDS = 0.15;
const FADE_SECONDS = 0.25;
const BAR_DISTANCE = 80;

const remotes = getCityRemotes();
const localPlayer = Players.LocalPlayer;
const playerGui = localPlayer.WaitForChild("PlayerGui");
const folder = new Instance("Folder");
folder.Name = "TowerFx";
folder.Parent = Workspace;

// ---------------------------------------------------------------- small effects

function inert(part: BasePart): void {
	part.Anchored = true;
	part.CanCollide = part.CanTouch = part.CanQuery = false;
	part.CastShadow = false;
}

/** An invisible point for sounds and particles that removes itself. */
function host(pos: Vector3, life: number): Part {
	const part = new Instance("Part");
	inert(part);
	part.Transparency = 1;
	part.Size = new Vector3(0.2, 0.2, 0.2);
	part.CFrame = new CFrame(pos);
	part.Parent = folder;
	Debris.AddItem(part, life);
	return part;
}

/** A cue of sfx.ts, played from a place in the world. */
function soundAt(key: string, pos: Vector3, speed = 1): void {
	const template = sfx.soundTemplate(key);
	if (template === undefined) return;
	const sound = template.Clone();
	sound.RollOffMode = Enum.RollOffMode.Linear;
	sound.RollOffMinDistance = 12;
	sound.RollOffMaxDistance = HEAR_RADIUS;
	sound.PlaybackSpeed = speed;
	sound.Parent = host(pos, 3);
	sound.Play();
}

interface Puff {
	texture: string;
	color: Color3;
	count: number;
	size: number;
	speed: number;
	life: number;
	/** Studs per second squared, positive falls. */
	fall?: number;
	glow?: boolean;
	/** The volume the particles start in. */
	area?: Vector3;
}

function puff(pos: Vector3, p: Puff): void {
	const part = host(pos, p.life + 0.2);
	if (p.area) part.Size = p.area;
	const e = new Instance("ParticleEmitter");
	e.Enabled = false;
	e.Texture = p.texture;
	e.Color = new ColorSequence(p.color);
	e.LightEmission = p.glow ? 0.9 : 0;
	e.LightInfluence = p.glow ? 0 : 1;
	e.Size = new NumberSequence([new NumberSequenceKeypoint(0, p.size), new NumberSequenceKeypoint(1, p.glow ? 0 : p.size * 1.8)]);
	e.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, p.glow ? 0.05 : 0.45), new NumberSequenceKeypoint(1, 1)]);
	e.Lifetime = new NumberRange(p.life * 0.6, p.life);
	e.Speed = new NumberRange(p.speed * 0.4, p.speed);
	e.SpreadAngle = new Vector2(180, 180);
	e.Drag = 3;
	e.Acceleration = new Vector3(0, -(p.fall ?? 0), 0);
	e.Parent = part;
	e.Emit(p.count);
}

/** A flat ring on the ground that spreads and fades. */
function groundRing(pos: Vector3, color: Color3, radius: number, seconds: number): void {
	const part = host(pos, seconds + 0.05);
	const ring = new Instance("CylinderHandleAdornment");
	ring.Adornee = part;
	ring.CFrame = CFrame.Angles(math.pi / 2, 0, 0);
	ring.Height = 0.08;
	ring.Radius = radius * 0.3;
	ring.InnerRadius = radius * 0.15;
	ring.Color3 = color;
	ring.Transparency = 0.35;
	ring.Parent = part;
	TweenService.Create(ring, new TweenInfo(seconds, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), {
		Radius: radius, InnerRadius: radius * 0.82, Transparency: 1,
	}).Play();
}

/** A few splinters thrown off the tower, away from its middle. */
function woodChips(middle: Vector3): void {
	for (let i = 0; i < 7; i++) {
		const angle = math.random() * 2 * math.pi;
		const out = new Vector3(math.cos(angle), 0, math.sin(angle));
		const from = middle.add(out.mul(2.7)).add(new Vector3(0, math.random() * 1.5 - 0.5, 0));
		const chip = new Instance("Part");
		inert(chip);
		chip.Material = Enum.Material.Wood;
		chip.Color = TIMBER;
		chip.Size = new Vector3(0.18, 0.12, 0.45 + math.random() * 0.35);
		chip.CFrame = new CFrame(from).mul(CFrame.Angles(math.random() * 3, math.random() * 3, 0));
		chip.Parent = folder;
		const to = from.add(out.mul(1.5 + math.random() * 1.8)).add(new Vector3(0, -2 - math.random(), 0));
		TweenService.Create(chip, new TweenInfo(0.45, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
			CFrame: new CFrame(to).mul(CFrame.Angles(math.random() * 6, math.random() * 6, math.random() * 6)),
			Transparency: 1,
		}).Play();
		Debris.AddItem(chip, 0.5);
	}
}

function rootOf(userId: number): BasePart | undefined {
	const root = Players.GetPlayerByUserId(userId)?.Character?.FindFirstChild("HumanoidRootPart");
	return root?.IsA("BasePart") ? root : undefined;
}

/** From the root down to the soles. */
function feetDrop(root: BasePart): number {
	const hum = root.Parent?.FindFirstChildOfClass("Humanoid");
	return (hum?.HipHeight ?? 2) + root.Size.Y / 2;
}

// ---------------------------------------------------------------- arrows

interface Arrow {
	victimId: number;
	tower: Model;
	root: BasePart;
	model: Model;
	parts: [BasePart, CFrame][];
	trail: Trail;
	phase: "fly" | "drop" | "fade";
	/** os.clock() when the phase began. */
	since: number;
	flight: number;
	from: Vector3;
	to: Vector3;
	pos: Vector3;
	look: Vector3;
}

const arrows = new Array<Arrow>();
let stepping: RBXScriptConnection | undefined;

function arrowPart(model: Model, parts: [BasePart, CFrame][], wedge: boolean, size: Vector3, offset: CFrame, color: Color3, material: Enum.Material): BasePart {
	const part = wedge ? new Instance("WedgePart") : new Instance("Part");
	inert(part);
	part.Size = size;
	part.Color = color;
	part.Material = material;
	part.Parent = model;
	parts.push([part, offset]);
	return part;
}

/** 3.2 studs long, nose towards -Z. */
function buildArrow(): { model: Model; parts: [BasePart, CFrame][]; trail: Trail } {
	const model = new Instance("Model");
	model.Name = "TowerArrow";
	const parts: [BasePart, CFrame][] = [];
	const shaft = arrowPart(model, parts, false, new Vector3(0.14, 0.14, 2.7), new CFrame(0, 0, 0.2), TIMBER, Enum.Material.Wood);
	// The head: two crossed pairs of wedges that meet in the point.
	for (let i = 0; i < 4; i++) {
		const offset = new CFrame(0, 0, -1.375).mul(CFrame.Angles(0, 0, (i * math.pi) / 2)).mul(new CFrame(0, 0.11, 0));
		arrowPart(model, parts, true, new Vector3(0.09, 0.22, 0.55), offset, STEEL, Enum.Material.Metal);
	}
	for (let i = 0; i < 3; i++) {
		const offset = CFrame.Angles(0, 0, (i * 2 * math.pi) / 3).mul(new CFrame(0, 0.22, 1.2));
		arrowPart(model, parts, true, new Vector3(0.05, 0.3, 0.65), offset, FLETCH, Enum.Material.Fabric);
	}
	const a0 = new Instance("Attachment");
	a0.Position = new Vector3(0, 0.12, 1.15);
	a0.Parent = shaft;
	const a1 = new Instance("Attachment");
	a1.Position = new Vector3(0, -0.12, 1.15);
	a1.Parent = shaft;
	const trail = new Instance("Trail");
	trail.Attachment0 = a0;
	trail.Attachment1 = a1;
	trail.Color = new ColorSequence(WARM);
	trail.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.45), new NumberSequenceKeypoint(1, 1)]);
	trail.Lifetime = 0.14;
	trail.LightEmission = 0.6;
	trail.FaceCamera = true;
	trail.Parent = shaft;
	return { model, parts, trail };
}

function place(a: Arrow): void {
	const frame = CFrame.lookAt(a.pos, a.pos.add(a.look));
	for (const [part, offset] of a.parts) part.CFrame = frame.mul(offset);
}

function fade(a: Arrow, now: number): void {
	a.phase = "fade";
	a.since = now;
	a.trail.Enabled = false;
}

/** Moves one arrow; false when it is done. */
function advance(a: Arrow, now: number): boolean {
	if (a.phase !== "fade" && (a.tower.Parent === undefined || a.root.Parent === undefined || rootOf(a.victimId) !== a.root)) fade(a, now);
	const passed = now - a.since;
	if (a.phase === "fade") {
		const t = passed / FADE_SECONDS;
		if (t >= 1) return false;
		for (const [part] of a.parts) part.Transparency = t;
		return true;
	}
	const before = a.pos;
	if (a.phase === "fly") {
		const t = math.min(passed / a.flight, 1);
		a.to = a.root.Position;
		const arc = math.min(2.5, a.to.sub(a.from).Magnitude * 0.07);
		a.pos = a.from.Lerp(a.to, t).add(new Vector3(0, arc * 4 * t * (1 - t), 0));
		if (t >= 1) {
			// Arrived but not (yet) confirmed as a hit: carry on past the thief into the ground beside them.
			const flat = new Vector3(a.look.X, 0, a.look.Z);
			const ahead = flat.Magnitude > 0.05 ? flat.Unit : new Vector3(0, 0, -1);
			const side = new Vector3(-ahead.Z, 0, ahead.X);
			a.from = a.pos;
			const ground = new Vector3(a.to.X, a.to.Y - feetDrop(a.root), a.to.Z).add(side.mul(2.2)).add(ahead.mul(1.2));
			// The arrow's middle stops short of the ground so that only the head is buried.
			a.to = ground.sub(ground.sub(a.from).Unit.mul(1.25));
			a.phase = "drop";
			a.since = now;
		}
	} else if (passed < DROP_SECONDS) {
		a.pos = a.from.Lerp(a.to, passed / DROP_SECONDS);
	} else {
		a.pos = a.to;
		a.trail.Enabled = false;
		if (passed >= DROP_SECONDS + STUCK_SECONDS) fade(a, now);
	}
	const moved = a.pos.sub(before);
	if (moved.Magnitude > 0.02) a.look = moved.Unit;
	place(a);
	return true;
}

function stepArrows(): void {
	const now = os.clock();
	for (let i = arrows.size() - 1; i >= 0; i--) {
		if (advance(arrows[i], now)) continue;
		arrows[i].model.Destroy();
		arrows.remove(i);
	}
	if (arrows.size() === 0) {
		stepping?.Disconnect();
		stepping = undefined;
	}
}

function muzzleOf(tower: Model): Vector3 | undefined {
	const muzzle = tower.FindFirstChild("Muzzle", true);
	if (muzzle?.IsA("Attachment")) return muzzle.WorldPosition;
	// Nothing streamed in yet: the pivot of an empty model means nothing.
	if (!tower.FindFirstChildWhichIsA("BasePart", true)) return undefined;
	return tower.GetPivot().Position.add(new Vector3(0, 12, 0));
}

function shoot(tower: Model, victimId: number, flight: number): void {
	const root = rootOf(victimId);
	const from = muzzleOf(tower);
	if (!root || !from) return;
	const { model, parts, trail } = buildArrow();
	const toward = root.Position.sub(from);
	const look = toward.Magnitude > 0.05 ? toward.Unit : new Vector3(0, -1, 0);
	const arrow: Arrow = { victimId, tower, root, model, parts, trail, phase: "fly", since: os.clock(), flight, from, to: root.Position, pos: from, look };
	place(arrow);
	model.Parent = folder;
	arrows.push(arrow);
	if (!stepping) stepping = RunService.RenderStepped.Connect(stepArrows);
	puff(from, { texture: SMOKE, color: DUST, count: 5, size: 0.6, speed: 5, life: 0.35 });
	soundAt("sunquan_volley", from, 1.25);
}

// ---------------------------------------------------------------- the hit and the slow

/** Victim id -> the mark on them now (a new hit replaces it). */
const slows = new Map<number, Instance[]>();

function clearSlow(userId: number): void {
	for (const item of slows.get(userId) ?? []) item.Destroy();
	slows.delete(userId);
}

/** A cold blue ring and motes at the feet, carried along by the character itself (no per-frame work). */
function slowMark(userId: number, root: BasePart): void {
	clearSlow(userId);
	const drop = feetDrop(root);
	const ring = new Instance("CylinderHandleAdornment");
	ring.Name = "TowerSlowRing";
	ring.Adornee = root;
	ring.CFrame = new CFrame(0, 0.35 - drop, 0).mul(CFrame.Angles(math.pi / 2, 0, 0));
	ring.Height = 0.06;
	ring.Radius = 2.1;
	ring.InnerRadius = 1.75;
	ring.Color3 = COLD;
	ring.Transparency = 0.45;
	ring.Parent = root;
	const spot = new Instance("Attachment");
	spot.Name = "TowerSlowSpot";
	spot.Position = new Vector3(0, 0.4 - drop, 0);
	spot.Parent = root;
	const motes = new Instance("ParticleEmitter");
	motes.Texture = SPARKLE;
	motes.Color = new ColorSequence(COLD);
	motes.LightEmission = 0.8;
	motes.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.45), new NumberSequenceKeypoint(1, 0)]);
	motes.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.25), new NumberSequenceKeypoint(1, 1)]);
	motes.Lifetime = new NumberRange(0.3, 0.55);
	motes.Speed = new NumberRange(0.5, 1.6);
	motes.SpreadAngle = new Vector2(75, 75);
	motes.Rate = 16;
	motes.Parent = spot;
	const mark = [ring, spot];
	slows.set(userId, mark);
	TweenService.Create(ring, new TweenInfo(TOWER.slowSeconds, Enum.EasingStyle.Quart, Enum.EasingDirection.In), { Transparency: 1 }).Play();
	task.delay(TOWER.slowSeconds, () => {
		if (slows.get(userId) === mark) clearSlow(userId);
	});
}

/** The server says the arrow struck. It may come a little before or after the arrow arrives here: feedback is given at once. */
function struck(userId: number): void {
	for (const a of arrows) {
		if (a.victimId !== userId || a.phase === "fade") continue;
		for (const [part] of a.parts) part.Transparency = 1;
		a.trail.Enabled = false;
		// Gone on the next step.
		a.phase = "fade";
		a.since = -math.huge;
	}
	const root = rootOf(userId);
	if (!root) return;
	const feet = root.Position.sub(new Vector3(0, feetDrop(root) - 0.2, 0));
	puff(root.Position.add(new Vector3(0, 0.8, 0)), { texture: SPARKLE, color: WARM, count: 10, size: 0.55, speed: 18, life: 0.28, fall: 30, glow: true });
	groundRing(feet, DUST, 3.2, 0.35);
	puff(feet, { texture: SMOKE, color: DUST, count: 6, size: 0.8, speed: 6, life: 0.45 });
	soundAt("sunquan_block", root.Position);
	slowMark(userId, root);
}

remotes.TowerShot.OnClientEvent.Connect((tower: unknown, victimId: unknown, flight: unknown) => {
	if (!typeIs(tower, "Instance") || !tower.IsA("Model") || !typeIs(victimId, "number") || !typeIs(flight, "number")) return;
	shoot(tower, victimId, math.clamp(flight, 0.05, 3));
});
remotes.StealHit.OnClientEvent.Connect((victimId: unknown, kind: unknown) => {
	if (typeIs(victimId, "number") && kind === "arrow") struck(victimId);
});

// ---------------------------------------------------------------- the tower itself

interface Bar {
	gui: BillboardGui;
	fill: Frame;
	white: Frame;
}

interface Tower {
	links: RBXScriptConnection[];
	hp: number;
	bar?: Bar;
	/** The collapse or the sparkle still to play once the Base is here. */
	news?: "fell" | "rose";
}

const towers = new Map<Instance, Tower>();
/** Owner id -> the state of their tower as this client saw it last. */
const lastStates = new Map<number, string>();

function baseOf(model: Instance): BasePart | undefined {
	const base = model.FindFirstChild("Base");
	return base?.IsA("BasePart") ? base : undefined;
}

const BAR_HEIGHT = TOWER_SIZE.Y / 2 + 2;
/** Near the tower its top is above a phone's screen: the bar then slides down the tower until it is in view. */
function keepBarInView(gui: BillboardGui, base: BasePart): void {
	const camera = Workspace.CurrentCamera;
	if (!camera) return;
	let height = BAR_HEIGHT;
	const margin = camera.ViewportSize.Y * 0.16;
	while (height > -4) {
		const [at] = camera.WorldToViewportPoint(base.Position.add(new Vector3(0, height, 0)));
		if (at.Z <= 0 || at.Y >= margin) break;
		height -= 0.5;
	}
	const old = gui.StudsOffsetWorldSpace.Y;
	if (math.abs(old - height) > 0.01) gui.StudsOffsetWorldSpace = new Vector3(0, old + (height - old) * 0.25, 0);
}

function makeBar(base: BasePart): Bar {
	const gui = new Instance("BillboardGui");
	gui.Name = "TowerHealth";
	gui.ResetOnSpawn = false;
	gui.Size = UDim2.fromScale(6.5, 1.8);
	gui.StudsOffsetWorldSpace = new Vector3(0, BAR_HEIGHT, 0);
	gui.MaxDistance = BAR_DISTANCE;
	gui.AlwaysOnTop = true;
	gui.LightInfluence = 0;
	gui.Adornee = base;
	const label = outlined(gui, "防禦塔", 14, UDim2.fromScale(1, 0.52), UDim2.fromScale(0, 0));
	label.TextScaled = true;
	const { rail, fill } = slimBar(gui, "Health", 0, WHITE);
	rail.Size = UDim2.fromScale(0.94, 0.34);
	rail.Position = UDim2.fromScale(0.03, 0.6);
	const line = rail.FindFirstChildOfClass("UIStroke");
	if (line) line.Color = OUTLINE;
	const shine = fill.FindFirstChildOfClass("UIGradient");
	if (shine) {
		shine.Rotation = 0;
		shine.Color = new ColorSequence(BAR_RED, GOLD);
	}
	const white = new Instance("Frame");
	white.Name = "Flash";
	white.BackgroundColor3 = WHITE;
	white.BackgroundTransparency = 1;
	white.BorderSizePixel = 0;
	white.Size = UDim2.fromScale(1, 1);
	white.ZIndex = 3;
	new Instance("UICorner", white).CornerRadius = new UDim(0.5, 0);
	white.Parent = rail;
	gui.Parent = playerGui;
	return { gui, fill, white };
}

/** Brings the bar and any pending news up to date with the model. */
function refresh(model: Instance): void {
	const tower = towers.get(model);
	if (!tower) return;
	const value = model.GetAttribute("TowerHp");
	const hp = typeIs(value, "number") ? value : 0;
	const lost = hp < tower.hp;
	tower.hp = hp;
	const base = baseOf(model);
	const shown = base !== undefined && model.GetAttribute("TowerState") === "whole" && hp < TOWER.hp;
	if (tower.bar && (!shown || tower.bar.gui.Adornee !== base)) {
		tower.bar.gui.Destroy();
		tower.bar = undefined;
	}
	if (!base) return;
	const share = math.clamp(hp / TOWER.hp, 0, 1);
	if (shown) {
		const fresh = tower.bar === undefined;
		const bar = tower.bar ?? makeBar(base);
		tower.bar = bar;
		// A new bar after a hit starts from full, so the loss is seen.
		if (fresh && !lost) bar.fill.Size = UDim2.fromScale(share, 1);
		TweenService.Create(bar.fill, new TweenInfo(0.25, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Size: UDim2.fromScale(share, 1) }).Play();
		if (lost) {
			bar.white.BackgroundTransparency = 0.1;
			TweenService.Create(bar.white, new TweenInfo(0.22), { BackgroundTransparency: 1 }).Play();
		}
	}
	const floor = base.Position.sub(new Vector3(0, base.Size.Y / 2, 0));
	if (lost && model.GetAttribute("TowerState") === "whole") woodChips(floor.add(new Vector3(0, 3.5, 0)));
	if (tower.news === "fell") {
		const area = new Vector3(TOWER_SIZE.X, 1, TOWER_SIZE.Z);
		puff(floor.add(new Vector3(0, 1, 0)), { texture: SMOKE, color: DUST, count: 26, size: 2.6, speed: 14, life: 1.3, area });
		puff(floor.add(new Vector3(0, 5, 0)), { texture: SMOKE, color: DUST, count: 14, size: 2, speed: 7, life: 1, fall: 8, area });
		groundRing(floor.add(new Vector3(0, 0.2, 0)), DUST, 9, 0.6);
		woodChips(floor.add(new Vector3(0, 6, 0)));
		woodChips(floor.add(new Vector3(0, 3, 0)));
		soundAt("sunce_crash", floor, 0.85);
		soundAt("simayi_land", floor, 0.8);
	} else if (tower.news === "rose") {
		const middle = floor.add(new Vector3(0, TOWER_SIZE.Y / 2, 0));
		puff(middle, { texture: SPARKLE, color: GOLD, count: 40, size: 0.8, speed: 7, life: 0.9, glow: true, area: TOWER_SIZE });
		groundRing(floor.add(new Vector3(0, 0.2, 0)), GOLD, 7, 0.6);
		soundAt("knock", floor, 1.1);
		soundAt("ready", floor);
	}
	tower.news = undefined;
}

function addTower(model: Instance): void {
	if (towers.has(model) || !model.IsA("Model")) return;
	const owner = model.GetAttribute("OwnerUserId");
	const state = model.GetAttribute("TowerState");
	const hp = model.GetAttribute("TowerHp");
	const tower: Tower = { links: [], hp: typeIs(hp, "number") ? hp : 0 };
	if (typeIs(owner, "number") && typeIs(state, "string")) {
		const before = lastStates.get(owner);
		if (state === "broken" && before === "whole") tower.news = "fell";
		else if (state === "whole" && (before === "site" || before === "broken")) tower.news = "rose";
		lastStates.set(owner, state);
	}
	towers.set(model, tower);
	const update = () => refresh(model);
	tower.links.push(model.GetAttributeChangedSignal("TowerHp").Connect(update));
	tower.links.push(model.ChildAdded.Connect(update));
	tower.links.push(model.ChildRemoved.Connect(update));
	update();
}

function removeTower(model: Instance): void {
	const tower = towers.get(model);
	if (!tower) return;
	for (const link of tower.links) link.Disconnect();
	tower.bar?.gui.Destroy();
	towers.delete(model);
}

if (game.GetService("UserInputService").TouchEnabled) {
	RunService.RenderStepped.Connect(() => {
		for (const [, tower] of towers) {
			const base = tower.bar?.gui.Adornee;
			if (tower.bar && base?.IsA("BasePart")) keepBarInView(tower.bar.gui, base);
		}
	});
}

// Loaded up front so the first arrow is not silent.
for (const key of ["sunquan_volley", "sunquan_block", "sunce_crash", "simayi_land", "knock", "ready"]) sfx.soundTemplate(key);
CollectionService.GetInstanceAddedSignal(TOWER_TAG).Connect(addTower);
CollectionService.GetInstanceRemovedSignal(TOWER_TAG).Connect(removeTower);
for (const model of CollectionService.GetTagged(TOWER_TAG)) addTower(model);
Players.PlayerRemoving.Connect((player) => {
	lastStates.delete(player.UserId);
	clearSlow(player.UserId);
});
