// 副本與技能分層音效：100% 沿用 sfx.ts 中已驗證可播的 Roblox Creator Store 音檔，
// 透過 PlaybackSpeed、Volume、疊層與距離衰減做出清晰回饋，並附節流防止多隻敵人同時出招爆音。
import type { EnemyTelegraphKind } from "shared/enemySkillNet";
import { soundTemplate } from "./sfx";

const Debris = game.GetService("Debris");
const TweenService = game.GetService("TweenService");

const lastPlayed = new Map<string, number>();

interface LayerOpts {
	volume: number;
	speed?: number;
	timePos?: number;
	maxLen?: number;
	dist?: number;
	maxDist?: number;
}

function allowGap(gapKey: string, gap: number): boolean {
	const now = os.clock();
	const prev = lastPlayed.get(gapKey);
	if (prev !== undefined && now - prev < gap) return false;
	lastPlayed.set(gapKey, now);
	return true;
}

function distanceAtten(dist: number | undefined, maxDist: number): number {
	if (dist === undefined) return 1;
	if (dist > maxDist) return 0;
	return math.clamp(1 - (dist / maxDist) * 0.78, 0.16, 1);
}

function playLayer(cueKey: string, opts: LayerOpts): Sound | undefined {
	const atten = distanceAtten(opts.dist, opts.maxDist ?? 130);
	if (atten <= 0) return undefined;
	const tpl = soundTemplate(cueKey);
	if (!tpl) return undefined;
	const s = tpl.Clone();
	s.Parent = tpl.Parent;
	s.Volume = opts.volume * atten;
	if (opts.speed !== undefined) s.PlaybackSpeed = opts.speed;
	if (opts.timePos !== undefined) s.TimePosition = opts.timePos;
	s.Ended.Once(() => s.Destroy());
	s.Play();
	if (opts.maxLen !== undefined && opts.maxLen > 0) {
		task.delay(opts.maxLen, () => {
			if (!s.Parent) return;
			TweenService.Create(s, new TweenInfo(0.14), { Volume: 0 }).Play();
		});
		Debris.AddItem(s, opts.maxLen + 0.25);
	} else {
		Debris.AddItem(s, 6);
	}
	return s;
}

/** 紅區預警起手警示音（多敵人同時預警時節流防爆音）。 */
export function playTelegraphAlert(kind: EnemyTelegraphKind, dist: number): void {
	if (kind === "aimLine") {
		if (!allowGap("tel_aim", 0.28)) return;
		playLayer("pow_suck", { volume: 0.22, speed: 1.45, maxLen: 0.36, dist, maxDist: 115 });
		playLayer("alarm", { volume: 0.14, speed: 1.38, maxLen: 0.28, dist, maxDist: 115 });
		return;
	}
	if (kind === "lane") {
		if (!allowGap("tel_lane", 0.28)) return;
		playLayer("alarm", { volume: 0.2, speed: 0.96, maxLen: 0.35, dist, maxDist: 125 });
		playLayer("pow_suck", { volume: 0.24, speed: 1.05, maxLen: 0.42, dist, maxDist: 125 });
		return;
	}
	if (!allowGap("tel_heavy", 0.28)) return;
	playLayer("alarm", { volume: 0.22, speed: 0.82, maxLen: 0.4, dist, maxDist: 135 });
	playLayer("pow_suck", { volume: 0.25, speed: 0.9, maxLen: 0.48, dist, maxDist: 135 });
}

/** 黃巾弓兵箭矢破空音。 */
export function playArrowRelease(dist: number): void {
	if (!allowGap("arrow_out", 0.12)) return;
	const pitch = 1.08 + (math.random() - 0.5) * 0.12;
	playLayer("sunquan_volley", { volume: 0.36, speed: pitch, maxLen: 0.55, dist, maxDist: 125 });
}

/** 黃巾弓兵箭矢落地／命中音。 */
export function playArrowHit(dist: number): void {
	if (!allowGap("arrow_hit", 0.1)) return;
	const pitch = 1.06 + (math.random() - 0.5) * 0.12;
	playLayer("sunquan_block", { volume: 0.3, speed: pitch, maxLen: 0.42, dist, maxDist: 110 });
}

