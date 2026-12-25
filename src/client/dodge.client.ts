// 客戶端：閃避。PC 按 Q（LeftShift 保留給 Roblox 的 Shift Lock，所以不用），手把按 ButtonB；手機與 PC 都有右下角的「閃避」圓鈕。
// 方向：正在移動就沿 Humanoid.MoveDirection，否則朝角色面向。位移由本機 LinearVelocity 做 0.32 秒、36 studs/s（約 11.5 studs），只推水平軸，跳躍與落下照舊。
// 演出：角色先水平轉向閃避方向（AutoRotate 暫時關閉），再用 PreSimulation 覆寫關節 Transform 做 360° 前滾翻並捲成球，其他玩家由 DodgeFx 看到同樣的翻滾。
// 冷卻 2 秒（本機先擋，伺服器再驗）；伺服器給 0.32 秒無敵幀。死亡、搬運武將、倒地、選單開啟時不能閃避，按鈕也會跟著隱藏。
import { play as cue } from "./sfx";
import { styleSkill } from "./battleHud";
import { TOY } from "./hudArt";
import { controlSizes } from "./hudLayout";
import { aimSteers } from "./fieldAim";
import {
	DODGE_COOLDOWN,
	DODGE_SECONDS,
	DODGE_SPEED,
	dodgeCooldownFor,
	getDodgeRemotes,
} from "shared/dodgeNet";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const UserInputService = game.GetService("UserInputService");
const Workspace = game.GetService("Workspace");
const Debris = game.GetService("Debris");

const player = Players.LocalPlayer;
const remotes = getDodgeRemotes();
const MENUS = ["InventoryOpen", "ArmoryOpen", "RosterOpen", "DailyOpen", "StarterPackOpen", "FieldInputLocked"];

let readyAt = 0;

function menuOpen(): boolean {
	return MENUS.some((name) => player.GetAttribute(name) === true) || Workspace.GetAttribute("LookPreviewActive") === true;
}

/** 搬運中：被扛的武將模型上記著扛的人的 UserId（stealService.ts 的 EscortHolderUserId）。 */
function carrying(): boolean {
	for (const m of Workspace.GetDescendants()) {
		if (m.GetAttribute("EscortHolderUserId") === player.UserId) return true;
	}
	return false;
}

function flat(v: Vector3): Vector3 | undefined {
	const f = new Vector3(v.X, 0, v.Z);
	return f.Magnitude > 0.01 ? f.Unit : undefined;
}

// ---------- 前滾翻骨架 ----------

type Joint = Motor6D | AnimationConstraint;

interface RollJoint {
	joint: Joint;
	/** Root 關節：除了前翻，還要整體下沉並補上遠端玩家的朝向差。 */
	isRoot: boolean;
	/** 捲成球時繞角色左右軸（RightVector）轉的角度（弧度）。 */
	curl: number;
}

interface RollRig {
	joints: RollJoint[];
	saved: [Joint, CFrame][];
}

interface ActiveRoll {
	stop: () => void;
}

const activeRolls = new Map<Model, ActiveRoll>();
const TAU = math.pi * 2;
/** 翻滾中段身體整體下沉的距離（studs，標準 R15；依 HipHeight 等比縮放）。 */
const ROLL_DIP = 1.1;
const CURL_DEG: Record<string, number> = {
	// 繞 RightVector 的正角會把往下垂的手腳往前甩、把軀幹往後仰，所以往前捲的軀幹／頭是負角、往前收的大腿／上臂是正角。
	Waist: -48,
	Neck: -32,
	LeftShoulder: 55,
	RightShoulder: 55,
	LeftElbow: 95,
	RightElbow: 95,
	LeftHip: 100,
	RightHip: 100,
	LeftKnee: -125,
	RightKnee: -125,
	// R6 備援
	["Left Shoulder"]: 55,
	["Right Shoulder"]: 55,
	["Left Hip"]: 80,
	["Right Hip"]: 80,
};

function isJoint(d: Instance): d is Joint {
	return d.IsA("Motor6D") || d.IsA("AnimationConstraint");
}

