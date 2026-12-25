import { BEAM_CHARGE, BEAM_HITS, BEAM_TIME } from "shared/chargedBeam";
import { spearLook } from "./spearLook";
import type { LordWeapon } from "shared/net";
import { STORM_AUTO_AT, STORM_CUTS, STORM_HITS } from "shared/thousandSlashes";
import { LANCE_ERUPT, LANCE_HITS, LANCE_IMPACTS, lanceTickAt } from "shared/thunderLances";
import { isFinisher } from "shared/spearCombo";
import { armById, type Arm } from "shared/armory";
import { soundTemplate } from "./sfx";

const audio = game.GetService("SoundService");
const debris = game.GetService("Debris");
const tween = game.GetService("TweenService");
const rng = new Random();
// Hit colour of the tier-4 spear in its lightning look (palette.spear is its fire colour).
const THUNDER_SPEAR = Color3.fromRGB(153, 105, 255);
const localPlayer = game.GetService("Players").LocalPlayer;
const palette = {
	sword: Color3.fromRGB(255, 57, 14),
	spear: Color3.fromRGB(255, 82, 18),
	fan: Color3.fromRGB(255, 143, 32),
};
const layers = {
	sword: {
		cut: ["swing_sword", "swing_whip", "swing_glaive", "caocao_wave"],
		hit: ["hit_sword", "zhenji_pulse", "hit_hammer", "simayi_land"],
		idle: "caocao_wave",
	},
	spear: {
		cut: ["swing", "sunquan_volley", "zhaoyun_lunge", "zhenji_ice"],
		hit: ["armor", "hit_whip", "punch", "zhenji_pulse"],
		idle: "zhugeliang_charge",
	},
	fan: {
		cut: ["swing_fan", "xiaoqiao_gust", "zhouyu_wind", "daqiao_summon"],
		hit: ["hit_fan", "swing", "caocao_wave", "zhouyu_wind"],
		idle: "daqiao_portal",
	},
};

// Seconds to skip and gain trim, based on Studio PlaybackLoudness samples.
// Several files have more lead-in than a complete attack window.
const trim: Record<string, [number, number]> = {
	hit_glaive: [0.075, 1], hit_axe: [0.075, 1],
	swing_sword: [0, 0.52], swing_fan: [1.12, 2.2], swing: [0.09, 1.45],
	swing_glaive: [0.83, 1.15], sunquan_volley: [0.89, 1.8], xiaoqiao_gust: [0.31, 0.7],
	zhaoyun_lunge: [0.05, 0.48], zhenji_ice: [0.24, 0.4], zhenji_pulse: [0.09, 0.92],
	caocao_wave: [0.72, 0.72], zhouyu_wind: [0.23, 1.1], hit_hammer: [0, 0.37],
	simayi_land: [0, 3.2], punch: [0.16, 1], hit_sword: [0, 1], zhugeliang_charge: [0, 1], heavy: [0, 1.05], daqiao_summon: [0.075, 0.85], zhugeliang_hit: [0, 0.8],
};

function note(key: string, gain: number, pitch: number, duration: number, tag: string, fade = 0.11, start?: number) {
	const sound = soundTemplate(key)?.Clone();
	if (!sound) return;
	sound.Name = tag + "_" + key;
	const adjust = trim[key];
	sound.Volume *= gain * (adjust?.[1] ?? 1);
	sound.TimePosition = start ?? adjust?.[0] ?? 0;
	sound.PlaybackSpeed = pitch;
	sound.Parent = audio;
	sound.Play();
	task.delay(duration, () => {
		if (sound.Parent) tween.Create(sound, new TweenInfo(fade), { Volume: 0 }).Play();
	});
	debris.AddItem(sound, duration + fade + 0.04);
	return sound;
}

/** Everything of the field combat goes through one group: the compressor lets the hits be loud without tearing when they pile up. */
const group = new Instance("SoundGroup");
group.Name = "CombatSfx";
group.Volume = 1;
const glue = new Instance("CompressorSoundEffect");
glue.Threshold = -10;
glue.Ratio = 4;
glue.Attack = 0.012;
glue.Release = 0.12;
glue.GainMakeup = 0;
glue.Parent = group;
group.Parent = audio;

