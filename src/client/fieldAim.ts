import { ATTACKS, BODY_RADIUS, FAN_OFFSET, MELEE_HEIGHT, fanAim, fanRelease, flatDir, spearFacing } from "shared/fieldCombat";
import { SWORD_WAVE } from "shared/swordFan";
import { CHARGE_THREE, CHARGE_SEVEN, SPEAR_MOVES } from "shared/spearCombo";
import { BEAM_LENGTH, BEAM_LOCK, BEAM_START } from "shared/chargedBeam";
import { clearSight, ownerAllows } from "shared/fieldSight";
import type { LordWeapon } from "shared/net";
import { IN_DUNGEON } from "shared/dungeonNet";
import { clampDungeonCamera } from "./dungeonCameraClamp";

const world = game.GetService("Workspace");
const player = game.GetService("Players").LocalPlayer;
const run = game.GetService("RunService");
const tags = game.GetService("CollectionService");
/** enemies.ts ENEMY_TAG: removed the moment an enemy dies or is withdrawn, before its body falls and fades. */
const ENEMY_TAG = "FieldEnemy";

// ---------- Lock-on tuning ----------
/** Flat distance at which a sword or spear swing can lock on: farther than either one hits (7 and 11.5 studs). The fan keeps its shot's reach. */
const SWORD_LOCK_RANGE = 20;
const SPEAR_LOCK_RANGE = 30;
/** Studs past the lock-on distance (flat) at which a held lock lets go. */
const LOCK_RANGE_BUFFER = 12;
/** Exponential turn rate (1/s) of the body toward the locked enemy between swings: about 95% of the way in 0.25 s. */
const LOCK_TURN_SPEED = 12;
/** How long a target stays preferred by pick() after it was last held. */
const STICKY = 1.05;

interface Focus {
	model: Model;
	part: BasePart;
	health: Humanoid;
	lord: Humanoid;
	weapon: LordWeapon;
	expires: number;
}
let focus: Focus | undefined;
/** The attack or beam that owns the facing right now. While it runs the held lock only waits. */
let turn: RBXScriptConnection | undefined;
let draw: RBXScriptConnection | undefined;
/** The held lock: keeps the body on `focus` between swings until it is released. */
let lock: RBXScriptConnection | undefined;
let lockRange = 0;
let marked: BasePart | undefined;
/** The lord whose own turning is off while an attack or the lock holds his facing: he walks one way and faces the enemy. */
let steered: Humanoid | undefined;
/** 「鎖定」鈕開啟的硬鎖：一直盯著同一隻，攻擊不會換目標。 */
let hard = false;
/** 硬鎖可鎖定與維持的水平距離。 */
const HARD_LOCK_RANGE = 48;
const hardChanged = new Instance("BindableEvent");

/**
 * Whether the lock (not the dodge roll) currently holds this lord's facing. The roll turns AutoRotate off and back on
 * afterwards; when it ends it asks this, so it never turns AutoRotate back off after a lock was released mid-roll.
 */
export function aimSteers(lord: Humanoid): boolean {
	return steered === lord;
}

function steer(lord: Humanoid | undefined) {
	if (steered === lord) return;
	if (steered) steered.AutoRotate = true;
	steered = lord;
	if (lord) lord.AutoRotate = false;
}

/**
 * 前滾翻閃避期間（dodge.client 在 Root 上放 DodgeDash）：鎖定仍維持，但這一小段不轉身體，
 * 角色保持朝翻滾方向，不會被鎖定拉回敵人。
 */
function rolling(root: BasePart): boolean {
	return root.FindFirstChild("DodgeDash") !== undefined;
}

/** 扇的必殺按預覽方向施放後（ultimateAim 在 Root 上放 UltimateAimFacing），光束期間身體保持預覽方向，不被鎖定轉回敵人。 */
function facingHeld(root: BasePart): boolean {
	return rolling(root) || root.FindFirstChild("UltimateAimFacing") !== undefined;
}

// A single pair of gold pointers follows the selected torso, clear of nameplates.
const marker = new Instance("ScreenGui");
marker.Name = "FieldAim";
marker.Enabled = false;
marker.IgnoreGuiInset = true;
marker.DisplayOrder = 2;
const reticle = new Instance("Frame");
reticle.BackgroundTransparency = 1;
reticle.AnchorPoint = new Vector2(0.5, 0.5);
reticle.Parent = marker;
marker.ResetOnSpawn = false;
marker.Parent = player.WaitForChild("PlayerGui");
for (const side of [0, 1]) {
	for (const sign of [-1, 1]) {
		const bar = new Instance("Frame");
		bar.AnchorPoint = new Vector2(0.5, 0.5);
		bar.Position = new UDim2(side, 0, 0.5, sign * 3);
		bar.Rotation = (side === 0 ? -1 : 1) * sign * 40;
		bar.Size = UDim2.fromOffset(11, 4);
		bar.BackgroundColor3 = Color3.fromRGB(255, 220, 93);
		bar.BorderSizePixel = 0;
		const edge = new Instance("UIStroke");
		edge.Color = Color3.fromRGB(74, 40, 10);
		edge.Thickness = 1.4;
		edge.Parent = bar;
		bar.Parent = reticle;
	}
}

function endTurn() {
	turn?.Disconnect();
	turn = undefined;
}

