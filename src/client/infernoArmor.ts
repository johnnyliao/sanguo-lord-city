import { OUTFIT_BODY, OUTFIT_HAND_LEFT, OUTFIT_HAND_RIGHT } from "./warlordRig";
import type { HandMode } from "./warlordWeapons";

const ReplicatedStorage = game.GetService("ReplicatedStorage");

function part(avatar: Model, name: string): BasePart | undefined {
	const child = avatar.FindFirstChild(name);
	return child?.IsA("BasePart") ? child : undefined;
}

function stripScripts(clone: BasePart): void {
	for (const child of clone.GetChildren()) {
		if (
			child.IsA("Script") || child.IsA("LocalScript") || child.IsA("ModuleScript") ||
			child.IsA("Weld") || child.IsA("WeldConstraint") || child.IsA("Motor6D")
		) {
			child.Destroy();
		}
	}
}

/** Armour mesh name prefix per outfit (the pieces keep their per-outfit names). The body and hands use the generic OUTFIT_* names. */
function outfitBase(id: string): string {
	return id === "inferno" ? "Inferno" : "Outfit";
}

const warned = new Set<string>();
function warnOnce(message: string): void {
	if (warned.has(message)) return;
	warned.add(message);
	warn(message);
}

export function fitTemplate(template: MeshPart, avatar: Model, gear: Folder, base: string): void {
	const bodyName = template.GetAttribute("Body");
	if (!typeIs(bodyName, "string")) return;
	// OnBody pieces weld to the visible outfit body rig (gear's OUTFIT_BODY clone) when it exists; others stay on the lord.
	let rig: Model = avatar;
	if (template.GetAttribute("OnBody") === true) {
		const outfitBody = gear.FindFirstChild(OUTFIT_BODY);
		if (outfitBody?.IsA("Model")) rig = outfitBody;
	}
	const body = part(rig, bodyName);
	if (body === undefined) return;

	const offsetAttr = template.GetAttribute("Offset");
	const offset = typeIs(offsetAttr, "Vector3") ? offsetAttr : Vector3.zero;
	const rotAttr = template.GetAttribute("Rot");
	const rot = typeIs(rotAttr, "Vector3") ? rotAttr : Vector3.zero;
	const scaleAttr = template.GetAttribute("Scale");

	const clone = template.Clone();
	stripScripts(clone);
	clone.Anchored = false;
	clone.CanCollide = false;
	clone.CanTouch = false;
	clone.CanQuery = false;
	clone.Massless = true;
	clone.CastShadow = true;
	// AlignJoints "Elbow,Wrist": the part's own frame is skewed on A-pose R15+ rigs, so build the frame from the two
	// joint attachments instead (origin = midpoint, +Y = toward the first joint, Y size = distance between them).
	let frame = new CFrame();
	let span = body.Size;
	const alignAttr = template.GetAttribute("AlignJoints");
	if (typeIs(alignAttr, "string")) {
		const [firstName, secondName] = alignAttr.split(",");
		let first: Attachment | undefined;
		let second: Attachment | undefined;
		for (const child of body.GetChildren()) {
			if (!child.IsA("Attachment")) continue;
			if (firstName !== undefined && child.Name.find(firstName)[0] !== undefined) first = child;
			if (secondName !== undefined && child.Name.find(secondName)[0] !== undefined) second = child;
		}
		if (first && second) {
			const axis = first.Position.sub(second.Position);
			const up = axis.Unit;
			const side = up.Cross(new Vector3(0, 0, 1)).Unit;
			frame = CFrame.fromMatrix(first.Position.add(second.Position).div(2), side, up);
			span = new Vector3(body.Size.X, axis.Magnitude, body.Size.Z);
		}
	}
	if (typeIs(scaleAttr, "Vector3")) clone.Size = scaleAttr.mul(span);

	const relative = frame.mul(new CFrame(offset.mul(span))).mul(
		CFrame.Angles(math.rad(rot.X), math.rad(rot.Y), math.rad(rot.Z)),
	);
	clone.CFrame = body.CFrame.mul(relative);
	const weld = new Instance("Weld");
	weld.Part0 = body;
	weld.Part1 = clone;
	weld.C0 = relative;
	weld.Parent = clone;
	clone.Name = `${base}Mesh_${template.Name}`;
	clone.Parent = gear;
}