/** Where the attack of each power layer begins (seconds into the file, measured with AudioAnalyzer). */
const onset: Record<string, number> = {
	pow_boom: 0.28, pow_deep: 0.03, pow_clang: 0, pow_clang2: 0, pow_rush: 0.03, pow_rush2: 0.03, pow_crackle: 0.32, pow_rock: 0,
	pow_suck: 0.8, pow_zap1: 0.15, pow_zap2: 0.14, pow_zap3: 0.14, pow_thunder: 0.12, pow_rumble: 0.44,
	hit_glaive: 0.075, hit_axe: 0.075, hit_spear: 0.02, punch: 0.2, swing: 0.14, swing_fan: 1.12, swing_glaive: 0.95,
	zhouyu_wind: 0.23, xiaoqiao_gust: 0.31,
};
/** The swing of the spear is called this long before its contact; the last stroke turns twice first. */
export const spearLead = (stroke: number) => (isFinisher("spear", stroke) ? 0.4 : 0.12);
/** One layer: [sample, volume, playback speed, seconds, start in the file?, delay (swings only)?]. */
type Layer = [string, number, number, number, number?, number?];
function strike(layer: Layer, tag: string, fade = 0.08) {
	const [key, volume, pitch, duration, start] = layer;
	const sound = note(key, 0, pitch, duration, tag, fade, start ?? onset[key] ?? 0);
	if (sound) {
		sound.Volume = volume;
		sound.SoundGroup = group;
	}
	return sound;
}

// Basic attacks. The three weapons share no layer: the sword bites, the spear is iron and weight, the fan is a blast of air.
const swings: Record<LordWeapon, { light: Layer[]; finish: Layer[]; pitch: number[] }> = {
	sword: {
		light: [["swing_sword", 0.42, 1.08, 0.25], ["pow_rush", 0.34, 1.3, 0.2, 0]],
		finish: [["swing_sword", 0.5, 0.82, 0.35], ["pow_rush", 0.75, 0.8, 0.3]],
		pitch: [1, 1.1, 0.95, 1],
	},
	spear: {
		// The air a long shaft tears, the hiss of its tip and a little weight. Each peaks SPEAR_LEAD after the call, on the contact.
		light: [["pole_air", 0.8, 0.85, 0.28, 0.068], ["pole_tip", 0.38, 0.75, 0.16, 0], ["pow_rush2", 0.25, 1, 0.18, 0]],
		// Two turns overhead, then the long fall of the blow.
		finish: [
			["pole_air", 0.6, 1.08, 0.2, 0.05], ["pole_air", 0.75, 1.2, 0.2, 0.05, 0.15],
			["pole_long", 0.55, 0.8, 0.45, 0.12, 0.2], ["pole_tip", 0.5, 0.58, 0.25, 0, 0.28], ["pow_rush2", 0.7, 0.7, 0.35, 0.06, 0.3],
		],
		pitch: [1, 0.9, 1.12, 0.96, 1],
	},
	fan: {
		light: [["swing_fan", 0.75, 1.05, 0.3], ["xiaoqiao_gust", 0.4, 1.25, 0.25]],
		finish: [["swing_fan", 0.9, 0.8, 0.4], ["zhouyu_wind", 0.6, 1.1, 0.45], ["pow_crackle", 0.35, 1.05, 0.35]],
		pitch: [1, 1.12, 0.94, 1],
	},
};
const blows: Record<LordWeapon, { light: Layer[]; finish: Layer[] }> = {
	sword: {
		light: [["hit_sword", 0.75, 1.12, 0.2], ["hit_glaive", 0.75, 1.08, 0.2]],
		finish: [["hit_sword", 1, 0.82, 0.4], ["hit_glaive", 1.1, 0.8, 0.35], ["pow_deep", 0.6, 1.15, 0.4]],
	},
	spear: {
		light: [["pow_clang2", 0.2, 1.4, 0.12], ["hit_spear", 0.8, 0.95, 0.2], ["heavy", 0.6, 1.1, 0.2]],
		finish: [["pow_clang", 0.42, 0.8, 0.42], ["pow_deep", 0.85, 0.85, 0.6], ["pow_rock", 0.6, 0.9, 0.45], ["heavy", 0.7, 0.8, 0.3]],
	},
	fan: {
		light: [["pow_boom", 0.24, 1.55, 0.16], ["hit_fan", 0.75, 0.9, 0.2]],
		finish: [["pow_boom", 0.55, 1.05, 0.55], ["hit_fan", 0.8, 0.7, 0.3], ["pow_crackle", 0.45, 0.9, 0.35]],
	},
};

