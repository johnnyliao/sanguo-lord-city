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
	activeSkillPoseKind,
	activeSkillPoseSlot,
	collectEnemyJoints,
	dropEnemySkillPose,
	easeInOutQuad,
	easeOutQuad,
	getAimLineBowState,
	hasActiveSkillPose,
	setSkillPoseHooks,
	smootherstep,
	stepEnemySkillPose,
	worldRot,
	type EnemyJoint,
	type EnemyJointMap,
} from "./enemySkillPose";
import { cleanupAllSpearGripVisuals, cleanupSpearGripVisual, updateSpearGripVisual } from "./spearGripVisual";
import {
	BOSS_COMBO_DURATION,
	HEAVY_CLEAVE_DURATION,
	evalBossComboPose,
	evalHeavyCleavePose,
	evalHeavyEliteAmbient,
	evalPolearmBossAmbient,
} from "./heavyBossPose";
import { cleanupAllPolearmGripVisuals, cleanupPolearmGripVisual, updatePolearmGripVisual } from "./polearmGripVisual";

const CollectionService = game.GetService("CollectionService");
const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const localPlayer = Players.LocalPlayer;
const fieldRemotes = getFieldRemotes();

/** 超過此距離（studs）略過關節補間並歸還 Transform，兼顧手機幀率與發熱。 */
const MAX_ANIM_DIST = 95;
const BOW_BASH_DURATION = 0.55;
const SPEAR_THRUST_DURATION = 0.5;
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
			entry.bowBashUntil = now + BOW_BASH_DURATION;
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
			entry.heavyCleaveUntil = now + HEAVY_CLEAVE_DURATION;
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

/** 弓兵貼臉近戰：雙手握弓舉起蓄勢 → 橫掃猛擊 → 收回（若設有正式 basicAttack.animId 則優先播官方動作）。 */
function stepBowBashPose(entry: TrackedEnemy, now: number, basis: CFrame, inv: CFrame): boolean {
	if (now >= entry.bowBashUntil) return false;
	const basicCfg = entry.profile.slots.basicAttack;
	if (hasCustomAnimId(basicCfg)) {
		if (entry.bowBashTrackPlayedAt !== entry.bowBashStartedAt) {
			entry.bowBashTrackPlayedAt = entry.bowBashStartedAt;
			playCustomSlotIfConfigured(entry, "basicAttack", 1);
		}
		return true;
	}
	const t = math.clamp((now - entry.bowBashStartedAt) / BOW_BASH_DURATION, 0, 1);
	const j = entry.joints;
	if (t < 0.28) {
		const k = smootherstep(t / 0.28);
		applyOverrideJoint(j.waist, worldRot(basis, inv, -0.1 * k, -0.46 * k, 0), k);
		applyOverrideJoint(j.neck, worldRot(basis, inv, 0.02, 0.36 * k, 0), k);
		applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, lerpNum(0.3, 1.38, k), -0.48 * k, -0.32 * k), k);
		applyOverrideJoint(j.leftElbow, worldRot(basis, inv, 0.62 * k, 0, 0), k);
		applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, lerpNum(0.2, 1.48, k), -0.22 * k, 0.24 * k), k);
		applyOverrideJoint(j.rightElbow, worldRot(basis, inv, 0.88 * k, 0, 0), k);
	} else if (t < 0.56) {
		const k = smootherstep((t - 0.28) / 0.28);
		applyOverrideJoint(j.waist, worldRot(basis, inv, lerpNum(-0.1, 0.22, k), lerpNum(-0.46, 0.64, k), 0), 1);
		applyOverrideJoint(j.neck, worldRot(basis, inv, 0.04, lerpNum(0.36, -0.42, k), 0), 1);
		applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, lerpNum(1.38, 1.12, k), lerpNum(-0.48, 0.54, k), lerpNum(-0.32, 0.36, k)), 1);
		applyOverrideJoint(j.leftElbow, worldRot(basis, inv, lerpNum(0.62, 0.26, k), 0, 0), 1);
		applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, lerpNum(1.48, 1.04, k), lerpNum(-0.22, 0.68, k), lerpNum(0.24, -0.28, k)), 1);
		applyOverrideJoint(j.rightElbow, worldRot(basis, inv, lerpNum(0.88, 0.32, k), 0, 0), 1);
	} else {
		const w = 1 - smootherstep((t - 0.56) / 0.44);
		applyOverrideJoint(j.waist, worldRot(basis, inv, 0.22, 0.64, 0), w);
		applyOverrideJoint(j.neck, worldRot(basis, inv, 0.04, -0.42, 0), w);
		applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, 1.12, 0.54, 0.36), w);
		applyOverrideJoint(j.leftElbow, worldRot(basis, inv, 0.26, 0, 0), w);
		applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, 1.04, 0.68, -0.28), w);
		applyOverrideJoint(j.rightElbow, worldRot(basis, inv, 0.32, 0, 0), w);
	}
	return true;
}

