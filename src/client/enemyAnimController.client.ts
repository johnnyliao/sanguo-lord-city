// 客戶端：全敵人統一動作控制器（待機呼吸、奔跑協調、受擊硬直、技能／變身姿勢＋正式 AnimationId 優先播軌）。
// 全系統僅此一處連接 PreAnimation 歸還與 PreSimulation 套用，並於每關節維護指數阻尼平滑狀態（1 - exp(-dt * rate)），
// 徹底杜絕多套動作互搶 Motor6D.Transform 與狀態切換時的硬切卡頓。
import { IN_DUNGEON } from "shared/dungeonNet";
import {
	ANIM_PREVIEW_TAG,
	ANIM_PROFILE_ATTR,
	BOSS_COMBO_SEQ_ATTR,
	BOW_BASH_SEQ_ATTR,
	ENEMY_ALERT_ATTR,
	FIELD_ENEMY_TAG,
	HEAVY_CLEAVE_SEQ_ATTR,
	PREVIEW_FLINCH_SEQ_ATTR,
	PREVIEW_RUN_SPEED_ATTR,
	SPEAR_THRUST_SEQ_ATTR,
	getModelAnimProfile,
	hasCustomAnimId,
	type EnemyAnimProfile,
	type EnemyAnimSlotConfig,
	type EnemyAnimSlotName,
} from "shared/enemyAnimProfiles";
import { getFieldRemotes } from "shared/fieldNet";
import { cleanupAllArcherBowVisuals, cleanupArcherBowVisual, updateArcherBowVisual } from "./archerBowVisual";
import {
	ENEMY_JOINT_COUNT,
	activeSkillPoseKind,
	activeSkillPoseSlot,
	collectEnemyJoints,
	dropEnemySkillPose,
	easeInOutQuad,
	easeOutQuad,
	getAimLineBowState,
	hasActiveSkillPose,
	readSkillPhase,
	setSkillPoseHooks,
	smootherstep,
	stepEnemySkillPose,
	worldRot,
	type EnemyJoint,
	type EnemyJointMap,
} from "./enemySkillPose";
import { cleanupAllSpearGripVisuals, cleanupSpearGripVisual, updateSpearGripVisual } from "./spearGripVisual";
import { SPEAR_GRIP_SLIDE, SPEAR_THRUST_DURATION, applySpearGuard, applySpearThrust, dropSpearGuard, type GripPlan } from "./spearGuardPose";
import {
	BOSS_COMBO_DURATION,
	evalBossComboPose,
	evalPolearmBossAmbient,
} from "./heavyBossPose";
import { dropMageAnim, isMageModel, mageJoints, stepMageAnim } from "./zhangjiaoPose";
import { BOW_BASH_SEC, applyBowAmbient, applyBowBash, applyBowShot } from "./archerPose";
import { applyFists } from "./handFist";
import { HEAVY_CLEAVE_SEC, HEAVY_GRIP_SLIDE, applyHeavyAmbient, applyHeavyCleave, applyHeavySkill } from "./heavyElitePose";
import { cleanupAllPolearmGripVisuals, cleanupPolearmGripVisual, updatePolearmGripVisual } from "./polearmGripVisual";

const CollectionService = game.GetService("CollectionService");
const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const localPlayer = Players.LocalPlayer;
const fieldRemotes = getFieldRemotes();

/** 超過此距離（studs）略過關節補間並歸還 Transform，兼顧手機幀率與發熱。 */
const MAX_ANIM_DIST = 95;
const STEAL_FOLDER_NAME = "StealGenerals";

interface CachedTrack {
	animId: string;
	anim: Animation;
	track: AnimationTrack;
}

interface TrackedEnemy {
	model: Model;
	humanoid: Humanoid;
	root: BasePart;
	profile: EnemyAnimProfile;
	joints: EnemyJointMap;
	/** 關節還沒送齊時，下次再找的時間與剩餘次數。 */
	nextJointScan: number;
	/** 最後一次真的有移動的位置與時間。 */
	movedFrom: Vector3;
	movedAt: number;
	jointScansLeft: number;
	phaseOffset: number;
	runWeight: number;
	alertWeight: number;
	stridePhase: number;
	lastHealth: number;
	flinchStartedAt: number;
	flinchUntil: number;
	lastFlinchAt: number;
	flinchTrackPlayedAt: number;
	bowBashStartedAt: number;
	bowBashUntil: number;
	bowBashTrackPlayedAt: number;
	spearThrustStartedAt: number;
	spearThrustUntil: number;
	spearThrustTrackPlayedAt: number;
	heavyCleaveStartedAt: number;
	heavyCleaveUntil: number;
	heavyCleaveTrackPlayedAt: number;
	bossComboStartedAt: number;
	bossComboUntil: number;
	bossComboTrackPlayedAt: number;
	bossComboSeq: number;
	culled: boolean;
	tracks: Map<EnemyAnimSlotName, CachedTrack>;
	jointStates: Map<EnemyJoint, CFrame>;
	activeTrackSlot?: EnemyAnimSlotName;
	conns: RBXScriptConnection[];
}

const tracked = new Map<Model, TrackedEnemy>();
/** PreSimulation 寫入前保存的 Animator Transform，於下一幀 PreAnimation 歸還。 */
const synced = new Map<EnemyJoint, CFrame>();
/** 單一敵人本幀各關節期望目標 Transform（由 commitSmoothedJoints 統一指數阻尼平滑寫入）。 */
const frameTargets = new Map<EnemyJoint, CFrame>();
let lastStepAt = os.clock();