type Cue = [number, string, number, number, number, number?];
// Offset from cast, sample, gain, playback speed and audible duration.
// Timings account for the trimmed attack of each source, not just its file start.
const ultimateScore: Record<LordWeapon, Cue[]> = {
	sword: [], // one swing per cut, filled below
	spear: [], // the array has its own score (lanceSound)
	fan: [], // the beam has its own sounds (beamSound, beamHitSound)
};
// 一瞬千斬. Only the charge and the swings here: a hit sounds when the server reports it (barrageHitSound).
// The sound follows the great arcs on the screen, some thirty of them, not the slower hand: a dry, sharp swish for each, the air
// of a broad blade under every other one, and light ones for the small arcs in between. [sample, seconds to its peak]
const EDGES: [string, number][] = [["edge1", 0.12], ["edge2", 0.085], ["edge3", 0.13], ["edge4", 0.12]];
const EDGE_LEAD = 0.05;
const PUNCH_START = 0.2;
const HEAVY_START = 0.11;
const PULSE_START = 0.17;
const WAVE_PEAK = 0.93;
const accent = (tick: number) => tick % 3 === 2;
const bitePitch = [1.3, 1.46, 1.37, 1.54, 1.44, 1.62, 1.49, 1.58, 1.52, 1.66];
function edge(at: number, which: number, volume: number, pitch: number, duration: number) {
	const [key, peak] = EDGES[which % EDGES.size()];
	ultimateScore.sword.push([at - EDGE_LEAD, key, volume, pitch, duration, math.max(0, peak - EDGE_LEAD * pitch)]);
}
ultimateScore.sword.push([0, "zhugeliang_charge", 0.45, 1.7, 0.1]);
const arcs = [...STORM_AUTO_AT];
for (let i = 0; i < STORM_CUTS.size() - 1; i++) arcs.push(STORM_CUTS[i].at);
arcs.sort((a, b) => a < b);
// Seven pitches against four samples: no pattern the ear could count.
const arcPitch = [0.96, 1.14, 0.88, 1.06, 1.22, 0.92, 1.1];
arcs.forEach((at, i) => {
	const rise = i / arcs.size();
	// Every fifth arc is a broad one, out of step with the hand.
	const broad = i % 5 === 4;
	const pitch = broad ? 0.8 : arcPitch[i % arcPitch.size()] + rise * 0.1;
	edge(at, i, (broad ? 1.25 : 0.95) + rise * 0.3, pitch, broad ? 0.1 : 0.075);
	if (broad || i % 2 === 0) {
		const wide = broad ? 0.9 : 1.2;
		ultimateScore.sword.push([at - EDGE_LEAD, "pole_air", (broad ? 0.8 : 0.5) + rise * 0.15, wide, broad ? 0.12 : 0.08, 0.17 - EDGE_LEAD * wide]);
	}
	if (i % 3 === 0) ultimateScore.sword.push([at - 0.01, "swing_sword", 1.5 + rise * 0.5, 0.95 + (i % 2) * 0.12, 0.07, 0]);
	else if (i < arcs.size() - 1) edge(at + 0.033, i + 2, 0.35 + rise * 0.15, 1.45, 0.05);
});
const finisherAt = STORM_CUTS[STORM_CUTS.size() - 1].at;
edge(finisherAt, 0, 1.6, 0.62, 0.35);
edge(finisherAt + 0.015, 2, 1.3, 0.75, 0.3);
ultimateScore.sword.push([finisherAt - 0.1, "pole_long", 0.8, 0.75, 0.4, 0.15]);
ultimateScore.sword.push([finisherAt - 0.01, "swing_sword", 2.6, 0.72, 0.6, 0]);

/** Voices of the storm's own impacts and swings; the oldest goes when there are too many. */
const VOICES = 26;
const voices: Sound[] = [];
function voice(key: string, gain: number, pitch: number, duration: number, fade: number, start?: number) {
	const sound = note(key, gain, pitch, duration, "Ultimate_sword", fade, start);
	if (!sound) return;
	sound.SoundGroup = group;
	for (let i = voices.size() - 1; i >= 0; i--) if (!voices[i].Parent) voices.remove(i);
	voices.push(sound);
	if (voices.size() > VOICES) voices.shift()?.Destroy();
}

/** A power layer that falls silent with the storm. */
function power(layer: Layer, fade = 0.05) {
	const sound = strike(layer, "Ultimate_sword", fade);
	if (sound) voices.push(sound);
}

const mixedAt: number[] = [];
/** The impact of one tick of the storm: blade bite and a low thump. Every enemy of the tick shares it. */
export function barrageHitSound(tick: number) {
	const now = os.clock();
	if (now - (mixedAt[tick] ?? -1) < 0.6) return;
	mixedAt[tick] = now;
	if (tick < STORM_HITS - 1) {
		// The one before the finisher is cut short: the heavy swing needs the breath.
		const last = tick === STORM_HITS - 2;
		// Flesh and weight under the bite, over in a tenth of a second.
		const hard = accent(tick);
		power(["hit_glaive", (hard ? 1.2 : 0.8) + tick * 0.02, hard ? 0.82 : 1, last ? 0.06 : 0.1], 0.04);
		if (hard) power(["pow_deep", 0.6, 1.15, last ? 0.07 : 0.12], 0.05);
		voice("hit_sword", 1.3 + tick * 0.05, bitePitch[tick] * 0.8, last ? 0.05 : 0.11, last ? 0.03 : 0.06);
		voice("punch", 0.3 + tick * 0.02, 0.9 - tick * 0.015, last ? 0.04 : 0.09, last ? 0.03 : 0.06, PUNCH_START);
		return;
	}
	power(["pow_boom", 0.8, 0.88, 0.7], 0.45);
	power(["pow_deep", 1, 0.72, 0.8], 0.45);
	power(["hit_glaive", 1.4, 0.66, 0.35], 0.15);
	voice("hit_sword", 1.5, 0.8, 0.35, 0.12);
	voice("heavy", 1.6, 0.72, 0.45, 0.25, HEAVY_START);
	voice("zhenji_pulse", 0.85, 0.8, 0.4, 0.2, PULSE_START);
}

