// Client: the main chain of an escorted general (綁走). The server gives only the two ends: the thief's hand (EscortHandAttach on the
// thief's character, found through the general's EscortHolderUserId attribute) and the top of the general's wrap (EscortChainStart).
// Both ends move every frame, so the chain is drawn here: each PreRender, ChainLink plates (ReplicatedStorage) hang along a sagging
// curve between the two ends. The plates are local, anchored parts in the EscortChainLinks folder: reused while the general is
// carried (added or removed only when the chain gets longer or shorter) and destroyed when it is no longer carried.
import { rattle } from "./chainSound";
const Players = game.GetService("Players");
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

/** Must match CARRY_FOLDER in src/server/stealService.ts. */
const CARRY_FOLDER = "StealGenerals";
/** Must match LINK_TEMPLATE, LINK_PITCH, HOLDER_ATTR and the attachment names in src/server/stealService.ts. */
const LINK_TEMPLATE = "ChainLink";
const LINK_PITCH = 0.9;
const HOLDER_ATTR = "EscortHolderUserId";
const START_NAME = "EscortChainStart";
const HAND_NAME = "EscortHandAttach";
/** The chain sags at its middle by SAG_PER_STUD of its length, at most SAG_MAX studs. */
const SAG_PER_STUD = 0.12;
const SAG_MAX = 1.5;
/** Points sampled along the curve to measure its length. */
const CURVE_SAMPLES = 24;

/** The plates of one carried general's chain, in order from the wrap to the hand. */
interface Chain {
	links: BasePart[];
}

const linkTemplate = ReplicatedStorage.WaitForChild(LINK_TEMPLATE) as BasePart;
const linkFolder = new Instance("Folder");
linkFolder.Name = "EscortChainLinks";
linkFolder.Parent = Workspace;

/** The chains of the generals carried right now, by model. */
const chains = new Map<Model, Chain>();

/** Orientation of a plate: long axis (local Y) along `along`, plate normal (local Z) along `normal`; both unit and across each other. */
function plateFrame(pos: Vector3, along: Vector3, normal: Vector3): CFrame {
	return CFrame.fromMatrix(pos, along.Cross(normal), along, normal);
}

/** A unit vector across `along`, as close to `prefer` as it can be. */
function across(along: Vector3, prefer: Vector3): Vector3 {
	const flat = prefer.sub(along.mul(prefer.Dot(along)));
	if (flat.Magnitude > 0.05) return flat.Unit;
	const cross = along.Cross(Vector3.yAxis);
	return (cross.Magnitude > 0.05 ? cross : along.Cross(Vector3.xAxis)).Unit;
}

/** The point at t of the quadratic Bezier curve a -> c -> b. */
function curveAt(a: Vector3, c: Vector3, b: Vector3, t: number): Vector3 {
	const u = 1 - t;
	return a.mul(u * u).add(c.mul(2 * u * t)).add(b.mul(t * t));
}

/** The derivative of curveAt at t (its direction is the tangent of the curve). */
function curveSlope(a: Vector3, c: Vector3, b: Vector3, t: number): Vector3 {
	return c.sub(a).mul(2 * (1 - t)).add(b.sub(c).mul(2 * t));
}

/** The chain of a model, made empty on first use. */
function chainOf(model: Model): Chain {
	const existing = chains.get(model);
	if (existing !== undefined) return existing;
	const chain: Chain = { links: [] };
	chains.set(model, chain);
	return chain;
}

/** Makes the chain exactly `count` plates long: new ones are cloned from the template, the extra ones are destroyed. */
function setLinkCount(chain: Chain, count: number): void {
	while (chain.links.size() < count) {
		const link = linkTemplate.Clone();
		link.Name = "EscortLink";
		link.Anchored = true;
		link.CanCollide = false;
		link.Parent = linkFolder;
		chain.links.push(link);
	}
	while (chain.links.size() > count) {
		chain.links.pop()?.Destroy();
	}
}

/** The thief's hand attachment (made by the server on the thief's character), or undefined while it is not there. */
function handOf(model: Model): Attachment | undefined {
	const npc = model.GetAttribute("EscortHolderModel");
	if (typeIs(npc, "string")) return Workspace.FindFirstChild(npc)?.FindFirstChild(HAND_NAME, true) as Attachment | undefined;
	const id = model.GetAttribute(HOLDER_ATTR);
	if (!typeIs(id, "number")) return undefined;
	const thief = Players.GetPlayerByUserId(id);
	return thief?.Character?.FindFirstChild(HAND_NAME, true) as Attachment | undefined;
}

