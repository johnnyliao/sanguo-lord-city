// Server: the chain round an escorted general, shared by a thief's carry (stealService.ts) and an NPC lord's raid (npcRaid.ts).
// The wrap is welded to the torso; the client draws the main chain between the two attachments (client/escortChain.ts) and
// presses the arms against the body (client/escortPose.ts).
import { ESCORT_GROUP } from "./collisionGroups";

const ReplicatedStorage = game.GetService("ReplicatedStorage");

const LINK_TEMPLATE = "ChainLink";
const LINK_NAME = "EscortLink";
/** Studs between two links along a chain (a link is 1.0 long, so neighbours overlap and hook into each other). */
const LINK_PITCH = 0.9;
/** Samples used to measure the length of one turn of the wrap. */
const ARC_SAMPLES = 96;
/** The wrap round the upper body: turns, and the height of each turn (fraction of the torso height). */
const WRAP_TURNS = 3;
const WRAP_HEIGHTS = [0.34, 0, -0.34];
/** Studs the wrap stands off the torso surface, and the studs of tilt across a turn (a spiral look). */
const WRAP_MARGIN = 0.05;
/** Share of an upper arm's width the ring clears: the arms are pressed in against the torso (escortPose.ts), so they overlap it. */
const WRAP_ARM_SHARE = 0.5;
/** How far each arm moves in when escortPose.ts presses it against the body (measured on 張飛: about 0.18). */
const WRAP_ARM_PRESS = 0.18;
const WRAP_TILT = 0.12;
/** The plate link of the chain (ReplicatedStorage, made in Studio, not in Rojo). Cloned for every link of the wrap. */
const linkTemplate = ReplicatedStorage.WaitForChild(LINK_TEMPLATE) as BasePart;

/** The chain of one escorted general: the wrap links (welded to the torso) and the two attachments. Destroyed together. */
export interface Escort {
	pieces: Instance[];
}

/** Orientation of a link: its long axis (local Y) along `along`, its plate normal (local Z) along `normal`; both unit and across each other. */
function linkFrame(pos: Vector3, along: Vector3, normal: Vector3): CFrame {
	return CFrame.fromMatrix(pos, along.Cross(normal), along, normal);
}

/**
 * The links of one turn of the wrap, LINK_PITCH apart along the turn's ellipse (in torso space). The count is even and the ring is
 * closed, so the last link meets the first and the links alternate all the way round. Each link: the spot on the ellipse and its
 * torso-space CFrame. The long axis follows the tangent; even links lie flat on the body (plate normal = outward), odd links turn
 * 90 degrees about the tangent and stand across the body.
 */
function ringLinks(rx: number, rz: number, height: number): { spot: Vector3; local: CFrame }[] {
	const spotAt = (angle: number): Vector3 => new Vector3(rx * math.cos(angle), height + WRAP_TILT * math.sin(angle), rz * math.sin(angle));
	const lengths: number[] = [0];
	let prev = spotAt(0);
	for (let i = 1; i <= ARC_SAMPLES; i++) {
		const p = spotAt((2 * math.pi * i) / ARC_SAMPLES);
		lengths.push(lengths[i - 1] + p.sub(prev).Magnitude);
		prev = p;
	}
	const total = lengths[ARC_SAMPLES];
	// An even count: an odd one would put two flat links side by side where the ring closes.
	const count = math.max(4, 2 * math.ceil(total / (2 * LINK_PITCH)));
	const links: { spot: Vector3; local: CFrame }[] = [];
	let j = 0;
	for (let k = 0; k < count; k++) {
		// Equal arc length between links: walk the sampled lengths up to this link's share of the whole turn.
		const s = (total * k) / count;
		while (j < ARC_SAMPLES - 1 && lengths[j + 1] < s) j++;
		const seg = lengths[j + 1] - lengths[j];
		const f = seg > 0 ? (s - lengths[j]) / seg : 0;
		const angle = (2 * math.pi * (j + f)) / ARC_SAMPLES;
		const cosA = math.cos(angle);
		const sinA = math.sin(angle);
		// Tangent of the turn and outward normal of the ellipse: perpendicular, since the ring's tilt only lifts the tangent.
		const along = new Vector3(-rx * sinA, WRAP_TILT * cosA, rz * cosA).Unit;
		const outward = new Vector3(cosA / rx, 0, sinA / rz).Unit;
		const normal = k % 2 === 0 ? outward : along.Cross(outward);
		const spot = spotAt(angle);
		links.push({ spot, local: linkFrame(spot, along, normal) });
	}
	return links;
}