/** 砸地、扇形衝擊波與衝鋒結束重擊音。 */
export function playSlamImpact(kind: "slam" | "shockwave" | "chargeEnd", dist: number): void {
	if (!allowGap("impact_" + kind, 0.16)) return;
	if (kind === "slam") {
		playLayer("pow_boom", { volume: 0.4, speed: 0.88, maxLen: 0.85, dist, maxDist: 145 });
		playLayer("pow_rock", { volume: 0.34, speed: 0.94, maxLen: 0.72, dist, maxDist: 145 });
		return;
	}
	if (kind === "shockwave") {
		playLayer("pow_deep", { volume: 0.38, speed: 1.04, maxLen: 0.82, dist, maxDist: 145 });
		playLayer("pow_clang", { volume: 0.26, speed: 0.92, maxLen: 0.52, dist, maxDist: 145 });
		return;
	}
	playLayer("simayi_land", { volume: 0.34, speed: 1.06, maxLen: 0.62, dist, maxDist: 130 });
	playLayer("pow_boom", { volume: 0.26, speed: 1.12, maxLen: 0.48, dist, maxDist: 130 });
}

/**
 * Boss 重擊的重低音疊層：低速 pow_boom 打底、pow_deep 厚實低頻、simayi_land 碎石砸地，
 * 再延遲補一聲低速 pow_rumble 當餘震。只沿用 sfx.ts 既有已驗證音檔。power 約 1（砸地／登場）～1.25（魔化爆發）。
 */
export function playHeavyImpactSound(dist: number, power = 1): void {
	if (!allowGap("boss_heavy_impact", 0.2)) return;
	const k = math.clamp(power, 0.8, 1.4);
	playLayer("pow_boom", { volume: 0.5 * k, speed: 0.62, maxLen: 1.1, dist, maxDist: 170 });
	playLayer("pow_deep", { volume: 0.46 * k, speed: 0.7, maxLen: 1.2, dist, maxDist: 170 });
	playLayer("simayi_land", { volume: 0.4 * k, speed: 0.74, maxLen: 0.8, dist, maxDist: 160 });
	task.delay(0.12, () => {
		playLayer("pow_rumble", { volume: 0.34 * k, speed: 0.58, maxLen: 1.5, dist, maxDist: 180 });
	});
}

/** 張角落雷。連續落雷間隔約 0.42 秒，每一下都要聽得到。 */
export function playThunderCrack(dist: number): void {
	if (!allowGap("zj_thunder", 0.12)) return;
	playLayer("pow_thunder", { volume: 0.42, speed: 1.05 + (math.random() - 0.5) * 0.14, maxLen: 0.9, dist, maxDist: 150 });
	playLayer("pow_boom", { volume: 0.24, speed: 1.1, maxLen: 0.5, dist, maxDist: 140 });
}

// 飛符三段音。timePos 用來跳過音檔開頭的空白（實測音量），換音檔時要重量，不然會整段沒聲音。
/** 飛符聚氣：手上的符開始發光（一輪一次）。 */
export function playTalismanCharge(dist: number): void {
	if (!allowGap("zj_paper_charge", 0.3)) return;
	playLayer("zhugeliang_charge", { volume: 0.4, speed: 1.5, timePos: 0.12, maxLen: 0.55, dist, maxDist: 125 });
}

/** 飛符出手：紙張抖開＋法術爆鳴（五張同時飛，一輪只播一次）。 */
export function playTalismanRelease(dist: number): void {
	if (!allowGap("zj_paper", 0.25)) return;
	const pitch = 1 + (math.random() - 0.5) * 0.1;
	playLayer("simayi_leap", { volume: 0.6, speed: 1.45 * pitch, dist, maxDist: 125 });
	playLayer("edge1", { volume: 0.42, speed: 1.2 * pitch, dist, maxDist: 125 });
	playLayer("pow_crackle", { volume: 0.55, speed: 1.3 * pitch, timePos: 0.22, maxLen: 0.55, dist, maxDist: 125 });
}

/** 飛符命中或飛到底炸開。 */
export function playTalismanHit(dist: number): void {
	if (!allowGap("zj_paper_hit", 0.1)) return;
	const pitch = 1 + (math.random() - 0.5) * 0.16;
	playLayer("pow_zap1", { volume: 0.4, speed: 1.35 * pitch, timePos: 0.08, maxLen: 0.3, dist, maxDist: 120 });
	playLayer("hit_fan", { volume: 0.5, speed: 1.3 * pitch, dist, maxDist: 120 });
}

/** 太平天雷起手：遠處悶雷加聚氣。 */
export function playStormStart(dist: number): void {
	if (!allowGap("zj_storm", 1)) return;
	playLayer("pow_rumble", { volume: 0.5, speed: 0.78, maxLen: 2.2, dist, maxDist: 170 });
	playLayer("pow_suck", { volume: 0.4, speed: 0.72, maxLen: 1.6, dist, maxDist: 170 });
	playLayer("zhugeliang_charge", { volume: 0.4, speed: 0.85, timePos: 0.12, maxLen: 1.7, dist, maxDist: 170 });
}

