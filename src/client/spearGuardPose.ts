// 客戶端：槍兵持槍架勢與刺槍。直接指定「槍在哪、雙手握槍桿哪裡、腳踩哪裡」，再反算每個關節。
// 這批小兵的骨架原始姿勢是手臂往外張開；只轉肩膀角度會讓左手懸空，所以一律用本檔反算，不要手寫手臂角度。
// 座標：以 HumanoidRootPart 為原點，x 右、y 上、-z 前，單位是縮放 1 的 studs。
import type { EnemyJoint, EnemyJointMap } from "./enemySkillPose";
import { applyFists, dropFists } from "./handFist";
import type { SpearGripTarget } from "./spearGripVisual";

/** 直接寫入關節本地 Transform；weight 與本幀既有目標混合。 */
export type ApplyLocalFn = (joint: EnemyJoint | undefined, transform: CFrame, weight: number) => void;

interface Rest {
	root: Vector3; waist: Vector3; neck: Vector3;
	shoulder: [Vector3, Vector3]; elbow: [Vector3, Vector3]; wrist: [Vector3, Vector3]; grip: [Vector3, Vector3];
	hip: [Vector3, Vector3]; knee: [Vector3, Vector3]; ankle: [Vector3, Vector3];
}

export interface BodyKey {
	/** 秒。 */
	at: number;
	/** 骨盆位移與轉向；軀幹轉向與前傾都是對世界的角度。轉向負值＝右肩往後。 */
	pelvis: Vector3; pelvisYaw: number; yaw: number; lean: number;
	/** 前腳（左）與後腳（右）離原位的位移。heel：後腳跟抬起角度。 */
	front: Vector3; back: Vector3; heel: number;
	/** 進入這一格的速度：strike 一開始最快；fall 越來越快；land 等速落下。沒寫就平滑進出。 */
	ease?: "strike" | "fall" | "land";
}

export interface PoseKey extends BodyKey {
	/** 後手（右手）握點、槍尖方向。 */
	hand: Vector3; aim: Vector3;
	/** 左手離開槍桿的程度與離開時的位置。 */
	freeLeft?: number; left?: Vector3;
	/** 0 手肘往下垂；1 手肘往外撐。雙手過頭時要用 1，否則手臂和手肘方向平行會翻面。 */
	flare?: number;
}

export type GripPlan = NonNullable<SpearGripTarget["plan"]>;

/** 前手離後手多遠、後手握在槍桿哪裡。整套動作固定不變：手在槍上滑動看起來像沒握緊。 */
const HAND_GAP = 0.8;
export const SPEAR_GRIP_SLIDE = 0.9;

const GUARD: PoseKey = {
	at: 0, pelvis: new Vector3(0, -0.06, 0), pelvisYaw: -0.25, yaw: -0.5, lean: 0.06,
	hand: new Vector3(0.66, -0.16, -0.12), aim: new Vector3(-0.2, 0.09, -1),
	front: new Vector3(0, 0, -0.18), back: new Vector3(0, 0, 0.16), heel: 0,
};
/** 收：整個人往右後方擰，前腳離地。 */
const WINDUP: PoseKey = {
	at: 0.2, pelvis: new Vector3(0.03, -0.17, 0.16), pelvisYaw: -0.45, yaw: -0.85, lean: -0.08,
	hand: new Vector3(0.62, 0, 0.7), aim: new Vector3(-0.1, 0.03, -1),
	front: new Vector3(0, 0.2, -0.12), back: new Vector3(0, 0, 0.2), heel: 0,
};
const COILED: PoseKey = { ...WINDUP, at: 0.25, hand: new Vector3(0.62, 0, 0.74) };
/** 刺：前腳踏實、重心壓低，雙手握緊一起送出去。伺服器在 0.35 秒結算傷害，槍要剛好到底。 */
const THRUST: PoseKey = {
	at: 0.34, pelvis: new Vector3(0, -0.34, -0.46), pelvisYaw: 0.02, yaw: 0.08, lean: 0.34,
	hand: new Vector3(0.2, 0.05, -1.15), aim: new Vector3(-0.05, 0, -1),
	front: new Vector3(0, 0, -1.15), back: new Vector3(0, 0.1, 0.2), heel: 0.14, ease: "strike",
};
/** 停：刺到底再沉一點點，讓人看清楚這一下。 */
const HELD: PoseKey = { ...THRUST, at: 0.48, ease: undefined, pelvis: new Vector3(0, -0.38, -0.5), lean: 0.38 };
/** 收槍途中：手從腰側繞回，不從肩膀底下硬擠過去，否則手臂折不過來、槍尖會亂翹。 */
const PULLING: PoseKey = {
	at: 0.6, pelvis: new Vector3(0, -0.2, -0.14), pelvisYaw: -0.12, yaw: -0.22, lean: 0.2,
	hand: new Vector3(0.56, -0.24, -0.5), aim: new Vector3(-0.1, 0.05, -1),
	front: new Vector3(0, 0.12, -0.55), back: new Vector3(0, 0, 0.18), heel: 0,
};
const RECOVERED: PoseKey = { ...GUARD, at: 0.76 };
const KEYS = [GUARD, WINDUP, COILED, THRUST, HELD, PULLING, RECOVERED];