function basisOf(joint: Joint): CFrame | undefined {
	if (joint.IsA("Motor6D")) {
		const p0 = joint.Part0;
		return p0 !== undefined ? p0.CFrame.Rotation.mul(joint.C0.Rotation) : joint.C0.Rotation;
	}
	const a0 = joint.Attachment0;
	const host = a0?.Parent;
	if (a0 === undefined) return undefined;
	return host?.IsA("BasePart") ? host.CFrame.Rotation.mul(a0.CFrame.Rotation) : a0.CFrame.Rotation;
}

/** 在 rig 裡找關節：同名時優先 AnimationConstraint（新版骨架），其次 Motor6D；不走進巢狀的其他骨架模型。 */
function findRigJoint(rig: Model, name: string, nested: Model[]): Joint | undefined {
	let motor: Joint | undefined;
	for (const d of rig.GetDescendants()) {
		if (d.Name !== name || !isJoint(d)) continue;
		if (nested.some((m) => d.IsDescendantOf(m))) continue;
		if (d.IsA("AnimationConstraint")) return d;
		motor = motor ?? d;
	}
	return motor;
}

function buildRig(rig: Model, nested: Model[]): RollRig | undefined {
	const joints: RollJoint[] = [];
	const add = (joint: Joint | undefined, isRoot: boolean, curl: number): void => {
		if (joint !== undefined) joints.push({ joint, isRoot, curl });
	};
	add(findRigJoint(rig, "Root", nested) ?? findRigJoint(rig, "RootJoint", nested), true, 0);
	for (const [name, deg] of pairs(CURL_DEG)) add(findRigJoint(rig, name, nested), false, math.rad(deg));
	return joints.size() > 0 ? { joints, saved: [] } : undefined;
}

/** 角色本身的骨架，加上角色底下若有另外鏡像出來、真正看得到的外裝身體（OutfitBody）。 */
function buildRigs(character: Model): RollRig[] {
	const outfits: Model[] = [];
	for (const d of character.GetDescendants()) {
		if (d.IsA("Model") && d.Name === "OutfitBody") outfits.push(d);
	}
	const rigs: RollRig[] = [];
	const own = buildRig(character, outfits);
	if (own !== undefined) rigs.push(own);
	for (const m of outfits) {
		const r = buildRig(m, []);
		if (r !== undefined) rigs.push(r);
	}
	return rigs;
}

function restoreRig(rig: RollRig): void {
	for (const [joint, value] of rig.saved) if (joint.Parent !== undefined) joint.Transform = value;
	rig.saved = [];
}

function smooth(t: number): number {
	const c = math.clamp(t, 0, 1);
	return c * c * (3 - 2 * c);
}

/**
 * 在角色上播一次 360° 前滾翻（純本機視覺）。remote 為 true 時（其他玩家）另外把身體水平轉到閃避方向 dir。
 * 同一個角色若還有上一次的翻滾，先收掉再開始。
 */
