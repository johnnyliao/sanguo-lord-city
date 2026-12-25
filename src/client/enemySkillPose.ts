// 客戶端：敵人技能前搖與衝鋒的輕量 Motor6D／AnimationConstraint 骨架姿勢補間。
// 比照 escortPose.ts 的 PreAnimation 還原＋PreSimulation 套用節奏，不與伺服器負擔或 Animator 互相打架；
// 死亡、取消、模型移除或離開副本時完整將改動過的關節還原為 CFrame.identity 並斷開連線。
import type { EnemyImpactKind, EnemyTelegraphKind, EnemyTelegraphPayload } from "shared/enemySkillNet";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const player = Players.LocalPlayer;
const MAX_POSE_DIST = 180;
const CHARGE_MAX_SAFETY = 3.0;

type Joint = Motor6D | AnimationConstraint;
type PosePhase = "windup" | "charging" | "strike" | "recover";

interface JointMap {
	waist?: Joint;
	leftShoulder?: Joint;
	leftElbow?: Joint;
	rightShoulder?: Joint;
	rightElbow?: Joint;
	all: Joint[];
}

type PoseKind = EnemyTelegraphKind | "transform";

interface PoseEntry {
	id: number;
	model: Model;
	kind: PoseKind;
	phase: PosePhase;
	startedAt: number;
	windupDur: number;
	phaseStartedAt: number;
	phaseDur: number;
	joints: JointMap;
	conns: RBXScriptConnection[];
}

const posesByModel = new Map<Model, PoseEntry>();
const modelByTelegraphId = new Map<number, Model>();
/** PreSimulation 寫入前保存的 Animator Transform，於下一幀 PreAnimation 歸還。 */
const synced = new Map<Joint, CFrame>();

function findJoint(model: Model, name: string): Joint | undefined {
	const inst = model.FindFirstChild(name, true);
	if (!inst) return undefined;
	if (inst.IsA("Motor6D") || inst.IsA("AnimationConstraint")) return inst;
	return undefined;
}

function collectJoints(model: Model): JointMap {
	const waist = findJoint(model, "Waist");
	const leftShoulder = findJoint(model, "LeftShoulder");
	const leftElbow = findJoint(model, "LeftElbow");
	const rightShoulder = findJoint(model, "RightShoulder");
	const rightElbow = findJoint(model, "RightElbow");
	const all: Joint[] = [];
	for (const j of [waist, leftShoulder, leftElbow, rightShoulder, rightElbow]) {
		if (j) all.push(j);
	}
	return { waist, leftShoulder, leftElbow, rightShoulder, rightElbow, all };
}

function parentFrameOf(joint: Joint): CFrame | undefined {
	const part = joint.Part0;
	if (!part) return undefined;
	if (joint.IsA("Motor6D")) return part.CFrame.Rotation.mul(joint.C0.Rotation);
	const att = joint.Attachment0;
	return att ? part.CFrame.Rotation.mul(att.CFrame.Rotation) : undefined;
}

function applyJoint(joint: Joint | undefined, ownWorldRot: CFrame, weight: number): void {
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

function cleanupModel(model: Model, resetIdentity: boolean): void {
	const entry = posesByModel.get(model);
	if (!entry) return;
	posesByModel.delete(model);
	if (modelByTelegraphId.get(entry.id) === model) {
		modelByTelegraphId.delete(entry.id);
	}
	for (const c of entry.conns) c.Disconnect();
	for (const j of entry.joints.all) {
		const saved = synced.get(j);
		synced.delete(j);
		if (!j.Parent) continue;
		if (resetIdentity) j.Transform = CFrame.identity;
		else if (saved !== undefined) j.Transform = saved;
	}
}

function smooth01(t: number): number {
	const x = math.clamp(t, 0, 1);
	return x * x * (3 - 2 * x);
}

function worldRot(basis: CFrame, inv: CFrame, pitch: number, yaw: number, roll: number): CFrame {
	return basis.mul(CFrame.Angles(pitch, yaw, roll)).mul(inv);
}

function evalAimLine(entry: PoseEntry, now: number, basis: CFrame, inv: CFrame): boolean {
	const j = entry.joints;
	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		const w = smooth01(elapsed / 0.18);
		const draw = smooth01(elapsed / math.max(0.2, entry.windupDur));
		applyJoint(j.waist, worldRot(basis, inv, -0.05, 0.34, 0), w);
		applyJoint(j.leftShoulder, worldRot(basis, inv, 1.44, 0.08, 0.1), w);
		applyJoint(j.leftElbow, worldRot(basis, inv, 0.14, 0, 0), w);
		applyJoint(j.rightShoulder, worldRot(basis, inv, 1.18 - 0.12 * draw, -0.18, 0.44 + 0.12 * draw), w);
		applyJoint(j.rightElbow, worldRot(basis, inv, 1.32 + 0.22 * draw, 0, 0), w);
		if (elapsed >= entry.windupDur + 0.05) {
			entry.phase = "recover";
			entry.phaseStartedAt = now;
			entry.phaseDur = 0.26;
		}
		return true;
	}
	const t = (now - entry.phaseStartedAt) / math.max(0.05, entry.phaseDur);
	if (t >= 1) return false;
	const w = 1 - smooth01(t);
	// 放箭瞬間右手略為後展回彈再平滑還原
	applyJoint(j.waist, worldRot(basis, inv, -0.03, 0.26, 0), w);
	applyJoint(j.leftShoulder, worldRot(basis, inv, 1.38, 0.05, 0.08), w);
	applyJoint(j.leftElbow, worldRot(basis, inv, 0.12, 0, 0), w);
	applyJoint(j.rightShoulder, worldRot(basis, inv, 0.72, -0.25, 0.58), w);
	applyJoint(j.rightElbow, worldRot(basis, inv, 0.65, 0, 0), w);
	return true;
}