export const SPEAR_THRUST_DURATION = RECOVERED.at;
const FORWARD = new Vector3(0, 0, -1);
const rests = new Map<Model, Rest>();

function lerpNum(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

export function mixBody(a: BodyKey, b: BodyKey, k: number): BodyKey {
	return {
		at: 0,
		pelvis: a.pelvis.Lerp(b.pelvis, k), pelvisYaw: lerpNum(a.pelvisYaw, b.pelvisYaw, k), yaw: lerpNum(a.yaw, b.yaw, k), lean: lerpNum(a.lean, b.lean, k),
		front: a.front.Lerp(b.front, k), back: a.back.Lerp(b.back, k), heel: lerpNum(a.heel, b.heel, k),
	};
}

export function mixKeys(a: PoseKey, b: PoseKey, k: number): PoseKey {
	return {
		...mixBody(a, b, k),
		hand: a.hand.Lerp(b.hand, k), aim: a.aim.Lerp(b.aim, k),
		freeLeft: lerpNum(a.freeLeft ?? 0, b.freeLeft ?? 0, k), left: a.left ?? b.left, flare: lerpNum(a.flare ?? 0, b.flare ?? 0, k),
	};
}

function anchorIn(att: Attachment): [BasePart, Vector3] | undefined {
	const part = att.FindFirstAncestorWhichIsA("BasePart");
	return part ? [part, part.CFrame.PointToObjectSpace(att.WorldPosition)] : undefined;
}

/** 依附著點推回原始姿勢的關節位置（與目前播到哪個動作無關），已除以縮放。 */
function restOf(model: Model, j: EnemyJointMap): Rest | undefined {
	const cached = rests.get(model);
	if (cached) return cached;
	const origin = model.FindFirstChild("HumanoidRootPart");
	if (!origin?.IsA("BasePart")) return undefined;
	const scale = math.max(model.GetScale(), 0.1);
	const centre = new Map<BasePart, Vector3>([[origin, Vector3.zero]]);
	const place = (joint: EnemyJoint | undefined): Vector3 | undefined => {
		if (!joint) return undefined;
		let a: [BasePart, Vector3] | undefined;
		let b: [BasePart, Vector3] | undefined;
		if (joint.IsA("Motor6D")) {
			if (joint.Part0) a = [joint.Part0, joint.C0.Position];
			if (joint.Part1) b = [joint.Part1, joint.C1.Position];
		} else {
			if (joint.Attachment0) a = anchorIn(joint.Attachment0);
			if (joint.Attachment1) b = anchorIn(joint.Attachment1);
		}
		const from = a && centre.get(a[0]);
		if (!a || !b || !from) return undefined;
		const at = from.add(a[1]);
		centre.set(b[0], at.sub(b[1]));
		return at.div(scale);
	};
	const gripOf = (side: "Left" | "Right"): [Vector3, Vector3] | undefined => {
		const hand = model.FindFirstChild(side + "Hand");
		const wrist = model.FindFirstChild(side + "Wrist", true);
		if (!hand?.IsA("BasePart") || !wrist || !(wrist.IsA("Motor6D") || wrist.IsA("AnimationConstraint"))) return undefined;
		const wristAt = place(wrist);
		const at = centre.get(hand);
		const grip = hand.FindFirstChild(side + "GripAttachment");
		return at && wristAt && [at.add(grip?.IsA("Attachment") ? grip.Position : Vector3.zero).div(scale), wristAt];
	};
	const root = place(j.root), waist = place(j.waist), neck = place(j.neck);
	const ls = place(j.leftShoulder), le = place(j.leftElbow), lg = gripOf("Left");
	const rs = place(j.rightShoulder), re = place(j.rightElbow), rg = gripOf("Right");
	const lh = place(j.leftHip), lk = place(j.leftKnee), la = place(j.leftAnkle);
	const rh = place(j.rightHip), rk = place(j.rightKnee), ra = place(j.rightAnkle);
	if (!root || !waist || !neck || !ls || !le || !lg || !rs || !re || !rg || !lh || !lk || !la || !rh || !rk || !ra) return undefined;
	const rest: Rest = { root, waist, neck, shoulder: [ls, rs], elbow: [le, re], wrist: [lg[1], rg[1]], grip: [lg[0], rg[0]], hip: [lh, rh], knee: [lk, rk], ankle: [la, ra] };
	rests.set(model, rest);
	return rest;
}

export function dropSpearGuard(model: Model): void {
	rests.delete(model);
	dropFists(model);
}

/** normal：整條手臂（腿）所在平面的法線。不能直接拿凸出方向來定，那節肢體剛好朝那邊時會翻面。 */
function frame(along: Vector3, normal: Vector3): CFrame {
	const x = along.Unit;
	const y = normal.sub(x.mul(normal.Dot(x)));
	return CFrame.fromMatrix(Vector3.zero, x, y.Magnitude > 0.001 ? y.Unit : Vector3.yAxis);
}

/** 兩節肢體反算：回傳上節、下節對世界的旋轉，以及實際搆得到的位置。bend 是手肘／膝蓋凸出的方向。 */
function twoBone(a: Vector3, b: Vector3, c: Vector3, restBend: Vector3, from: Vector3, to: Vector3, bend: Vector3): [CFrame, CFrame, Vector3] {
	const l1 = b.sub(a).Magnitude;
	const l2 = c.sub(b).Magnitude;
	const line = to.sub(from);
	const dir = line.Magnitude > 0.001 ? line.Unit : FORWARD;
	const d = math.clamp(line.Magnitude, math.abs(l1 - l2) + 0.02, l1 + l2 - 0.01);
	const along = (d * d + l1 * l1 - l2 * l2) / (2 * d);
	const out = math.sqrt(math.max(0, l1 * l1 - along * along));
	const side = bend.sub(dir.mul(bend.Dot(dir))).Unit;
	const mid = from.add(dir.mul(along)).add(side.mul(out));
	const tail = from.add(dir.mul(d)).sub(mid);
	const normal = dir.Cross(side);
	const restNormal = c.sub(a).Cross(restBend);
	return [
		frame(mid.sub(from), normal).mul(frame(b.sub(a), restNormal).Inverse()),
		frame(tail, normal).mul(frame(c.sub(b), restNormal).Inverse()),
		from.add(dir.mul(d)),
	];
}

/** 手腕最多彎多少。 */
const WRIST_LIMIT = 0.9;

/** 握住槍桿的手：先轉前臂、再彎手腕，讓槍桿橫過掌心、拇指朝槍尖。回傳轉好的前臂與手。 */
function graspTurn(lower: CFrame, fore: Vector3, shaft: Vector3): [CFrame, CFrame] {
	const f = lower.VectorToWorldSpace(fore);
	const across = shaft.sub(f.mul(shaft.Dot(f)));
	const thumb = lower.VectorToWorldSpace(FORWARD);
	const from = thumb.sub(f.mul(thumb.Dot(f)));
	// 手臂和槍桿快平行時轉多少都沒差，漸漸不轉，避免亂甩。
	const sure = math.clamp(across.Magnitude * 1.2, 0, 1);
	const turn = math.atan2(from.Cross(across).Dot(f), from.Dot(across));
	// 快轉到背面（180 度）時漸漸不轉，否則左右兩邊會跳來跳去。
	const roll = turn * sure * math.clamp((math.pi - math.abs(turn)) / 2, 0, 1);
	const arm = CFrame.fromAxisAngle(f, roll).mul(lower);
	const side = arm.VectorToWorldSpace(FORWARD);
	const axis = side.Cross(shaft);
	if (axis.Magnitude < 0.001) return [arm, arm];
	const gap = math.atan2(axis.Magnitude, side.Dot(shaft));
	const bend = math.min(gap, WRIST_LIMIT, math.pi - gap);
	return [arm, CFrame.fromAxisAngle(axis.Unit, bend).mul(arm)];
}

const BACK = new Vector3(0, 0, 1);
const LEFT_ELBOW = new Vector3(-0.55, -1, 0.1);
const RIGHT_ELBOW = new Vector3(0.6, -0.8, 0.7);
const LEFT_FLARE = new Vector3(-1, -0.15, -0.25);
const RIGHT_FLARE = new Vector3(1, -0.15, -0.25);

/** 身體已擺好、可以接手腳的狀態。 */
export interface PosedBody {
	rest: Rest; scale: number; pelvis: CFrame; torso: CFrame;
	fromPelvis: (p: Vector3) => Vector3; fromTorso: (p: Vector3) => Vector3;
}

/** 擺骨盆、軀幹、頭。legs：骨盆與雙腳由這裡控制的比重（0＝腳交給原本的動畫）。 */
export function poseBody(model: Model, j: EnemyJointMap, key: BodyKey, legs: number, weight: number, tilt: number, apply: ApplyLocalFn): PosedBody | undefined {
	const rest = restOf(model, j);
	if (!rest) return undefined;
	const scale = math.max(model.GetScale(), 0.1);
	const pelvis = CFrame.Angles(0, key.pelvisYaw * legs, 0);
	const shift = key.pelvis.mul(legs);
	const torso = CFrame.Angles(0, key.yaw, 0).mul(CFrame.Angles(-(key.lean + tilt), 0, 0));
	const fromPelvis = (p: Vector3) => pelvis.VectorToWorldSpace(p.sub(rest.root)).add(rest.root).add(shift);
	const waistAt = fromPelvis(rest.waist);
	const fromTorso = (p: Vector3) => torso.VectorToWorldSpace(p.sub(rest.waist)).add(waistAt);
	if (legs > 0) apply(j.root, new CFrame(shift.mul(scale)).mul(pelvis), weight);
	apply(j.waist, pelvis.Inverse().mul(torso), weight);
	apply(j.neck, torso.Inverse().mul(CFrame.Angles(-0.04 - tilt * 0.35, key.yaw * 0.12, 0)), weight);
	return { rest, scale, pelvis, torso, fromPelvis, fromTorso };
}

/** 把一隻手（0 左、1 右）擺到 target，讓 shaft 橫過掌心。loose：手不必握東西的程度。回傳實際到達的握點與手的方向。 */
export function poseArm(body: PosedBody, j: EnemyJointMap, i: number, target: Vector3, shaft: Vector3, bend: Vector3, loose: number, weight: number, apply: ApplyLocalFn): { at: Vector3; turn: CFrame } {
	const { rest, torso } = body;
	const shoulder = body.fromTorso(rest.shoulder[i]);
	const palm = rest.grip[i].sub(rest.wrist[i]);
	const fore = rest.wrist[i].sub(rest.elbow[i]).Unit;
	// 先用大概的手腕位置決定手怎麼轉，再把手腕精準擺到握點；來回反推會停不下來，手就會離開槍桿。
	const solve = (at: Vector3) => twoBone(rest.shoulder[i], rest.elbow[i], rest.wrist[i], BACK, shoulder, at, bend);
	const [, first] = solve(target.sub(target.sub(shoulder).Unit.mul(palm.Magnitude)));
	const turn = graspTurn(first, fore, shaft)[1].Lerp(first, loose);
	const [upper, second, reached] = solve(target.sub(turn.VectorToWorldSpace(palm)));
	const lower = graspTurn(second, fore, shaft)[0].Lerp(second, loose);
	apply(i === 0 ? j.leftWrist : j.rightWrist, lower.Inverse().mul(turn), weight);
	apply(i === 0 ? j.leftShoulder : j.rightShoulder, torso.Inverse().mul(upper), weight);
	apply(i === 0 ? j.leftElbow : j.rightElbow, upper.Inverse().mul(lower), weight);
	return { at: reached.add(turn.VectorToWorldSpace(palm)), turn };
}

export function poseLegs(body: PosedBody, j: EnemyJointMap, key: BodyKey, legs: number, apply: ApplyLocalFn): void {
	if (legs <= 0) return;
	const { rest, pelvis, fromPelvis } = body;
	const feet: [Vector3, Vector3] = [key.front, key.back];
	const shanks: [EnemyJoint | undefined, EnemyJoint | undefined, EnemyJoint | undefined][] = [[j.leftHip, j.leftKnee, j.leftAnkle], [j.rightHip, j.rightKnee, j.rightAnkle]];
	for (let i = 0; i < 2; i++) {
		const turn = CFrame.Angles(0, i === 0 ? 0 : -0.3, 0);
		const [thigh, shin] = twoBone(rest.hip[i], rest.knee[i], rest.ankle[i], FORWARD, fromPelvis(rest.hip[i]), rest.ankle[i].add(feet[i]), turn.LookVector);
		apply(shanks[i][0], pelvis.Inverse().mul(thigh), legs);
		apply(shanks[i][1], thigh.Inverse().mul(shin), legs);
		apply(shanks[i][2], shin.Inverse().mul(turn).mul(CFrame.Angles(i === 1 ? -key.heel : 0, 0, 0)), legs);
	}
}

/** 把一個雙手握長柄的關鍵姿勢寫進關節。 */
export function applyKey(model: Model, j: EnemyJointMap, key: PoseKey, gap: number, legs: number, weight: number, tilt: number, apply: ApplyLocalFn): GripPlan | undefined {
	const body = poseBody(model, j, key, legs, weight, tilt, apply);
	if (!body) return undefined;
	const aim = key.aim.Unit;
	const free = key.left ? key.freeLeft ?? 0 : 0;
	const front = key.hand.add(aim.mul(gap));
	const flare = key.flare ?? 0;
	const left = poseArm(body, j, 0, key.left ? front.Lerp(key.left, free) : front, aim, LEFT_ELBOW.Lerp(LEFT_FLARE, flare), free, weight, apply);
	const right = poseArm(body, j, 1, key.hand, aim, RIGHT_ELBOW.Lerp(RIGHT_FLARE, flare), 0, weight, apply);
	applyFists(model, weight * (1 - free), 1);
	poseLegs(body, j, key, legs, apply);
	const line = left.at.sub(right.at);
	return { hand: right.turn, line: free < 0.01 && line.Magnitude > 0.15 ? line.Unit : aim };
}

/** 警戒／跑步的持槍架勢（上半身）。 */
export function applySpearGuard(model: Model, j: EnemyJointMap, weight: number, tilt: number, sway: number, apply: ApplyLocalFn): boolean {
	return applyKey(model, j, sway === 0 ? GUARD : { ...GUARD, yaw: GUARD.yaw + sway }, HAND_GAP, 0, weight, tilt, apply) !== undefined;
}

export function easeKey(ease: BodyKey["ease"], u: number): number {
	return ease === "strike" ? 1 - (1 - u) ** 2.2 : ease === "fall" ? u ** 1.6 : ease === "land" ? u : u * u * (3 - 2 * u);
}

/** 依時間播一串關鍵姿勢。blendIn：開頭是否要從原本的腳步動畫接進來。 */
export function playKeys(model: Model, j: EnemyJointMap, keys: PoseKey[], elapsed: number, gap: number, apply: ApplyLocalFn, blendIn = true): GripPlan | undefined {
	let i = 1;
	while (i < keys.size() - 1 && elapsed > keys[i].at) i++;
	const a = keys[i - 1];
	const b = keys[i];
	const u = math.clamp((elapsed - a.at) / (b.at - a.at), 0, 1);
	const k = easeKey(b.ease, u);
	// 頭尾讓腳和原本的待機、跑步動畫接得起來。
	const legs = math.clamp(math.min(blendIn ? elapsed / 0.1 : 1, (keys[keys.size() - 1].at - elapsed) / 0.14), 0, 1);
	return applyKey(model, j, mixKeys(a, b, k), gap, legs, 1, 0, apply);
}

/** 刺槍。elapsed：開始後幾秒。 */
export function applySpearThrust(model: Model, j: EnemyJointMap, elapsed: number, apply: ApplyLocalFn): SpearGripTarget {
	const plan = playKeys(model, j, KEYS, elapsed, HAND_GAP, apply);
	return { combatBlend: 1, thrustSlide: SPEAR_GRIP_SLIDE, twoHanded: true, plan, responseRate: 60 };
}
