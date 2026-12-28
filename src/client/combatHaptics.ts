import { kickCamera } from "./cameraKick";

// [TEST ONLY test/spear-3way-compare] Graded phone haptics and the heavy camera shake of the basic-attack finisher.
// Light: a basic stroke (1..4) of the local lord confirmed by the server to hit an enemy.
// Heavy: the local lord's finisher (stroke 5) confirmed hit, or the V6 stroke-5 ground slam (which also plays on a whiff).
// A heavy pulse wins: it cancels a light one, and light pulses stay quiet for a moment after it, so the two never stack.
const Workspace = game.GetService("Workspace");
const RunService = game.GetService("RunService");
const GuiService = game.GetService("GuiService");

const LIGHT_COOLDOWN = 0.06;
const HEAVY_COOLDOWN = 0.45;
const AFTER_HEAVY_QUIET = 0.35;
const LIGHT_MOTOR = 0.45;
const LIGHT_SECONDS = 0.06;
const HEAVY_MOTOR = 1;
const HEAVY_SECONDS = 0.3;

const SHAKE_SECONDS = 0.26;
const SHAKE_AMP = 0.075;

let lastLight = -math.huge;
let lastHeavy = -math.huge;
let lightEffect: HapticEffect | undefined;
let heavyEffect: HapticEffect | undefined;

/** Plays one HapticEffect of the kind, reusing the instance. Returns false when the engine refuses it. */
function playEffect(kind: "light" | "heavy"): boolean {
	const [ok] = pcall(() => {
		let effect = kind === "light" ? lightEffect : heavyEffect;
		if (effect === undefined || effect.Parent === undefined) {
			effect = new Instance("HapticEffect");
			effect.Type = kind === "light" ? Enum.HapticEffectType.GameplayCollision : Enum.HapticEffectType.GameplayExplosion;
			effect.Parent = Workspace;
			if (kind === "light") lightEffect = effect;
			else heavyEffect = effect;
		}
		effect.Play();
	});
	return ok;
}

function motors(strength: number): void {
	pcall(() => {
		const haptics = game.GetService("HapticService");
		for (const pad of [Enum.UserInputType.Gamepad1, Enum.UserInputType.Touch]) {
			if (haptics.IsMotorSupported(pad, Enum.VibrationMotor.Large)) haptics.SetMotor(pad, Enum.VibrationMotor.Large, strength);
		}
	});
}

let motorOff: thread | undefined;
function fallbackMotor(strength: number, seconds: number): void {
	motors(strength);
	if (motorOff !== undefined) task.cancel(motorOff);
	motorOff = task.delay(seconds, () => {
		motorOff = undefined;
		motors(0);
	});
}

function pulse(kind: "light" | "heavy"): void {
	if (kind === "heavy" && lightEffect !== undefined) pcall(() => lightEffect?.Stop());
	if (!playEffect(kind)) fallbackMotor(kind === "light" ? LIGHT_MOTOR : HEAVY_MOTOR, kind === "light" ? LIGHT_SECONDS : HEAVY_SECONDS);
}

/** Local lord's basic stroke 1..4 confirmed hit. */
export function lightHitHaptic(): void {
	const now = os.clock();
	if (now - lastLight < LIGHT_COOLDOWN || now - lastHeavy < AFTER_HEAVY_QUIET) return;
	lastLight = now;
	pulse("light");
}

// Heavy camera shake: one binding, only while it runs (same kick scheme as fieldImpact.ts).
let shakeAt = -math.huge;
let bound = false;
function stepShake(): void {
	const camera = Workspace.CurrentCamera;
	if (os.clock() - shakeAt >= SHAKE_SECONDS || !camera) {
		if (bound) RunService.UnbindFromRenderStep("CombatHeavyShake");
		bound = false;
		return;
	}
	const age = os.clock() - shakeAt;
	const kick = SHAKE_AMP * (1 - age / SHAKE_SECONDS) ** 2;
	const punch = kick * math.cos(age * 48);
	kickCamera(
		camera,
		new CFrame(punch * 2.2, -kick * 9, -punch * 12).mul(CFrame.Angles(-kick * math.abs(math.cos(age * 70)), punch * 0.35, punch * 0.3)),
	);
}

/** Heavy haptic plus camera shake, once per finisher even when the slam and the confirmed hit both ask for it. */
export function heavyFinisherFeedback(): void {
	const now = os.clock();
	if (now - lastHeavy < HEAVY_COOLDOWN) return;
	lastHeavy = now;
	pulse("heavy");
	if (GuiService.ReducedMotionEnabled) return;
	shakeAt = now;
	if (bound) return;
	bound = true;
	RunService.BindToRenderStep("CombatHeavyShake", Enum.RenderPriority.Camera.Value + 2, stepShake);
}