/** Loads every sample of the sword ultimate. */
export function barrageSoundPreload() {
	for (const [, key] of ultimateScore.sword) soundTemplate(key);
	for (const key of ["hit_sword", "punch", "heavy", "zhenji_pulse", "hit_glaive", "pow_boom", "pow_deep"]) soundTemplate(key);
}

// 究極雷槍連鎖陣: [seconds from the cast, layer, fade]. Iron, then a breath in, then the sky falls; every tick cracks anew.
const lanceScore: [number, Layer, number][] = [
	[0, ["pow_rush2", 0.8, 0.7, 0.35], 0.1],
	[0, ["pow_suck", 0.5, 1, 0.36], 0.05],
];
[1, 2, 3, 4].forEach((lance, i) => {
	const at = LANCE_IMPACTS[lance];
	lanceScore.push([at, [i % 2 === 0 ? "pow_clang2" : "pow_clang", 0.26 + i * 0.03, 1.25 - i * 0.1, 0.16], 0.1]);
	lanceScore.push([at, ["pow_rock", 0.55, 1.15 - i * 0.06, 0.2], 0.1]);
});
const greatLance = LANCE_IMPACTS[0];
lanceScore.push(
	[greatLance, ["pow_clang", 0.55, 0.6, 0.3], 0.12],
	[greatLance, ["pow_deep", 0.85, 0.9, 0.26], 0.1],
	[greatLance, ["pow_rock", 0.9, 0.75, 0.3], 0.1],
	// The build peaks 1.17 s into the file and is cut just short of the eruption.
	[greatLance, ["pow_suck", 1, 1, LANCE_ERUPT - greatLance - 0.06, 0.82], 0.03],
	[greatLance + 0.1, ["pow_zap2", 0.3, 1.2, 0.09], 0.03],
	[greatLance + 0.2, ["pow_zap3", 0.4, 1.4, 0.09], 0.03],
	[LANCE_ERUPT, ["pow_boom", 0.9, 0.85, 1], 0.6],
	[LANCE_ERUPT, ["pow_deep", 0.9, 0.7, 0.9], 0.5],
	[LANCE_ERUPT, ["pow_zap1", 0.7, 0.85, 0.35], 0.1],
	[LANCE_ERUPT, ["pow_thunder", 1.1, 1, 1.7], 0.5],
	[LANCE_ERUPT + 0.1, ["pow_rumble", 0.5, 0.9, 1.9], 0.5],
);
for (let i = 1; i < LANCE_HITS - 1; i++) {
	const at = lanceTickAt(i);
	const rise = i * 0.02;
	lanceScore.push([at, [["pow_zap1", "pow_zap2", "pow_zap3"][i % 3], 0.38 + rise, [1, 1.15, 0.9, 1.08][i % 4], 0.13], 0.06]);
	lanceScore.push([at, ["pow_deep", 0.42 + rise, i % 2 === 0 ? 1.05 : 0.9, 0.13], 0.06]);
}
const lastStrike = lanceTickAt(LANCE_HITS - 1);
lanceScore.push(
	[lastStrike, ["pow_boom", 1, 0.7, 1.3], 0.8],
	[lastStrike, ["pow_deep", 1.1, 0.58, 1.3], 0.8],
	[lastStrike, ["pow_zap1", 0.8, 0.7, 0.4], 0.15],
	[lastStrike, ["pow_rumble", 0.9, 0.85, 1.5], 1],
);

/** Plays the array's score. The returned function silences what is left of it. */
export function lanceSound(): () => void {
	const live: Sound[] = [];
	const waiting: thread[] = [];
	for (const [at, layer, fade] of lanceScore) {
		const start = () => {
			const sound = strike(layer, "Ultimate_spear", fade);
			if (sound) live.push(sound);
		};
		if (at > 0) waiting.push(task.delay(at, start));
		else start();
	}
	return () => {
		for (const t of waiting) pcall(() => task.cancel(t));
		for (const sound of live) if (sound.Parent) tween.Create(sound, new TweenInfo(0.12), { Volume: 0 }).Play();
	};
}