/**
 * Winds the chain round the upper body WITH both arms inside it (the arms are held at the sides, escortPose.ts): WRAP_TURNS
 * turns of ChainLink plates, each turn an ellipse just outside torso + arms and closed into a ring. Every plate is welded to the
 * torso. Returns the torso-space spots of the top turn (the main chain leaves from the one nearest the thief's hand).
 */
function wrapTorso(model: Model, torso: BasePart, pieces: Instance[]): Vector3[] {
	let armX = 0;
	let armZ = 0;
	// Side offsets of the two upper arms in torso space. Some avatars' UpperTorso part is not centred on the body (張飛 is
	// off by about half a stud), so the ring is centred between the shoulders, not on the torso part.
	let leftX = -torso.Size.X / 2;
	let rightX = torso.Size.X / 2;
	for (const name of ["LeftUpperArm", "RightUpperArm"]) {
		const arm = model.FindFirstChild(name);
		if (arm !== undefined && arm.IsA("BasePart")) {
			armX = math.max(armX, arm.Size.X);
			armZ = math.max(armZ, arm.Size.Z);
			const side = torso.CFrame.PointToObjectSpace(arm.Position).X;
			if (name === "LeftUpperArm") leftX = side;
			else rightX = side;
		}
	}
	const centre = new CFrame((leftX + rightX) / 2, 0, 0);
	// The arms are pressed in against the body (escortPose.ts, about WRAP_ARM_PRESS from where they stand now): the ring
	// clears the outer side of each pressed arm.
	const rx = math.max(math.abs(rightX - leftX) / 2 - WRAP_ARM_PRESS, torso.Size.X / 4) + armX * WRAP_ARM_SHARE + WRAP_MARGIN;
	const rz = math.max(torso.Size.Z, armZ) / 2 + WRAP_MARGIN;
	let top: Vector3[] = [];
	for (let t = 0; t < WRAP_TURNS; t++) {
		const spots: Vector3[] = [];
		for (const link of ringLinks(rx, rz, torso.Size.Y * WRAP_HEIGHTS[t])) {
			const part = linkTemplate.Clone();
			part.Name = LINK_NAME;
			part.CollisionGroup = ESCORT_GROUP;
			// The place is set before the weld: the weld keeps the plate where it is when it is made.
			part.CFrame = torso.CFrame.mul(centre).mul(link.local);
			part.Parent = model;
			const weld = new Instance("WeldConstraint");
			weld.Part0 = torso;
			weld.Part1 = part;
			weld.Parent = part;
			pieces.push(part);
			spots.push(centre.PointToWorldSpace(link.spot));
		}
		if (t === 0) top = spots;
	}
	return top;
}

/**
 * Winds the wrap round the general's torso and sets the two ends of the main chain: the top turn's link nearest the thief's hand
 * (EscortChainStart, on the torso) and the hand itself (EscortHandAttach). The owner's client draws the links between them.
 */
export function chainTo(model: Model, thiefRoot: BasePart, root: BasePart, handName = "RightHand"): Escort {
	const thiefChar = thiefRoot.Parent;
	const hand = (thiefChar?.FindFirstChild(handName) as BasePart | undefined) ?? thiefRoot;
	const torso = (model.FindFirstChild("UpperTorso") as BasePart | undefined) ?? root;
	const pieces: Instance[] = [];
	const top = wrapTorso(model, torso, pieces);
	let near = top[0];
	for (const spot of top) {
		const toSpot = torso.CFrame.PointToWorldSpace(spot).sub(hand.Position).Magnitude;
		if (toSpot < torso.CFrame.PointToWorldSpace(near).sub(hand.Position).Magnitude) near = spot;
	}
	const start = new Instance("Attachment");
	start.Name = "EscortChainStart";
	start.CFrame = new CFrame(near);
	start.Parent = torso;
	pieces.push(start);
	const thiefAttach = new Instance("Attachment");
	thiefAttach.Name = "EscortHandAttach";
	thiefAttach.Parent = hand;
	pieces.push(thiefAttach);
	// Welding the wrap resets the body to automatic ownership: a nearby player's client would then simulate it, and that client
	// has its collisions off (escortChain.ts clearCameraPath), so the general fell through the floor. Take it back last.
	root.SetNetworkOwner(undefined);
	return { pieces };
}