/**
 * 軟鎖只在出招（或扇子光束）期間轉身、顯示標記；結束就放開面向、收起標記，走路立刻恢復自由（不再側跑）。
 * focus 保留到 STICKY 到期，只當作下一次出招選目標時的同分決勝，不會持續接管身體。
 */
function releaseSoft() {
	if (hard) return;
	steer(undefined);
	showMark(undefined);
	if (focus) focus.expires = os.clock() + STICKY;
}

// ---------- 硬鎖鏡頭：被鎖定的敵人固定在畫面正中央，自己的角色在下方前景 ----------
const LOCK_CAM_STEP = "FieldHardLockCamera";
/** 沿用玩家目前的鏡頭距離（鏡頭到頭部），限制在這個範圍；讀不到時用預設值。 */
const LOCK_CAM_MIN = 10;
const LOCK_CAM_MAX = 24;
const LOCK_CAM_DEFAULT = 14;
/** 鏡頭平滑跟上的指數速率（1/s）。 */
const LOCK_CAM_DAMP = 10;
let camCFrame: CFrame | undefined;
let camBound = false;
const camRay = new RaycastParams();
camRay.FilterType = Enum.RaycastFilterType.Exclude;
camRay.RespectCanCollide = true;

let savedCamDist = LOCK_CAM_DEFAULT;
/** 硬鎖鏡頭是否把 CameraType 切成 Scriptable 接管中（解除時要交還給預設鏡頭）。 */
let camOwned = false;
/** 接管前的 CameraType（通常是 Custom），交還時還原。 */
let prevCameraType: Enum.CameraType | undefined;
/** 接管前的 CameraSubject，交還時確保不變。 */
let prevSubject: BasePart | Humanoid | undefined;
const RELEASE_CAM_STEP = "FieldHardLockCameraRelease";
/** 交還預設鏡頭那一幀的 CFrame 與 Focus，下一幀預設鏡頭更新後再套一次，確保不彈回。 */
let releaseCFrame: CFrame | undefined;
let releaseFocus: CFrame | undefined;
/** 解除硬鎖時捕捉演出／外觀預覽等腳本鏡頭正在播放：先不碰 CameraType，等它結束再把殘留的 Scriptable 交還。 */
let releasePending = false;
/** 交還後還要再套回 finalCFrame 的幀數：涵蓋「解除發生在本幀鏡頭更新之後」與「預設鏡頭下一幀才重設」兩種情況。 */
let releaseFrames = 0;

/** 捕捉演出或外觀預覽正在用腳本鏡頭。 */
function sceneCamera(): boolean {
	return player.GetAttribute("Capturing") === true || world.GetAttribute("LookPreviewActive") === true;
}

/** 硬鎖鏡頭目前是否由我們接管（CameraType = Scriptable）。fieldImpact 用它決定受擊震動照常疊上。 */
export function hardLockCameraOwns(): boolean {
	return camOwned;
}

function cancelRelease() {
	if (releaseCFrame) run.UnbindFromRenderStep(RELEASE_CAM_STEP);
	releaseCFrame = undefined;
	releaseFocus = undefined;
}

/**
 * 把鏡頭交還預設鏡頭。Roblox 預設鏡頭（Custom）會記住鎖定前的角度，直接切回去會彈回原本方向；
 * 所以先記下當下畫面，切回 Custom 後立刻把同一個 CFrame 寫回去，讓預設鏡頭從現在的視角接手。
 * 若期間捕捉演出等腳本鏡頭已接手（CameraType 已不是 Scriptable），就不碰它。
 */
function releaseLockCamera() {
	if (!camOwned) return;
	camOwned = false;
	if (sceneCamera()) {
		// 腳本鏡頭結束時會還原成它開始時存下的 CameraType（可能就是我們的 Scriptable），所以等它結束再檢查。
		releasePending = true;
		return;
	}
	handBackCamera();
}

function handBackCamera() {
	const camera = world.CurrentCamera;
	const restore = prevCameraType ?? Enum.CameraType.Custom;
	prevCameraType = undefined;
	if (!camera || camera.CameraType !== Enum.CameraType.Scriptable) return;
	// 交還時不要把鎖定期間指向敵人的 Focus 寫回去：預設鏡頭／手機鏡頭會以 Focus 計算距離，可能瞬間拉遠。
	const subject = player.Character?.FindFirstChild("Head") ?? player.Character?.FindFirstChild("HumanoidRootPart");
	const anchor = subject?.IsA("BasePart") ? subject.Position : undefined;
	const finalCFrame = anchor ? clampDungeonCamera(camera.CFrame, anchor) : camera.CFrame;
	const finalFocus = anchor ? new CFrame(anchor) : camera.Focus;
	camera.CameraType = restore === Enum.CameraType.Scriptable ? Enum.CameraType.Custom : restore;
	camera.CFrame = finalCFrame;
	camera.Focus = finalFocus;
	if (prevSubject && prevSubject.Parent && camera.CameraSubject !== prevSubject) camera.CameraSubject = prevSubject;
	prevSubject = undefined;
	releasePending = false;
	cancelRelease();
	releaseCFrame = finalCFrame;
	releaseFocus = finalFocus;
	// 預設鏡頭（Camera）更新之後、受擊震動（Camera+1）之前再套一次；若這時別的腳本鏡頭已接手就不套。
	releaseFrames = 2;
	run.BindToRenderStep(RELEASE_CAM_STEP, Enum.RenderPriority.Camera.Value + 0.75, () => {
		const cf = releaseCFrame;
		const fc = releaseFocus;
		releaseFrames -= 1;
		if (releaseFrames <= 0) cancelRelease();
		const cam = world.CurrentCamera;
		if (!cam || !cf || cam.CameraType === Enum.CameraType.Scriptable) return;
		cam.CFrame = cf;
		if (fc) cam.Focus = fc;
	});
}