/** Lays the chain of one carried general from its wrap to the thief's hand, as plates along the sagging curve. */
function drawChain(model: Model): void {
	const chain = chainOf(model);
	const start = model.FindFirstChild(START_NAME, true) as Attachment | undefined;
	const hand = handOf(model);
	if (start === undefined || hand === undefined) {
		setLinkCount(chain, 0);
		return;
	}
	const a = start.WorldPosition;
	rattle(start);
	const b = hand.WorldPosition;
	const sag = math.min(a.sub(b).Magnitude * SAG_PER_STUD, SAG_MAX);
	// The control point: the curve's middle sits `sag` studs below the midpoint of a and b.
	const c = a.Lerp(b, 0.5).sub(new Vector3(0, 2 * sag, 0));
	const lengths: number[] = [0];
	let prev = a;
	for (let i = 1; i <= CURVE_SAMPLES; i++) {
		const p = curveAt(a, c, b, i / CURVE_SAMPLES);
		lengths.push(lengths[i - 1] + p.sub(prev).Magnitude);
		prev = p;
	}
	const total = lengths[CURVE_SAMPLES];
	const count = math.max(1, math.ceil(total / LINK_PITCH));
	setLinkCount(chain, count);
	const cam = Workspace.CurrentCamera;
	const toward = cam !== undefined ? cam.CFrame.LookVector.mul(-1) : new Vector3(0, 0, 1);
	let j = 0;
	for (let k = 0; k < count; k++) {
		// Equal arc length between plates: walk the sampled lengths up to this plate's share of the curve.
		const s = (total * (k + 0.5)) / count;
		while (j < CURVE_SAMPLES - 1 && lengths[j + 1] < s) j++;
		const seg = lengths[j + 1] - lengths[j];
		const f = seg > 0 ? math.clamp((s - lengths[j]) / seg, 0, 1) : 0;
		const t = (j + f) / CURVE_SAMPLES;
		const slope = curveSlope(a, c, b, t);
		const along = slope.Magnitude > 0.001 ? slope.Unit : Vector3.yAxis;
		// Even plates face the camera; odd plates turn 90 degrees about the chain, so the links alternate face-on and edge-on.
		const face = across(along, toward);
		const normal = k % 2 === 0 ? face : along.Cross(face);
		chain.links[k].CFrame = plateFrame(curveAt(a, c, b, t), along, normal);
	}
}

/** Every frame: a chain for each general carried right now; the chains of the others (or of gone generals) are removed. */
function update(): void {
	const folder = Workspace.FindFirstChild(CARRY_FOLDER);
	const gone: Model[] = [];
	for (const [model] of chains) {
		if (folder === undefined || model.Parent !== folder || model.GetAttribute("StealState") !== "carried") gone.push(model);
	}
	for (const model of gone) {
		const chain = chains.get(model);
		if (chain !== undefined) setLinkCount(chain, 0);
		chains.delete(model);
	}
	if (folder === undefined) return;
	for (const m of folder.GetChildren()) {
		if (m.IsA("Model") && m.GetAttribute("StealState") === "carried") drawChain(m);
	}
}

/** Parts of carried generals made non-solid on this client, to be made solid again when the carry ends. */
const softened = new Map<BasePart, Model>();

/**
 * The default camera zooms in when a solid part is between it and the player. The general walks right there (behind the thief),
 * so the camera kept jumping in and out. Its parts are made non-solid on this client only, just before the camera moves, every
 * frame because the Humanoid makes the body solid again. The server owns its physics, so its walking does not change.
 */
function clearCameraPath(): void {
	for (const [part, model] of softened) {
		if (part.IsDescendantOf(Workspace) && model.GetAttribute("StealState") === "carried") continue;
		part.CanCollide = true;
		softened.delete(part);
	}
	const folder = Workspace.FindFirstChild(CARRY_FOLDER);
	if (folder === undefined) return;
	for (const m of folder.GetChildren()) {
		if (!m.IsA("Model") || m.GetAttribute("StealState") !== "carried") continue;
		for (const part of m.GetDescendants()) {
			// The root stays solid: it is invisible (the camera ignores it) and keeps the body on the floor.
			if (!part.IsA("BasePart") || !part.CanCollide || part.Name === "HumanoidRootPart") continue;
			part.CanCollide = false;
			softened.set(part, m);
		}
	}
}

RunService.BindToRenderStep("EscortCameraPath", Enum.RenderPriority.Camera.Value - 1, clearCameraPath);
RunService.PreRender.Connect(update);