function playRoll(character: Model, root: BasePart, dir: Vector3, remote: boolean): void {
	activeRolls.get(character)?.stop();
	const rigs = buildRigs(character);
	if (rigs.size() === 0) return;
	const hum = character.FindFirstChildOfClass("Humanoid");
	const scale = hum !== undefined ? math.clamp((hum.HipHeight + root.Size.Y / 2) / 3, 0.6, 1.6) : 1;
	const start = os.clock();
	let stopped = false;
	const conns: RBXScriptConnection[] = [];

	const stop = (): void => {
		if (stopped) return;
		stopped = true;
		for (const c of conns) c.Disconnect();
		for (const rig of rigs) restoreRig(rig);
		if (activeRolls.get(character)?.stop === stop) activeRolls.delete(character);
	};
	activeRolls.set(character, { stop });

	// Animator 算完前先還原，避免把上一幀自己寫的姿勢當成動畫姿勢（weaponPose／fieldImpact 同樣做法）。
	conns.push(
		RunService.PreAnimation.Connect(() => {
			for (const rig of rigs) restoreRig(rig);
		}),
	);
	// PreSimulation：Animator 已寫好這一幀的動作、物理求解之前，疊上翻滾姿勢。
	conns.push(
		RunService.PreSimulation.Connect(() => {
			const t = (os.clock() - start) / DODGE_SECONDS;
			if (stopped || t >= 1 || character.Parent === undefined || (hum !== undefined && hum.Health <= 0)) {
				stop();
				return;
			}
			const tuck = math.sin(math.pi * t);
			const pitch = -TAU * smooth(t);
			let yaw = 0;
			if (remote) {
				const look = flat(root.CFrame.LookVector);
				if (look !== undefined) yaw = math.atan2(look.Z * dir.X - look.X * dir.Z, look.Dot(dir)) * tuck;
			}
			const dip = -ROLL_DIP * scale * tuck;
			// 翻滾軸＝閃避方向的右軸：dir × up。角色面向 -Z 時就是 +X，繞它轉負角＝往前翻。
			const axis = dir.Cross(Vector3.yAxis);
			const rollRight = axis.Magnitude > 0.01 ? axis.Unit : root.CFrame.RightVector;
			const pitchTurn = CFrame.fromAxisAngle(rollRight, pitch);
			const yawTurn = CFrame.Angles(0, yaw, 0);
			for (const rig of rigs) {
				restoreRig(rig);
				for (const rj of rig.joints) {
					const joint = rj.joint;
					if (joint.Parent === undefined) continue;
					// 每幀重算父座標系（Motor6D：Part0 × C0；AnimationConstraint：Attachment0 所在零件 × Attachment0），
					// 把「繞世界軸的轉動」換算到關節自己的座標系，R15 Motor6D、AnimationConstraint 與外裝骨架的關節軸向不同也會往同一個方向翻。
					const basis = basisOf(joint);
					if (basis === undefined) continue;
					const synced = joint.Transform;
					rig.saved.push([joint, synced]);
					if (rj.isRoot) {
						const turn = pitchTurn.mul(yawTurn);
						const offset = basis.VectorToObjectSpace(new Vector3(0, dip, 0));
						joint.Transform = new CFrame(offset).mul(basis.Inverse().mul(turn).mul(basis)).mul(synced);
					} else {
						const bend = basis.Inverse().mul(CFrame.fromAxisAngle(rollRight, rj.curl * tuck)).mul(basis);
						joint.Transform = bend.mul(synced);
					}
				}
			}
		}),
	);
	conns.push(character.AncestryChanged.Connect(() => {
		if (character.Parent === undefined) stop();
	}));
	if (hum !== undefined) conns.push(hum.Died.Connect(stop));
}

// ---------- 塵土與音效 ----------

function dust(root: BasePart, dir: Vector3): void {
	const p = new Instance("Part");
	p.Name = "DodgeDust";
	p.Anchored = true;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.Transparency = 1;
	p.Size = new Vector3(1, 0.2, 1);
	p.CFrame = new CFrame(root.Position.sub(new Vector3(0, 2.6, 0)));
	const emitter = new Instance("ParticleEmitter");
	emitter.Color = new ColorSequence(Color3.fromRGB(214, 196, 160));
	emitter.Size = new NumberSequence([new NumberSequenceKeypoint(0, 0.8), new NumberSequenceKeypoint(1, 2.2)]);
	emitter.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.35), new NumberSequenceKeypoint(1, 1)]);
	emitter.Lifetime = new NumberRange(0.25, 0.4);
	emitter.Speed = new NumberRange(3, 6);
	emitter.SpreadAngle = new Vector2(40, 40);
	emitter.EmissionDirection = Enum.NormalId.Top;
	emitter.Acceleration = dir.mul(-6);
	emitter.Rate = 0;
	emitter.Parent = p;
	p.Parent = Workspace;
	emitter.Emit(8);
	Debris.AddItem(p, 0.6);
}