/** 腳本鏡頭結束後：若 CameraType 還留在 Scriptable，就交還預設鏡頭。 */
function settlePendingRelease() {
	if (!releasePending || sceneCamera() || camOwned) return;
	releasePending = false;
	prevCameraType = Enum.CameraType.Custom;
	handBackCamera();
}
player.GetAttributeChangedSignal("Capturing").Connect(() => task.defer(settlePendingRelease));
world.GetAttributeChangedSignal("LookPreviewActive").Connect(() => task.defer(settlePendingRelease));

function stopLockCamera() {
	if (camBound) {
		run.UnbindFromRenderStep(LOCK_CAM_STEP);
		camBound = false;
	}
	camCFrame = undefined;
	releaseLockCamera();
}

function stepLockCamera(dt: number) {
	const camera = world.CurrentCamera;
	const f = focus;
	const character = player.Character;
	const root = f?.lord.RootPart;
	if (!hard || !f || !camera || !character || !root || f.lord.Health <= 0) {
		stopLockCamera();
		return;
	}
	if (camera.CameraType === Enum.CameraType.Scriptable) {
		// 不是我們設的 Scriptable：捕捉演出等腳本鏡頭期間不插手。
		if (!camOwned) return;
	} else if (sceneCamera()) {
		return;
	} else if (camOwned) {
		// 別的腳本鏡頭結束時把 CameraType 還原了：重新接管。
		camera.CameraType = Enum.CameraType.Scriptable;
	} else {
		takeLockCamera(camera, character, root);
	}
	const playerPos = root.Position;
	const enemyPos = f.part.Position;
	const lookTarget = enemyPos.add(new Vector3(0, 0.8, 0));
	const backDir = flatDir(playerPos.sub(enemyPos)) ?? flatDir(camera.CFrame.LookVector.mul(-1)) ?? Vector3.zAxis;
	const camDist = savedCamDist;
	const camHeight = math.clamp(camDist * 0.34, 4, 7.5);
	let desired = playerPos.add(backDir.mul(camDist)).add(new Vector3(0, camHeight, 0));
	// 防穿牆：從玩家上方往目標鏡頭位置打射線，撞到場景就拉到碰撞點前 0.6 格。
	const origin = playerPos.add(new Vector3(0, 2, 0));
	const delta = desired.sub(origin);
	if (delta.Magnitude > 0.05) {
		const exclude: Instance[] = [character];
		for (const m of tags.GetTagged(ENEMY_TAG)) exclude.push(m);
		camRay.FilterDescendantsInstances = exclude;
		const hit = world.Raycast(origin, delta, camRay);
		if (hit) desired = hit.Position.sub(delta.Unit.mul(0.6));
	}
	const targetCFrame = CFrame.lookAt(desired, lookTarget);
	// 起點若離角色過遠（進場、復活、被擊飛前留下的遠鏡頭），不要從遠處慢慢拉回，直接用目標。
	const from = camCFrame ?? camera.CFrame;
	const tooFar = from.Position.sub(playerPos).Magnitude > LOCK_CAM_MAX + 8;
	let nextCam: CFrame;
	if (tooFar) nextCam = targetCFrame;
	else if (camCFrame) nextCam = camCFrame.Lerp(targetCFrame, 1 - math.exp(-LOCK_CAM_DAMP * dt));
	else nextCam = from;
	// 補間後的最終位置再夾一次：起點若在牆外或牆頂之上，補間路徑會穿出副本。
	const head = character.FindFirstChild("Head");
	const anchor = head?.IsA("BasePart") ? head.Position : playerPos;
	nextCam = clampDungeonCamera(nextCam, anchor);
	camCFrame = nextCam;
	camera.CFrame = nextCam;
	camera.Focus = new CFrame(lookTarget);
}

/** 硬鎖開始接管鏡頭：只在這一次記下玩家目前的鏡頭距離，記住原本的 CameraType 與 CameraSubject，再切成 Scriptable。 */
function takeLockCamera(camera: Camera, character: Model, root: BasePart) {
	cancelRelease();
	const head = character.FindFirstChild("Head");
	const anchor = head?.IsA("BasePart") ? head : root;
	const zoom = camera.CFrame.Position.sub(anchor.Position).Magnitude;
	savedCamDist = zoom > 0 && zoom < math.huge ? math.clamp(zoom, LOCK_CAM_MIN, LOCK_CAM_MAX) : LOCK_CAM_DEFAULT;
	prevCameraType = camera.CameraType;
	prevSubject = camera.CameraSubject;
	camera.CameraType = Enum.CameraType.Scriptable;
	camOwned = true;
}

function startLockCamera() {
	if (camBound || !hard) return;
	camBound = true;
	camCFrame = undefined;
	// 在預設鏡頭（Camera）之後、受擊震動 FieldImpact 與捕捉演出（Camera+1）之前，震動仍疊在鎖定鏡頭上。
	run.BindToRenderStep(LOCK_CAM_STEP, Enum.RenderPriority.Camera.Value + 0.5, stepLockCamera);
}