function isValidEnemyModel(inst: Instance): inst is Model {
	if (!inst.IsA("Model") || !inst.IsDescendantOf(Workspace)) return false;
	if (Players.GetPlayerFromCharacter(inst) !== undefined) return false;
	if (string.sub(inst.Name, 1, 10) === "Companion_") return false;
	if (inst.FindFirstAncestor(STEAL_FOLDER_NAME) !== undefined) return false;
	if (
		inst.GetAttribute("EnemyKind") === undefined &&
		!CollectionService.HasTag(inst, FIELD_ENEMY_TAG) &&
		!CollectionService.HasTag(inst, ANIM_PREVIEW_TAG)
	) {
		return false;
	}
	const hum = inst.FindFirstChildOfClass("Humanoid");
	const root = inst.FindFirstChild("HumanoidRootPart");
	if (!hum || hum.Health <= 0 || !root || !root.IsA("BasePart")) return false;
	return true;
}

function parentFrameOf(joint: EnemyJoint): CFrame | undefined {
	const part = joint.Part0;
	if (!part) return undefined;
	if (joint.IsA("Motor6D")) return part.CFrame.Rotation.mul(joint.C0.Rotation);
	const att = joint.Attachment0;
	return att ? part.CFrame.Rotation.mul(att.CFrame.Rotation) : undefined;
}

/** 覆寫式目標計算：記錄本幀期望 Transform 至 frameTargets，交由 commitSmoothedJoints 連續平滑寫入。 */
function applyOverrideJoint(joint: EnemyJoint | undefined, ownWorldRot: CFrame, weight: number): void {
	if (!joint || !joint.Parent || weight <= 0.001) return;
	const parent = parentFrameOf(joint);
	if (!parent) return;
	const base = frameTargets.get(joint) ?? joint.Transform;
	const target = parent.Inverse().mul(ownWorldRot).mul(parent);
	frameTargets.set(joint, weight >= 0.999 ? target : base.Lerp(target, weight));
}

/** 直接指定關節本地 Transform（spearGuardPose.ts 已反算好），與本幀既有目標依 weight 混合。 */
function applyLocalJoint(joint: EnemyJoint | undefined, transform: CFrame, weight: number): void {
	if (!joint || !joint.Parent || weight <= 0.001) return;
	const base = frameTargets.get(joint) ?? joint.Transform;
	frameTargets.set(joint, weight >= 0.999 ? transform : base.Lerp(transform, weight));
}

/** 疊加式目標計算：在 Animator 基礎姿勢上疊加增量並寫入 frameTargets。 */
function applyAdditiveJoint(joint: EnemyJoint | undefined, ownWorldRot: CFrame, weight: number): void {
	if (!joint || !joint.Parent || weight <= 0.001) return;
	const parent = parentFrameOf(joint);
	if (!parent) return;
	const base = frameTargets.get(joint) ?? joint.Transform;
	const delta = parent.Inverse().mul(ownWorldRot).mul(parent);
	const composed = delta.mul(base);
	frameTargets.set(joint, weight >= 0.999 ? composed : base.Lerp(composed, weight));
}

/** 統一將本幀期望姿勢以指數阻尼（1 - exp(-dt * rate)）平滑寫入有介入的關節，未介入的關節（如奔跑雙腿）零延遲交由 Animator。 */
function commitSmoothedJoints(entry: TrackedEnemy, dt: number, smoothRate: number): void {
	const alpha = 1 - math.exp(-math.clamp(dt, 0, 0.1) * smoothRate);
	for (const j of entry.joints.all) {
		if (!j.Parent) continue;
		const targeted = frameTargets.get(j);
		const prev = entry.jointStates.get(j);
		if (targeted === undefined && prev === undefined) continue;
		const base = j.Transform;
		const target = targeted ?? base;
		const smoothed = prev !== undefined ? prev.Lerp(target, alpha) : base.Lerp(target, alpha);
		if (targeted === undefined) {
			const posDiff = smoothed.Position.sub(base.Position).Magnitude;
			const lookDiff = 1 - math.min(1, math.abs(smoothed.LookVector.Dot(base.LookVector)));
			const upDiff = 1 - math.min(1, math.abs(smoothed.UpVector.Dot(base.UpVector)));
			if (posDiff < 0.004 && lookDiff < 0.0005 && upDiff < 0.0005) {
				entry.jointStates.delete(j);
				continue;
			}
		}
		entry.jointStates.set(j, smoothed);
		if (synced.get(j) === undefined) synced.set(j, base);
		j.Transform = smoothed;
	}
	frameTargets.clear();
}

function restoreEntryJoints(entry: TrackedEnemy, resetIdentity: boolean): void {
	entry.jointStates.clear();
	for (const j of entry.joints.all) {
		const saved = synced.get(j);
		synced.delete(j);
		if (!j.Parent) continue;
		if (resetIdentity) j.Transform = CFrame.identity;
		else if (saved !== undefined) j.Transform = saved;
	}
}

function getOrLoadTrack(entry: TrackedEnemy, slot: EnemyAnimSlotName, cfg: EnemyAnimSlotConfig): AnimationTrack | undefined {
	const animId = cfg.animId;
	if (animId === undefined || animId.size() === 0) return undefined;
	const existing = entry.tracks.get(slot);
	if (existing && existing.animId === animId) return existing.track;
	if (existing) {
		pcall(() => existing.track.Stop(0));
		existing.anim.Destroy();
		entry.tracks.delete(slot);
	}
	let animator = entry.humanoid.FindFirstChildOfClass("Animator");
	if (!animator) {
		animator = new Instance("Animator");
		animator.Parent = entry.humanoid;
	}
	const anim = new Instance("Animation");
	anim.Name = `EnemySlot_${slot}`;
	anim.AnimationId = animId;
	const [ok, loaded] = pcall(() => animator!.LoadAnimation(anim));
	if (!ok || !loaded) {
		anim.Destroy();
		return undefined;
	}
	const track = loaded as AnimationTrack;
	if (cfg.priority !== undefined) track.Priority = cfg.priority;
	if (cfg.looped !== undefined) track.Looped = cfg.looped;
	entry.tracks.set(slot, { animId, anim, track });
	return track;
}