/** 翻滾開始與中段（0.14 秒）各揚起一陣地面塵土，不複製角色殘影，輪廓比較清楚、手機也比較省。 */
function trail(character: Model, root: BasePart, dir: Vector3): void {
	dust(root, dir);
	task.delay(0.14, () => {
		if (character.Parent && root.Parent) dust(root, dir);
	});
}

// ---------- 其他玩家的前滾翻（純視覺） ----------

remotes.DodgeFx.OnClientEvent.Connect((userId: unknown, dir: unknown) => {
	if (!typeIs(userId, "number") || userId === player.UserId) return;
	const character = Players.GetPlayerByUserId(userId)?.Character;
	const root = character?.FindFirstChild("HumanoidRootPart");
	if (!character || !root || !root.IsA("BasePart")) return;
	const me = player.Character?.FindFirstChild("HumanoidRootPart");
	if (me?.IsA("BasePart") && me.Position.sub(root.Position).Magnitude > 140) return;
	const d = (typeIs(dir, "Vector3") ? flat(dir) : undefined) ?? flat(root.CFrame.LookVector) ?? root.CFrame.LookVector;
	playRoll(character, root, d, true);
	trail(character, root, d);
});

// ---------- 按鈕 ----------

const gui = player.WaitForChild("PlayerGui").WaitForChild("FieldCombatHud") as ScreenGui;
const button = new Instance("TextButton");
button.Name = "DodgeButton";
button.AnchorPoint = new Vector2(0.5, 0.5);
button.Text = "";
button.AutoButtonColor = true;
button.Parent = gui;
const dodge = styleSkill(button, "swift", "閃避", TOY.blue);

// 冷卻：由下往上退去的暗色遮罩＋剩餘秒數。
const shade = new Instance("Frame");
shade.Name = "CooldownShade";
shade.AnchorPoint = new Vector2(0, 1);
shade.Position = new UDim2(0, 0, 1, 0);
shade.Size = new UDim2(1, 0, 0, 0);
shade.BackgroundColor3 = new Color3(0, 0, 0);
shade.BackgroundTransparency = 0.45;
shade.BorderSizePixel = 0;
shade.ZIndex = 5;
shade.Visible = false;
new Instance("UICorner", shade).CornerRadius = new UDim(0.5, 0);
shade.Parent = button;
const cdText = new Instance("TextLabel");
cdText.Name = "CooldownText";
cdText.BackgroundTransparency = 1;
cdText.Size = new UDim2(1, 0, 0.6, 0);
cdText.Position = new UDim2(0, 0, 0.2, 0);
cdText.TextScaled = true;
cdText.Font = Enum.Font.GothamBold;
cdText.TextColor3 = new Color3(1, 1, 1);
cdText.TextStrokeTransparency = 0.3;
cdText.ZIndex = 6;
cdText.Text = "";
cdText.Parent = button;

// 位置：傳說對決式弧線的 10:30 方向（攻擊鍵左上斜角），在跳躍（9 點鐘）與必殺（12 點鐘）中間，三顆一樣大。幾何統一由 hudLayout.controlSizes 計算。
function layout(): void {
	const size = gui.AbsoluteSize;
	if (size.X < 1 || size.Y < 1) return;
	const arc = controlSizes(size);
	button.Size = UDim2.fromOffset(arc.side, arc.side);
	button.Position = new UDim2(1, -arc.dodgeAt.X, 1, -arc.dodgeAt.Y);
}
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(layout);
layout();

function alive(): boolean {
	const hum = player.Character?.FindFirstChildOfClass("Humanoid");
	return hum !== undefined && hum.Health > 0;
}

function refreshVisible(): void {
	button.Visible = gui.Enabled && alive() && !menuOpen();
}
gui.GetPropertyChangedSignal("Enabled").Connect(refreshVisible);
for (const name of MENUS) player.GetAttributeChangedSignal(name).Connect(refreshVisible);
Workspace.GetAttributeChangedSignal("LookPreviewActive").Connect(refreshVisible);

// ---------- 閃避 ----------