/** 刀／槍必殺會放掉軟鎖；硬鎖是玩家自己按的，必殺後繼續盯著原本那隻。 */
export function clearSoftAim() {
	if (!hard) clearAim();
}

/** Releases everything: the attack facing, the held lock and the pointers. The lord turns on his own again. */
export function clearAim() {
	endTurn();
	lock?.Disconnect();
	lock = undefined;
	steer(undefined);
	draw?.Disconnect();
	draw = undefined;
	marked = undefined;
	focus = undefined;
	marker.Enabled = false;
	hideRing();
	stopLockCamera();
	if (hard) {
		hard = false;
		hardChanged.Fire();
	}
}

/** 硬鎖是否開啟（按鈕顯示用）。 */
export function hardLockOn(): boolean {
	return hard;
}

/** 必殺按住瞄準用：硬鎖中且目標仍有效時，回傳從 root 指向該敵人的水平單位向量。 */
export function hardLockDirection(root: BasePart): Vector3 | undefined {
	const f = focus;
	if (!hard || !f || !f.part.IsDescendantOf(world) || f.health.Health <= 0) return undefined;
	return flatDir(f.part.Position.sub(root.Position));
}

export function onHardLockChanged(fn: () => void): void {
	hardChanged.Event.Connect(fn);
}

function liveLord(): LuaTuple<[Humanoid | undefined, BasePart | undefined]> {
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	const root = lord?.RootPart;
	if (!lord || !root || lord.Health <= 0) return $tuple(undefined, undefined);
	return $tuple(lord, root);
}

function currentWeapon(): LordWeapon {
	return focus?.weapon ?? "sword";
}

function taggedEnemies(): Set<Model> {
	const set = new Set<Model>();
	for (const m of tags.GetTagged(ENEMY_TAG)) if (m.IsA("Model")) set.add(m);
	return set;
}

export type HardLockResult = "locked" | "unlocked" | "too_far" | "no_enemy" | "blocked";

/** 場上是否有任何屬於自己、活著的敵人（不看距離、高度與視線）。 */
function anyLiveEnemy(): boolean {
	for (const m of tags.GetTagged(ENEMY_TAG)) {
		if (!m.IsA("Model")) continue;
		const part = m.PrimaryPart;
		const health = m.FindFirstChildOfClass("Humanoid");
		if (part && health && targetLive(m, part, health)) return true;
	}
	return false;
}

/**
 * 「鎖定」鈕狀態用：HARD_LOCK_RANGE（48 格）內是否有至少一隻可硬鎖的活敵人（同高度、屬於自己、看得到）。
 * 按鈕每 0.2 秒查一次即可。
 */
export function hasHardLockTarget(): boolean {
	const [lord, root] = liveLord();
	if (!lord || !root) return false;
	return pickHard(currentWeapon(), lord, root, HARD_LOCK_RANGE, taggedEnemies()) !== undefined;
}

/**
 * 「鎖定」鈕：關→開時鎖住範圍內最適合的活敵人（野將／精英優先）；開→關時解除。
 * 回傳結果：locked 已鎖定、unlocked 已解除、too_far 場上有活敵人但 48 格內沒有可鎖的（太遠或被擋）、
 * no_enemy 場上沒有活敵人、blocked 目前無法鎖定（死亡、暈眩、捕捉中等）。
 */
export function toggleHardLock(): HardLockResult {
	if (hard) {
		clearAim();
		return "unlocked";
	}
	const [lord, root] = liveLord();
	if (!lord || !root || !canTurn(lord, root) || player.GetAttribute("Capturing")) return "blocked";
	const enemies = taggedEnemies();
	const target = pickHard(currentWeapon(), lord, root, HARD_LOCK_RANGE, enemies);
	if (!target) return anyLiveEnemy() ? "too_far" : "no_enemy";
	endTurn();
	focus = target;
	hard = true;
	hold(lord, root, enemies, HARD_LOCK_RANGE - LOCK_RANGE_BUFFER);
	hardChanged.Fire();
	return "locked";
}

export function canTurn(h: Humanoid, root: BasePart) {
	return h.Health > 0 && h.RootPart === root && !root.Anchored && !h.Sit && !h.PlatformStand && (h.AutoRotate || h === steered);
}

/** Draws the gold pointers on the body centre of `part` (see bodyPart) for `seconds`. */
export function markTarget(part: BasePart, seconds: number) {
	draw?.Disconnect();
	const began = os.clock();
	draw = run.RenderStepped.Connect(() => {
		const cam = world.CurrentCamera;
		const age = os.clock() - began;
		if (!cam || age >= seconds || !part.Parent) {
			marker.Enabled = false;
			draw?.Disconnect();
			draw = undefined;
			return;
		}
		const [pixel, visible] = cam.WorldToViewportPoint(bodyPart(part).Position);
		marker.Enabled = visible;
		if (!visible) return;
		const scale = cam.ViewportSize.Y / (2 * math.tan(math.rad(cam.FieldOfView * 0.5)) * pixel.Z);
		const settle = math.max(0, 1 - age / 0.14);
		reticle.Position = UDim2.fromOffset(pixel.X, pixel.Y);
		reticle.Size = UDim2.fromOffset(math.clamp(scale * 3.5 + 18, 44, 165) + 20 * settle * settle, 18);
	});
}

