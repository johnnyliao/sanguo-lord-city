// 必殺技「按住瞄準」：短按照原本邏輯直接施放；按住（手機按住必殺鈕、PC 按住 L／手把 Y）超過 TAP_TIME 或拖出死區後，
// 地上顯示與伺服器判定完全相同的範圍預覽（劍：以自己為圓心的圓；槍：前方 LANCE_AHEAD 的落點圓＋方向線；扇：前方長條）。
// 手機按住時拖曳同一根手指＝小型瞄準搖桿（映射到鏡頭水平面）；PC 以鏡頭水平朝向瞄準（硬鎖且鏡頭沒轉時瞄準鎖定目標）。
// 取消：手機拖到「✕ 拖此取消」區放開；PC 按 Esc、手把按 B。右鍵是 Roblox 轉鏡頭的鍵，不用來取消，瞄準時才能轉鏡頭。放開施放時把預覽的方向直接交給 doUltimate，落點與預覽一致。
// 預覽零件只建立一次、重複使用（Anchored、不可碰撞、不可查詢、不可觸碰、不投影）。
import { flatDir, ULTIMATES } from "shared/fieldCombat";
import { LANCE_AHEAD } from "shared/thunderLances";
import { BEAM_LOCK } from "shared/chargedBeam";
import { IN_DUNGEON } from "shared/dungeonNet";
import type { LordWeapon } from "shared/net";
import { aimSteers, hardLockDirection } from "./fieldAim";
import { cancelPlace, controlSizes } from "./hudLayout";
import { TOY } from "./hudArt";
import { startUltimateCharge, stopUltimateCharge } from "./combatSfx";

const player = game.GetService("Players").LocalPlayer;
const input = game.GetService("UserInputService");
const run = game.GetService("RunService");
const world = game.GetService("Workspace");

/** 放開得比這快、且沒拖出死區＝短按，照原本邏輯施放。 */
const TAP_TIME = 0.16;
/** 手機拖曳死區（像素）：超過才算開始手動瞄準。 */
const DRAG_DEADZONE = 14;
/** 手機拖曳到這個距離（像素）時方向完全跟著手指；之後再遠也只看方向。 */
/** PC 硬鎖中：鏡頭水平朝向轉超過約 4° 才改用鏡頭瞄準。 */
const CAM_MOVE_COS = math.cos(math.rad(4));
const STEP = "UltimateAimPreview";
const FACE_STEP = "UltimateAimFacing";
/** 放在 Root 上，讓鎖定系統（fieldAim）在扇光束期間不要轉身體。 */
const FACE_MARK = "UltimateAimFacing";
const PREVIEW_FOLDER = "UltimateAimPreview";

const GOLD = Color3.fromRGB(255, 206, 84);
const GOLD_BRIGHT = Color3.fromRGB(255, 240, 170);
const FILL = Color3.fromRGB(255, 196, 70);
const RED = Color3.fromRGB(255, 64, 56);
const RED_BRIGHT = Color3.fromRGB(255, 150, 140);
const RED_FILL = Color3.fromRGB(230, 50, 44);

export interface UltimateAimOptions {
	gui: ScreenGui;
	button: TextButton;
	action: InputAction;
	weapon: () => LordWeapon;
	/** 必殺現在是否可用（冷卻結束、活著）。冷卻中或死亡時按住不顯示預覽，放開交回原本邏輯處理。 */
	ready: () => boolean;
	/** 施放必殺；aimed 有值＝照預覽方向施放，undefined＝短按，沿用原本的面向／鎖定邏輯。 */
	cast: (aimed?: Vector3) => void;
}

type Source = "touch" | "key" | "mouse";
type Mode = "idle" | "pending" | "aiming";

// ---------- 預覽零件（只建立一次） ----------

function flatPart(name: string, parent: Instance): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Anchored = true;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.CastShadow = false;
	p.Transparency = 1;
	p.Material = Enum.Material.SmoothPlastic;
	p.Size = new Vector3(1, 0.05, 1);
	p.Parent = parent;
	return p;
}