/** 太平天雷：一波卦位落雷。 */
export function playStormStrike(dist: number): void {
	if (!allowGap("zj_storm_hit", 0.3)) return;
	const pitch = 1 + (math.random() - 0.5) * 0.1;
	playLayer("pow_thunder", { volume: 0.6, speed: 0.92 * pitch, maxLen: 1.2, dist, maxDist: 170 });
	playLayer("pow_boom", { volume: 0.4, speed: 0.95 * pitch, maxLen: 0.7, dist, maxDist: 170 });
	playLayer("pow_crackle", { volume: 0.4, speed: 1.1 * pitch, timePos: 0.22, maxLen: 0.6, dist, maxDist: 170 });
}

/** 太平天雷：中央大雷收尾。 */
export function playStormFinale(dist: number): void {
	if (!allowGap("zj_storm_end", 0.5)) return;
	playLayer("pow_thunder", { volume: 0.78, speed: 0.74, maxLen: 1.9, dist, maxDist: 180 });
	playLayer("pow_deep", { volume: 0.6, speed: 0.82, maxLen: 1.3, dist, maxDist: 180 });
	playLayer("pow_boom", { volume: 0.55, speed: 0.78, maxLen: 1.1, dist, maxDist: 180 });
}

/** 赤壁東風起手：風聲由遠而近。 */
export function playEastWindStart(dist: number): void {
	if (!allowGap("zy_wind", 1)) return;
	playLayer("zhouyu_wind", { volume: 0.75, speed: 0.7, dist, maxDist: 170 });
	playLayer("pow_rumble", { volume: 0.32, speed: 0.6, maxLen: 2, dist, maxDist: 170 });
	playLayer("zhugeliang_charge", { volume: 0.3, speed: 0.75, timePos: 0.12, maxLen: 1.6, dist, maxDist: 170 });
}

/** 一波火船出發：破風加火焰呼嘯。 */
export function playFleetLaunch(dist: number): void {
	if (!allowGap("zy_launch", 0.4)) return;
	playLayer("zhouyu_wind", { volume: 0.7, speed: 1.05, dist, maxDist: 170 });
	playLayer("pow_rush", { volume: 0.5, speed: 0.7, maxLen: 1.1, dist, maxDist: 170 });
	playLayer("pow_crackle", { volume: 0.4, speed: 0.75, timePos: 0.22, maxLen: 1, dist, maxDist: 170 });
}

/** 火船撞牆（五艘幾乎同時，節流後聽起來是一串）。 */
export function playShipCrash(dist: number): void {
	if (!allowGap("zy_crash", 0.09)) return;
	const pitch = 0.92 + math.random() * 0.16;
	playLayer("pow_rock", { volume: 0.36, speed: 1.1 * pitch, maxLen: 0.6, dist, maxDist: 150 });
	playLayer("pow_boom", { volume: 0.26, speed: 1.05 * pitch, maxLen: 0.55, dist, maxDist: 150 });
}

/** 收尾：外圈火牆竄起。 */
export function playFleetFinale(dist: number): void {
	if (!allowGap("zy_end", 0.5)) return;
	playLayer("pow_boom", { volume: 0.62, speed: 0.76, maxLen: 1.2, dist, maxDist: 180 });
	playLayer("pow_deep", { volume: 0.5, speed: 0.85, maxLen: 1.2, dist, maxDist: 180 });
	playLayer("zhouyu_wind", { volume: 0.7, speed: 0.85, dist, maxDist: 180 });
	playLayer("pow_crackle", { volume: 0.5, speed: 0.8, timePos: 0.22, maxLen: 1.2, dist, maxDist: 180 });
}

/** 妖風遁。 */
export function playSmokeEscape(dist: number): void {
	if (!allowGap("zj_smoke", 0.3)) return;
	playLayer("xiaoqiao_gust", { volume: 0.46, speed: 1.1, maxLen: 0.9, dist, maxDist: 130 });
}

/** 喝符水的咕嚕聲：一口接一口到喝完。drinking 變 false（被打斷、死亡、離場）就立刻收掉。 */
export function playGulps(duration: number, drinking: () => boolean, distNow: () => number): void {
	// 一個音檔有兩口（約 0.1、0.4 秒），隔 0.7 秒接下一個，聽起來節奏平均。
	const every = 0.7;
	task.spawn(() => {
		const startedAt = os.clock();
		let count = 0;
		let gulp: Sound | undefined;
		while (os.clock() - startedAt < duration && drinking()) {
			const t = os.clock() - startedAt;
			if (t >= count * every && t < duration - 0.4) {
				const speed = 1.05 + (count % 2 === 0 ? 0 : 0.07) - math.random() * 0.04;
				gulp = playLayer("xuchu_swallow", { volume: 0.55, speed, maxLen: 0.75, dist: distNow(), maxDist: 130 });
				count += 1;
			}
			task.wait(0.05);
		}
		if (gulp?.Parent) TweenService.Create(gulp, new TweenInfo(0.06), { Volume: 0 }).Play();
	});
}

