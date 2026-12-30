// 客戶端：讓小兵的手指真的扣住武器。模型每根手指有三節骨頭，原始姿勢是張開的。

const FINGERS = ["Index", "Middle", "Ring", "Pinky"];
/** 三節各彎多少（弧度），合起來剛好繞槍桿一圈。 */
const CURL = [0.55, 1.15, 1.2];
/** 沒握東西時手指也微彎，不會像木板。 */
const RELAXED = 0.22;

/** [骨頭, 握緊時的轉角] */
type Fist = [Bone, Vector3][];

const fists = new Map<Model, [Fist, Fist]>();
const tries = new Map<Model, number>();

function findFist(model: Model, side: "Left" | "Right"): Fist {
	const bones: [Bone, Vector3][] = [];
	const hand = model.FindFirstChild(side + "Hand");
	const mirror = side === "Right" ? 1 : -1;
	const add = (name: string, turn: Vector3) => {
		const bone = hand?.FindFirstChild(name, true);
		if (bone?.IsA("Bone")) bones.push([bone, turn]);
	};
	for (const finger of FINGERS) CURL.forEach((angle, i) => add(`${side}Hand${finger}${i + 1}`, new Vector3(0, 0, -angle * mirror)));
	add(`${side}HandThumb1`, new Vector3(0, -0.35 * mirror, 0.25 * mirror));
	add(`${side}HandThumb2`, new Vector3(0, -0.7 * mirror, 0));
	add(`${side}HandThumb3`, new Vector3(0, -0.6 * mirror, 0));
	return bones;
}

/** 左右手各握多緊：0 放鬆，1 握緊。待機動畫也會動手指，所以每幀都要寫。 */
export function applyFists(model: Model, left: number, right: number): void {
	let pair = fists.get(model);
	if (!pair || (tries.get(model) ?? 0) > 0) {
		// 手指骨頭可能比身體晚送到，沒到齊就再找幾次。
		pair = [findFist(model, "Left"), findFist(model, "Right")];
		fists.set(model, pair);
		const missing = pair[0].size() + pair[1].size() < 30;
		tries.set(model, missing ? (tries.get(model) ?? 60) - 1 : 0);
	}
	for (let i = 0; i < 2; i++) {
		const fist = pair[i];
		const closed = RELAXED + (1 - RELAXED) * math.clamp(i === 0 ? left : right, 0, 1);
		for (const [bone, turn] of fist) bone.Transform = CFrame.Angles(turn.X * closed, turn.Y * closed, turn.Z * closed);
	}
}

export function dropFists(model: Model): void {
	fists.delete(model);
	tries.delete(model);
}