/** 長槍步兵普攻（刺槍術）：雙手持槍微側身架勢下，0~26% 後拉蓄力 → 26~54% 爆發前刺 → 54~100% 迅速收槍回警戒。 */
function stepSpearThrustPose(entry: TrackedEnemy, now: number, dt: number, basis: CFrame, inv: CFrame): boolean {
	if (now >= entry.spearThrustUntil) return false;
	const basicCfg = entry.profile.slots.basicAttack;
	if (hasCustomAnimId(basicCfg)) {
		cleanupSpearGripVisual(entry.model);
		if (entry.spearThrustTrackPlayedAt !== entry.spearThrustStartedAt) {
			entry.spearThrustTrackPlayedAt = entry.spearThrustStartedAt;
			playCustomSlotIfConfigured(entry, "basicAttack", 1);
		}
		return true;
	}

	const t = math.clamp((now - entry.spearThrustStartedAt) / SPEAR_THRUST_DURATION, 0, 1);
	const j = entry.joints;
	let waistPitch = 0.04;
	let waistYaw = -0.34;
	let lsPitch = 0.94;
	let lsYaw = 0.24;
	let lsRoll = 0.12;
	let lePitch = 0.58;
	let rsPitch = 0.42;
	let rsYaw = -0.18;
	let rsRoll = -0.16;
	let rePitch = 0.86;
	let thrustSlide = 0;

	if (t < 0.26) {
		// 0~26% 微蓄力後拉：雙手與腰部向後收槍蓄勁
		const k = smootherstep(t / 0.26);
		waistPitch = lerpNum(0.04, -0.08, k);
		waistYaw = lerpNum(-0.34, -0.52, k);
		lsPitch = lerpNum(0.94, 0.78, k);
		lsYaw = lerpNum(0.24, 0.34, k);
		lePitch = lerpNum(0.58, 0.82, k);
		rsPitch = lerpNum(0.42, 0.16, k);
		rsYaw = lerpNum(-0.18, -0.26, k);
		rePitch = lerpNum(0.86, 1.18, k);
		thrustSlide = lerpNum(0, -0.45, k);
	} else if (t < 0.54) {
		// 26~54% 爆發前刺伸展：身體前壓、雙手直線送槍刺出
		const k = smootherstep((t - 0.26) / 0.28);
		waistPitch = lerpNum(-0.08, 0.26, k);
		waistYaw = lerpNum(-0.52, 0.16, k);
		lsPitch = lerpNum(0.78, 1.24, k);
		lsYaw = lerpNum(0.34, 0.08, k);
		lePitch = lerpNum(0.82, 0.16, k);
		rsPitch = lerpNum(0.16, 1.18, k);
		rsYaw = lerpNum(-0.26, 0.12, k);
		rePitch = lerpNum(1.18, 0.22, k);
		thrustSlide = lerpNum(-0.45, 0.96, k);
	} else {
		// 54~100% 迅速收槍回雙手警戒架勢
		const k = smootherstep((t - 0.54) / 0.46);
		waistPitch = lerpNum(0.26, 0.04, k);
		waistYaw = lerpNum(0.16, -0.34, k);
		lsPitch = lerpNum(1.24, 0.94, k);
		lsYaw = lerpNum(0.08, 0.24, k);
		lePitch = lerpNum(0.16, 0.58, k);
		rsPitch = lerpNum(1.18, 0.42, k);
		rsYaw = lerpNum(0.12, -0.18, k);
		rePitch = lerpNum(0.22, 0.86, k);
		thrustSlide = lerpNum(0.96, 0, k);
	}

	const waistWorld = worldRot(basis, inv, waistPitch, waistYaw, 0);
	const waistInv = waistWorld.Inverse();
	applyOverrideJoint(j.waist, waistWorld, 1);
	applyOverrideJoint(j.neck, worldRot(basis, inv, 0.03, 0, 0).mul(waistInv), 1);
	applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, lsPitch, lsYaw, lsRoll).mul(waistInv), 1);
	applyOverrideJoint(j.leftElbow, worldRot(basis, inv, lePitch, 0, 0), 1);
	applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, rsPitch, rsYaw, rsRoll).mul(waistInv), 1);
	applyOverrideJoint(j.rightElbow, worldRot(basis, inv, rePitch, 0, 0), 1);

	updateSpearGripVisual(entry.model, { combatBlend: 1, thrustSlide, pitchBias: -0.02 }, dt);
	return true;
}

