import { kickCamera } from "./cameraKick";

// Graded phone haptics and the heavy camera shake of the basic-attack finisher.
// Light: a basic stroke (1..4) of the local lord confirmed by the server to hit an enemy. A crisp ~0.04 s pulse.
// Heavy: the local lord's finisher (stroke 5) confirmed hit, and nothing on a whiff. A "BOOM" waveform of 0.48 s.
// A heavy pulse wins: it cancels a light one, and light pulses stay quiet until the boom has ended, so the two never stack.
const Workspace = game.GetService("Workspace");
const RunService = game.GetService("RunService");
const GuiService = game.GetService("GuiService");

const LIGHT_COOLDOWN = 0.06;
/** Longer than the 0.48 s boom, so several enemies struck by one finisher give one boom. */
const HEAVY_COOLDOWN = 0.6;
const AFTER_HEAVY_QUIET = 0.55;
const LIGHT_MOTOR = 0.4;
const LIGHT_SECONDS = 0.04;
const HEAVY_MOTOR = 1;
const HEAVY_SECONDS = 0.48;

const SHAKE_SECONDS = 0.36;
const SHAKE_AMP = 0.095;
/** The spear head touching the ground: a third of the finisher's shake, about what any basic hit gives the camera. */
const LANDING_SECONDS = 0.2;
const LANDING_AMP = 0.03;

/** Custom waveforms: [time s, intensity 0..1]. */
const LIGHT_WAVE: [number, number][] = [
	[0, 0.4],
	[0.015, 0.4],
	[0.04, 0],
];
const HEAVY_WAVE: [number, number][] = [
	[0, 1],
	[0.09, 1],
	[0.2, 0.58],
	[0.34, 0.25],
	[0.48, 0],
];

let lastLight = -math.huge;
let lastHeavy = -math.huge;
let lightEffect: HapticEffect | undefined;
let heavyEffect: HapticEffect | undefined;

function waveform(points: [number, number][]): FloatCurveKey[] {
	return points.map(([t, v]) => new FloatCurveKey(t, v, Enum.KeyInterpolationMode.Linear));
}

/** Plays a custom waveform. Returns false when Custom or SetWaveformKeys is unavailable or refused. */
function playCustom(kind: "light" | "heavy"): boolean {
	const [ok] = pcall(() => {
		let effect = kind === "light" ? lightEffect : heavyEffect;
		if (effect === undefined || effect.Parent === undefined) {
			effect = new Instance("HapticEffect");
			effect.Type = Enum.HapticEffectType.Custom;
			effect.SetWaveformKeys(waveform(kind === "light" ? LIGHT_WAVE : HEAVY_WAVE));
			effect.Parent = Workspace;
			if (kind === "light") lightEffect = effect;
			else heavyEffect = effect;
		}
		effect.Play();
	});
	return ok;
}

let fallbackLight: HapticEffect | undefined;
let fallbackHeavy: HapticEffect | undefined;
/** Built-in effect: UIClick for the light pulse, GameplayExplosion for the boom. */
function playBuiltin(kind: "light" | "heavy"): boolean {
	const [ok] = pcall(() => {
		let effect = kind === "light" ? fallbackLight : fallbackHeavy;
		if (effect === undefined || effect.Parent === undefined) {
			effect = new Instance("HapticEffect");
			effect.Type = kind === "light" ? Enum.HapticEffectType.UIClick : Enum.HapticEffectType.GameplayExplosion;
			effect.Parent = Workspace;
			if (kind === "light") fallbackLight = effect;
			else fallbackHeavy = effect;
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
	if (kind === "heavy" && fallbackLight !== undefined) pcall(() => fallbackLight?.Stop());
	if (playCustom(kind)) return;
	if (playBuiltin(kind)) return;
	fallbackMotor(kind === "light" ? LIGHT_MOTOR : HEAVY_MOTOR, kind === "light" ? LIGHT_SECONDS : HEAVY_SECONDS);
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
let shakeSeconds = SHAKE_SECONDS;
let shakeAmp = SHAKE_AMP;
let bound = false;
function stepShake(): void {
	const camera = Workspace.CurrentCamera;
	if (os.clock() - shakeAt >= shakeSeconds || !camera) {
		if (bound) RunService.UnbindFromRenderStep("CombatHeavyShake");
		bound = false;
		return;
	}
	const age = os.clock() - shakeAt;
	const kick = shakeAmp * (1 - age / shakeSeconds) ** 2;
	const punch = kick * math.cos(age * 44);
	kickCamera(
		camera,
		new CFrame(punch * 2.4, -kick * 10, -punch * 13).mul(CFrame.Angles(-kick * math.abs(math.cos(age * 64)), punch * 0.35, punch * 0.3)),
	);
}

function shake(amp: number, seconds: number): void {
	if (GuiService.ReducedMotionEnabled) return;
	shakeAt = os.clock();
	shakeAmp = amp;
	shakeSeconds = seconds;
	if (bound) return;
	bound = true;
	RunService.BindToRenderStep("CombatHeavyShake", Enum.RenderPriority.Camera.Value + 2, stepShake);
}

/** Light haptic and a small camera shake as the spear head lands, hit or miss. A confirmed finisher hit takes over with the heavy one. */
export function landingFeedback(): void {
	const now = os.clock();
	if (now - lastHeavy < AFTER_HEAVY_QUIET) return;
	lastLight = now;
	pulse("light");
	shake(LANDING_AMP, LANDING_SECONDS);
}

/** Heavy haptic plus camera shake, once per finisher however many enemies it hits. */
export function heavyFinisherFeedback(): void {
	const now = os.clock();
	if (now - lastHeavy < HEAVY_COOLDOWN) return;
	lastHeavy = now;
	pulse("heavy");
	shake(SHAKE_AMP, SHAKE_SECONDS);
}