function stopCustomTracks(entry: TrackedEnemy, exceptSlot?: EnemyAnimSlotName, instant = false): void {
	for (const [slot, cached] of entry.tracks) {
		if (slot === exceptSlot) continue;
		if (cached.track.IsPlaying) {
			const fadeOut = instant ? 0 : (entry.profile.slots[slot].fadeOut ?? 0.14);
			pcall(() => cached.track.Stop(fadeOut));
		}
	}
	if (exceptSlot === undefined || entry.activeTrackSlot !== exceptSlot) {
		entry.activeTrackSlot = exceptSlot;
	}
}

function destroyCustomTracks(entry: TrackedEnemy): void {
	for (const [, cached] of entry.tracks) {
		pcall(() => cached.track.Stop(0));
		cached.anim.Destroy();
	}
	entry.tracks.clear();
	entry.activeTrackSlot = undefined;
}

/** 若該槽位設有正式 AnimationId，播官方 AnimationTrack 並回傳 true（跳過程式補間）。 */
function playCustomSlotIfConfigured(entry: TrackedEnemy, slot: EnemyAnimSlotName, speedScale = 1): boolean {
	const cfg = entry.profile.slots[slot];
	if (!hasCustomAnimId(cfg)) {
		if (entry.activeTrackSlot === slot) stopCustomTracks(entry, undefined, false);
		return false;
	}
	const track = getOrLoadTrack(entry, slot, cfg);
	if (!track) return false;
	stopCustomTracks(entry, slot, false);
	const speed = (cfg.speed ?? 1) * speedScale;
	if (!track.IsPlaying) {
		pcall(() => track.Play(cfg.fadeIn ?? 0.12, 1, speed));
	} else {
		pcall(() => track.AdjustSpeed(speed));
	}
	entry.activeTrackSlot = slot;
	return true;
}

function triggerFlinch(entry: TrackedEnemy, now: number, bypassCooldown = false): void {
	if (entry.humanoid.Health <= 0 || entry.culled) return;
	// 技能前搖／衝鋒／變身霸體期間絕不打斷動作
	if (hasActiveSkillPose(entry.model) || entry.model.GetAttribute("BossTransforming") === true) return;
	if (!bypassCooldown && now - entry.lastFlinchAt < entry.profile.hitFlinch.cooldown) return;
	entry.lastFlinchAt = now;
	entry.flinchStartedAt = now;
	entry.flinchUntil = now + entry.profile.hitFlinch.duration;
}

function untrackEnemy(model: Model, resetIdentity: boolean): void {
	const entry = tracked.get(model);
	dropMageAnim(model);
	dropSpearGuard(model);
	dropEnemySkillPose(model);
	cleanupArcherBowVisual(model);
	cleanupSpearGripVisual(model);
	cleanupPolearmGripVisual(model);
	if (!entry) return;
	tracked.delete(model);
	for (const c of entry.conns) c.Disconnect();
	destroyCustomTracks(entry);
	restoreEntryJoints(entry, resetIdentity);
}

function trackEnemy(inst: Instance): TrackedEnemy | undefined {
	if (!isValidEnemyModel(inst)) return undefined;
	const existing = tracked.get(inst);
	if (existing) return existing;

	const humanoid = inst.FindFirstChildOfClass("Humanoid")!;
	const root = inst.FindFirstChild("HumanoidRootPart") as BasePart;
	const joints = collectEnemyJoints(inst);
	if (joints.all.size() === 0) return undefined;

	const entry: TrackedEnemy = {
		model: inst,
		humanoid,
		root,
		profile: getModelAnimProfile(inst),
		joints,
		nextJointScan: 0,
		movedFrom: Vector3.zero,
		movedAt: 0,
		jointScansLeft: 20,
		phaseOffset: math.random() * math.pi * 2,
		runWeight: 0,
		alertWeight: inst.GetAttribute(ENEMY_ALERT_ATTR) === true ? 1 : 0,
		stridePhase: math.random() * math.pi * 2,
		lastHealth: humanoid.Health,
		flinchStartedAt: 0,
		flinchUntil: 0,
		lastFlinchAt: -10,
		flinchTrackPlayedAt: -10,
		bowBashStartedAt: 0,
		bowBashUntil: 0,
		bowBashTrackPlayedAt: -10,
		spearThrustStartedAt: 0,
		spearThrustUntil: 0,
		spearThrustTrackPlayedAt: -10,
		heavyCleaveStartedAt: 0,
		heavyCleaveUntil: 0,
		heavyCleaveTrackPlayedAt: -10,
		bossComboStartedAt: 0,
		bossComboUntil: 0,
		bossComboTrackPlayedAt: -10,
		bossComboSeq: 0,
		culled: false,
		tracks: new Map(),
		jointStates: new Map(),
		conns: [],
	};

	entry.conns.push(
		humanoid.HealthChanged.Connect((hp) => {
			if (hp <= 0) {
				untrackEnemy(inst, true);
				return;
			}
			if (hp < entry.lastHealth) {
				triggerFlinch(entry, os.clock());
			}
			entry.lastHealth = hp;
		}),
		humanoid.Died.Once(() => untrackEnemy(inst, true)),
		inst.AncestryChanged.Connect((_, parent) => {
			if (!parent || !inst.IsDescendantOf(Workspace)) untrackEnemy(inst, true);
		}),
		inst.GetAttributeChangedSignal(ANIM_PROFILE_ATTR).Connect(() => {
			entry.profile = getModelAnimProfile(inst);
		}),
		inst.GetAttributeChangedSignal(BOW_BASH_SEQ_ATTR).Connect(() => {
			const seq = inst.GetAttribute(BOW_BASH_SEQ_ATTR);
			if (!typeIs(seq, "number") || seq <= 0) return;
			const now = os.clock();
			entry.bowBashStartedAt = now;
			entry.bowBashUntil = now + BOW_BASH_SEC;
		}),
		inst.GetAttributeChangedSignal(SPEAR_THRUST_SEQ_ATTR).Connect(() => {
			const seq = inst.GetAttribute(SPEAR_THRUST_SEQ_ATTR);
			if (!typeIs(seq, "number") || seq <= 0) return;
			const now = os.clock();
			entry.spearThrustStartedAt = now;
			entry.spearThrustUntil = now + SPEAR_THRUST_DURATION;
		}),
		inst.GetAttributeChangedSignal(HEAVY_CLEAVE_SEQ_ATTR).Connect(() => {
			const seq = inst.GetAttribute(HEAVY_CLEAVE_SEQ_ATTR);
			if (!typeIs(seq, "number") || seq <= 0) return;
			const now = os.clock();
			entry.heavyCleaveStartedAt = now;
			entry.heavyCleaveUntil = now + HEAVY_CLEAVE_SEC;
		}),
		inst.GetAttributeChangedSignal(BOSS_COMBO_SEQ_ATTR).Connect(() => {
			const seq = inst.GetAttribute(BOSS_COMBO_SEQ_ATTR);
			if (!typeIs(seq, "number") || seq <= 0) return;
			const now = os.clock();
			entry.bossComboSeq = seq;
			entry.bossComboStartedAt = now;
			entry.bossComboUntil = now + BOSS_COMBO_DURATION;
		}),
		inst.GetAttributeChangedSignal(PREVIEW_FLINCH_SEQ_ATTR).Connect(() => {
			const seq = inst.GetAttribute(PREVIEW_FLINCH_SEQ_ATTR);
			if (!typeIs(seq, "number") || seq <= 0) return;
			triggerFlinch(entry, os.clock(), true);
		}),
	);

	tracked.set(inst, entry);
	return entry;
}

