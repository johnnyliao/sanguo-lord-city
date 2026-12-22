import { CAPTURE, odds, type CaptureOffer } from "shared/captureRules";
import { mutationDef } from "shared/mutationRules";
import { RAW_CHARACTERS } from "shared/combat/data";
import { getCityRemotes } from "shared/cityNet";
import { setBanter } from "shared/banter";
import { buildLook, type LookHandle } from "./mutationLooks";
import { play, soundTemplate } from "./sfx";
import { bindArms, bind } from "./escortPose";
import { outlined, toy, TOY, YELLOW } from "./hudArt";
import { button, text } from "./ui";

const player = game.GetService("Players").LocalPlayer;
const storage = game.GetService("ReplicatedStorage");
const world = game.GetService("Workspace");
const run = game.GetService("RunService");
const remote = getCityRemotes().Capture;
const link = storage.WaitForChild("ChainLink") as BasePart;
const rigs = storage.WaitForChild("CaptureRigs");
const tau = math.pi * 2;
const gold = Color3.fromRGB(255, 193, 69);
const gui = new Instance("ScreenGui");
gui.Name = "CaptureShow";
gui.DisplayOrder = 27;
gui.ResetOnSpawn = false;
gui.Parent = player.WaitForChild("PlayerGui");
const caption = text(gui, "", UDim2.fromScale(0.72, 0.073), UDim2.fromScale(0.14, 0.67));
caption.TextColor3 = gold;
soundTemplate("chain");

function inert(part: BasePart) {
	part.CanCollide = part.CanQuery = part.CanTouch = false;
	part.CastShadow = false;
}

function glow(parent: Instance, size: Vector3, cf: CFrame, color = gold) {
	const part = new Instance("Part");
	part.Anchored = true;
	inert(part);
	part.Material = Enum.Material.Neon;
	part.Size = size;
	part.Color = color;
	part.CFrame = cf;
	part.Parent = parent;
	return part;
}

function seal(parent: Instance, ground: Vector3) {
	const ring = new Instance("Model");
	ring.Parent = parent;
	ring.WorldPivot = new CFrame(ground);
	for (let i = 0; i < 48; i++) {
		const angle = CFrame.Angles(0, i * tau / 48, 0);
		const axis = new CFrame(ground).mul(angle);
		glow(ring, new Vector3(0.445, 0.04, 0.055), axis.mul(new CFrame(0, 0, 3.3))).Transparency = 0.25;
		if (i % 2 === 0) glow(ring, new Vector3(0.09, 0.05, i % 6 === 0 ? 0.6 : 0.2), axis.mul(new CFrame(0, 0, 2.96)));
		if (i % 6 === 0) glow(ring, new Vector3(0.32, 0.06, 0.32), axis.mul(new CFrame(0, 0, 3.3)).mul(CFrame.Angles(0, tau / 8, 0)));
	}
	return ring;
}

// Sample by arc length so the narrow ends of a broad shoulder ellipse don't bunch up.
function spiral(model: Model, torso: BasePart) {
	const left = model.FindFirstChild("LeftUpperArm") as BasePart;
	const right = model.FindFirstChild("RightUpperArm") as BasePart;
	const a = torso.CFrame.PointToObjectSpace(left.Position);
	const b = torso.CFrame.PointToObjectSpace(right.Position);
	const rx = (math.abs(a.X - b.X) + math.max(left.Size.X, right.Size.X)) / 2 + 0.1;
	const rz = math.max(torso.Size.Z, left.Size.Z, right.Size.Z) / 2 + 0.23;
	// Avatar torso origins differ. Bind from the belt to the upper arms, below the chin.
	const head = model.FindFirstChild("Head") as BasePart;
	const chin = torso.CFrame.PointToObjectSpace(head.Position).Y - head.Size.Y / 2;
	const top = math.min(chin - link.Size.X / 2, (a.Y + b.Y) / 2 + 0.52);
	const points = new Array<Vector3>();
	let last = Vector3.zero;
	let remaining = 0;
	for (let i = 0; i <= 240; i++) {
		const u = i / 240;
		const angle = u * tau * 3;
		const point = new Vector3((a.X + b.X) / 2 + rx * math.sin(angle), top - (1 - u) * 1.55, -rz * math.cos(angle));
		if (i > 0) remaining -= point.sub(last).Magnitude;
		if (remaining <= 0) {
			points.push(point);
			remaining += 0.81;
		}
		last = point;
	}
	points.push(last);
	return points;
}