/** 符水：被打斷、喝完回血。 */
export function playHealCue(kind: "break" | "done", dist: number): void {
	if (!allowGap("zj_heal_" + kind, 0.3)) return;
	if (kind === "break") playLayer("pow_clang", { volume: 0.42, speed: 1.15, maxLen: 0.6, dist, maxDist: 130 });
	else playLayer("heal", { volume: 0.5, dist, maxDist: 130 });
}

/** 張遼半血魔化變身起手蓄力聚氣音（僅沿用 sfx.ts 既有已驗證音檔）。 */
export function playBossTransformCharge(dist: number): void {
	if (!allowGap("boss_transform", 1.2)) return;
	playLayer("pow_suck", { volume: 0.42, speed: 0.68, maxLen: 1.45, dist, maxDist: 165 });
	playLayer("pow_rumble", { volume: 0.36, speed: 0.72, maxLen: 1.9, dist, maxDist: 165 });
	playLayer("zhugeliang_charge", { volume: 0.34, speed: 0.78, maxLen: 1.85, dist, maxDist: 165 });
}

/** 張遼二階段狂暴怒吼與震響音。 */
export function playBossEnrage(dist: number): void {
	if (!allowGap("boss_enrage", 0.8)) return;
	playLayer("zhangliao_fear", { volume: 0.56, speed: 0.92, maxLen: 1.85, dist, maxDist: 165 });
	playLayer("pow_rumble", { volume: 0.44, speed: 0.86, maxLen: 1.65, dist, maxDist: 165 });
}

/** 完美閃避專屬清脆高亮提示音（不依距離衰減）。 */
export function playPerfectDodge(): void {
	if (!allowGap("perfect_dodge", 0.25)) return;
	playLayer("ready", { volume: 0.72, speed: 1.42, timePos: 0.43, maxLen: 0.52 });
	playLayer("zhugeliang_hit", { volume: 0.46, speed: 1.54, maxLen: 0.42 });
	playLayer("daqiao_summon", { volume: 0.24, speed: 1.36, maxLen: 0.32 });
}

// ---------- 必殺長按蓄力音 ----------

let chargeSound: Sound | undefined;
let chargeToken = 0;

/** 進入必殺長按瞄準時播放蓄力起步音，readyAt 秒（預設 0.35）後補一聲蓄力就緒提示音。 */
export function startUltimateCharge(readyAt = 0.35, sword = false): void {
	stopUltimateCharge();
	const token = ++chargeToken;
	if (sword) playLayer("ready", { volume: 0.42, speed: 0.88, timePos: 0.43, maxLen: 0.24 });
	const tpl = soundTemplate("zhugeliang_charge");
	if (tpl) {
		const s = tpl.Clone();
		s.Name = "UltHoldCharge";
		s.Parent = tpl.Parent;
		s.Volume = 0.02;
		s.PlaybackSpeed = 1.14;
		s.Looped = false;
		s.Ended.Once(() => {
			if (chargeSound === s) chargeSound = undefined;
			s.Destroy();
		});
		s.Play();
		TweenService.Create(s, new TweenInfo(0.18, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Volume: 0.26 }).Play();
		chargeSound = s;
		Debris.AddItem(s, 5);
	}
	task.delay(readyAt, () => {
		if (token !== chargeToken) return;
		playLayer("ready", { volume: sword ? 0.48 : 0.34, speed: 1.3, timePos: 0.43, maxLen: 0.32 });
		if (sword) task.delay(0.12, () => playLayer("ready", { volume: 0.42, speed: 1.68, timePos: 0.43, maxLen: 0.35 }));
	});
}

/** 放開施放、取消、死亡或離開副本時立即乾淨停止蓄力音。 */
export function stopUltimateCharge(): void {
	chargeToken++;
	const s = chargeSound;
	chargeSound = undefined;
	if (!s || !s.Parent) return;
	TweenService.Create(s, new TweenInfo(0.12, Enum.EasingStyle.Quad, Enum.EasingDirection.Out), { Volume: 0 }).Play();
	task.delay(0.14, () => {
		if (s.Parent) {
			s.Stop();
			s.Destroy();
		}
	});
}