function viewerPosition(): Vector3 | undefined {
	const root = localPlayer.Character?.FindFirstChild("HumanoidRootPart");
	if (root?.IsA("BasePart")) return root.Position;
	return Workspace.CurrentCamera?.CFrame.Position;
}

function lerpNum(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

/** 弓兵貼身：雙手抓弓斜劈（若設有正式 basicAttack.animId 則優先播官方動作）。 */
function stepBowBashPose(entry: TrackedEnemy, now: number, dt: number): boolean {
	if (now >= entry.bowBashUntil) return false;
	const basicCfg = entry.profile.slots.basicAttack;
	if (hasCustomAnimId(basicCfg)) {
		if (entry.bowBashTrackPlayedAt !== entry.bowBashStartedAt) {
			entry.bowBashTrackPlayedAt = entry.bowBashStartedAt;
			playCustomSlotIfConfigured(entry, "basicAttack", 1);
		}
		updateArcherBowVisual(entry.model, undefined, now, dt, 0);
		return true;
	}
	const plan = applyBowBash(entry.model, entry.joints, now - entry.bowBashStartedAt, applyLocalJoint);
	updateArcherBowVisual(entry.model, undefined, now, dt, 1, plan);
	return true;
}

/** 長槍步兵普攻（中華長槍「攔拿扎」：攔拿小圓蓄力 → 左弓步腰胯滑把彈刺 → 白蠟桿抖槍彈震 → 急速抽回警戒）。 */
function stepSpearThrustPose(entry: TrackedEnemy, now: number, dt: number): number | undefined {
	if (now >= entry.spearThrustUntil) return undefined;
	const basicCfg = entry.profile.slots.basicAttack;
	if (hasCustomAnimId(basicCfg)) {
		cleanupSpearGripVisual(entry.model);
		if (entry.spearThrustTrackPlayedAt !== entry.spearThrustStartedAt) {
			entry.spearThrustTrackPlayedAt = entry.spearThrustStartedAt;
			playCustomSlotIfConfigured(entry, "basicAttack", 1);
		}
		return 18;
	}

	updateSpearGripVisual(entry.model, applySpearThrust(entry.model, entry.joints, now - entry.spearThrustStartedAt, applyLocalJoint), dt);
	// 起手 0.1 秒從原本姿勢滑進來，之後完全照算好的位置走，手和槍才不會錯開。
	return now - entry.spearThrustStartedAt < 0.1 ? 40 : 1000;
}

/** 菁英的槍跟著算好的雙手走。elapsed：這個動作開始多久；起手 0.1 秒從原本姿勢滑進來。 */
function holdHeavy(entry: TrackedEnemy, plan: GripPlan | undefined, elapsed: number, dt: number): number {
	const rate = elapsed < 0.1 ? 40 : 1000;
	updatePolearmGripVisual(entry.model, "orig", dt, plan && { plan, slide: HEAVY_GRIP_SLIDE, rate });
	return rate;
}

/** 重甲菁英普攻：舉槍過頭 → 跨步劈下 → 收回（優先檢查正式 basicAttack.animId）。 */
function stepHeavyCleavePose(entry: TrackedEnemy, now: number, dt: number): boolean {
	if (now >= entry.heavyCleaveUntil) return false;
	const basicCfg = entry.profile.slots.basicAttack;
	if (hasCustomAnimId(basicCfg)) {
		cleanupPolearmGripVisual(entry.model);
		if (entry.heavyCleaveTrackPlayedAt !== entry.heavyCleaveStartedAt) {
			entry.heavyCleaveTrackPlayedAt = entry.heavyCleaveStartedAt;
			playCustomSlotIfConfigured(entry, "basicAttack", 1);
		}
		return true;
	}
	const elapsed = now - entry.heavyCleaveStartedAt;
	holdHeavy(entry, applyHeavyCleave(entry.model, entry.joints, elapsed, applyLocalJoint), elapsed, dt);
	return true;
}

/** 張遼普攻：奇偶交替大開大合雙手長戟橫掃與斜劈（優先檢查正式 basicAttack.animId）。 */
function stepBossComboPose(entry: TrackedEnemy, now: number, dt: number, basis: CFrame, inv: CFrame): boolean {
	if (now >= entry.bossComboUntil) return false;
	const basicCfg = entry.profile.slots.basicAttack;
	if (hasCustomAnimId(basicCfg)) {
		cleanupPolearmGripVisual(entry.model);
		if (entry.bossComboTrackPlayedAt !== entry.bossComboStartedAt) {
			entry.bossComboTrackPlayedAt = entry.bossComboStartedAt;
			playCustomSlotIfConfigured(entry, "basicAttack", 1);
		}
		return true;
	}
	const t = math.clamp((now - entry.bossComboStartedAt) / BOSS_COMBO_DURATION, 0, 1);
	evalBossComboPose(entry.joints, t, entry.bossComboSeq, basis, inv, applyOverrideJoint);
	updatePolearmGripVisual(entry.model, "orig", dt);
	return true;
}

/** 評估一般待機／警戒／跑步／受擊硬直，並回傳本幀建議的平滑阻尼速率。 */
function stepAmbientPose(entry: TrackedEnemy, now: number, dt: number, basis: CFrame, inv: CFrame): number {
	const profile = entry.profile;
	const vel = entry.root.AssemblyLinearVelocity;
	// 角色停下後，玩家端的速度可能卡在最後的值，所以要看位置有沒有真的在變。
	if (entry.root.Position.sub(entry.movedFrom).Magnitude > 0.08) {
		entry.movedFrom = entry.root.Position;
		entry.movedAt = now;
	}
	const previewSpeed = entry.model.GetAttribute(PREVIEW_RUN_SPEED_ATTR);
	const horizSpeed =
		typeIs(previewSpeed, "number") && previewSpeed > 0
			? previewSpeed
			: now - entry.movedAt > 0.15 ? 0 : new Vector3(vel.X, 0, vel.Z).Magnitude;
	const moving = horizSpeed >= profile.run.minSpeed;
	const rate = moving ? profile.run.blendInRate : profile.run.blendOutRate;
	const blendAlpha = 1 - math.exp(-dt * rate);
	entry.runWeight = entry.runWeight + ((moving ? 1 : 0) - entry.runWeight) * blendAlpha;
	if (entry.runWeight < 0.002) entry.runWeight = 0;
	else if (entry.runWeight > 0.998) entry.runWeight = 1;

	const speedRatio = math.clamp(horizSpeed / math.max(1, profile.run.refSpeed), 0.35, 1.45);
	if (entry.runWeight > 0.01) {
		entry.stridePhase += dt * profile.run.strideFreq * speedRatio;
	}

	// 受擊硬直：優先檢查正式 AnimationId，未設則走流暢後仰回彈曲線
	let flinchWeight = 0;
	let usingCustomFlinch = false;
	const flinchActive = now < entry.flinchUntil && entry.model.GetAttribute("BossTransforming") !== true;
	if (flinchActive) {
		const flinchCfg = profile.slots.hitFlinch;
		if (hasCustomAnimId(flinchCfg)) {
			usingCustomFlinch = true;
			if (entry.flinchTrackPlayedAt !== entry.flinchStartedAt) {
				entry.flinchTrackPlayedAt = entry.flinchStartedAt;
				playCustomSlotIfConfigured(entry, "hitFlinch", 1);
			}
		} else {
			const t = math.clamp((now - entry.flinchStartedAt) / math.max(0.05, profile.hitFlinch.duration), 0, 1);
			flinchWeight = t < 0.28 ? easeOutQuad(t / 0.28) : 1 - easeInOutQuad((t - 0.28) / 0.72);
		}
	}

	// 待機／奔跑：若對應槽位有正式 AnimationId 則交由官方 Track 播放並跳過程式補間
	const ambientSlot: EnemyAnimSlotName = entry.runWeight >= 0.35 ? "run" : "idle";
	const usedCustomAmbient = usingCustomFlinch
		? hasCustomAnimId(profile.slots[ambientSlot])
		: playCustomSlotIfConfigured(entry, ambientSlot, ambientSlot === "run" ? speedRatio : 1);

	const j = entry.joints;
	const isAlert = entry.model.GetAttribute(ENEMY_ALERT_ATTR) === true;
	const alertTarget = isAlert ? 1 : 0;
	entry.alertWeight = entry.alertWeight + (alertTarget - entry.alertWeight) * (1 - math.exp(-dt * 8));
	if (entry.alertWeight < 0.002) entry.alertWeight = 0;
	else if (entry.alertWeight > 0.998) entry.alertWeight = 1;

	// ── 重甲菁英（heavy_elite）與張遼（polearm_boss）專屬細雕姿態管線 ──
	if (profile.id === "heavy_elite" || profile.id === "polearm_boss") {
		if (usedCustomAmbient || usingCustomFlinch) {
			cleanupPolearmGripVisual(entry.model);
			return 14;
		}
		if (profile.id === "heavy_elite") {
			const breath = math.sin(now * profile.idle.breathSpeed + entry.phaseOffset) * 0.025;
			const run = entry.runWeight;
			const stride = run > 0.01 ? run : 0;
			const tilt = breath + profile.run.forwardLean * run + math.abs(math.cos(entry.stridePhase)) * 0.045 * stride + profile.hitFlinch.waistBackPitch * flinchWeight;
			const sway = math.sin(entry.stridePhase) * profile.run.waistTwistAmp * stride + profile.hitFlinch.waistYaw * flinchWeight;
			const plan = applyHeavyAmbient(entry.model, j, math.max(entry.alertWeight, run), run, tilt, sway, applyLocalJoint);
			updatePolearmGripVisual(entry.model, "orig", dt, plan && { plan, slide: HEAVY_GRIP_SLIDE, rate: 20 });
			return 20;
		}
		const res = evalPolearmBossAmbient(j, profile, now, entry.phaseOffset, entry.runWeight, entry.alertWeight, entry.stridePhase, flinchWeight, basis, inv, applyOverrideJoint);
		updatePolearmGripVisual(entry.model, res.gripMode, dt);
		return res.smoothRate;
	}

	// ── 長槍步兵（spear_infantry）專屬五段姿態管線 ──
	if (profile.id === "spear_infantry") {
		if (usedCustomAmbient || usingCustomFlinch) {
			cleanupSpearGripVisual(entry.model);
			return 14;
		}
		const breath = math.sin(now * profile.idle.breathSpeed + entry.phaseOffset);
		const combatW = math.clamp(math.max(entry.alertWeight, entry.runWeight, flinchWeight > 0.05 ? 1 : 0), 0, 1);
		const rw = entry.runWeight;
		const strideBob = rw > 0.01 ? math.sin(entry.stridePhase * 2) * 0.045 * rw : 0;
		const strideSway = rw > 0.01 ? math.sin(entry.stridePhase) * 0.065 * rw : 0;
		const f = profile.hitFlinch;

		// 待機（combatW = 0）：最快呼吸節奏、右手前側握垂直撐地長槍、左手自然垂放
		// 警戒／跑步／受擊（combatW = 1）：雙手持槍微側身、一前一後、槍頭筆直朝前
		const idleW = 1 - combatW;
		const waistPitch =
			breath * profile.idle.waistPitchAmp * idleW +
			(0.04 + profile.run.forwardLean * rw + strideBob + breath * 0.02 * (1 - rw)) * combatW +
			f.waistBackPitch * flinchWeight;
		const waistYaw = (-0.36 + strideSway) * combatW + f.waistYaw * flinchWeight;

		const waistWorld = worldRot(basis, inv, waistPitch, waistYaw, 0);
		const waistInv = waistWorld.Inverse();
		applyOverrideJoint(j.waist, waistWorld, 1);
		applyOverrideJoint(j.neck, worldRot(basis, inv, 0.02 + f.waistBackPitch * 0.35 * flinchWeight, 0, 0).mul(waistInv), combatW > 0.05 ? combatW : 0.4);

		// 左手：待機垂放；警戒／跑步／受擊前伸扶穩長槍前 1/3～中段
		const lsPitch =
			lerpNum(profile.idle.leftArmHoldPitch, 0.96 + strideBob * 0.9, combatW) + f.leftShoulderKick * flinchWeight;
		const lsYaw = lerpNum(0, 0.24, combatW);
		const lsRoll = lerpNum(breath * profile.idle.shoulderRollAmp, 0.12, combatW);
		const lePitch = lerpNum(0.08, 0.52 + strideBob * 0.5, combatW);

		// 右手：待機握垂直撐地長槍中段；警戒／跑步／受擊寬距握持槍尾後段預留滑把前伸餘裕
		const rsPitch =
			lerpNum(profile.idle.rightArmHoldPitch, 0.32 + strideBob * 0.8, combatW) + f.rightShoulderKick * flinchWeight;
		const rsYaw = lerpNum(-0.08, -0.22, combatW);
		const rsRoll = lerpNum(-0.1 - breath * profile.idle.shoulderRollAmp, -0.16, combatW);
		const rePitch = lerpNum(0.38, 0.96 + strideBob * 0.4, combatW);

		applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, lsPitch, lsYaw, lsRoll).mul(waistInv), 1);
		applyOverrideJoint(j.leftElbow, worldRot(basis, inv, lePitch, 0, 0), 1);
		applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, rsPitch, rsYaw, rsRoll).mul(waistInv), 1);
		applyOverrideJoint(j.rightElbow, worldRot(basis, inv, rePitch, 0, 0), 1);

		// 持槍架勢：雙手位置直接反算，蓋掉上面待機用的手臂角度。
		const twoHanded = combatW > 0.01 && applySpearGuard(
			entry.model, j, combatW, profile.run.forwardLean * rw + strideBob + f.waistBackPitch * flinchWeight, strideSway + f.waistYaw * flinchWeight, applyLocalJoint,
		);
		if (!twoHanded) applyFists(entry.model, 0, 1);

		updateSpearGripVisual(
			entry.model,
			{
				combatBlend: combatW,
				twoHanded,
				thrustSlide: SPEAR_GRIP_SLIDE,
				aimLift: 0.075,
				pitchBias: strideBob * 0.6 + flinchWeight * 0.14,
			},
			dt,
		);
		return flinchWeight > 0.02 ? 22 : 12;
	}

	// ── 其餘兵種（bow_archer／heavy_elite／polearm_boss）待機／跑步／受擊 ──
	let waistPitch = 0;
	let waistYaw = 0;
	let leftShoulderPitch = 0;
	let leftShoulderRoll = 0;
	let leftElbowPitch = 0;
	let rightShoulderPitch = 0;
	let rightShoulderRoll = 0;
	let rightElbowPitch = 0;

	if (!usedCustomAmbient) {
		const idleW = 1 - entry.runWeight;
		if (idleW > 0.005) {
			const breath = math.sin(now * profile.idle.breathSpeed + entry.phaseOffset);
			waistPitch += breath * profile.idle.waistPitchAmp * idleW;
			leftShoulderPitch += profile.idle.leftArmHoldPitch * idleW;
			rightShoulderPitch += profile.idle.rightArmHoldPitch * idleW;
			leftShoulderRoll += breath * profile.idle.shoulderRollAmp * idleW;
			rightShoulderRoll -= breath * profile.idle.shoulderRollAmp * idleW;
		}
		if (entry.runWeight > 0.005) {
			const rw = entry.runWeight;
			const swing = math.sin(entry.stridePhase);
			waistPitch += profile.run.forwardLean * rw;
			waistYaw += swing * profile.run.waistTwistAmp * rw;
			leftShoulderPitch += swing * profile.run.leftSwingAmp * rw;
			rightShoulderPitch -= swing * profile.run.rightSwingAmp * rw;
			leftElbowPitch += profile.run.elbowBend * rw;
			rightElbowPitch += profile.run.elbowBend * rw;
		}
	}

	if (flinchWeight > 0.005) {
		const f = profile.hitFlinch;
		waistPitch += f.waistBackPitch * flinchWeight;
		waistYaw += f.waistYaw * flinchWeight;
		rightShoulderPitch += f.rightShoulderKick * flinchWeight;
		leftShoulderPitch += f.leftShoulderKick * flinchWeight;
	}

	if (math.abs(waistPitch) > 0.001 || math.abs(waistYaw) > 0.001) {
		applyAdditiveJoint(j.waist, worldRot(basis, inv, waistPitch, waistYaw, 0), 1);
	}
	if (math.abs(leftShoulderPitch) > 0.001 || math.abs(leftShoulderRoll) > 0.001) {
		applyAdditiveJoint(j.leftShoulder, worldRot(basis, inv, leftShoulderPitch, 0, leftShoulderRoll), 1);
	}
	if (math.abs(leftElbowPitch) > 0.001) {
		applyAdditiveJoint(j.leftElbow, worldRot(basis, inv, leftElbowPitch, 0, 0), 1);
	}
	if (math.abs(rightShoulderPitch) > 0.001 || math.abs(rightShoulderRoll) > 0.001) {
		applyAdditiveJoint(j.rightShoulder, worldRot(basis, inv, rightShoulderPitch, 0, rightShoulderRoll), 1);
	}
	if (math.abs(rightElbowPitch) > 0.001) {
		applyAdditiveJoint(j.rightElbow, worldRot(basis, inv, rightElbowPitch, 0, 0), 1);
	}

	// 黃巾弓兵：警戒或跑步時照算好的持弓架勢；沒發現人就垂手拿著。
	if (profile.id === "bow_archer") {
		const bowW = usedCustomAmbient ? 0 : math.max(entry.alertWeight, entry.runWeight);
		const plan = bowW > 0.01
			? applyBowAmbient(entry.model, j, bowW, entry.runWeight, profile.run.forwardLean * 0.4 * entry.runWeight + profile.hitFlinch.waistBackPitch * flinchWeight, math.sin(entry.stridePhase) * profile.run.waistTwistAmp * entry.runWeight, applyLocalJoint)
			: undefined;
		if (!plan) applyFists(entry.model, 1, 0);
		updateArcherBowVisual(entry.model, undefined, now, dt, bowW, plan);
	}

	return flinchWeight > 0.02 ? 22 : 11;
}