function chainPart(parent: Instance) {
	const part = link.Clone();
	part.Anchored = true;
	inert(part);
	part.Parent = parent;
	return part;
}

function lay(part: BasePart, a: Vector3, b: Vector3, i: number) {
	const delta = b.sub(a);
	if (delta.Magnitude < 0.01) return;
	const y = delta.Unit;
	const x = y.Cross(math.abs(y.Y) > 0.95 ? Vector3.xAxis : Vector3.yAxis).Unit;
	part.CFrame = CFrame.fromMatrix(a.Lerp(b, 0.5), x, y).mul(CFrame.Angles(0, i % 2 === 0 ? 0.28 : 1.42, 0));
}

const waiting = new Map<string, { rig: Model; prompt: ProximityPrompt; cleanup: () => void }>();
function offer(b: CaptureOffer, failures: number, cooldown: number) {
	const template = rigs.WaitForChild(b.charId, 5) as Model | undefined;
	if (!template || b.expires <= world.GetServerTimeNow()) return;
	const rig = template.Clone();
	rig.Name = "WeakGeneral";
	rig.SetAttribute("CharId", b.charId);
	const root = rig.FindFirstChild("HumanoidRootPart") as BasePart;
	root.Anchored = true;
	root.PivotOffset = CFrame.identity;
	rig.PrimaryPart = root;
	for (const p of rig.GetDescendants()) if (p.IsA("BasePart")) inert(p);
	const hum = rig.FindFirstChildOfClass("Humanoid")!;
	hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
	hum.EvaluateStateMachine = false;
	const origin = player.Character?.GetPivot().Position ?? b.position;
	const face = origin.sub(b.position).mul(new Vector3(1, 0, 1));
	const base = CFrame.lookAt(b.position, b.position.add(face.Magnitude > 0.1 ? face : Vector3.zAxis));
	rig.PivotTo(base);
	rig.Parent = world;
	setBanter(rig, b.charId, "weak");
	const prompt = new Instance("ProximityPrompt");
	prompt.RequiresLineOfSight = false;
	prompt.MaxActivationDistance = CAPTURE.range;
	prompt.ActionText = "捕捉";
	prompt.Style = Enum.ProximityPromptStyle.Custom;
	prompt.Parent = root;
	const glow = new Instance("Highlight");
	glow.FillColor = gold;
	glow.OutlineColor = gold;
	glow.DepthMode = Enum.HighlightDepthMode.Occluded;
	glow.Parent = rig;
	const info = odds[b.rarity];
	const name = RAW_CHARACTERS.find((d) => d.id === b.charId)?.name ?? b.charId;
	const rate = failures + 1 >= info.guarantee ? 100 : info.percent;
	const meter = info.guarantee > 1 ? `　保底 ${failures}/${info.guarantee}` : "";
	const waist = rig.FindFirstChild("Waist", true) as Motor6D | AnimationConstraint | undefined;
	const rest = waist?.Transform;
	let seconds = -1;
	const marker = new Instance("BillboardGui");
	marker.Size = UDim2.fromOffset(232, 34);
	marker.StudsOffsetWorldSpace = new Vector3(0, 4.1, 0);
	marker.AlwaysOnTop = true;
	marker.MaxDistance = 160;
	marker.Parent = root;
	const label = text(marker, "", UDim2.fromScale(1, 1), UDim2.fromScale(0, 0));
	label.TextColor3 = gold;
	const action = button(gui, "", UDim2.fromOffset(188, 52), UDim2.fromScale(0.5, 0.7), TOY.green);
	action.AnchorPoint = new Vector2(0.5, 0);
	action.Visible = false;
	toy(action, TOY.green, new UDim(0, 18));
	const words = outlined(action, "", 22, new UDim2(1, 0, 1, -6), UDim2.fromOffset(0, 0));
	const small = outlined(action, "", 17, new UDim2(1, 120, 0, 20), new UDim2(0, -60, 0, -26), YELLOW);
	const input = game.GetService("UserInputService");
	const key = input.TouchEnabled ? "" : input.GamepadEnabled ? "X　" : "E　";
	action.Activated.Connect(() => remote.FireServer(b.id));
	const idle = run.PreSimulation.Connect(() => {
		bindArms(rig);
		const t = os.clock();
		glow.FillTransparency = 0.86 + 0.08 * math.sin(4 * t);
		if (waist && rest) waist.Transform = rest.mul(CFrame.Angles(-0.32 + 0.05 * math.sin(3 * t), 0, 0));
		const left = math.ceil(b.expires - world.GetServerTimeNow());
		const near = (player.Character?.GetPivot().Position.sub(root.Position).Magnitude ?? 100) <= CAPTURE.range;
		action.Visible = near && !player.GetAttribute("Capturing");
		if (action.Visible) {
			// Always clear of the item slots, which sit at different heights on phones and computers.
			const items = gui.Parent?.FindFirstChild("InventoryGui")?.FindFirstChild("QuickSlots");
			const height = gui.AbsoluteSize.Y;
			const top = items?.IsA("GuiObject") ? items.AbsolutePosition.Y - gui.AbsolutePosition.Y : height;
			action.Position = new UDim2(0.5, 0, 0, math.min(height * 0.7, top - action.AbsoluteSize.Y - 8));
		}
		marker.Enabled = !near;
		if (left === seconds) return;
		seconds = left;
		if (left <= 0) {
			idle.Disconnect();
			action.Destroy();
			rig.Destroy();
			waiting.delete(b.id);
			return;
		}
		label.Text = `${info.label}・${name}（虛弱）　${left} 秒`;

		words.Text = b.rarity === "legendary" && cooldown > os.time() ? "傳說冷卻中" : `${key}捕捉　${rate}%`;
		small.Text = `${name}　${left} 秒${meter}`;
	});
	prompt.Triggered.Connect(() => remote.FireServer(b.id));
	waiting.set(b.id, { rig, prompt, cleanup: () => {
		idle.Disconnect();
		action.Destroy();
		glow.Destroy();
		marker.Destroy();
		prompt.Destroy();
		if (waist && rest) waist.Transform = rest;
	} });
}

