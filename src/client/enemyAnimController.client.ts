// 客戶端：全敵人統一動作控制器（待機呼吸、奔跑協調、受擊硬直、技能／變身姿勢＋正式 AnimationId 優先播軌）。
// 全系統僅此一處連接 PreAnimation 歸還與 PreSimulation 套用，徹底杜絕多套動作互搶 Motor6D.Transform；
// 僅追蹤帶 FieldEnemy 標籤或 EnemyKind 屬性的活體敵人，絕不觸碰玩家、隨行武將或押送武將。
import { IN_DUNGEON } from "shared/dungeonNet";
import {
	ANIM_PREVIEW_TAG,
	ANIM_PROFILE_ATTR,
	BOW_BASH_SEQ_ATTR,
	ENEMY_ALERT_ATTR,
	FIELD_ENEMY_TAG,
	getModelAnimProfile,
	hasCustomAnimId,
	type EnemyAnimProfile,
	type EnemyAnimSlotConfig,
	type EnemyAnimSlotName,
} from "shared/enemyAnimProfiles";
import { getFieldRemotes } from "shared/fieldNet";
import { cleanupAllArcherBowVisuals, cleanupArcherBowVisual, updateArcherBowVisual } from "./archerBowVisual";
import {
	activeSkillPoseSlot,
	collectEnemyJoints,
	dropEnemySkillPose,
	easeInOutQuad,
	easeOutCubic,
	easeOutQuad,
	getAimLineBowState,
	hasActiveSkillPose,
	setSkillPoseHooks,
	stepEnemySkillPose,
	worldRot,
	type EnemyJoint,
	type EnemyJointMap,
} from "./enemySkillPose";

const CollectionService = game.GetService("CollectionService");
const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const localPlayer = Players.LocalPlayer;
const fieldRemotes = getFieldRemotes();

/** 超過此距離（studs）略過關節補間並歸還 Transform，兼顧手機幀率與發熱。 */
const MAX_ANIM_DIST = 95;
const BOW_BASH_DURATION = 0.55;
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
	culled: boolean;
	tracks: Map<EnemyAnimSlotName, CachedTrack>;
	activeTrackSlot?: EnemyAnimSlotName;
	conns: RBXScriptConnection[];
}

const tracked = new Map<Model, TrackedEnemy>();
/** PreSimulation 寫入前保存的 Animator Transform，於下一幀 PreAnimation 歸還。 */
const synced = new Map<EnemyJoint, CFrame>();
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

/** 覆寫式套用（技能前搖／衝鋒／拉弓／變身）：從 Animator 基準平滑插值到目標世界旋轉。 */
function applyOverrideJoint(joint: EnemyJoint | undefined, ownWorldRot: CFrame, weight: number): void {
	if (!joint || !joint.Parent || weight <= 0.001) return;
	const parent = parentFrameOf(joint);
	if (!parent) return;
	let base = synced.get(joint);
	if (base === undefined) {
		base = joint.Transform;
		synced.set(joint, base);
	}
	const target = parent.Inverse().mul(ownWorldRot).mul(parent);
	joint.Transform = weight >= 0.999 ? target : base.Lerp(target, weight);
}

/** 疊加式套用（待機呼吸／奔跑微傾擺臂／受擊後仰）：在 Animator 基礎姿勢上柔順疊加，不打架、不蓋掉普攻。 */
function applyAdditiveJoint(joint: EnemyJoint | undefined, ownWorldRot: CFrame, weight: number): void {
	if (!joint || !joint.Parent || weight <= 0.001) return;
	const parent = parentFrameOf(joint);
	if (!parent) return;
	let base = synced.get(joint);
	if (base === undefined) {
		base = joint.Transform;
		synced.set(joint, base);
	}
	const delta = parent.Inverse().mul(ownWorldRot).mul(parent);
	const composed = delta.mul(base);
	joint.Transform = weight >= 0.999 ? composed : base.Lerp(composed, weight);
}