const lanceMixedAt: number[] = [];
/** The bodies struck by one tick of the array, on top of its own crack. */
export function lanceHitSound(tick: number) {
	const now = os.clock();
	if (now - (lanceMixedAt[tick] ?? -1) < 0.15) return;
	lanceMixedAt[tick] = now;
	if (tick < LANCE_HITS - 1) {
		strike(["hit_glaive", 0.8, 1.1 - (tick % 3) * 0.08, 0.12], "Lance", 0.05);
		strike(["heavy", 0.6, 0.95, 0.12], "Lance", 0.05);
		return;
	}
	strike(["hit_glaive", 1.2, 0.7, 0.4], "Lance");
	strike(["pow_clang", 0.4, 0.6, 0.5], "Lance", 0.3);
}

/** Loads every sample of the array and of the basic attacks' power layers. */
export function lanceSoundPreload() {
	for (const [, layer] of lanceScore) soundTemplate(layer[0]);
	for (const kind of ["sword", "spear", "fan"] as const) {
		for (const bank of [swings[kind].light, swings[kind].finish, blows[kind].light, blows[kind].finish]) {
			for (const layer of bank) soundTemplate(layer[0]);
		}
	}
}

/** Plays the sounds of an ultimate. The returned function drops the ones not yet played. */
export function playUltimateScore(kind: LordWeapon): () => void {
	const waiting: thread[] = [];
	for (const [at, key, gain, pitch, duration, start] of ultimateScore[kind]) {
		const begin = () => {
			if (kind === "sword") voice(key, gain, pitch, duration, 0.08, start);
			else note(key, gain, pitch, duration, "Ultimate_" + kind);
		};
		if (at > 0) waiting.push(task.delay(at, begin));
		else begin();
	}
	return () => {
		for (const t of waiting) task.cancel(t);
		// An interrupted storm falls silent at once.
		if (kind === "sword") {
			for (const sound of voices) sound.Destroy();
			voices.clear();
		}
	};
}

const beamMixedAt: number[] = [];
/** The thump of one tick of the fan beam, shared by every enemy it struck; the last one is longer and lower. */
export function beamHitSound(tick: number) {
	const now = os.clock();
	if (now - (beamMixedAt[tick] ?? -1) < 0.15) return;
	beamMixedAt[tick] = now;
	if (tick < BEAM_HITS - 1) {
		// A cannon's pulse: every third tick lands harder, all are over before the next.
		const hard = tick % 3 === 2;
		strike(["pow_deep", hard ? 0.95 : 0.7, hard ? 0.78 : 0.95, 0.13], "Beam", 0.05);
		strike(["pow_boom", hard ? 0.55 : 0.3, hard ? 1 : 1.25, hard ? 0.14 : 0.1], "Beam", 0.05);
		note("heavy", 1.25, 0.52 + (tick % 3) * 0.03, 0.16, "Beam", 0.07, HEAVY_START);
		note("punch", 1.1, 0.6, 0.12, "Beam", 0.05, PUNCH_START);
		note("hit_fan", 0.6, 0.72, 0.12, "Beam", 0.05);
		note("simayi_land", 0.45, 0.6, 0.14, "Beam", 0.06);
		return;
	}
	strike(["pow_boom", 1.1, 0.68, 1.4], "Beam", 0.8);
	strike(["pow_deep", 1.2, 0.56, 1.3], "Beam", 0.8);
	strike(["pow_rumble", 0.8, 0.8, 1.3], "Beam", 0.9);
	note("heavy", 2.6, 0.4, 1.2, "Beam", 0.6, HEAVY_START);
	note("punch", 1.8, 0.45, 0.25, "Beam", 0.1, PUNCH_START);
	note("simayi_land", 1.5, 0.52, 1.1, "Beam", 0.5);
	note("zhenji_pulse", 1.4, 0.45, 0.9, "Beam", 0.5, PULSE_START);
}

/** Loads every sample of the beam, so that the first cast is heard. */
export function beamSoundPreload() {
	for (const key of ["zhugeliang_charge", "caocao_wave", "heavy", "zhugeliang_hit", "zhouyu_wind", "daqiao_portal", "punch", "hit_fan", "simayi_land", "zhenji_pulse", "pow_boom", "pow_deep", "pow_suck", "pow_rush2", "pow_rumble", "pole_long"]) soundTemplate(key);
}