function animate(b: CaptureOffer, failures: number, mutation: string) {
	const item = waiting.get(b.id);
	const camera = world.CurrentCamera;
	if (!item || !camera) return;
	waiting.delete(b.id);
	item.cleanup();
	const rig = item.rig;
	const torso = rig.FindFirstChild("UpperTorso") as BasePart;
	const root = rig.FindFirstChild("HumanoidRootPart") as BasePart;
	const hum = rig.FindFirstChildOfClass("Humanoid")!;
	const floor = new RaycastParams();
	floor.FilterDescendantsInstances = [rig, ...(player.Character ? [player.Character] : [])];
	floor.RespectCanCollide = true;
	const ground = world.Raycast(root.Position, new Vector3(0, -8, 0), floor)?.Position.add(Vector3.yAxis.mul(0.08))
		?? root.Position.sub(Vector3.yAxis.mul(hum.HipHeight + root.Size.Y / 2 - 0.09));
	const previous = camera.CFrame;
	const mode = camera.CameraType;
	const fov = camera.FieldOfView;
	const hand = player.Character?.FindFirstChild("RightHand") as BasePart | undefined;
	const target = root.Position.add(new Vector3(0, 0.3, 0));
	const dir = (player.Character?.GetPivot().Position ?? previous.Position).sub(target).mul(new Vector3(1, 0, 1));
	const view = CFrame.lookAt(target, target.add(dir.Magnitude > 0.1 ? dir : Vector3.zAxis)).mul(CFrame.Angles(0, 1.08, 0));
	const base = view.mul(new CFrame(0, -0.3, 0));
	rig.PivotTo(base);
	const hidden = new Map<BasePart, number>();
	if (dir.Magnitude < 3.6 && player.Character) {
		for (const piece of player.Character.GetDescendants()) if (piece.IsA("BasePart")) {
			hidden.set(piece, piece.LocalTransparencyModifier);
			piece.LocalTransparencyModifier = 1;
		}
	}
	const stage = new Instance("Folder");
	stage.Name = "Binding";
	stage.Parent = world;
	const ring = seal(stage, ground);
	const path = spiral(rig, torso);
	const links = new Array<BasePart>();
	const lead = new Array<BasePart>();
	const success = mutation !== "";
	const accent = success ? mutationDef(mutation).badge : undefined;
	const color = accent ? Color3.fromRGB(...accent) : success ? gold : Color3.fromRGB(255, 103, 63);
	const started = os.clock();
	setBanter(rig, b.charId, "bound");
	const pose = run.PreSimulation.Connect(() => {
		bindArms(rig);
		const actor = player.Character;
		const elapsed = os.clock() - started;
		if (actor && elapsed < 2) {
			const axes = actor.GetPivot().Rotation;
			const pitch = math.min(1, elapsed / 0.17) * (1.25 + 0.38 * math.sin(math.min(1, elapsed / 0.45) * math.pi));
			bind(actor, "RightShoulder", axes.mul(CFrame.Angles(pitch, 0, 0)).mul(axes.Inverse()));
		}
	});
	let look: LookHandle | undefined;
	let pulse = -1;
	let revealed = false;
	let finished = false;
	const finish = () => {
		if (finished) return;
		finished = true;
		pose.Disconnect();
		for (const [part, value] of hidden) if (part.Parent) part.LocalTransparencyModifier = value;
		run.UnbindFromRenderStep("CaptureScene");
		gui.SetAttribute("Playing", false);
		camera.CameraType = mode;
		camera.FieldOfView = fov;
		camera.CFrame = previous;
		caption.Text = "";
		look?.destroy();
		stage.Destroy();
		rig.Destroy();
	};
	task.delay(CAPTURE.duration + 0.1, finish);
	gui.SetAttribute("Playing", true);
	camera.CameraType = Enum.CameraType.Scriptable;
	play("swing_whip");
	play("chain");
	caption.Text = "鎖鏈封印";
	caption.TextColor3 = gold;
	run.BindToRenderStep("CaptureScene", Enum.RenderPriority.Camera.Value + 1, () => {
		const t = os.clock() - started;
		if (t >= CAPTURE.duration || !rig.Parent) return finish();
		const wrap = math.clamp((t - 0.18) / 0.8, 0, 1);
		const beat = math.floor((t - 1) * 3);
		const phase = math.clamp((t - 1) * 3 - beat, 0, 1);
		const force = t >= 1 && t < 2 ? math.sin(phase * math.pi) * (beat === 1 ? -1 : 1) : 0;
		const burst = math.max(0, t - 2);
		if (beat >= 0 && beat < 3 && beat !== pulse) {
			pulse = beat;
			play("chain");
			caption.Text = ["掙扎　◆ ◇ ◇", "掙扎　◆ ◆ ◇", "掙扎　◆ ◆ ◆"][beat];
		}
		const focus = target.add(new Vector3(0, 0.065 * force * math.sin(t * 86), 0));
		const eye = view.PointToWorldSpace(new Vector3(-2.6 + 3.8 * wrap + force * 0.13, 1.65, -12 + wrap * 1.6 - burst * 0.6));
		camera.CFrame = CFrame.lookAt(eye, focus);
		camera.FieldOfView = 47 - 4 * wrap + 3 * math.abs(force) + 5 * burst;
		rig.PivotTo(base.mul(new CFrame(0, math.abs(force) * 0.18, 0)).mul(CFrame.Angles(-0.12 * (1 - wrap), force * 0.32, force * 0.14)));
		ring.PivotTo(new CFrame(ground).mul(CFrame.Angles(0, t * 1.4, 0)));
		if (t < 2) {
			const cf = torso.CFrame;
			const start = hand?.Position ?? player.Character?.GetPivot().Position ?? target;
			const tip = start.Lerp(cf.PointToWorldSpace(path[0]), math.min(1, t / 0.18));
			const n = math.ceil(tip.sub(start).Magnitude / 0.82);
			while (lead.size() < n) lead.push(chainPart(stage));
			while (lead.size() > n) lead.pop()?.Destroy();
			const at = (u: number) => start.Lerp(tip, u).sub(Vector3.yAxis.mul((0.45 + force * 0.28) * math.sin(math.pi * u)));
			for (let i = 0; i < n; i++) lay(lead[i], at(i / n), at((i + 1) / n), i);
			const count = math.floor((path.size() - 1) * wrap);
			while (links.size() < count) links.push(chainPart(stage));
			for (let i = 0; i < count; i++) lay(links[i], cf.PointToWorldSpace(path[i]), cf.PointToWorldSpace(path[i + 1]), i);
			return;
		}
		if (!revealed) {
			revealed = true;
			setBanter(rig, b.charId, success ? "caught" : "escaped");
			for (const part of lead) part.Destroy();
			caption.TextColor3 = color;
			caption.Text = success ? `收服成功・${mutationDef(mutation).name}` : `掙脫了！　保底 ${failures}/${odds[b.rarity].guarantee}`;
			play(success ? "zhugeliang_hit" : "hit_whip");
			if (success) {
				for (const part of links) part.Destroy();
				for (let i = 0; i < 16; i++) {
					const pos = new CFrame(ground).mul(CFrame.Angles(0, tau * i / 16, 0)).mul(new CFrame(0, 0, 2.65));
					const ray = glow(stage, new Vector3(i % 2 === 0 ? 0.31 : 0.08, 0.1, 0.08), pos, color);
					game.GetService("TweenService").Create(ray, new TweenInfo(0.62), {
						CFrame: pos.add(Vector3.yAxis.mul(8)), Size: new Vector3(0.04, 16, 0.04), Transparency: 1,
					}).Play();
				}
				look = buildLook(mutation, rig);
				look?.setFull(true);
			} else {
				const smoke = new Instance("ParticleEmitter");
				smoke.Texture = "rbxasset://textures/particles/smoke_main.dds";
				smoke.Color = new ColorSequence(Color3.fromRGB(87, 78, 95), Color3.fromRGB(202, 188, 175));
				smoke.Rate = 0;
				smoke.Lifetime = new NumberRange(0.45, 0.85);
				smoke.Speed = new NumberRange(2, 5);
				smoke.SpreadAngle = new Vector2(160, 160);
				smoke.Size = new NumberSequence(1, 4);
				smoke.Transparency = new NumberSequence(0.35, 1);
				smoke.Parent = torso;
				smoke.Emit(36);
			}
		}
		look?.step(os.clock());
		if (!success) {
			for (const [i, part] of ipairs(links)) {
				const angle = i * 2.4;
				part.CFrame = new CFrame(target.add(new Vector3(math.sin(angle) * (2 + burst * 6), (i % 5) * 0.43 + 3 * burst - 13 * burst ** 2, math.cos(angle) * (1 + burst * 5)))).mul(CFrame.Angles(angle, burst * 12, angle));
				part.Transparency = math.min(1, burst * 1.9);
			}
			for (const p of rig.GetDescendants()) if (p.IsA("BasePart")) p.LocalTransparencyModifier = math.min(1, burst * 3);
		}
	});
}

remote.OnClientEvent.Connect((action: string, b: CaptureOffer, count: number, value: number | string) => {
	if (action === "offer") {
		play("equip");
		offer(b, count, value as number);
	}
	else animate(b, count, value as string);
});