// ---------- 目標光圈：只有一個，重複使用，不每幀建立物件 ----------
/** 敵人視覺身體的中心部件：UpperTorso，沒有就 Torso，再沒有（或已被移除）才退回傳入的根部件。只用於畫面，玩法仍用根部件。 */
function bodyPart(part: BasePart): BasePart {
	const model = part.Parent;
	const body = model?.IsA("Model") ? (model.FindFirstChild("UpperTorso") ?? model.FindFirstChild("Torso")) : undefined;
	return body?.IsA("BasePart") ? body : part;
}

// 軟鎖：金白色細圈；硬鎖：紅金色粗圈，會呼吸般脈動。BillboardGui 掛在 bodyPart 上、偏移為零，圈心即身體中心。
const ringGui = new Instance("BillboardGui");
ringGui.Name = "LockRing";
ringGui.AlwaysOnTop = true;
ringGui.LightInfluence = 0;
ringGui.Size = UDim2.fromOffset(58, 58);
ringGui.Enabled = false;
ringGui.ResetOnSpawn = false;
ringGui.Parent = player.WaitForChild("PlayerGui");
const ringFrame = new Instance("Frame");
ringFrame.BackgroundTransparency = 1;
ringFrame.AnchorPoint = new Vector2(0.5, 0.5);
ringFrame.Position = UDim2.fromScale(0.5, 0.5);
ringFrame.Size = UDim2.fromScale(1, 1);
ringFrame.Parent = ringGui;
new Instance("UICorner", ringFrame).CornerRadius = new UDim(0.5, 0);
const ringStroke = new Instance("UIStroke", ringFrame);
ringStroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
ringStroke.Thickness = 3;
const ringInner = new Instance("Frame");
ringInner.BackgroundTransparency = 1;
ringInner.AnchorPoint = new Vector2(0.5, 0.5);
ringInner.Position = UDim2.fromScale(0.5, 0.5);
ringInner.Size = UDim2.fromScale(0.62, 0.62);
ringInner.Parent = ringFrame;
new Instance("UICorner", ringInner).CornerRadius = new UDim(0.5, 0);
const ringInnerStroke = new Instance("UIStroke", ringInner);
ringInnerStroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
ringInnerStroke.Thickness = 1.5;
const SOFT_RING = Color3.fromRGB(255, 236, 170);
const HARD_RING = Color3.fromRGB(255, 84, 60);
const HARD_RING_INNER = Color3.fromRGB(255, 196, 70);
let ringPulse: RBXScriptConnection | undefined;
let ringStyle: boolean | undefined;

function hideRing() {
	ringGui.Enabled = false;
	ringGui.Adornee = undefined;
	ringPulse?.Disconnect();
	ringPulse = undefined;
}

function showRing(part: BasePart) {
	ringGui.StudsOffsetWorldSpace = Vector3.zero;
	ringGui.Adornee = bodyPart(part);
	if (ringStyle !== hard) {
		ringStyle = hard;
		ringStroke.Color = hard ? HARD_RING : SOFT_RING;
		ringInnerStroke.Color = hard ? HARD_RING_INNER : SOFT_RING;
		ringStroke.Thickness = hard ? 4.5 : 3;
		ringInner.Visible = hard;
		ringGui.Size = hard ? UDim2.fromOffset(70, 70) : UDim2.fromOffset(58, 58);
	}
	ringGui.Enabled = true;
	if (hard && !ringPulse) {
		const began = os.clock();
		ringPulse = run.RenderStepped.Connect(() => {
			const wave = 0.5 + 0.5 * math.sin((os.clock() - began) * 7);
			ringStroke.Transparency = 0.05 + 0.35 * wave;
			ringInnerStroke.Transparency = 0.4 - 0.3 * wave;
		});
	} else if (!hard && ringPulse) {
		ringPulse.Disconnect();
		ringPulse = undefined;
		ringStroke.Transparency = 0;
	}
}

/** Keeps the pointers on `part` while it is held; they restart only when the target changes. */
function showMark(part: BasePart | undefined) {
	if (part) showRing(part);
	else hideRing();
	if (part === marked) return;
	marked = part;
	if (part) {
		markTarget(part, math.huge);
		return;
	}
	draw?.Disconnect();
	draw = undefined;
	marker.Enabled = false;
}

/** 正在推移動（搖桿／WASD）的門檻：Humanoid.MoveDirection 的水平長度。 */
const MOVE_ACTIVE = 0.15;
/** 移動方向前方扇形：與 MoveDirection 的內積大於此值（約 ±69.5°）就算在前方。 */
const MOVE_CONE = 0.35;
/** 威脅等級：野將（關主）> 黃巾精英 > 一般。站著不動時只當同分決勝，硬鎖時優先。 */
function threat(model: Model): number {
	const kind = model.GetAttribute("EnemyKind");
	return kind === "general" ? 2 : kind === "elite" ? 1 : 0;
}

interface LordPose {
	root: BasePart;
	/** 水平移動方向（有推移動時），否則 undefined。 */
	move: Vector3 | undefined;
	look: Vector3;
	view: Vector3 | undefined;
}

