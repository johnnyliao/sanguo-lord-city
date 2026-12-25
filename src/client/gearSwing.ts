// Sword attack of collectible gear: the procedural forehand slash of bladePose.ts on the lord's own body. The blade weld never
// moves (the sword stays in the fist as held at rest); the arm, wrist and body carry it. An earlier version turned the blade
// inside the fist over the stock clip, which ended in a reversed grip.
import { createBladePose, type BladeStroke, type BladeTrace } from "./bladePose";
import { getTimeScale } from "./fx";
import type { AvatarView } from "./avatars";
import { createLegendSlash } from "./gearLegendFx";
import { attachGearWeapon, gearWeaponTemplate } from "./gearWear";
import { gearById, TIER_INFO, type GearDef } from "shared/equipment";

const RunService = game.GetService("RunService");

/** bladePose attributes of a gear sword (blade along +Y, cutting edge +X) and its pace. A weapon template may override each one. */
const DEFAULTS = new Map<string, AttributeValue>([
	["BladeDir", new Vector3(0, 1, 0)],
	["EdgeDir", new Vector3(1, 0, 0)],
	["BladeEnd", new Vector3(0, 0.5, 0)],
	["SlashWindupEnd", 0.12],
	["SlashMid", 0.18],
	["SlashImpact", 0.22],
	["SlashHitstopEnd", 0.265],
	["SlashFollowEnd", 0.4],
	["SlashTotal", 0.95], // slow recovery only: the blade rolls about 125 degrees back to rest, faster than this it visibly snaps
	// Found by a scan on the player body: wrist swing at most 25 degrees, the cutting edge leads the whole strike.
	["SlashBladeLagPow", 0.9],
	["SlashBladeF", new Vector3(-60, -5, 0)],
	["SlashBladeR", new Vector3(-30, 0, 0)],
]);

export interface GearSwing {
	/** Basic attacks cut twice. Tackles and special swings retain their single cut. */
	attack(single?: boolean): void;
	/** One cut of a field combo. `quiet`: without the legendary crescent (the caller draws its own). */
	stroke(cut: BladeStroke, quiet?: boolean): void;
	prepare(cut: BladeStroke): void;
	/** The blade's path through the cut `stroke` just started. */
	trace(): BladeTrace | undefined;
	cancel(): void;
}

/**
 * Stands a gear-wearing lord on his feet. makeAvatar takes the sole from the model's bounding box, which is about a stud too
 * high on a player's own body, so the boots sank into the grass; the Humanoid's HipHeight is exact. Outfits keep the old value.
 */
export function standOnFeet(v: AvatarView): void {
	const hip = v.model.FindFirstChildOfClass("Humanoid")?.HipHeight ?? 0;
	if (hip > 0) v.footOffset = math.max(v.footOffset, hip + v.root.Size.Y / 2);
}

/** Only an installed skin may override the native weapon's attack. */
export function equipWeaponSkin(v: AvatarView, id: string | undefined, base: Model | undefined): GearDef | undefined {
	const skin = id !== undefined ? gearById(id) : undefined;
	if (skin === undefined || skin.weapon !== v.lordWeapon) return undefined;
	const weapon = gearWeaponTemplate(skin.id);
	if (weapon === undefined) return undefined;
	const scale = base?.GetScale() ?? 0;
	return attachGearWeapon(v.model, weapon, scale > 0 ? v.model.GetScale() / scale : 1) ? skin : undefined;
}

/**
 * Sets up the attack of a sword gear worn by `v` (call after attachGearWeapon / initMatchWeapon; `trails` are then switched by
 * the slash). Cleans itself up with the weapon. Undefined for other weapons: they keep the stock attack.
 */
export function createGearSwing(v: AvatarView, gear: GearDef, trails: Trail[], onSlash?: (active: boolean) => void): GearSwing | undefined {
	if (gear.weapon !== "sword") return undefined;
	const weld = v.model.FindFirstChild("Weapon")?.FindFirstChild("WeaponGrip", true);
	const blade = weld?.Parent;
	if (weld === undefined || !weld.IsA("Weld") || blade === undefined || !blade.IsA("BasePart")) return undefined;
	for (const [name, value] of DEFAULTS) {
		if (blade.GetAttribute(name) === undefined) blade.SetAttribute(name, value);
	}
	// The trail covers the blade (guard to tip) as a ribbon in the tier colour.
	for (const t of trails) {
		const a0 = t.Attachment0;
		const a1 = t.Attachment1;
		if (a0 === undefined || a1 === undefined) continue;
		a0.Position = weld.C1.Position.Lerp(a1.Position, 0.35);
		t.FaceCamera = false;
		t.Lifetime = 0.22;
		t.Color = new ColorSequence(TIER_INFO[gear.tier].color, new Color3(1, 1, 1));
		t.Transparency = new NumberSequence([new NumberSequenceKeypoint(0, 0.2), new NumberSequenceKeypoint(1, 1)]);
	}
	// Legendary: the crescent takes the place of the ribbon.
	const slash = gear.tier === 4 ? createLegendSlash(v.model, blade, weld.C1.Position) : undefined;
	let muted = false;
	const pose = createBladePose(v.model, blade, weld, blade, {
		onSlash: (active) => {
			for (const t of trails) t.Enabled = active && slash === undefined;
			if (active && !muted) slash?.begin();
			else slash?.stop();
			onSlash?.(active);
		},
	});
	v.noAttackClip = true;
	const clock = v.previewAttackClock;
	let last = clock?.time ?? 0;
	const conn = RunService.RenderStepped.Connect((dt) => {
		if (weld.IsDescendantOf(game)) {
			// Studio QA: Workspace.DebugFxHold = seconds after the start of a strike at which a legendary slash freezes.
			const hold = RunService.IsStudio() && slash !== undefined && slash.age() < 10 ? game.Workspace.GetAttribute("DebugFxHold") : undefined;
			const elapsed = clock !== undefined ? clock.time - last : dt * getTimeScale();
			if (clock !== undefined) last = clock.time;
			const step = typeIs(hold, "number") && slash !== undefined ? math.clamp(hold - slash.age(), 0, elapsed) : elapsed;
			pose.update(step);
			slash?.step(step, clock?.speed);
			return;
		}
		conn.Disconnect();
		pose.destroy();
		slash?.destroy();
	});
	return {
		attack(single = false) {
			if (clock !== undefined) last = clock.time;
			muted = false;
			for (const t of trails) t.Lifetime = (single ? 0.22 : 0.11) / (clock?.speed ?? 1);
			if (single) pose.play();
			else pose.playCombo();
		},
		stroke(cut, quiet) {
			if (clock !== undefined) last = clock.time;
			muted = quiet === true;
			if (muted) slash?.cancel();
			pose.playStroke(cut);
		},
		prepare(cut) {
			pose.prepare(cut);
		},
		trace() {
			return pose.trace();
		},
		cancel() {
			if (!pose.isPlaying()) return;
			pose.cancel();
			slash?.cancel();
			for (const t of trails) t.Clear();
		},
	};
}