/** Equips the outfit `id` ("inferno", "lightning", ...): LookMeshes.<id>_set shells plus LookMeshes.<id>_body. */
export function equipInfernoArmor(avatar: Model, gear: Folder, id: string, handMode: HandMode): void {
	const meshes = ReplicatedStorage.FindFirstChild("LookMeshes");
	const set = meshes?.FindFirstChild(`${id}_set`);
	if (set === undefined) {
		warnOnce(`[${id}] 找不到 LookMeshes.${id}_set`);
		return;
	}
	const base = outfitBase(id);
	// Body first: OnBody pieces weld to the outfit body clone, so it must exist before fitting.
	equipInfernoBody(avatar, gear, id, handMode);
	for (const descendant of set.GetDescendants()) {
		if (descendant.IsA("MeshPart")) fitTemplate(descendant, avatar, gear, base);
	}
}

/**
 * Full armoured body: a clone of the AI-generated R15 rig (LookMeshes.inferno_body, skinned, AnimationConstraint joints)
 * replaces the lord's visible body. Each frame `syncInfernoBody` copies the lord's root and mirrors its playing animation
 * tracks, so the armour bends with the pose instead of rigid shells clipping at the joints.
 */
interface BodyLink {
	body: Model;
	root: BasePart;
	lordRoot: BasePart;
	lordAnimator: Animator;
	animator: Animator;
	tracks: Map<string, AnimationTrack>;
	rootLift: number;
	hidden: { part: BasePart; previous: number }[];
}
const bodies = new Map<Folder, BodyLink>();

/** Direction of the ArmSpread abduction; flip to -1 if the arms splay the wrong way. */
export const ARM_SPREAD_SIGN = 1;