function poseOf(lord: Humanoid, root: BasePart): LordPose {
	const camera = world.CurrentCamera;
	const look = flatDir(root.CFrame.LookVector) ?? Vector3.zAxis;
	const flatMove = new Vector3(lord.MoveDirection.X, 0, lord.MoveDirection.Z);
	return {
		root,
		move: flatMove.Magnitude > MOVE_ACTIVE ? flatMove.Unit : undefined,
		look,
		view: camera && flatDir(camera.CFrame.LookVector),
	};
}

interface Candidate {
	part: BasePart;
	health: Humanoid;
	dist: number;
	/** 與移動方向（沒推時為面向）的內積。 */
	forward: number;
	ahead: number;
	screen: number;
	/** 在移動方向前方扇形內。 */
	inCone: boolean;
}

/** 可以鎖的活敵人：在範圍內、同一高度、屬於自己、看得到。 */
function candidate(model: Model, pose: LordPose, range: number): Candidate | undefined {
	const part = model.PrimaryPart;
	if (!part || !part.IsDescendantOf(world)) return undefined;
	const delta = part.Position.sub(pose.root.Position);
	const flat = new Vector3(delta.X, 0, delta.Z);
	const dist = flat.Magnitude;
	if (dist < 0.1 || dist > range || math.abs(delta.Y) > MELEE_HEIGHT) return undefined;
	if (!ownerAllows(model, player.UserId)) return undefined;
	const health = model.FindFirstChildOfClass("Humanoid");
	if (!health || !targetLive(model, part, health)) return undefined;
	const dir = flat.Unit;
	const moveDot = (pose.move ?? pose.look).Dot(dir);
	const ahead = math.max(moveDot, pose.look.Dot(dir));
	if (!clearSight(pose.root, model, part.Position)) return undefined;
	return {
		part,
		health,
		dist,
		forward: moveDot,
		ahead,
		screen: pose.view?.Dot(dir) ?? ahead,
		inCone: pose.move !== undefined && moveDot > MOVE_CONE,
	};
}

function focusOf(model: Model, c: Candidate, lord: Humanoid, weapon: LordWeapon): Focus {
	return { model, part: c.part, health: c.health, lord, weapon, expires: os.clock() + STICKY };
}

/**
 * 軟鎖：攻擊時要面向的敵人。
 * - 有推移動：強烈優先移動方向前方扇形內的敵人（方向對齊＋距離），推向前方另一隻就立刻換過去，不再黏著原本那隻。
 * - 站著不動：距離＋靠近畫面中心，距離相近時野將／精英稍微優先；上一隻保留一點黏性。
 */
function pick(weapon: LordWeapon, lord: Humanoid, root: BasePart, range: number, enemies: Set<Model>, previous: Focus | undefined): Focus | undefined {
	const now = os.clock();
	const pose = poseOf(lord, root);
	const moving = pose.move !== undefined;
	let best: Focus | undefined;
	let high = -math.huge;
	for (const model of enemies) {
		const c = candidate(model, pose, range);
		if (!c) continue;
		const same = previous?.model === model && previous.lord === lord && previous.weapon === weapon && now < previous.expires;
		let score: number;
		if (moving) {
			// 前方扇形外的敵人不吃黏性，推向前方的敵人才能馬上接手。
			score = (c.inCone ? 2 : 0) + c.forward * 0.9 - (c.dist / range) * 0.8 + (same && c.inCone ? 0.12 : 0);
			if (!c.inCone && c.dist > 9 && c.ahead < 0.2 && c.screen < 0.55 && !(same && c.screen > -0.3)) continue;
		} else {
			// Rescue close flanks. At long range require a clear forward or camera cue; a target already held may be backed away from.
			if (c.dist > 9 && c.ahead < 0.2 && c.screen < 0.55 && !(same && c.screen > -0.3)) continue;
			score = c.screen * 0.55 - (c.dist / range) * 1.0 + threat(model) * 0.06 + (same ? 0.3 : 0);
		}
		if (score <= high) continue;
		high = score;
		best = focusOf(model, c, lord, weapon);
	}
	return best;
}

/** 硬鎖起手：範圍內優先野將／精英，其次移動方向（沒推時畫面中心）最對齊、最近的活敵人。 */
function pickHard(weapon: LordWeapon, lord: Humanoid, root: BasePart, range: number, enemies: Set<Model>): Focus | undefined {
	const pose = poseOf(lord, root);
	let best: Focus | undefined;
	let high = -math.huge;
	for (const model of enemies) {
		const c = candidate(model, pose, range);
		if (!c) continue;
		const aim = pose.move !== undefined ? c.forward : c.screen;
		const score = threat(model) * 3 + aim * 0.8 - c.dist / range;
		if (score <= high) continue;
		high = score;
		best = focusOf(model, c, lord, weapon);
	}
	return best;
}

function face(root: BasePart, aim: Vector3) {
	root.CFrame = CFrame.lookAt(root.Position, root.Position.add(aim));
}

/** The body's flat look and the signed yaw (radians) from it to `aim`. */
function yawTo(root: BasePart, aim: Vector3): LuaTuple<[Vector3 | undefined, number]> {
	const look = flatDir(root.CFrame.LookVector);
	return $tuple(look, look ? math.atan2(look.Z * aim.X - look.X * aim.Z, look.Dot(aim)) : 0);
}

/** Turns toward `aim` by at most `rate` radians a second. */
function turnTo(root: BasePart, aim: Vector3, rate: number, dt: number) {
	const [look, angle] = yawTo(root, aim);
	if (!look || math.abs(angle) < 0.005) return;
	face(root, CFrame.Angles(0, math.clamp(angle, -rate * dt, rate * dt), 0).VectorToWorldSpace(look));
}