/** 重甲菁英普攻：慢蓄力停頓半拍 → 雙手大劈砍／橫掃 → 沉穩收勢（優先檢查正式 basicAttack.animId）。 */
function stepHeavyCleavePose(entry: TrackedEnemy, now: number, dt: number, basis: CFrame, inv: CFrame): boolean {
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
	const t = math.clamp((now - entry.heavyCleaveStartedAt) / HEAVY_CLEAVE_DURATION, 0, 1);
	evalHeavyCleavePose(entry.joints, t, now, basis, inv, applyOverrideJoint);
	updatePolearmGripVisual(entry.model, "orig", dt);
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
	const previewSpeed = entry.model.GetAttribute(PREVIEW_RUN_SPEED_ATTR);
	const horizSpeed =
		typeIs(previewSpeed, "number") && previewSpeed > 0
			? previewSpeed
			: new Vector3(vel.X, 0, vel.Z).Magnitude;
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
		const res =
			profile.id === "heavy_elite"
				? evalHeavyEliteAmbient(j, profile, now, entry.phaseOffset, entry.runWeight, entry.alertWeight, entry.stridePhase, flinchWeight, basis, inv, applyOverrideJoint)
				: evalPolearmBossAmbient(j, profile, now, entry.phaseOffset, entry.runWeight, entry.alertWeight, entry.stridePhase, flinchWeight, basis, inv, applyOverrideJoint);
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
		const waistYaw = (-0.34 + strideSway) * combatW + f.waistYaw * flinchWeight;

		const waistWorld = worldRot(basis, inv, waistPitch, waistYaw, 0);
		const waistInv = waistWorld.Inverse();
		applyOverrideJoint(j.waist, waistWorld, 1);
		applyOverrideJoint(j.neck, worldRot(basis, inv, 0.02 + f.waistBackPitch * 0.35 * flinchWeight, 0, 0).mul(waistInv), combatW > 0.05 ? combatW : 0.4);

		// 左手：待機垂放；警戒／跑步／受擊前伸托住長槍前段
		const lsPitch =
			lerpNum(profile.idle.leftArmHoldPitch, 0.94 + strideBob * 0.9, combatW) + f.leftShoulderKick * flinchWeight;
		const lsYaw = lerpNum(0, 0.24, combatW);
		const lsRoll = lerpNum(breath * profile.idle.shoulderRollAmp, 0.12, combatW);
		const lePitch = lerpNum(0.08, 0.58 + strideBob * 0.5, combatW);

		// 右手：待機握垂直撐地長槍中段；警戒／跑步／受擊在後側握槍尾推進
		const rsPitch =
			lerpNum(profile.idle.rightArmHoldPitch, 0.42 + strideBob * 0.8, combatW) + f.rightShoulderKick * flinchWeight;
		const rsYaw = lerpNum(-0.08, -0.18, combatW);
		const rsRoll = lerpNum(-0.1 - breath * profile.idle.shoulderRollAmp, -0.16, combatW);
		const rePitch = lerpNum(0.38, 0.86 + strideBob * 0.4, combatW);

		applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, lsPitch, lsYaw, lsRoll).mul(waistInv), 1);
		applyOverrideJoint(j.leftElbow, worldRot(basis, inv, lePitch, 0, 0), 1);
		applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, rsPitch, rsYaw, rsRoll).mul(waistInv), 1);
		applyOverrideJoint(j.rightElbow, worldRot(basis, inv, rePitch, 0, 0), 1);

		updateSpearGripVisual(
			entry.model,
			{
				combatBlend: combatW,
				thrustSlide: rw > 0.01 ? math.sin(entry.stridePhase) * 0.12 * rw : 0,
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

	// 黃巾弓兵警戒備戰（EnemyAlert === true）：左手持弓正對攻擊方向備戰、右手自然扶在弓弦上
	const guardW = entry.alertWeight * (1 - entry.runWeight) * (1 - flinchWeight * 0.7);
	if (profile.id === "bow_archer") {
		if (!usedCustomAmbient && guardW > 0.005) {
			const breath = math.sin(now * profile.idle.breathSpeed + entry.phaseOffset) * 0.018;
			const waistWorld = worldRot(basis, inv, 0.04 + breath, -0.28, 0);
			const waistInv = waistWorld.Inverse();
			applyOverrideJoint(j.waist, waistWorld, guardW);
			applyOverrideJoint(j.neck, worldRot(basis, inv, 0.02, 0, 0).mul(waistInv), guardW);
			applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, 0.88 + breath, 0, 0.04).mul(waistInv), guardW);
			applyOverrideJoint(j.leftElbow, worldRot(basis, inv, 0.22, 0, 0), guardW);
			applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, 0.82 + breath, -0.16, 0.34).mul(waistInv), guardW);
			applyOverrideJoint(j.rightElbow, worldRot(basis, inv, 1.02, 0, 0), guardW);
		}
		updateArcherBowVisual(entry.model, undefined, now, dt, usedCustomAmbient ? 0 : guardW);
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