export function equipInfernoBody(avatar: Model, gear: Folder, id: string, handMode: HandMode): void {
	const template = ReplicatedStorage.FindFirstChild("LookMeshes")?.FindFirstChild(`${id}_body`);
	const humanoid = avatar.FindFirstChildOfClass("Humanoid");
	const lordAnimator = humanoid?.FindFirstChildOfClass("Animator");
	const lordRoot = part(avatar, "HumanoidRootPart");
	const head = part(avatar, "Head");
	if (!template?.IsA("Model") || humanoid === undefined || lordAnimator === undefined || lordRoot === undefined || head === undefined) {
		warnOnce(`[${id}] 找不到 LookMeshes.${id}_body 或主公骨架`);
		return;
	}
	const templateHeight = template.GetAttribute("Height");
	const templateRootToFoot = template.GetAttribute("RootToFoot");
	if (!typeIs(templateHeight, "number") || !typeIs(templateRootToFoot, "number")) return;
	const lordRootToFoot = humanoid.HipHeight + lordRoot.Size.Y / 2;
	const lordHeight = head.Position.Y + head.Size.Y / 2 - (lordRoot.Position.Y - lordRootToFoot);
	const k = lordHeight / templateHeight;
	const body = template.Clone();
	body.Name = OUTFIT_BODY;
	body.ScaleTo(k);
	// HideParts (comma list on the body template): body parts replaced by gear pieces, e.g. "LeftLowerArm,RightLowerArm".
	const hideAttr = template.GetAttribute("HideParts");
	if (typeIs(hideAttr, "string")) {
		for (const hideName of hideAttr.split(",")) {
			const hidden = body.FindFirstChild(hideName, true);
			if (!hidden?.IsA("BasePart")) continue;
			// Blacked out like the hands/feet (not invisible): the gear piece covers it, the black fills any gap.
			hidden.Color = Color3.fromRGB(18, 16, 18);
			hidden.Material = Enum.Material.Metal;
			if (hidden.IsA("MeshPart")) hidden.TextureID = "";
			hidden.FindFirstChildOfClass("SurfaceAppearance")?.Destroy();
		}
	}
	// Template tunable ArmSpread (degrees): abducts both shoulders so the arms hang away from the torso.
	const spreadAttr = template.GetAttribute("ArmSpread");
	const armSpread = typeIs(spreadAttr, "number") ? spreadAttr : 0;
	if (armSpread !== 0) {
		const rad = math.rad(armSpread) * ARM_SPREAD_SIGN;
		const shoulders: [string, number][] = [["LeftShoulder", 1], ["RightShoulder", 1]]; // QA 11-30: shoulder attachment frames are mirrored, same sign = both outward
		for (const [jointName, dir] of shoulders) {
			const joint = body.FindFirstChild(jointName, true);
			if (!joint?.IsA("AnimationConstraint")) continue;
			const attachment = joint.Attachment0;
			if (attachment === undefined) continue;
			attachment.CFrame = attachment.CFrame.mul(CFrame.Angles(0, 0, dir * rad));
		}
	}
	// Keep the rig's own Humanoid (+ HumanoidRigDescription) so Roblox retargets the lord's standard R15 clips onto
	// this R15+ rig (clavicles, chest bone, A-pose mesh). An AnimationController plays them raw and the arms flail.
	const bodyHumanoid = body.FindFirstChildOfClass("Humanoid");
	const animatorHost: Instance = bodyHumanoid ?? new Instance("AnimationController", body);
	const animator = animatorHost.FindFirstChildOfClass("Animator") ?? new Instance("Animator");
	animator.Parent = animatorHost;
	const root = body.FindFirstChild("HumanoidRootPart");
	if (!root?.IsA("BasePart")) {
		body.Destroy();
		return;
	}
	const hidden: { part: BasePart; previous: number }[] = [];
	// Keep the lord's own blocky hands (dyed black by the preview base) instead of the oversized AI gauntlets:
	// better proportions, and weapons grip the native R15 hands.
	// A black copy of the lord's hand is welded to the armour's wrist joint (rig attachments aligned).
	for (const side of ["Left", "Right"]) {
		const gauntlet = body.FindFirstChild(`${side}Hand`);
		const forearm = body.FindFirstChild(`${side}LowerArm`);
		const lordHand = avatar.FindFirstChild(`${side}Hand`);
		if (!gauntlet?.IsA("BasePart") || !forearm?.IsA("BasePart") || !lordHand?.IsA("BasePart")) continue;
		gauntlet.Transparency = 1;
		// Anchor to the forearm's wrist joint: the AI gauntlet's own wrist point sits inside its oversized glove.
		const bodyWrist = forearm.FindFirstChild(`${side}WristRigAttachment`);
		const lordWrist = lordHand.FindFirstChild(`${side}WristRigAttachment`);
		const hand = lordHand.Clone();
		hand.ClearAllChildren();
		hand.Name = side === "Left" ? OUTFIT_HAND_LEFT : OUTFIT_HAND_RIGHT;
		hand.Color = Color3.fromRGB(18, 16, 18);
		hand.Material = Enum.Material.Metal;
		hand.Anchored = false;
		hand.CanCollide = false;
		hand.CanQuery = false;
		hand.CanTouch = false;
		hand.Massless = true;
		hand.LocalTransparencyModifier = 0;
		// Tunables on the template: HandScale (number) shrinks the hand; HandOffset (Vector3, studs in wrist space,
		// X mirrored for the left hand) nudges it out of the gauntlet cuff.
		const scaleAttr = template.GetAttribute("HandScale");
		const handScale = typeIs(scaleAttr, "number") ? scaleAttr : 0.75;
		const offsetAttr = template.GetAttribute("HandOffset");
		const nudge = (typeIs(offsetAttr, "Vector3") ? offsetAttr : new Vector3(0, -0.18, 0.07)).mul(k);
		const mirrored = side === "Left" ? new Vector3(-nudge.X, nudge.Y, nudge.Z) : nudge;
		hand.Size = lordHand.Size.mul(handScale);
		const wristInHand = lordWrist?.IsA("Attachment")
			? new CFrame(lordWrist.Position.mul(handScale)).mul(lordWrist.CFrame.Rotation)
			: new CFrame();
		const offset = bodyWrist?.IsA("Attachment")
			? bodyWrist.CFrame.mul(new CFrame(mirrored)).mul(wristInHand.Inverse())
			: new CFrame();
		hand.CFrame = forearm.CFrame.mul(offset);
		const weld = new Instance("Weld");
		weld.Part1 = hand;
		if (handMode === "rig") {
			// Rig mode (spear weapons): the visible hand rides on the rig's own hand part (same rest placement), so hand IK can move it and the weapon with it.
			weld.Part0 = gauntlet;
			weld.C0 = gauntlet.CFrame.Inverse().mul(hand.CFrame);
		} else {
			// Forearm mode (blade weapons): the visible hand stays on the forearm.
			weld.Part0 = forearm;
			weld.C0 = offset;
		}
		weld.Parent = hand;
		hand.Parent = body;
	}
	for (const child of avatar.GetChildren()) {
		if (child.IsA("BasePart") && child !== lordRoot) {
			hidden.push({ part: child, previous: child.LocalTransparencyModifier });
			child.LocalTransparencyModifier = 1;
		}
	}
	const link: BodyLink = {
		body, root, lordRoot, lordAnimator, animator, tracks: new Map(), hidden,
		rootLift: templateRootToFoot * k - lordRootToFoot,
	};
	root.CFrame = lordRoot.CFrame.mul(new CFrame(0, link.rootLift, 0));
	body.Parent = gear;
	bodies.set(gear, link);
	syncInfernoBody(gear);
}

