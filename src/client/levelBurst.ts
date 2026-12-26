import { LORD_MAX_LEVEL, lordCombatStats, newlyUnlockedMilestones, rankFor } from "shared/rank";
import { play } from "./sfx";
import { frame, text } from "./ui";

const tween = game.GetService("TweenService");
const debris = game.GetService("Debris");
const gold = Color3.fromRGB(255, 198, 68);
const center = new Vector2(0.5, 0.5);

function flare(root: BasePart) {
	const anchor = new Instance("Attachment");
	anchor.Name = "LordRise";
	anchor.Position = new Vector3(0, -2, 0);
	anchor.Parent = root;
	debris.AddItem(anchor, 1.8);
	const light = new Instance("PointLight");
	light.Color = gold;
	light.Range = 13;
	light.Brightness = 5;
	light.Parent = anchor;
	tween.Create(light, new TweenInfo(0.85), { Brightness: 0 }).Play();

	// Expanding concentric rings, independent of uploaded textures.
	for (const outer of [true, false]) {
		const plane = new Instance("Part");
		plane.Name = "AscensionRing";
		plane.Anchored = true;
		plane.CanCollide = plane.CanTouch = plane.CanQuery = false;
		plane.Transparency = 1;
		plane.Size = new Vector3(2, 0.05, 2);
		plane.CFrame = new CFrame(anchor.WorldPosition);
		plane.Parent = game.GetService("Workspace");
		debris.AddItem(plane, 1.25);
		const face = new Instance("SurfaceGui");
		face.Face = Enum.NormalId.Top;
		face.CanvasSize = new Vector2(512, 512);
		face.LightInfluence = 0;
		face.Brightness = 3;
		face.Parent = plane;
		const disk = frame(face, UDim2.fromScale(0.92, 0.92), UDim2.fromScale(0.04, 0.04), gold, 1);
		const corner = new Instance("UICorner");
		corner.CornerRadius = new UDim(0.5, 0);
		corner.Parent = disk;
		const stroke = new Instance("UIStroke");
		stroke.Color = outer ? gold : Color3.fromRGB(255, 248, 193);
		stroke.Thickness = outer ? 9 : 4;
		stroke.Parent = disk;
		const width = outer ? 16 : 11;
		tween.Create(plane, new TweenInfo(1.2, Enum.EasingStyle.Quart), {
			Size: new Vector3(width, 0.05, width), Position: anchor.WorldPosition.add(new Vector3(0, outer ? 0 : 5, 0)),
		}).Play();
		tween.Create(stroke, new TweenInfo(1.15, Enum.EasingStyle.Quad, Enum.EasingDirection.In), { Transparency: 1 }).Play();
	}
	const p = new Instance("ParticleEmitter");
	p.Enabled = false;
	p.LockedToPart = true;
	p.Texture = "rbxasset://textures/particles/sparkles_main.dds";
	p.Color = new ColorSequence(Color3.fromRGB(255, 249, 188), gold);
	p.LightEmission = 0.85;
	p.LightInfluence = 0;
	p.Lifetime = new NumberRange(0.95, 1.45);
	p.Speed = new NumberRange(6, 14);
	p.SpreadAngle = new Vector2(38, 38);
	p.RotSpeed = new NumberRange(-100, 100);
	p.Size = new NumberSequence(1.15, 0);
	p.Parent = anchor;
	p.Emit(85);
}

export function levelBurst(player: Player, level: number, beforeLevel?: number) {
	play("levelDrum");
	play("levelLow");
	task.delay(0.14, () => play("levelMid"));
	task.delay(0.28, () => play("levelHigh"));
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	if (root?.IsA("BasePart")) flare(root);

	const ui = player.FindFirstChildOfClass("PlayerGui");
	if (!ui) return;
	ui.FindFirstChild("LordLevelUp")?.Destroy();
	const screen = new Instance("ScreenGui");
	screen.Name = "LordLevelUp";
	screen.DisplayOrder = 15;
	screen.Parent = ui;
	const stats = lordCombatStats(level);
	const gained = newlyUnlockedMilestones(beforeLevel ?? math.max(1, level - 1), level);
	const hasMilestone = gained.size() > 0;
	const hpPct = math.round((stats.hpMult - 1) * 100);
	const atkPct = math.round((stats.attackMult - 1) * 100);
	const holdSeconds = hasMilestone ? 2.8 : 2.1;
	debris.AddItem(screen, holdSeconds + 0.5);
	const banner = new Instance("CanvasGroup");
	banner.AnchorPoint = center;
	banner.Position = UDim2.fromScale(0.5, 0.26);
	banner.Size = UDim2.fromScale(0.84, hasMilestone ? 0.24 : 0.2);
	banner.BackgroundTransparency = 1;
	banner.Parent = screen;
	const limit = new Instance("UISizeConstraint");
	limit.MaxSize = new Vector2(520, hasMilestone ? 126 : 98);
	limit.Parent = banner;
	const scale = new Instance("UIScale");
	scale.Scale = 0.35;
	scale.Parent = banner;
	tween.Create(scale, new TweenInfo(0.36, Enum.EasingStyle.Back), { Scale: 1 }).Play();
	for (const y of [0.5, 0.03, 0.97]) {
		const body = y === 0.5;
		const band = frame(banner, UDim2.fromScale(1, body ? 0.94 : 0.025), UDim2.fromScale(0.5, y),
			body ? Color3.fromRGB(64, 16, 16) : gold, body ? 0.08 : 0);
		band.AnchorPoint = center;
		const fade = new Instance("UIGradient");
		fade.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.25, 0),
			new NumberSequenceKeypoint(0.75, 0), new NumberSequenceKeypoint(1, 1)]);
		fade.Parent = band;
	}
	const rankName = rankFor(level).name;
	const title = text(banner, (level === LORD_MAX_LEVEL ? "主公滿級" : "Lv." + level + " 戰力提升！") + "  " + rankName,
		UDim2.fromScale(0.82, hasMilestone ? 0.36 : 0.46), UDim2.fromScale(0.5, hasMilestone ? 0.25 : 0.33), center);
	title.TextColor3 = gold;
	const boostLine = string.format("血量 +%d%% ・ 攻擊 +%d%%   ◆   血量全滿・大招就緒", hpPct, atkPct);
	text(banner, boostLine, UDim2.fromScale(0.84, hasMilestone ? 0.22 : 0.26), UDim2.fromScale(0.5, hasMilestone ? 0.56 : 0.74), center);
	if (hasMilestone) {
		const unlockText = gained.map((m) => "解鎖【" + m.rankName + "】被動：" + m.label + "！").join(" ");
		const badge = text(banner, unlockText, UDim2.fromScale(0.88, 0.24), UDim2.fromScale(0.5, 0.82), center);
		badge.TextColor3 = Color3.fromRGB(130, 255, 198);
	}
	task.delay(holdSeconds, () => {
		if (screen.Parent) tween.Create(banner, new TweenInfo(0.38), { GroupTransparency: 1, Position: UDim2.fromScale(0.5, 0.19) }).Play();
	});
}