/** Eases toward `aim`. Only the rotation changes; position and velocity stay with physics (jumps, gravity, knockback). */
function easeTo(root: BasePart, aim: Vector3, dt: number) {
	const [look, angle] = yawTo(root, aim);
	if (!look || math.abs(angle) < 0.002) return;
	face(root, CFrame.Angles(0, angle * (1 - math.exp(-LOCK_TURN_SPEED * dt)), 0).VectorToWorldSpace(look));
}

/** The swing's facing is held this long past the cooldown, then the held lock takes the body over. */
const LINGER = 0.15;
/** Turn rates (radians a second) of the body between swings and of the beam, which sweeps with weight. */
const SWING_TURN_RATE = 24;
const TRACK_RATE = 14;
const BEAM_RATE = 7;

/** A living, still-tagged enemy whose body is in the world. Dead enemies lose the tag at once but stay a while to fall and fade. */
function targetLive(model: Model, part: BasePart, health: Humanoid): boolean {
	return (
		model.IsDescendantOf(world) &&
		part.IsDescendantOf(model) &&
		health.Parent === model &&
		health.Health > 0 &&
		tags.HasTag(model, ENEMY_TAG) &&
		ownerAllows(model, player.UserId)
	);
}

/** Whether the lord himself can still be turned by the lock. */
function lordFree(lord: Humanoid, root: BasePart): boolean {
	return player.Character === root.Parent && canTurn(lord, root) && !player.GetAttribute("Capturing");
}

/** Whether the held target may still be locked. */
function holds(lord: Humanoid, root: BasePart, enemies: Set<Model>): boolean {
	const f = focus;
	// 硬鎖可能從按鈕開始，手上的 enemies 是當時的快照，所以硬鎖只看敵人標籤（targetLive）。
	if (!f || f.lord !== lord || !(hard || enemies.has(f.model)) || !targetLive(f.model, f.part, f.health)) return false;
	if (!lordFree(lord, root)) return false;
	const delta = f.part.Position.sub(root.Position);
	return new Vector3(delta.X, 0, delta.Z).Magnitude <= lockRange;
}

/**
 * The held target is gone (died, withdrawn, left range): lock the best live enemy still within the lock range instead,
 * or release. Returns whether a new target is held.
 */
function retarget(lord: Humanoid, root: BasePart, enemies: Set<Model>): boolean {
	const f = focus;
	if (!f || !lordFree(lord, root)) return false;
	const found = hard
		? pickHard(f.weapon, lord, root, lockRange, taggedEnemies())
		: pick(f.weapon, lord, root, lockRange, enemies, undefined);
	if (!found || !targetLive(found.model, found.part, found.health)) return false;
	focus = found;
	showMark(found.part);
	return true;
}

/** Locks onto `focus`: AutoRotate off, pointers on, and the body eased toward it on every frame no swing or beam owns. */
function hold(lord: Humanoid, root: BasePart, enemies: Set<Model>, reach: number) {
	if (!focus) {
		clearAim();
		return;
	}
	lockRange = hard ? HARD_LOCK_RANGE : reach + LOCK_RANGE_BUFFER;
	steer(lord);
	showMark(focus.part);
	if (hard) startLockCamera();
	lock?.Disconnect();
	lock = run.PreSimulation.Connect((dt) => {
		if (turn) return;
		if (!holds(lord, root, enemies) && !retarget(lord, root, enemies)) {
			clearAim();
			return;
		}
		const f = focus as Focus;
		f.expires = os.clock() + STICKY;
		if (facingHeld(root)) return;
		const aim = flatDir(f.part.Position.sub(root.Position));
		if (aim) easeTo(root, aim, dt);
	});
}

/**
 * A stroke whose clip turns the body right round, with nobody to aim at: walking does not turn the lord until the
 * turn is over, or the two turns add up and he comes out facing elsewhere.
 */
function holdFacing(lord: Humanoid, root: BasePart, seconds: number) {
	if (hard || !canTurn(lord, root)) return;
	endTurn();
	steer(lord);
	const began = os.clock();
	turn = run.PreSimulation.Connect(() => {
		if (os.clock() - began < seconds && lordFree(lord, root)) return;
		endTurn();
		releaseSoft();
	});
}