// 掛接 enemySkillPose.ts 回呼，讓所有技能前搖／變身與取消都匯流到本控制器。
setSkillPoseHooks({
	onPoseStarted: (model) => {
		const entry = trackEnemy(model);
		if (entry) entry.flinchUntil = 0;
	},
	onPoseReset: (model, resetIdentity) => {
		cleanupArcherBowVisual(model);
		cleanupSpearGripVisual(model);
		cleanupPolearmGripVisual(model);
		const entry = tracked.get(model);
		if (!entry) return;
		stopCustomTracks(entry, undefined, resetIdentity);
		restoreEntryJoints(entry, resetIdentity);
	},
	onAllCleared: () => {
		cleanupAllArcherBowVisuals();
		cleanupAllSpearGripVisuals();
		cleanupAllPolearmGripVisuals();
		for (const [, entry] of tracked) {
			stopCustomTracks(entry, undefined, true);
			restoreEntryJoints(entry, true);
		}
		for (const [j] of synced) {
			if (j.Parent) j.Transform = CFrame.identity;
		}
		synced.clear();
	},
});

/** 模型剛複製到客戶端時，身體部件可能還沒到齊；登記失敗就在幾秒內重試，否則整場都沒有動作。 */
function trackWhenReady(inst: Instance, tag: string): void {
	if (trackEnemy(inst) || !inst.IsA("Model")) return;
	task.spawn(() => {
		for (let i = 0; i < 20; i++) {
			task.wait(0.25);
			if (!inst.Parent || !CollectionService.HasTag(inst, tag) || trackEnemy(inst)) return;
		}
	});
}

