// 4x4 flipbook bursts of the former basic hits, kept for the DebugOldHitFx comparison only.
// Sheets are recorded from 00GameDevs VFX Library (MIT, see docs/THIRD-PARTY.md). An empty id simply plays nothing.
import type { LordWeapon } from "shared/net";

const SHEETS: Record<LordWeapon, string> = {
	sword: "rbxassetid://100025338915380",
	spear: "rbxassetid://115507958763730",
	fan: "rbxassetid://85562835379423",
};
const MAX_LIVE = 8;
const pool: ParticleEmitter[] = [];
/** `basic`: from a basic hit (ultimates are never recycled by those); `small`: an ordinary stroke, the first to be recycled. */
interface Burst { emitter: ParticleEmitter; basic: boolean; small: boolean }
const active: Burst[] = []; // oldest first
const world = game.GetService("Workspace");
const studio = game.GetService("RunService").IsStudio();

/** Studio-only comparison switch: the Workspace attribute DebugOldHitFx = true shows the former exploding basic hits
 *  instead of the weapon-shaped marks (hitMarks.ts). */
export function oldHitFx() {
	return studio && world.GetAttribute("DebugOldHitFx") === true;
}

/** A full pool gives up its oldest small basic burst, else its oldest basic one. */
function recycle(): ParticleEmitter | undefined {
	let index = active.findIndex((b) => b.basic && b.small);
	if (index === -1) index = active.findIndex((b) => b.basic);
	if (index === -1) return undefined;
	const emitter = active[index].emitter;
	active.remove(index);
	emitter.Clear();
	return emitter;
}

function create() {
	const at = new Instance("Attachment");
	at.Name = "BurstFx";
	at.Parent = game.Workspace.Terrain;
	const p = new Instance("ParticleEmitter");
	p.Enabled = false;
	p.Rate = 0;
	p.LightInfluence = 0;
	p.LightEmission = 0.7;
	p.EmissionDirection = Enum.NormalId.Top;
	p.SpreadAngle = Vector2.zero;
	p.FlipbookLayout = Enum.ParticleFlipbookLayout.Grid4x4;
	p.FlipbookMode = Enum.ParticleFlipbookMode.OneShot;
	p.Parent = at;
	return p;
}

/** `size` is the full sprite width in studs, `life` the time all 16 frames take. `flat` lays the sheet on the ground instead of facing the camera. */
export function burstFx(kind: LordWeapon, point: Vector3, size: number, life: number, flat = false, basic = false, small = false) {
	const sheet = SHEETS[kind];
	if (sheet === "") return;
	let p: ParticleEmitter;
	if (active.size() < MAX_LIVE) p = pool.pop() ?? create();
	else {
		const oldest = recycle();
		if (!oldest) return;
		p = oldest;
	}
	const burst: Burst = { emitter: p, basic, small };
	active.push(burst);
	(p.Parent as Attachment).WorldPosition = point;
	p.Texture = sheet;
	p.Lifetime = new NumberRange(life);
	p.Size = new NumberSequence(size * 0.85, size);
	p.Rotation = new NumberRange(-18, 18);
	p.Brightness = kind === "sword" ? 1.15 : 1.6;
	p.Transparency = new NumberSequence(flat ? 0.2 : 0);
	// A tiny upward speed gives VelocityPerpendicular its horizontal plane.
	p.Orientation = flat ? Enum.ParticleOrientation.VelocityPerpendicular : Enum.ParticleOrientation.FacingCamera;
	p.Speed = new NumberRange(flat ? 0.02 : 0);
	// Pull camera-facing sheets forward so the ground does not slice their lower edge.
	p.ZOffset = flat ? 0 : size * 0.5;
	p.Emit(1);
	task.delay(life + 0.1, () => {
		// A recycled burst already gave its emitter to a newer one.
		const index = active.indexOf(burst);
		if (index === -1) return;
		active.remove(index);
		pool.push(p);
	});
}