function restoreEntryJoints(entry: TrackedEnemy, resetIdentity: boolean): void {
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

function triggerFlinch(entry: TrackedEnemy, now: number): void {
	if (entry.humanoid.Health <= 0 || entry.culled) return;
	// 技能前搖／衝鋒／變身霸體期間絕不打斷動作
	if (hasActiveSkillPose(entry.model) || entry.model.GetAttribute("BossTransforming") === true) return;
	if (now - entry.lastFlinchAt < entry.profile.hitFlinch.cooldown) return;
	entry.lastFlinchAt = now;
	entry.flinchStartedAt = now;
	entry.flinchUntil = now + entry.profile.hitFlinch.duration;
}

function untrackEnemy(model: Model, resetIdentity: boolean): void {
	const entry = tracked.get(model);
	dropEnemySkillPose(model);
	cleanupArcherBowVisual(model);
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
		culled: false,
		tracks: new Map(),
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
		// 蓄勢：雙手抓穩弓身往右側略高處拉開
		const k = easeOutCubic(t / 0.28);
		applyOverrideJoint(j.waist, worldRot(basis, inv, -0.1 * k, -0.46 * k, 0), k);
		applyOverrideJoint(j.neck, worldRot(basis, inv, 0.02, 0.36 * k, 0), k);
		applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, lerpNum(0.3, 1.38, k), -0.48 * k, -0.32 * k), k);
		applyOverrideJoint(j.leftElbow, worldRot(basis, inv, 0.62 * k, 0, 0), k);
		applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, lerpNum(0.2, 1.48, k), -0.22 * k, 0.24 * k), k);
		applyOverrideJoint(j.rightElbow, worldRot(basis, inv, 0.88 * k, 0, 0), k);
	} else if (t < 0.56) {
		// 橫掃猛擊：雙手同步發力由右往左前方大弧度猛揮
		const k = easeOutCubic((t - 0.28) / 0.28);
		applyOverrideJoint(j.waist, worldRot(basis, inv, lerpNum(-0.1, 0.22, k), lerpNum(-0.46, 0.64, k), 0), 1);
		applyOverrideJoint(j.neck, worldRot(basis, inv, 0.04, lerpNum(0.36, -0.42, k), 0), 1);
		applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, lerpNum(1.38, 1.12, k), lerpNum(-0.48, 0.54, k), lerpNum(-0.32, 0.36, k)), 1);
		applyOverrideJoint(j.leftElbow, worldRot(basis, inv, lerpNum(0.62, 0.26, k), 0, 0), 1);
		applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, lerpNum(1.48, 1.04, k), lerpNum(-0.22, 0.68, k), lerpNum(0.24, -0.28, k)), 1);
		applyOverrideJoint(j.rightElbow, worldRot(basis, inv, lerpNum(0.88, 0.32, k), 0, 0), 1);
	} else {
		// 收勢回正
		const w = 1 - easeInOutQuad((t - 0.56) / 0.44);
		applyOverrideJoint(j.waist, worldRot(basis, inv, 0.22, 0.64, 0), w);
		applyOverrideJoint(j.neck, worldRot(basis, inv, 0.04, -0.42, 0), w);
		applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, 1.12, 0.54, 0.36), w);
		applyOverrideJoint(j.leftElbow, worldRot(basis, inv, 0.26, 0, 0), w);
		applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, 1.04, 0.68, -0.28), w);
		applyOverrideJoint(j.rightElbow, worldRot(basis, inv, 0.32, 0, 0), w);
	}
	return true;
}