// 初始掃描與後續敵人（含 Studio 動作預覽模型）增刪追蹤
for (const tag of [FIELD_ENEMY_TAG, ANIM_PREVIEW_TAG]) {
	for (const inst of CollectionService.GetTagged(tag)) {
		trackWhenReady(inst, tag);
	}
	CollectionService.GetInstanceAddedSignal(tag).Connect((inst) => {
		trackWhenReady(inst, tag);
	});
	CollectionService.GetInstanceRemovedSignal(tag).Connect((inst) => {
		if (inst.IsA("Model")) untrackEnemy(inst, true);
	});
}

// 玩家命中敵人回饋：同步觸發受擊硬直（受每人冷卻節流保護，不抽搐、不打斷技能霸體）。
fieldRemotes.Hit.OnClientEvent.Connect((target: Model | undefined, damage: number, _point: Vector3, _id: string | undefined, _kind: unknown, _count: number, kill?: boolean) => {
	if (!target || kill === true || damage <= 0) return;
	const entry = tracked.get(target);
	if (entry) triggerFlinch(entry, os.clock());
});

// 進出副本切換時完整歸還所有關節並清理失效敵人
localPlayer.GetAttributeChangedSignal(IN_DUNGEON).Connect(() => {
	cleanupAllArcherBowVisuals();
	cleanupAllSpearGripVisuals();
	cleanupAllPolearmGripVisuals();
	const toDrop: Model[] = [];
	for (const [model, entry] of tracked) {
		dropEnemySkillPose(model);
		stopCustomTracks(entry, undefined, true);
		restoreEntryJoints(entry, true);
		if (!model.Parent || !model.IsDescendantOf(Workspace) || entry.humanoid.Health <= 0) {
			toDrop.push(model);
		}
	}
	for (const m of toDrop) untrackEnemy(m, true);
});