/** Charge, release and the sustained roar of the fan beam. The returned function silences all of it (`fade` seconds). */
export function beamSound(): (fade: number) => void {
	const live: Sound[] = [];
	const keep = (s: Sound | undefined) => {
		if (s) live.push(s);
	};
	const loop = (key: string, gain: number, pitch: number) => {
		const sound = soundTemplate(key)?.Clone();
		if (!sound) return;
		sound.Name = "Beam_" + key;
		const volume = sound.Volume * gain * (trim[key]?.[1] ?? 1);
		sound.Volume = 0;
		sound.Looped = true;
		sound.PlaybackSpeed = pitch;
		sound.TimePosition = trim[key]?.[0] ?? 0;
		sound.Parent = audio;
		sound.Play();
		tween.Create(sound, new TweenInfo(0.1), { Volume: volume }).Play();
		live.push(sound);
	};
	keep(note("zhugeliang_charge", 0.8, 1.15, BEAM_CHARGE, "Beam", 0.08));
	// The breath in: its peak, 1.17 s into the file, is cut just short of the release.
	keep(strike(["pow_suck", 1, 1, BEAM_CHARGE - 0.05, 1.17 - BEAM_CHARGE + 0.05], "Beam", 0.03));
	keep(strike(["pow_rush2", 0.6, 0.6, 0.4, 0], "Beam", 0.05));
	const release = task.delay(BEAM_CHARGE, () => {
		keep(note("caocao_wave", 1.1, 0.7, 0.7, "Beam", 0.3, WAVE_PEAK - 0.05));
		keep(note("heavy", 1.4, 0.58, 0.55, "Beam", 0.3, HEAVY_START));
		keep(strike(["pow_boom", 1.1, 0.82, 1.1], "Beam", 0.6));
		keep(strike(["pow_deep", 1.05, 0.66, 0.9], "Beam", 0.5));
		keep(strike(["pole_long", 0.6, 0.65, 0.7, 0.2], "Beam", 0.3));
		// The roar under the whole beam.
		keep(strike(["pow_rumble", 0.75, 0.8, BEAM_TIME - 0.1], "Beam", 0.3));
		keep(note("zhugeliang_hit", 0.9, 0.72, 0.8, "Beam", 0.3));
		loop("zhouyu_wind", 1.1, 0.55);
		loop("daqiao_portal", 1.4, 0.65);
	});
	return (fade: number) => {
		pcall(() => task.cancel(release));
		for (const sound of live) {
			if (!sound.Parent) continue;
			tween.Create(sound, new TweenInfo(math.max(fade, 0.01)), { Volume: 0 }).Play();
			debris.AddItem(sound, fade + 0.02);
		}
		live.clear();
	};
}

// One impact mix per cluster of enemies. Individual targets still get their own sparks.
let lastImpact = -1;
function mix(kind: LordWeapon, item: Arm | undefined, hit: boolean, count: number) {
	const now = os.clock();
	if (hit && now - lastImpact < 0.105) return;
	if (hit) lastImpact = now;
	const t = item?.tier ?? 1;
	const bank = layers[kind];
	const cues = hit ? bank.hit : bank.cut;
	const speed = rng.NextNumber(0.96, 1.04);
	const tag = (hit ? "Impact_" : "Swing_") + (item?.id ?? kind);
	const finish = isFinisher(kind, count);
	const step = hit ? 1 : swings[kind].pitch[count - 1] ?? 1;
	const base = hit ? blows[kind] : swings[kind];
	for (const [key, volume, pitch, duration, start, wait] of finish ? base.finish : base.light) {
		const layer: Layer = [key, volume, pitch * speed * step, duration, start];
		if (wait !== undefined) task.delay(wait, () => strike(layer, tag));
		else strike(layer, tag);
	}
	// The colour of the tier on top.
	if (t >= 2) note(cues[t - 1], 0.54, speed * (t === 2 ? 1.22 : 0.93), t === 4 ? 0.55 : 0.34, tag);
	if (t === 4 && !hit) note(bank.cut[2], 0.39, speed * 0.77, 0.44, tag);
}

export function armReady(item: Arm, part: BasePart) {
	const bank = layers[item.kind];
	for (const [, key] of ultimateScore[item.kind]) soundTemplate(key);
	if (item.kind === "sword") barrageSoundPreload();
	// Prime only this weapon's samples. Never attach a loop to a shop preview or another player.
	for (const key of [bank.cut[0], bank.hit[0], bank.cut[item.tier - 1], bank.hit[item.tier - 1]]) soundTemplate(key);
	if (item.tier >= 3) soundTemplate("heavy");
	if (item.tier !== 4) return;
	soundTemplate(bank.cut[2]);
	if (item.kind === "spear" && spearLook() === "fire") return; // The fire look burns silently; thunder hums.
	const idle = soundTemplate(bank.idle)?.Clone();
	if (!idle) return;
	idle.Name = "ArmIdle";
	idle.Volume = item.kind === "sword" ? 0.022 : 0.038;
	idle.Looped = true;
	idle.PlaybackSpeed = 0.65;
	idle.RollOffMinDistance = 8;
	idle.RollOffMaxDistance = 26;
	idle.Parent = part;
	idle.Play();
}