function surface(part: Part): SurfaceGui {
	const s = new Instance("SurfaceGui");
	s.Face = Enum.NormalId.Top;
	s.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud;
	s.PixelsPerStud = 12;
	s.LightInfluence = 0;
	s.AlwaysOnTop = false;
	s.Enabled = false;
	s.Parent = part;
	return s;
}

/** 圓：半透明填色＋亮邊。 */
function circleGui(part: Part): { gui: SurfaceGui; fill: Frame; edge: UIStroke } {
	const gui = surface(part);
	const fill = new Instance("Frame");
	fill.AnchorPoint = new Vector2(0.5, 0.5);
	fill.Position = UDim2.fromScale(0.5, 0.5);
	fill.Size = UDim2.fromScale(1, 1);
	fill.BackgroundColor3 = FILL;
	fill.BackgroundTransparency = 0.72;
	fill.BorderSizePixel = 0;
	new Instance("UICorner", fill).CornerRadius = new UDim(0.5, 0);
	const edge = new Instance("UIStroke", fill);
	edge.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	edge.Thickness = 6;
	edge.Color = GOLD_BRIGHT;
	edge.Transparency = 0;
	fill.Parent = gui;
	return { gui, fill, edge };
}

const folder = new Instance("Folder");
folder.Name = PREVIEW_FOLDER;

const discPart = flatPart("Disc", folder);
const disc = circleGui(discPart);
/** 槍：圓心的小亮點，落點一眼可見。 */
const discDot = new Instance("Frame");
discDot.AnchorPoint = new Vector2(0.5, 0.5);
discDot.Position = UDim2.fromScale(0.5, 0.5);
discDot.Size = UDim2.fromScale(0.08, 0.08);
discDot.BackgroundColor3 = GOLD_BRIGHT;
discDot.BackgroundTransparency = 0.1;
discDot.BorderSizePixel = 0;
new Instance("UICorner", discDot).CornerRadius = new UDim(0.5, 0);
discDot.Parent = disc.fill;

/** 槍：從主公到落點圓的方向線。 */
const linePart = flatPart("DirLine", folder);
linePart.Material = Enum.Material.Neon;
linePart.Transparency = 1;

/** 扇：前方長條＋亮前緣＋箭頭。 */
const beamPart = flatPart("Beam", folder);
const beamGui = surface(beamPart);
const beamFill = new Instance("Frame");
beamFill.Size = UDim2.fromScale(1, 1);
beamFill.BackgroundColor3 = FILL;
beamFill.BackgroundTransparency = 0.74;
beamFill.BorderSizePixel = 0;
const beamEdge = new Instance("UIStroke", beamFill);
beamEdge.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
beamEdge.Thickness = 4;
beamEdge.Color = GOLD;
beamFill.Parent = beamGui;
/** 前緣：SurfaceGui Top 面的上方（-Z，也就是零件的 LookVector）是長條遠端。 */
const beamFront = new Instance("Frame");
beamFront.Size = new UDim2(1, 0, 0, 8);
beamFront.BackgroundColor3 = GOLD_BRIGHT;
beamFront.BorderSizePixel = 0;
beamFront.Parent = beamFill;
const beamArrow = new Instance("TextLabel");
beamArrow.AnchorPoint = new Vector2(0.5, 0);
beamArrow.Position = new UDim2(0.5, 0, 0, 10);
beamArrow.Size = new UDim2(0, 90, 0, 70);
beamArrow.BackgroundTransparency = 1;
beamArrow.Font = Enum.Font.GothamBlack;
beamArrow.TextScaled = true;
beamArrow.Text = "▲";
beamArrow.TextColor3 = GOLD_BRIGHT;
beamArrow.TextTransparency = 0.1;
beamArrow.Parent = beamFill;
/** 長條中央的方向細線。 */
const beamMid = new Instance("Frame");
beamMid.AnchorPoint = new Vector2(0.5, 0);
beamMid.Position = new UDim2(0.5, 0, 0, 84);
beamMid.Size = new UDim2(0, 4, 1, -96);
beamMid.BackgroundColor3 = GOLD_BRIGHT;
beamMid.BackgroundTransparency = 0.35;
beamMid.BorderSizePixel = 0;
beamMid.Parent = beamFill;