// 初始掃描與後續敵人（含 Studio 動作預覽模型）增刪追蹤
for (const tag of [FIELD_ENEMY_TAG, ANIM_PREVIEW_TAG]) {
	for (const inst of CollectionService.GetTagged(tag)) {
		trackEnemy(inst);
	}
	CollectionService.GetInstanceAddedSignal(tag).Connect((inst) => {
		trackEnemy(inst);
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

		const basis = entry.root.CFrame.Rotation;
		const inv = basis.Inverse();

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
				skipProcedural,
			);
			if (entry.profile.id === "bow_archer") {
				const bowState = alive ? getAimLineBowState(model, now) : undefined;
				updateArcherBowVisual(model, bowState, now, dt, bowState ? 1 : 0);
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
			if (stepBowBashPose(entry, now, basis, inv)) {
				updateArcherBowVisual(model, undefined, now, dt, 0);
				commitSmoothedJoints(entry, dt, 18);
				continue;
			}
		}

		if (entry.profile.id === "spear_infantry") {
			if (stepSpearThrustPose(entry, now, dt, basis, inv)) {
				commitSmoothedJoints(entry, dt, 20);
				continue;
			}
		}

		if (entry.profile.id === "heavy_elite") {
			if (stepHeavyCleavePose(entry, now, dt, basis, inv)) {
				commitSmoothedJoints(entry, dt, 18);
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