function evalHeavyWindup(entry: PoseEntry, now: number, basis: CFrame, inv: CFrame): boolean {
	const j = entry.joints;
	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		const alpha = math.clamp(elapsed / math.max(0.15, entry.windupDur), 0, 1);
		const ease = smooth01(alpha);
		const quiver = alpha > 0.78 ? math.sin(now * 42) * 0.03 : 0;
		applyJoint(j.waist, worldRot(basis, inv, -0.3 * ease, -0.22 * ease, 0), ease);
		applyJoint(j.rightShoulder, worldRot(basis, inv, 2.42 * ease + quiver, 0, 0.24 * ease), ease);
		applyJoint(j.rightElbow, worldRot(basis, inv, 0.48 * ease, 0, 0), ease);
		applyJoint(j.leftShoulder, worldRot(basis, inv, 0.58 * ease, 0, 0.26 * ease), ease);
		applyJoint(j.leftElbow, worldRot(basis, inv, 0.68 * ease, 0, 0), ease);
		if (elapsed >= entry.windupDur + 0.06) {
			entry.phase = "strike";
			entry.phaseStartedAt = now;
			entry.phaseDur = 0.42;
		}
		return true;
	}
	const t = (now - entry.phaseStartedAt) / math.max(0.08, entry.phaseDur);
	if (t >= 1) return false;
	// 前 28% 快速前劈下砸，後 72% 平滑還原
	if (t < 0.28) {
		const k = smooth01(t / 0.28);
		const wPitch = -0.3 + 0.68 * k;
		const wYaw = -0.22 + 0.52 * k;
		const rsPitch = 2.42 - 2.1 * k;
		const rsRoll = 0.24 - 0.58 * k;
		applyJoint(j.waist, worldRot(basis, inv, wPitch, wYaw, 0), 1);
		applyJoint(j.rightShoulder, worldRot(basis, inv, rsPitch, 0, rsRoll), 1);
		applyJoint(j.rightElbow, worldRot(basis, inv, 0.48 - 0.26 * k, 0, 0), 1);
		applyJoint(j.leftShoulder, worldRot(basis, inv, 0.58 - 1.0 * k, 0, 0.26 * (1 - k)), 1);
		return true;
	}
	const w = 1 - smooth01((t - 0.28) / 0.72);
	applyJoint(j.waist, worldRot(basis, inv, 0.38, 0.3, 0), w);
	applyJoint(j.rightShoulder, worldRot(basis, inv, 0.32, 0, -0.34), w);
	applyJoint(j.rightElbow, worldRot(basis, inv, 0.22, 0, 0), w);
	applyJoint(j.leftShoulder, worldRot(basis, inv, -0.42, 0, 0), w);
	return true;
}