function hidePreview(): void {
	disc.gui.Enabled = false;
	beamGui.Enabled = false;
	linePart.Transparency = 1;
	if (folder.Parent) folder.Parent = undefined;
}

const rayParams = new RaycastParams();
rayParams.FilterType = Enum.RaycastFilterType.Exclude;
rayParams.RespectCanCollide = true;

/** 地面高度：從身體往下打射線（略過角色、預覽本身，以及任何活著的角色：敵人、其他玩家、武將，免得預覽跳到頭上）；打不到就用腳底高度。 */
function groundY(root: BasePart, hum: Humanoid, at: Vector3): number {
	const character = root.Parent;
	const skip: Instance[] = character ? [character, folder] : [folder];
	rayParams.FilterDescendantsInstances = skip;
	const from = new Vector3(at.X, root.Position.Y + 3, at.Z);
	for (let i = 0; i < 6; i++) {
		const hit = world.Raycast(from, new Vector3(0, -60, 0), rayParams);
		if (!hit) break;
		const model = hit.Instance.FindFirstAncestorOfClass("Model");
		if (!model?.FindFirstChildOfClass("Humanoid")) return hit.Position.Y;
		skip.push(model);
		rayParams.FilterDescendantsInstances = skip;
	}
	return root.Position.Y - (hum.HipHeight + root.Size.Y / 2);
}

function tintPreview(cancel: boolean): void {
	const edge = cancel ? RED_BRIGHT : GOLD_BRIGHT;
	disc.fill.BackgroundColor3 = cancel ? RED_FILL : FILL;
	disc.edge.Color = edge;
	discDot.BackgroundColor3 = edge;
	linePart.Color = cancel ? RED : GOLD;
	beamFill.BackgroundColor3 = cancel ? RED_FILL : FILL;
	beamEdge.Color = cancel ? RED_BRIGHT : GOLD;
	beamFront.BackgroundColor3 = edge;
	beamArrow.TextColor3 = edge;
	beamMid.BackgroundColor3 = edge;
}

/** 把預覽平放在地面上。 */
function drawPreview(weapon: LordWeapon, root: BasePart, hum: Humanoid, dir: Vector3, cancel: boolean): void {
	if (folder.Parent !== world) folder.Parent = world;
	tintPreview(cancel);
	const pos = root.Position;
	const lift = 0.12;
	disc.gui.Enabled = weapon !== "fan";
	beamGui.Enabled = weapon === "fan";
	linePart.Transparency = weapon === "spear" ? 0.15 : 1;
	if (weapon === "sword" || weapon === "spear") {
		const radius = ULTIMATES[weapon].radius;
		const center = weapon === "spear" ? pos.add(dir.mul(LANCE_AHEAD)) : pos;
		const y = groundY(root, hum, center) + lift;
		discPart.Size = new Vector3(radius * 2, 0.05, radius * 2);
		discPart.CFrame = new CFrame(center.X, y, center.Z);
		discDot.Visible = weapon === "spear";
		if (weapon === "spear") {
			const from = pos.add(dir.mul(1.5));
			const to = center.sub(dir.mul(radius));
			const len = math.max(0.5, to.sub(from).Magnitude);
			const mid = from.add(to).div(2);
			const ly = groundY(root, hum, mid) + lift + 0.03;
			linePart.Size = new Vector3(0.45, 0.06, len);
			linePart.CFrame = CFrame.lookAt(new Vector3(mid.X, ly, mid.Z), new Vector3(mid.X, ly, mid.Z).add(dir));
		}
	} else {
		const length = ULTIMATES.fan.length;
		const center = pos.add(dir.mul(length / 2));
		const y = groundY(root, hum, center) + lift;
		beamPart.Size = new Vector3(ULTIMATES.fan.width, 0.05, length);
		const at = new Vector3(center.X, y, center.Z);
		beamPart.CFrame = CFrame.lookAt(at, at.add(dir));
	}
}

// ---------- 施放後保持面向（扇的光束、槍的演出跟身體面向走時，確保與預覽一致） ----------

let faceConn: RBXScriptConnection | undefined;
let faceHum: Humanoid | undefined;
let faceMark: Instance | undefined;