/** Called once per accepted local swing, never on idle camera movement. */
export function assistAttack(weapon: LordWeapon, root: BasePart, facing: Vector3, enemies: Set<Model>, stroke?: number): { dir: Vector3; target?: Model } {
	const spear = weapon === "spear" ? SPEAR_MOVES[(stroke ?? 1) - 1] : undefined;
	const cooldown = spear?.cooldown ?? ATTACKS[weapon].cooldown;
	const previous = focus;
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	const able = lord !== undefined && canTurn(lord, root);
	endTurn();
	if (!lord || !able) {
		clearAim();
		return { dir: facing };
	}
	const now = os.clock();
	const swordRange = stroke === CHARGE_THREE || stroke === CHARGE_SEVEN ? SWORD_WAVE.range : SWORD_LOCK_RANGE;
	const range = weapon === "sword" ? swordRange : weapon === "spear" ? SPEAR_LOCK_RANGE : ATTACKS.fan.range + BODY_RADIUS + FAN_OFFSET;
	let target: Focus | undefined;
	if (hard && focus && focus.lord === lord) {
		// 硬鎖：攻擊不換目標；原本那隻失效時改鎖範圍內下一隻，沒有就解除。
		target = holds(lord, root, enemies) ? focus : undefined;
		if (!target && retarget(lord, root, enemies)) target = focus;
		if (!target) {
			clearAim();
			return { dir: facing };
		}
		target = focus ?? target;
	} else target = pick(weapon, lord, root, range, enemies, previous);
	if (!target) {
		// 硬鎖中原本那隻還在就繼續盯著；軟鎖沒有目標就放開面向、收起標記。
		if (hard) {
			if (!lock || !holds(lord, root, enemies)) clearAim();
		} else {
			releaseSoft();
			if (spear?.fullTurn !== undefined) holdFacing(lord, root, spear.fullTurn);
		}
		return { dir: facing };
	}
	const delta = target.part.Position.sub(root.Position);
	// Allow for interpolation of server-owned NPCs and the trip back to the server.
	const delay = weapon === "fan" ? math.clamp(0.09 + player.GetNetworkPing(), 0.09, 0.2) : 0;
	const dir = (weapon === "fan" ? fanAim(delta, target.part.AssemblyLinearVelocity, delay, stroke) : flatDir(delta)) ?? facing;
	focus = target;
	if (hard) hold(lord, root, enemies, range);
	else {
		// 軟鎖：只在這一刀期間接管面向並顯示標記，不啟動持續鎖定。
		lockRange = range + LOCK_RANGE_BUFFER;
		steer(lord);
		showMark(target.part);
	}
	const fixed = spear !== undefined ? spear.contacts[spear.contacts.size() - 1] + 0.09 : weapon === "fan" ? fanRelease(stroke ?? 1) : 0.115;
	const release = cooldown + LINGER;
	turn = run.PreSimulation.Connect((dt) => {
		const age = os.clock() - now;
		// The full-turn sweep hits all around: the body keeps its facing until it is round, even when the target dies in it.
		if (spear?.fullTurn !== undefined && (spear.arcDeg >= 360 || spear.turnFrom !== undefined) && age >= (spear.turnFrom ?? 0) && age < spear.fullTurn && lordFree(lord, root)) return;
		// Same validity as the held lock (holds): target gone, dead, or the lord can no longer turn.
		if (focus !== target || !holds(lord, root, enemies)) {
			if (hard) clearAim();
			else {
				endTurn();
				releaseSoft();
			}
			return;
		}
		if (facingHeld(root)) return;
		if (age >= release) {
			// 出招結束：硬鎖繼續盯著敵人；軟鎖立刻放開面向、收起標記。
			endTurn();
			releaseSoft();
			return;
		}
		// Only the spear samples live facing at its contacts. Never redirect a released fan.
		if (age < fixed) turnTo(root, weapon === "spear" ? spearFacing(dir, target.part.Position.sub(root.Position)) : dir, SWING_TURN_RATE, dt);
		else turnTo(root, flatDir(target.part.Position.sub(root.Position)) ?? dir, TRACK_RATE, dt);
	});
	return { dir, target: weapon === "spear" ? target.model : undefined };
}

/** The fan ultimate: keeps the lord, and so the beam, on an enemy while he walks. With nobody to aim at he faces where he walks. */
export function assistBeam(root: BasePart, enemies: Set<Model>) {
	let target = focus;
	endTurn();
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	if (!lord || !canTurn(lord, root)) {
		clearAim();
		return;
	}
	const began = os.clock();
	const reach = BEAM_START + BEAM_LENGTH;
	let nextPick = 0;
	turn = run.PreSimulation.Connect((dt) => {
		const age = os.clock() - began;
		if (player.Character !== root.Parent || !canTurn(lord, root)
			|| player.GetAttribute("Capturing") || player.GetAttribute("FieldStunned")) {
			clearAim();
			return;
		}
		if (age >= BEAM_LOCK) {
			// A beam that ends on a live enemy leaves him locked; otherwise the lock moves on or lets go.
			endTurn();
			if (!hard) {
				// 軟鎖：光束結束就放開，走路恢復自由。
				releaseSoft();
				return;
			}
			lockRange = HARD_LOCK_RANGE;
			if (focus && holds(lord, root, enemies)) hold(lord, root, enemies, reach);
			else if (focus && retarget(lord, root, enemies)) hold(lord, root, enemies, reach);
			else clearAim();
			return;
		}
		if (age >= nextPick || !target || !targetLive(target.model, target.part, target.health)) {
			nextPick = age + 0.12;
			const found = hard
				? focus && holds(lord, root, enemies)
					? focus
					: retarget(lord, root, enemies)
						? focus
						: undefined
				: pick("fan", lord, root, reach, enemies, target);
			target = focus = found;
			showMark(found?.part);
			steer(found ? lord : undefined);
		}
		if (facingHeld(root)) return;
		const aim = target && flatDir(target.part.Position.sub(root.Position));
		if (aim) turnTo(root, aim, BEAM_RATE, dt);
	});
}

// A new body never inherits the old lock.
player.CharacterAdded.Connect(() => clearAim());
player.CharacterRemoving.Connect(() => clearAim());
// Nor does entering or leaving the dungeon: the old field's enemies are far away or gone.
player.GetAttributeChangedSignal(IN_DUNGEON).Connect(() => clearAim());