function evalLaneCharge(entry: PoseEntry, now: number, basis: CFrame, inv: CFrame): boolean {
	const j = entry.joints;
	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		const ease = smooth01(elapsed / math.max(0.15, entry.windupDur));
		applyJoint(j.waist, worldRot(basis, inv, 0.24 * ease, -0.14 * ease, 0), ease);
		applyJoint(j.rightShoulder, worldRot(basis, inv, -0.58 * ease, 0, 0.28 * ease), ease);
		applyJoint(j.rightElbow, worldRot(basis, inv, 0.55 * ease, 0, 0), ease);
		applyJoint(j.leftShoulder, worldRot(basis, inv, 0.52 * ease, 0, 0.2 * ease), ease);
		applyJoint(j.leftElbow, worldRot(basis, inv, 0.65 * ease, 0, 0), ease);
		if (elapsed >= entry.windupDur) {
			entry.phase = "charging";
			entry.phaseStartedAt = now;
			entry.phaseDur = CHARGE_MAX_SAFETY;
		}
		return true;
	}
	if (entry.phase === "charging") {
		const elapsed = now - entry.phaseStartedAt;
		if (elapsed >= entry.phaseDur) {
			entry.phase = "recover";
			entry.phaseStartedAt = now;
			entry.phaseDur = 0.26;
			return true;
		}
		const sway = math.sin(elapsed * 14) * 0.14;
		applyJoint(j.waist, worldRot(basis, inv, 0.48, sway, 0), 1);
		applyJoint(j.rightShoulder, worldRot(basis, inv, -0.68, 0, 0.3), 1);
		applyJoint(j.rightElbow, worldRot(basis, inv, 0.58, 0, 0), 1);
		applyJoint(j.leftShoulder, worldRot(basis, inv, 0.82, 0, 0.18), 1);
		applyJoint(j.leftElbow, worldRot(basis, inv, 0.85, 0, 0), 1);
		return true;
	}
	const t = (now - entry.phaseStartedAt) / math.max(0.05, entry.phaseDur);
	if (t >= 1) return false;
	const w = 1 - smooth01(t);
	applyJoint(j.waist, worldRot(basis, inv, 0.42, 0, 0), w);
	applyJoint(j.rightShoulder, worldRot(basis, inv, -0.5, 0, 0.22), w);
	applyJoint(j.rightElbow, worldRot(basis, inv, 0.45, 0, 0), w);
	applyJoint(j.leftShoulder, worldRot(basis, inv, 0.65, 0, 0.15), w);
	applyJoint(j.leftElbow, worldRot(basis, inv, 0.65, 0, 0), w);
	return true;
}

/** 關主半血魔化變身：右手高舉戰戟、軀幹仰天後傾、左手張開聚勢，爆發後平滑還原。 */
function evalBossTransform(entry: PoseEntry, now: number, basis: CFrame, inv: CFrame): boolean {
	const j = entry.joints;
	if (entry.phase === "windup") {
		const elapsed = now - entry.startedAt;
		const w = smooth01(elapsed / 0.35);
		const build = smooth01(elapsed / math.max(0.4, entry.windupDur));
		// 1.1s 魔化放大瞬間多一段仰天爆發張力
		const surge = math.exp(-(((elapsed - 1.1) / 0.2) ** 2)) * 0.18;
		const quiver = elapsed > 0.35 ? math.sin(now * 38) * (0.02 + 0.03 * build) : 0;
		applyJoint(j.waist, worldRot(basis, inv, -0.34 - surge, -0.1, quiver * 0.5), w);
		applyJoint(j.rightShoulder, worldRot(basis, inv, 2.62 + surge * 0.6 + quiver, 0, 0.24), w);
		applyJoint(j.rightElbow, worldRot(basis, inv, 0.34, 0, 0), w);
		applyJoint(j.leftShoulder, worldRot(basis, inv, 1.12 + surge * 0.5, -0.22, -0.46 - quiver), w);
		applyJoint(j.leftElbow, worldRot(basis, inv, 0.55, 0, 0), w);
		if (elapsed >= entry.windupDur - 0.15) {
			entry.phase = "recover";
			entry.phaseStartedAt = now;
			entry.phaseDur = 0.38;
		}
		return true;
	}
	const t = (now - entry.phaseStartedAt) / math.max(0.08, entry.phaseDur);
	if (t >= 1) return false;
	const w = 1 - smooth01(t);
	applyJoint(j.waist, worldRot(basis, inv, 0.14, 0.08, 0), w);
	applyJoint(j.rightShoulder, worldRot(basis, inv, 1.45, 0, 0.48), w);
	applyJoint(j.rightElbow, worldRot(basis, inv, 0.3, 0, 0), w);
	applyJoint(j.leftShoulder, worldRot(basis, inv, 0.65, -0.35, -0.62), w);
	applyJoint(j.leftElbow, worldRot(basis, inv, 0.35, 0, 0), w);
	return true;
}

/** 關主魔化變身起手：播放舉戟仰天蓄力姿勢，並綁定死亡／移除清理。 */
export function startBossTransformPose(model: Model, duration: number): void {
	if (!model || !model.Parent) return;
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (!hum || hum.Health <= 0) return;

	cleanupModel(model, false);
	const joints = collectJoints(model);
	if (joints.all.size() === 0) return;

	const conns: RBXScriptConnection[] = [
		hum.Died.Once(() => cleanupModel(model, true)),
		model.AncestryChanged.Connect((_, parent) => {
			if (!parent || !model.IsDescendantOf(Workspace)) cleanupModel(model, true);
		}),
	];

	const now = os.clock();
	const dur = math.max(0.4, duration);
	posesByModel.set(model, {
		id: -1,
		model,
		kind: "transform",
		phase: "windup",
		startedAt: now,
		windupDur: dur,
		phaseStartedAt: now,
		phaseDur: dur,
		joints,
		conns,
	});
}