function stepAmbientPose(entry: TrackedEnemy, now: number, dt: number, basis: CFrame, inv: CFrame): void {
	const profile = entry.profile;
	const vel = entry.root.AssemblyLinearVelocity;
	const horizSpeed = new Vector3(vel.X, 0, vel.Z).Magnitude;
	const moving = horizSpeed >= profile.run.minSpeed;
	const rate = moving ? profile.run.blendInRate : profile.run.blendOutRate;
	const blendAlpha = math.clamp(dt * rate, 0, 1);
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

	// 待機／奔跑：若對應槽位有正式 AnimationId 則交由官方 Track 播放並跳過程式補間（不覆蓋播放中的正式 hitFlinch）
	const ambientSlot: EnemyAnimSlotName = entry.runWeight >= 0.35 ? "run" : "idle";
	const usedCustomAmbient = usingCustomFlinch
		? hasCustomAnimId(profile.slots[ambientSlot])
		: playCustomSlotIfConfigured(entry, ambientSlot, ambientSlot === "run" ? speedRatio : 1);

	const j = entry.joints;
	let waistPitch = 0;
	let waistYaw = 0;
	let leftShoulderPitch = 0;
	let leftShoulderRoll = 0;
	let leftElbowPitch = 0;
	let rightShoulderPitch = 0;
	let rightShoulderRoll = 0;
	let rightElbowPitch = 0;

	if (!usedCustomAmbient) {
		const isAlert = entry.model.GetAttribute(ENEMY_ALERT_ATTR) === true;
		const alertTarget = isAlert && profile.id === "bow_archer" ? 1 : 0;
		entry.alertWeight = entry.alertWeight + (alertTarget - entry.alertWeight) * math.clamp(dt * 6, 0, 1);
		if (entry.alertWeight < 0.002) entry.alertWeight = 0;
		else if (entry.alertWeight > 0.998) entry.alertWeight = 1;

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
	// 黃巾弓兵警戒備戰（EnemyAlert === true）：左手持弓前舉備戰、右手自然抬起扶在弓弦上
	const guardW = entry.alertWeight * (1 - entry.runWeight) * (1 - flinchWeight * 0.7);
	if (!usedCustomAmbient && profile.id === "bow_archer" && guardW > 0.005) {
		const breath = math.sin(now * profile.idle.breathSpeed + entry.phaseOffset) * 0.018;
		applyOverrideJoint(j.waist, worldRot(basis, inv, 0.04 + breath, -0.28, 0), guardW);
		applyOverrideJoint(j.neck, worldRot(basis, inv, 0.02, 0.24, 0), guardW);
		applyOverrideJoint(j.leftShoulder, worldRot(basis, inv, 0.74 + breath, 0.08, 0.08), guardW);
		applyOverrideJoint(j.leftElbow, worldRot(basis, inv, 0.26, 0, 0), guardW);
		applyOverrideJoint(j.rightShoulder, worldRot(basis, inv, 0.78 + breath, -0.26, 0.36), guardW);
		applyOverrideJoint(j.rightElbow, worldRot(basis, inv, 1.06, 0, 0), guardW);
	}
}

// 掛接 enemySkillPose.ts 回呼，讓所有技能前搖／變身與取消都匯流到本控制器。
setSkillPoseHooks({
	onPoseStarted: (model) => {
		const entry = trackEnemy(model);
		if (entry) entry.flinchUntil = 0;
	},
	onPoseReset: (model, resetIdentity) => {
		cleanupArcherBowVisual(model);
		const entry = tracked.get(model);
		if (!entry) return;
		stopCustomTracks(entry, undefined, resetIdentity);
		restoreEntryJoints(entry, resetIdentity);
	},
	onAllCleared: () => {
		cleanupAllArcherBowVisuals();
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
	const toDrop: Model[] = [];
	for (const [model, entry] of tracked) {
		dropEnemySkillPose(model);
		stopCustomTracks(entry, undefined, true);
		restoreEntryJoints(entry, true);
		if (!isValidEnemyModel(model)) toDrop.push(model);
	}
	for (const m of toDrop) untrackEnemy(m, true);
	for (const [j] of synced) {
		if (j.Parent) j.Transform = CFrame.identity;
	}
	synced.clear();
});

// 單一 PreAnimation：把上一幀保存的 Animator Transform 歸還，讓 Animator 正常計算。
RunService.PreAnimation.Connect(() => {
	for (const [joint, value] of synced) {
		if (joint.Parent) joint.Transform = value;
	}
	synced.clear();
});

// 單一 PreSimulation：統一評估技能／變身姿勢或待機／奔跑／受擊硬直。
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
				stopCustomTracks(entry, undefined, false);
				restoreEntryJoints(entry, false);
			}
			continue;
		}
		entry.culled = false;

		const basis = entry.root.CFrame.Rotation;
		const inv = basis.Inverse();

		if (hasActiveSkillPose(model)) {
			const slot = activeSkillPoseSlot(model);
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
				updateArcherBowVisual(model, alive ? getAimLineBowState(model, now) : undefined, now);
			}
			if (!alive && skipProcedural) {
				stopCustomTracks(entry, undefined, false);
			}
			continue;
		}

		if (entry.profile.id === "bow_archer") {
			updateArcherBowVisual(model, undefined, now);
			if (stepBowBashPose(entry, now, basis, inv)) continue;
		}

		stepAmbientPose(entry, now, dt, basis, inv);
	}

	for (const m of deadModels) untrackEnemy(m, true);
});