export function armSwing(model: Model, special: boolean, count = 1) {
	const item = armById(model.GetAttribute("FieldWeapon"));
	if (!item) return;
	if (!special && localPlayer.Character === model) mix(item.kind, item, false, count);
	// Basic swords and spears have a travelling wave. Keep the wide trail off the character.
	if (item.tier !== 4 || item.kind === "spear" || (item.kind === "sword" && !special)) return;
	const held = model.FindFirstChild("Weapon");
	if (!held) return;
	// The fan's basic cuts draw their own sweep (fieldWeapon.ts): the wide ribbon is the ultimate's.
	const wide = special || item.kind !== "fan";
	for (const fx of held.GetDescendants()) {
		if (fx.IsA("ParticleEmitter") && fx.Name === "ArmBurst") fx.Emit(special ? 14 : 7);
		if (wide && fx.IsA("Trail") && fx.Name === "ArmTrail") {
			fx.Enabled = true;
			task.delay(special ? 0.85 : 0.31, () => {
				if (fx.Parent) fx.Enabled = false;
			});
		}
	}
}

let lastFrame = -1;
let bursts = 0;
/** The sound of a basic hit: weapon, combo count and tier. */
export function blowSound(weapon: LordWeapon, id: string | undefined, count: number) {
	mix(weapon, armById(id), true, count);
}

/** `from`: the attacker, whose facing points the forward flame of the spear burst. */
export function armImpact(id: string | undefined, point: Vector3, from?: Model) {
	const item = armById(id);
	if (!item) return;
	if (item.tier !== 4) return;
	const now = os.clock();
	if (now - lastFrame > 0.09) {
		lastFrame = now;
		bursts = 0;
	}
	bursts++;
	if (bursts > 5) return;
	const kind = item.kind;
	const thunder = kind === "spear" && spearLook() === "thunder";
	const fire = kind === "spear" && !thunder;
	const color = thunder ? THUNDER_SPEAR : palette[kind];
	const flash = new Instance("Part");
	flash.Name = "ArmImpact_" + kind;
	flash.Anchored = true;
	flash.CanCollide = flash.CanTouch = flash.CanQuery = flash.CastShadow = false;
	flash.Transparency = 1;
	flash.Size = Vector3.one.mul(0.1);
	flash.Position = point;
	flash.Parent = game.Workspace;
	debris.AddItem(flash, 0.65);
	const sparks = new Instance("ParticleEmitter");
	sparks.Rate = 0;
	sparks.Texture = thunder ? "rbxasset://textures/particles/sparkles_main.dds" : "rbxasset://textures/particles/fire_main.dds";
	sparks.Color = new ColorSequence(fire ? Color3.fromRGB(255, 170, 60) : Color3.fromRGB(255, 240, 186), color);
	sparks.LightEmission = fire ? 0.45 : 0.8;
	sparks.Size = new NumberSequence(0.95, 0);
	sparks.Transparency = new NumberSequence(0.05, 1);
	sparks.Lifetime = fire ? new NumberRange(0.25, 0.35) : new NumberRange(0.23, 0.47);
	sparks.Speed = new NumberRange(5, 12);
	sparks.SpreadAngle = new Vector2(180, 180);
	sparks.Drag = 3;
	sparks.Parent = flash;
	sparks.Emit(16);

	// Orient the burst toward the camera so even a side hit reads clearly.
	const view = game.Workspace.CurrentCamera?.CFrame ?? CFrame.identity;
	const plane = new CFrame(point).mul(view.Rotation).mul(new CFrame(0, 0, 1.65));
	flash.Position = plane.Position;
	if (fire) {
		spearBurst(flash, view, from);
		return;
	}
	if (thunder) {
		arcBurst(flash, plane, color);
		return;
	}
	const count = kind === "fan" ? 7 : 2;
	for (let i = 0; i < count; i++) {
		const angle = kind === "fan" ? (i - 3) * 23 : i === 0 ? 51 : -51;
		const axis = plane.mul(CFrame.Angles(0, 0, math.rad(angle)));
		const start = new Instance("Attachment");
		start.Position = axis.UpVector.mul(kind === "sword" ? -2.15 : 0.44);
		start.Parent = flash;
		const finish = new Instance("Attachment");
		finish.Position = axis.VectorToWorldSpace(new Vector3(0, 2.35, 0));
		finish.Parent = flash;
		const ray = new Instance("Beam");
		ray.Attachment0 = start;
		ray.Attachment1 = finish;
		ray.FaceCamera = true;
		ray.Width0 = kind === "fan" ? 0.32 : 0.29;
		ray.Width1 = 0.018;
		ray.Color = new ColorSequence(color, Color3.fromRGB(255, 241, 208));
		ray.LightEmission = 0.68;
		ray.LightInfluence = 0;
		ray.Transparency = new NumberSequence(0.06);
		ray.Parent = flash;
		const life = new TweenInfo(kind === "fan" ? 0.39 : 0.25, Enum.EasingStyle.Sine, Enum.EasingDirection.In);
		tween.Create(ray, life, { Width0: 0, Width1: 0 }).Play();
		if (kind === "fan") {
			for (const tip of [start, finish]) tween.Create(tip, life, { Position: tip.Position.add(axis.UpVector.mul(1.6)) }).Play();
		}
	}
}