// 單一 PreAnimation：歸還上一幀 Animator Transform，避免與引擎內建動畫互搶。
RunService.PreAnimation.Connect(() => {
	for (const [joint, value] of synced) {
		if (joint.Parent) joint.Transform = value;
	}
	synced.clear();
});

// 單一 PreSimulation：統一評估技能／變身姿勢、普攻或待機／奔跑／受擊硬直，並透過 per-joint 連續阻尼平滑寫入。
RunService.PreSimulation.Connect(() => {
	if (tracked.size() === 0) return;
	const now = os.clock();
	const dt = math.clamp(now - lastStepAt, 0, 0.1);
	lastStepAt = now;
	const myPos = viewerPosition();
	const deadModels: Model[] = [];

	for (const [model, entry] of tracked) {
		if (!model.Parent || !model.IsDescendantOf(Workspace) || entry.humanoid.Health <= 0 || !entry.root.Parent) {
			deadModels.push(model);
			continue;
		}
		if (myPos && myPos.sub(entry.root.Position).Magnitude > MAX_ANIM_DIST) {
			if (!entry.culled) {
				entry.culled = true;
				dropEnemySkillPose(model);
				cleanupArcherBowVisual(model);
				cleanupSpearGripVisual(model);
				cleanupPolearmGripVisual(model);
				stopCustomTracks(entry, undefined, false);
				restoreEntryJoints(entry, false);
			}
			continue;
		}
		entry.culled = false;
		frameTargets.clear();
		// 角色是分批送到玩家電腦的，手腳可能比身體晚到；沒到齊就等一下再找。
		if (entry.joints.all.size() < ENEMY_JOINT_COUNT && entry.jointScansLeft > 0 && now >= entry.nextJointScan) {
			entry.nextJointScan = now + 0.25;
			entry.jointScansLeft--;
			entry.joints = collectEnemyJoints(model);
		}

		const basis = entry.root.CFrame.Rotation;
		const inv = basis.Inverse();

		// 張角是法師，待機、走路與施法都走自己的姿勢。
		if (isMageModel(model)) {
			for (const j of mageJoints(model)) if (!entry.joints.all.includes(j)) entry.joints.all.push(j);
			const flinch = now < entry.flinchUntil ? 1 - (now - entry.flinchStartedAt) / entry.profile.hitFlinch.duration : 0;
			const rate = stepMageAnim(model, entry.root, now, dt, flinch, (j, transform) => frameTargets.set(j, transform));
			commitSmoothedJoints(entry, dt, rate);
			continue;
		}

		if (hasActiveSkillPose(model)) {
			if (entry.profile.id === "spear_infantry") cleanupSpearGripVisual(model);
			const slot = activeSkillPoseSlot(model);
			const skillKind = activeSkillPoseKind(model);
			const skipProcedural = slot !== undefined ? playCustomSlotIfConfigured(entry, slot, 1) : false;
			const alive = stepEnemySkillPose(
				model,
				entry.joints,
				entry.profile,
				now,
				basis,
				inv,
				applyOverrideJoint,
				skipProcedural || entry.profile.id === "heavy_elite" || entry.profile.id === "bow_archer",
			);
			const heavySkill = entry.profile.id === "heavy_elite" && !skipProcedural ? readSkillPhase(model) : undefined;
			if (entry.profile.id === "heavy_elite" && !skipProcedural && !heavySkill) {
				// 招式剛結束：同一格就接回持槍架勢，不然會閃回原始動作。
				commitSmoothedJoints(entry, dt, stepAmbientPose(entry, now, dt, basis, inv));
				continue;
			}
			if (heavySkill) {
				const plan = applyHeavySkill(model, entry.joints, heavySkill, now, applyLocalJoint);
				const elapsed = heavySkill.phase === "windup" ? now - heavySkill.startedAt : 1;
				commitSmoothedJoints(entry, dt, holdHeavy(entry, plan, elapsed, dt));
				continue;
			}
			if (entry.profile.id === "bow_archer") {
				const shot = skipProcedural ? undefined : readSkillPhase(model);
				if (!skipProcedural && !shot) {
					// 剛收弓：同一格就接回持弓架勢。
					commitSmoothedJoints(entry, dt, stepAmbientPose(entry, now, dt, basis, inv));
					continue;
				}
				const bowState = alive ? getAimLineBowState(model, now) : undefined;
				const elapsed = shot ? now - (shot.phase === "windup" ? shot.startedAt : shot.phaseStartedAt) : 0;
				const plan = shot && applyBowShot(model, entry.joints, shot.phase === "windup" ? "windup" : "recover", elapsed, shot.phase === "windup" ? shot.windupDur : shot.phaseDur, applyLocalJoint);
				updateArcherBowVisual(model, bowState, now, dt, bowState ? 1 : 0, plan);
				if (plan) {
					commitSmoothedJoints(entry, dt, shot.phase === "windup" && elapsed < 0.1 ? 40 : 1000);
					continue;
				}
			} else if (entry.profile.id === "heavy_elite" || entry.profile.id === "polearm_boss") {
				if (skipProcedural) {
					cleanupPolearmGripVisual(model);
				} else {
					updatePolearmGripVisual(model, skillKind === "lane" ? "chargeForward" : "orig", dt);
				}
			}
			if (!alive && skipProcedural) {
				stopCustomTracks(entry, undefined, false);
			}
			commitSmoothedJoints(entry, dt, 18);
			continue;
		}

		if (entry.profile.id === "bow_archer") {
			if (stepBowBashPose(entry, now, dt)) {
				commitSmoothedJoints(entry, dt, now - entry.bowBashStartedAt < 0.1 ? 40 : 1000);
				continue;
			}
		}

		if (entry.profile.id === "spear_infantry") {
			const thrustRate = stepSpearThrustPose(entry, now, dt);
			if (thrustRate !== undefined) {
				commitSmoothedJoints(entry, dt, thrustRate);
				continue;
			}
		}

		if (entry.profile.id === "heavy_elite") {
			if (stepHeavyCleavePose(entry, now, dt)) {
				commitSmoothedJoints(entry, dt, now - entry.heavyCleaveStartedAt < 0.1 ? 40 : 1000);
				continue;
			}
		}

		if (entry.profile.id === "polearm_boss") {
			if (stepBossComboPose(entry, now, dt, basis, inv)) {
				commitSmoothedJoints(entry, dt, 19);
				continue;
			}
		}

		const smoothRate = stepAmbientPose(entry, now, dt, basis, inv);
		commitSmoothedJoints(entry, dt, smoothRate);
	}

	for (const m of deadModels) untrackEnemy(m, true);
});