/** 本機角色水平轉到閃避方向（位置不動），翻滾期間關閉 AutoRotate，結束／死亡／角色移除時還原。 */
// 鎖定中 AutoRotate 本來就是關的（由 fieldAim 接管面向）。若翻滾前記下「關」，而鎖定在翻滾途中解除（例如鎖定的敵人死了），
// 結束時還原成「關」會讓角色一直不能自己轉向，之後攻擊也鎖不到敵人、只朝空處揮，直到死亡重生才恢復。
// 所以結束時只看鎖定現在是否接管面向：接管就保持關，否則打開。
function faceRoll(character: Model, hum: Humanoid, root: BasePart, dir: Vector3): void {
	const pos = root.Position;
	root.CFrame = new CFrame(pos, pos.add(dir));
	hum.AutoRotate = false;
	let restored = false;
	const restore = (): void => {
		if (restored) return;
		restored = true;
		if (hum.Parent !== undefined) hum.AutoRotate = !aimSteers(hum);
	};
	task.delay(DODGE_SECONDS, restore);
	hum.Died.Once(restore);
	character.AncestryChanged.Once(() => {
		if (character.Parent === undefined) restore();
	});
}


function tryDodge(): void {
	if (!gui.Enabled || menuOpen()) return;
	const character = player.Character;
	const hum = character?.FindFirstChildOfClass("Humanoid");
	const root = hum?.RootPart;
	if (!character || !hum || !root || hum.Health <= 0 || root.Anchored || hum.PlatformStand || hum.Sit) return;
	if (player.GetAttribute("Capturing") === true || player.GetAttribute("FieldStunned") === true) return;
	const now = os.clock();
	if (now < readyAt) return;
	if (carrying()) return;
	const dir = (hum.MoveDirection.Magnitude > 0.1 ? flat(hum.MoveDirection) : undefined) ?? flat(root.CFrame.LookVector);
	if (!dir) return;
	activeCooldown = dodgeCooldownFor(player);
	readyAt = now + activeCooldown;

	root.FindFirstChild("EnemyHitKnock")?.Destroy();
	root.FindFirstChild("DodgeDash")?.Destroy();
	const att = new Instance("Attachment");
	att.Name = "DodgeDash";
	att.Parent = root;
	const lv = new Instance("LinearVelocity");
	lv.Name = "DodgeDashVelocity";
	lv.Attachment0 = att;
	lv.RelativeTo = Enum.ActuatorRelativeTo.World;
	lv.VelocityConstraintMode = Enum.VelocityConstraintMode.Vector;
	lv.VectorVelocity = dir.mul(DODGE_SPEED);
	// 只限制水平軸的力，垂直方向交給重力與跳躍。
	lv.ForceLimitMode = Enum.ForceLimitMode.PerAxis;
	lv.MaxAxesForce = new Vector3(60000, 0, 60000);
	lv.Parent = att;
	Debris.AddItem(lv, DODGE_SECONDS);
	Debris.AddItem(att, DODGE_SECONDS);

	faceRoll(character, hum, root, dir);
	playRoll(character, root, dir, false);
	cue("xiaoqiao_gust");
	trail(character, root, dir);
	remotes.Dodge.FireServer(dir);
}

button.Activated.Connect(tryDodge);

UserInputService.InputBegan.Connect((input, processed) => {
	if (processed) return;
	if (input.KeyCode === Enum.KeyCode.Q || input.KeyCode === Enum.KeyCode.ButtonB) tryDodge();
});

let activeCooldown = DODGE_COOLDOWN;
let shownReady = true;
RunService.RenderStepped.Connect(() => {
	refreshVisible();
	const left = math.max(0, readyAt - os.clock());
	const isReady = left <= 0;
	shade.Visible = !isReady;
	shade.Size = new UDim2(1, 0, math.clamp(left / math.max(0.01, activeCooldown), 0, 1), 0);
	cdText.Text = isReady ? "" : string.format("%.1f", left);
	if (isReady !== shownReady) {
		shownReady = isReady;
		dodge.art.ImageTransparency = isReady ? 0 : 0.55;
		button.BackgroundColor3 = isReady ? TOY.blue : TOY.grey;
	}
});