function stopFacing(): void {
	faceConn?.Disconnect();
	faceConn = undefined;
	run.UnbindFromRenderStep(FACE_STEP);
	faceMark?.Destroy();
	faceMark = undefined;
	// 不還原成開始時記下的值：鎖定可能在光束途中解除（目標死亡）或開始，記下來的值會讓 AutoRotate 一直關著或跟鎖定打架。
	// 跟閃避一樣只看鎖定現在是否接管面向；閃避中則交給閃避結束時還原。
	if (faceHum && faceHum.Parent && !faceHum.RootPart?.FindFirstChild("DodgeDash")) faceHum.AutoRotate = !aimSteers(faceHum);
	faceHum = undefined;
}

/**
 * 讓主公面向 dir 並維持 seconds 秒。鎖定系統在 PreSimulation 轉身體，所以在之後的 RenderStep 再寫回面向，
 * 伺服器看到的身體面向（扇光束每一跳都以它判定）就會是預覽方向。
 */
export function holdUltimateFacing(root: BasePart, dir: Vector3, seconds: number): void {
	stopFacing();
	const hum = root.Parent?.FindFirstChildOfClass("Humanoid");
	if (!hum) return;
	faceHum = hum;
	hum.AutoRotate = false;
	const mark = new Instance("BoolValue");
	mark.Name = FACE_MARK;
	mark.Parent = root;
	faceMark = mark;
	const faceUntil = os.clock() + seconds;
	const apply = () => {
		if (os.clock() >= faceUntil || root.Parent !== player.Character || hum.Health <= 0 || root.FindFirstChild("DodgeDash")) {
			stopFacing();
			return;
		}
		hum.AutoRotate = false;
		root.CFrame = CFrame.lookAt(root.Position, root.Position.add(dir));
	};
	apply();
	// PreSimulation（物理之前）：鎖定在這裡轉身體，我們接在它後面寫回，物理與複寫到伺服器的面向才是預覽方向。
	faceConn = run.PreSimulation.Connect(apply);
	// 畫面更新前再寫一次，鎖定若在別處改了面向也不會看到抖動。
	run.BindToRenderStep(FACE_STEP, Enum.RenderPriority.Last.Value, apply);
}

// ---------- 控制器 ----------