/** Tier-4 spear, lightning look: five jointed arcs around the hit. */
function arcBurst(flash: BasePart, plane: CFrame, color: Color3) {
	for (let i = 0; i < 5; i++) {
		const axis = plane.mul(CFrame.Angles(0, 0, math.rad(i * 72 + rng.NextNumber(-14, 14))));
		let start = new Instance("Attachment");
		start.Parent = flash;
		for (let j = 1; j <= 3; j++) {
			const finish = new Instance("Attachment");
			finish.Position = axis.VectorToWorldSpace(new Vector3(j % 2 === 0 ? -0.27 : 0.27, 2.35 * j / 3, 0));
			finish.Parent = flash;
			const ray = new Instance("Beam");
			ray.Attachment0 = start;
			ray.Attachment1 = finish;
			ray.FaceCamera = true;
			ray.Width0 = 0.13;
			ray.Width1 = j === 3 ? 0.018 : 0.11;
			ray.Color = new ColorSequence(color, Color3.fromRGB(255, 241, 208));
			ray.LightEmission = 0.68;
			ray.LightInfluence = 0;
			ray.Transparency = new NumberSequence(0.06);
			ray.Parent = flash;
			tween.Create(ray, new TweenInfo(0.25, Enum.EasingStyle.Sine, Enum.EasingDirection.In), { Width0: 0, Width1: 0 }).Play();
			start = finish;
		}
	}
}

/** Tier-4 spear, fire look: a short flame driven along the thrust and five uneven tongues fanning out around it. */
function spearBurst(flash: BasePart, view: CFrame, from: Model | undefined) {
	const root = from?.FindFirstChild("HumanoidRootPart");
	const ahead = root?.IsA("BasePart") ? root.CFrame.LookVector : view.LookVector;
	// The thrust as seen on screen; straight up when it points at or away from the camera.
	const seen = view.VectorToObjectSpace(ahead);
	const heading = math.abs(seen.X) + math.abs(seen.Y) > 0.35 ? math.atan2(-seen.X, seen.Y) : 0;
	function tongue(start: Vector3, dir: Vector3, bend: Vector3, length: number, width: number, life: number) {
		const a = new Instance("Attachment");
		a.Position = start;
		a.Axis = dir;
		a.Parent = flash;
		const b = new Instance("Attachment");
		b.Position = start.add(dir.mul(length * 0.9)).add(bend.mul(length * 0.22));
		b.Axis = dir.add(bend.mul(0.7)).Unit;
		b.Parent = flash;
		const beam = new Instance("Beam");
		beam.Attachment0 = a;
		beam.Attachment1 = b;
		beam.FaceCamera = true;
		beam.Segments = 10;
		beam.CurveSize0 = length * 0.35;
		beam.CurveSize1 = length * 0.3;
		beam.Width0 = width;
		beam.Width1 = 0.015;
		beam.Color = new ColorSequence([
			new ColorSequenceKeypoint(0, Color3.fromRGB(255, 226, 130)),
			new ColorSequenceKeypoint(0.35, Color3.fromRGB(255, 120, 20)),
			new ColorSequenceKeypoint(1, Color3.fromRGB(214, 22, 8)),
		]);
		beam.LightEmission = 0.6;
		beam.LightInfluence = 0;
		beam.Brightness = 1.5;
		// Fades in from the root, or the flat end of a wide beam shows as a pale block.
		beam.Transparency = new NumberSequence([
			new NumberSequenceKeypoint(0, 1), new NumberSequenceKeypoint(0.2, 0.05), new NumberSequenceKeypoint(1, 0.3),
		]);
		beam.Parent = flash;
		const info = new TweenInfo(life, Enum.EasingStyle.Sine, Enum.EasingDirection.In);
		tween.Create(beam, info, { Width0: 0, Width1: 0 }).Play();
		tween.Create(b, info, { Position: b.Position.add(dir.mul(0.45)) }).Play();
	}
	tongue(ahead.mul(-0.5), ahead, view.UpVector.mul(0.08), 2.6, 0.62, 0.26);
	for (const [degrees, length] of [[-86, 1.45], [-41, 2.15], [6, 2.4], [47, 1.75], [94, 1.25]]) {
		const angle = heading + math.rad(degrees + rng.NextNumber(-9, 9));
		const dir = view.VectorToWorldSpace(new Vector3(-math.sin(angle), math.cos(angle), 0));
		const side = view.VectorToWorldSpace(new Vector3(-math.cos(angle), -math.sin(angle), 0)).mul(degrees < 0 ? -1 : 1);
		tongue(Vector3.zero, dir, side, length, 0.34 + 0.07 * length, rng.NextNumber(0.25, 0.35));
	}
}