export function syncInfernoBody(gear: Folder): void {
	const link = bodies.get(gear);
	if (link === undefined) return;
	link.root.CFrame = link.lordRoot.CFrame.mul(new CFrame(0, link.rootLift, 0));
	const live = new Set<string>();
	for (const track of link.lordAnimator.GetPlayingAnimationTracks()) {
		const id = track.Animation?.AnimationId;
		if (id === undefined || track.Animation === undefined) continue;
		live.add(id);
		let mirror = link.tracks.get(id);
		if (mirror === undefined) {
			mirror = link.animator.LoadAnimation(track.Animation);
			link.tracks.set(id, mirror);
		}
		mirror.Priority = track.Priority;
		mirror.Looped = track.Looped;
		if (!mirror.IsPlaying) mirror.Play(0, 1, 0);
		mirror.AdjustSpeed(0);
		mirror.TimePosition = track.TimePosition;
		mirror.AdjustWeight(math.max(track.WeightCurrent, 0.001), 0);
	}
	for (const [id, mirror] of link.tracks) {
		if (!live.has(id) && mirror.IsPlaying) mirror.Stop(0);
	}
}

export function releaseInfernoBody(gear: Folder): void {
	const link = bodies.get(gear);
	if (link === undefined) return;
	bodies.delete(gear);
	for (const entry of link.hidden) entry.part.LocalTransparencyModifier = entry.previous;
	link.body.Destroy();
}

/**
 * Match version of the preview's applyInfernoBase (previewStage.ts): blanks shirt / pants / shirt graphic, hides hair and
 * hats, and switches off particle / light / gui effects that ride on the weapon or accessories. The weapon itself and its
 * swing trails stay (it is held in the lord's native hand). No restore: the match avatar is destroyed with the match.
 */
export function stripLordForOutfit(avatar: Model): void {
	const weapon = avatar.FindFirstChild("Weapon");
	for (const child of avatar.GetDescendants()) {
		const attached = (weapon !== undefined && (child === weapon || child.IsDescendantOf(weapon)))
			|| child.FindFirstAncestorWhichIsA("Accoutrement") !== undefined;
		if (attached && (child.IsA("ParticleEmitter") || child.IsA("Beam") || child.IsA("Light")
			|| child.IsA("SurfaceGui") || child.IsA("BillboardGui"))) {
			child.Enabled = false;
		} else if (child.IsA("Shirt")) {
			child.ShirtTemplate = "";
		} else if (child.IsA("Pants")) {
			child.PantsTemplate = "";
		} else if (child.IsA("ShirtGraphic")) {
			child.Graphic = "";
		}
	}
	for (const child of avatar.GetChildren()) {
		if (!child.IsA("Accoutrement") || child === weapon) continue;
		const handle = child.FindFirstChild("Handle");
		if (handle?.IsA("BasePart")) handle.Transparency = 1;
	}
}

export function refitInfernoArmor(avatar: Model, gear: Folder, id: string, handMode: HandMode): void {
	releaseInfernoBody(gear);
	gear.ClearAllChildren();
	equipInfernoArmor(avatar, gear, id, handMode);
}