export function mountUltimateAim(opts: UltimateAimOptions): void {
	const { gui, button, action } = opts;

	// 手機取消區與瞄準搖桿頭。
	const cancelZone = new Instance("Frame");
	cancelZone.Name = "UltimateCancelZone";
	cancelZone.AnchorPoint = new Vector2(0.5, 0.5);
	cancelZone.Size = UDim2.fromOffset(132, 46);
	cancelZone.BackgroundColor3 = Color3.fromRGB(150, 26, 24);
	cancelZone.BackgroundTransparency = 0.2;
	cancelZone.Visible = false;
	cancelZone.ZIndex = 20;
	new Instance("UICorner", cancelZone).CornerRadius = new UDim(0, 23);
	const cancelEdge = new Instance("UIStroke", cancelZone);
	cancelEdge.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	cancelEdge.Thickness = 2.5;
	cancelEdge.Color = Color3.fromRGB(255, 120, 110);
	const cancelText = new Instance("TextLabel");
	cancelText.BackgroundTransparency = 1;
	cancelText.Size = UDim2.fromScale(1, 1);
	cancelText.Font = Enum.Font.GothamBold;
	cancelText.TextScaled = true;
	cancelText.Text = "✕ 拖此取消";
	cancelText.TextColor3 = Color3.fromRGB(255, 226, 220);
	cancelText.ZIndex = 21;
	const cancelPad = new Instance("UIPadding", cancelText);
	cancelPad.PaddingTop = new UDim(0, 10);
	cancelPad.PaddingBottom = new UDim(0, 10);
	cancelPad.PaddingLeft = new UDim(0, 14);
	cancelPad.PaddingRight = new UDim(0, 14);
	cancelText.Parent = cancelZone;
	cancelZone.Parent = gui;

	const knobRing = new Instance("Frame");
	knobRing.Name = "UltimateAimRing";
	knobRing.AnchorPoint = new Vector2(0.5, 0.5);
	knobRing.Position = UDim2.fromScale(0.5, 0.5);
	knobRing.Size = UDim2.fromScale(1.9, 1.9);
	knobRing.BackgroundTransparency = 1;
	knobRing.Visible = false;
	knobRing.ZIndex = 8;
	new Instance("UICorner", knobRing).CornerRadius = new UDim(0.5, 0);
	const knobRingEdge = new Instance("UIStroke", knobRing);
	knobRingEdge.Thickness = 2;
	knobRingEdge.Color = GOLD;
	knobRingEdge.Transparency = 0.35;
	knobRing.Parent = button;

	const knob = new Instance("Frame");
	knob.Name = "UltimateAimKnob";
	knob.AnchorPoint = new Vector2(0.5, 0.5);
	knob.Position = UDim2.fromScale(0.5, 0.5);
	knob.Size = UDim2.fromScale(0.42, 0.42);
	knob.BackgroundColor3 = GOLD_BRIGHT;
	knob.BackgroundTransparency = 0.15;
	knob.Visible = false;
	knob.ZIndex = 9;
	new Instance("UICorner", knob).CornerRadius = new UDim(0.5, 0);
	const knobEdge = new Instance("UIStroke", knob);
	knobEdge.Thickness = 2;
	knobEdge.Color = TOY.cream;
	knob.Parent = button;

	function layoutCancel(): void {
		const size = gui.AbsoluteSize;
		if (size.X < 1 || size.Y < 1) return;
		const arc = controlSizes(size);
		// 必殺鈕在弧線 12 點鐘方向；取消區放在它的左上方，離整個右下控制區一段距離。
		const x = arc.ultAt.X + arc.side * 1.15;
		const y = arc.ultAt.Y + arc.side / 2 + 16 + 23;
		// 手機橫向：上面那個位置會壓到活動圖示，改用 hudLayout 算好的位置。
		const phone = cancelPlace(size);
		cancelZone.Position = new UDim2(1, -(phone?.x ?? x), 1, -(phone?.y ?? y));
	}
	gui.GetPropertyChangedSignal("AbsoluteSize").Connect(layoutCancel);
	layoutCancel();

	let mode: Mode = "idle";
	let source: Source = "key";
	let touch: InputObject | undefined;
	let pressedAt = 0;
	let startPos = Vector2.zero;
	let drag = Vector2.zero;
	let dragged = false;
	let cancelled = false;
	let weaponNow: LordWeapon = opts.weapon();
	let aim = new Vector3(0, 0, -1);
	let camAtStart: Vector3 | undefined;
	let pressCharacter: Model | undefined;
	/** 目前按在必殺鈕上、尚未放開的觸控／滑鼠輸入。 */
	let buttonPress: InputObject | undefined;

	function liveBody(): LuaTuple<[Humanoid | undefined, BasePart | undefined]> {
		const ch = player.Character;
		const hum = ch?.FindFirstChildOfClass("Humanoid");
		const root = ch?.FindFirstChild("HumanoidRootPart");
		if (!hum || hum.Health <= 0 || !root || !root.IsA("BasePart")) return $tuple(undefined, undefined);
		return $tuple(hum, root);
	}

	function blocked(): boolean {
		return (
			player.GetAttribute("Capturing") === true ||
			player.GetAttribute("FieldStunned") === true ||
			!gui.Enabled
		);
	}

	function cameraFlat(): LuaTuple<[Vector3 | undefined, Vector3 | undefined]> {
		const cam = world.CurrentCamera;
		if (!cam) return $tuple(undefined, undefined);
		return $tuple(flatDir(cam.CFrame.LookVector), flatDir(cam.CFrame.RightVector));
	}

	function facing(root: BasePart): Vector3 | undefined {
		return flatDir(root.CFrame.LookVector);
	}

	function buttonHeld(): boolean {
		return (
			buttonPress !== undefined &&
			buttonPress.UserInputState !== Enum.UserInputState.End &&
			buttonPress.UserInputState !== Enum.UserInputState.Cancel
		);
	}

	function touchAlive(): boolean {
		return touch !== undefined && touch.UserInputState !== Enum.UserInputState.End && touch.UserInputState !== Enum.UserInputState.Cancel;
	}

	function inCancelZone(p: Vector2): boolean {
		if (!cancelZone.Visible) return false;
		const c = cancelZone.AbsolutePosition.add(cancelZone.AbsoluteSize.div(2));
		const half = cancelZone.AbsoluteSize.div(2);
		// 多給一點容錯範圍。
		return math.abs(p.X - c.X) <= half.X + 10 && math.abs(p.Y - c.Y) <= half.Y + 10;
	}

	function setCancelLook(on: boolean): void {
		cancelZone.BackgroundColor3 = on ? Color3.fromRGB(240, 40, 34) : Color3.fromRGB(150, 26, 24);
		cancelZone.BackgroundTransparency = on ? 0 : 0.2;
		cancelEdge.Thickness = on ? 4 : 2.5;
		cancelEdge.Color = on ? Color3.fromRGB(255, 236, 200) : Color3.fromRGB(255, 120, 110);
		cancelZone.Size = on ? UDim2.fromOffset(144, 52) : UDim2.fromOffset(132, 46);
	}

	function hideUi(): void {
		cancelZone.Visible = false;
		knobRing.Visible = false;
		knob.Visible = false;
		knob.Position = UDim2.fromScale(0.5, 0.5);
	}

	function finish(): void {
		mode = "idle";
		touch = undefined;
		stopUltimateCharge();
		hidePreview();
		hideUi();
		run.UnbindFromRenderStep(STEP);
	}

	/** 依目前輸入算出預覽方向（水平單位向量）。 */
	function computeAim(root: BasePart): Vector3 {
		const [camLook, camRight] = cameraFlat();
		if (source === "touch") {
			if (dragged && camLook && camRight) {
				const v = camRight.mul(drag.X).add(camLook.mul(-drag.Y));
				const d = flatDir(v);
				if (d) return d;
			}
			return hardLockDirection(root) ?? facing(root) ?? camLook ?? aim;
		}
		const locked = hardLockDirection(root);
		if (locked && camAtStart && camLook && camAtStart.Dot(camLook) >= CAM_MOVE_COS) return locked;
		return camLook ?? facing(root) ?? aim;
	}

	function step(): void {
		const [hum, root] = liveBody();
		if (!hum || !root || player.Character !== pressCharacter || blocked() || opts.weapon() !== weaponNow || !opts.ready()) {
			finish();
			return;
		}
		const now = os.clock();
		// 放開事件漏掉（例如系統取消觸控）時不要讓預覽卡住。
		if (source !== "key" && touch && !touchAlive()) {
			if (touch.UserInputState === Enum.UserInputState.Cancel) finish();
			else release();
			return;
		}
		if (source === "touch" && touch) {
			const p = new Vector2(touch.Position.X, touch.Position.Y);
			drag = p.sub(startPos);
			if (drag.Magnitude > DRAG_DEADZONE) dragged = true;
			cancelled = inCancelZone(p);
		}
		if (mode === "pending") {
			if (now - pressedAt < TAP_TIME && !dragged && !cancelled) return;
			mode = "aiming";
			startUltimateCharge();
			if (source === "touch") {
				cancelZone.Visible = true;
				knobRing.Visible = true;
				knob.Visible = true;
			}
		}
		aim = computeAim(root);
		if (source === "touch") {
			setCancelLook(cancelled);
			const span = math.max(1, button.AbsoluteSize.X * 0.75);
			const shown = dragged ? drag.Magnitude > span ? drag.Unit.mul(span) : drag : Vector2.zero;
			knob.Position = new UDim2(0.5, shown.X, 0.5, shown.Y);
			knob.BackgroundColor3 = cancelled ? RED_BRIGHT : GOLD_BRIGHT;
		}
		drawPreview(weaponNow, root, hum, aim, cancelled);
	}

	function begin(kind: Source, io?: InputObject): void {
		if (mode !== "idle") return;
		const [, root] = liveBody();
		if (!root) return;
		source = kind;
		touch = io;
		pressedAt = os.clock();
		startPos = io ? new Vector2(io.Position.X, io.Position.Y) : Vector2.zero;
		drag = Vector2.zero;
		dragged = false;
		cancelled = false;
		weaponNow = opts.weapon();
		pressCharacter = player.Character;
		camAtStart = cameraFlat()[0];
		aim = facing(root) ?? new Vector3(0, 0, -1);
		mode = "pending";
		run.BindToRenderStep(STEP, Enum.RenderPriority.Camera.Value + 2, step);
	}

	function release(): void {
		if (mode === "idle") return;
		// 手指在上一幀之後才拖出死區或進入取消區就放開：補判一次，不要當成短按。
		if (mode === "pending" && source === "touch" && touch) {
			const p = new Vector2(touch.Position.X, touch.Position.Y);
			drag = p.sub(startPos);
			if (drag.Magnitude > DRAG_DEADZONE) dragged = true;
			if ((dragged || os.clock() - pressedAt >= TAP_TIME) && opts.ready()) {
				mode = "aiming";
				cancelZone.Visible = true;
				cancelled = inCancelZone(p);
			}
		}
		const was = mode;
		const cancel = cancelled;
		const dir = aim;
		// 放開前最後再算一次，確保用的是放開當下的方向。
		const [, root] = liveBody();
		const finalDir = was === "aiming" && root ? computeAim(root) : dir;
		finish();
		if (was === "pending") {
			opts.cast(undefined);
			return;
		}
		if (cancel) return;
		opts.cast(finalDir);
	}

	// 觸控／滑鼠點在必殺鈕上：記下是哪一個輸入，之後追蹤它的移動與放開。
	button.InputBegan.Connect((io) => {
		if (io.UserInputType !== Enum.UserInputType.Touch && io.UserInputType !== Enum.UserInputType.MouseButton1) return;
		buttonPress = io;
		begin(io.UserInputType === Enum.UserInputType.Touch ? "touch" : "mouse", io);
	});
	button.InputEnded.Connect((io) => {
		if (io === buttonPress) buttonPress = undefined;
	});

	action.Pressed.Connect(() => {
		if (mode !== "idle") return;
		// 觸控或滑鼠點按鈕時，button.InputBegan 已經開始或馬上會開始；那裡帶著那個觸控／滑鼠輸入。
		// 不能看 GetLastInputType：手機上左手同時推搖桿時，最後一個輸入可能是搖桿的 Touch，會把鍵盤／手把以外的按下一律當成按鈕。
		if (buttonHeld()) return;
		begin("key");
		// 事件先後順序不保證：若按鈕的 InputBegan 在這一幀稍後才來，改由它接手並追蹤那根手指。
		task.defer(() => {
			if (mode !== "idle" && source === "key" && buttonPress) {
				const io = buttonPress;
				finish();
				begin(io.UserInputType === Enum.UserInputType.Touch ? "touch" : "mouse", io);
			}
		});
	});
	action.Released.Connect(() => {
		if (mode === "idle") return;
		// 手指拖出按鈕外時 UIButton 可能提早送出 Released；手指還按著就繼續瞄準，等真正放開。
		if (source === "touch" && touchAlive()) return;
		if (source === "mouse" && touch && touch.UserInputState !== Enum.UserInputState.End) return;
		release();
	});

	input.InputEnded.Connect((io) => {
		if (mode === "idle" || !touch || io !== touch) return;
		// 系統取消的觸控（來電、手勢）不算放開施放。
		if (io.UserInputState === Enum.UserInputState.Cancel) finish();
		else release();
	});

	input.InputBegan.Connect((io) => {
		if (mode !== "aiming") return;
		if (io.KeyCode === Enum.KeyCode.Escape || io.KeyCode === Enum.KeyCode.ButtonB) {
			finish();
		}
	});

	const abort = () => {
		if (mode !== "idle") finish();
	};
	// 視窗失去焦點（Alt+Tab、切 App）時放開事件可能不會來，預覽會卡住：直接收起、不施放。
	input.WindowFocusReleased.Connect(abort);
	player.CharacterAdded.Connect(abort);
	player.CharacterRemoving.Connect(() => {
		abort();
		stopFacing();
	});
	player.GetAttributeChangedSignal(IN_DUNGEON).Connect(abort);
	gui.GetPropertyChangedSignal("Enabled").Connect(() => {
		if (!gui.Enabled) abort();
	});
}