/** 收到紅區預警時啟動對應骨架前搖姿勢。 */
export function startEnemySkillPose(payload: EnemyTelegraphPayload, lag: number): void {
	const model = payload.enemyModel;
	if (!model || !model.Parent) return;
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (!hum || hum.Health <= 0) return;

	cleanupModel(model, false);
	const joints = collectJoints(model);
	if (joints.all.size() === 0) return;

	const conns: RBXScriptConnection[] = [
		hum.Died.Once(() => cleanupModel(model, true)),
		model.AncestryChanged.Connect((_, parent) => {
			if (!parent || !model.IsDescendantOf(Workspace)) cleanupModel(model, true);
		}),
	];

	const now = os.clock();
	const entry: PoseEntry = {
		id: payload.id,
		model,
		kind: payload.kind,
		phase: "windup",
		startedAt: now - lag,
		windupDur: math.max(0.08, payload.duration),
		phaseStartedAt: now - lag,
		phaseDur: math.max(0.08, payload.duration),
		joints,
		conns,
	};
	posesByModel.set(model, entry);
	modelByTelegraphId.set(payload.id, model);
}

/** 技能被中斷取消時立即還原姿勢。 */
export function cancelEnemySkillPose(telegraphId: number): void {
	const model = modelByTelegraphId.get(telegraphId);
	if (!model) return;
	cleanupModel(model, true);
}

/** 收到出招／命中事件時推進到前劈下砸或平滑收招階段。 */
export function onEnemySkillImpactPose(kind: EnemyImpactKind, model: Model | undefined): void {
	if (!model) return;
	const entry = posesByModel.get(model);
	if (!entry) return;
	const now = os.clock();
	if (kind === "projectile" && entry.kind === "aimLine") {
		entry.phase = "recover";
		entry.phaseStartedAt = now;
		entry.phaseDur = 0.26;
		return;
	}
	if ((kind === "slam" || kind === "shockwave") && (entry.kind === "circle" || entry.kind === "sector")) {
		entry.phase = "strike";
		entry.phaseStartedAt = now;
		entry.phaseDur = 0.42;
		return;
	}
	if (kind === "chargeEnd" && entry.kind === "lane") {
		entry.phase = "recover";
		entry.phaseStartedAt = now;
		entry.phaseDur = 0.26;
		return;
	}
	if (kind === "enrage" && entry.kind === "transform") {
		entry.phase = "recover";
		entry.phaseStartedAt = now;
		entry.phaseDur = 0.38;
	}
}

/** 離開副本或重置時完整還原所有敵人關節並釋放連線。 */
export function clearAllEnemySkillPoses(): void {
	const models: Model[] = [];
	for (const [m] of posesByModel) models.push(m);
	for (const m of models) cleanupModel(m, true);
	for (const [j] of synced) {
		if (j.Parent) j.Transform = CFrame.identity;
	}
	synced.clear();
	modelByTelegraphId.clear();
}

// PreAnimation：把上一幀保存的 Animator Transform 歸還，讓 Animator 正常計算。
RunService.PreAnimation.Connect(() => {
	for (const [joint, value] of synced) {
		if (joint.Parent) joint.Transform = value;
	}
	synced.clear();
});

// PreSimulation：在 Animator 計算完畢、物理求解之前疊加敵人技能姿勢。
RunService.PreSimulation.Connect(() => {
	if (posesByModel.size() === 0) return;
	const now = os.clock();
	const myRoot = player.Character?.FindFirstChild("HumanoidRootPart");
	const myPos = myRoot?.IsA("BasePart") ? myRoot.Position : undefined;
	const done: Model[] = [];
	const resetModels: Model[] = [];

	for (const [model, entry] of posesByModel) {
		const hum = model.Parent ? model.FindFirstChildOfClass("Humanoid") : undefined;
		const root = model.Parent ? model.FindFirstChild("HumanoidRootPart") : undefined;
		if (!model.Parent || !hum || hum.Health <= 0 || !root || !root.IsA("BasePart")) {
			resetModels.push(model);
			continue;
		}
		if (myPos && myPos.sub(root.Position).Magnitude > MAX_POSE_DIST) {
			resetModels.push(model);
			continue;
		}
		const basis = root.CFrame.Rotation;
		const inv = basis.Inverse();
		let alive: boolean;
		if (entry.kind === "transform") alive = evalBossTransform(entry, now, basis, inv);
		else if (entry.kind === "aimLine") alive = evalAimLine(entry, now, basis, inv);
		else if (entry.kind === "lane") alive = evalLaneCharge(entry, now, basis, inv);
		else alive = evalHeavyWindup(entry, now, basis, inv);
		if (!alive) done.push(model);
	}

	for (const m of resetModels) cleanupModel(m, true);
	for (const m of done) cleanupModel(m, false);
});
