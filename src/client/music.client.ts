// 背景音樂控制：主城（City_GhostProtocol）、野外／教學戰（Field_WarDrums）、副本（依 DungeonDef.atmosphere.bgm 強化戰鼓節奏與音量）與關主二階段狂暴。
// 全程僅沿用既有已驗證音樂 ID，於 Heartbeat 平滑補間音量與 PlaybackSpeed，離開副本立即平順切回主城。
import { getDungeonDef } from "shared/dungeons";
import { DUNGEON_ID, getDungeonRemotes, IN_DUNGEON, type DungeonStateMsg } from "shared/dungeonNet";
import { getEnemySkillRemotes, type EnemyImpactPayload } from "shared/enemySkillNet";
import { MAP_RADIUS, WILD_INNER } from "shared/mapLayout";

const player = game.GetService("Players").LocalPlayer;
const service = game.GetService("SoundService");
const Workspace = game.GetService("Workspace");

function track(name: string, id: number) {
	const s = new Instance("Sound");
	s.Name = name;
	s.SoundId = `rbxassetid://${id}`;
	s.Looped = true;
	s.Volume = 0;
	s.Parent = service;
	return s;
}

// City: DistroKid, field: APM Music. Keep both assets warm, pause the silent one at its current position.
const city = track("City_GhostProtocol", 140658568629873);
const field = track("Field_WarDrums", 1843011412);
const started = os.clock();
let outside = false;
let bossEnraged = false;
let enragedBoss: Model | undefined;
let active: Sound | undefined;

function clearEnrageState(): void {
	bossEnraged = false;
	enragedBoss = undefined;
}

const enemyRemotes = getEnemySkillRemotes();
enemyRemotes.Impact.OnClientEvent.Connect((p: EnemyImpactPayload) => {
	if (!p || p.kind !== "enrage") return;
	if (player.GetAttribute(IN_DUNGEON) !== true) return;
	bossEnraged = true;
	enragedBoss = p.enemyModel;
});

const dungeonRemotes = getDungeonRemotes();
dungeonRemotes.DungeonState.OnClientEvent.Connect((msg: DungeonStateMsg) => {
	if (!msg) return;
	if (msg.kind === "result" || msg.kind === "idle") {
		clearEnrageState();
	}
});

player.GetAttributeChangedSignal(IN_DUNGEON).Connect(() => {
	if (player.GetAttribute(IN_DUNGEON) !== true) {
		clearEnrageState();
	}
});

function fade(s: Sound, target: number, step: number) {
	if (target > 0 && !s.IsPlaying) {
		if (s.IsPaused) s.Resume();
		if (!s.IsPlaying) s.Play();
	}
	if (math.abs(target - s.Volume) > 0.000001 || (target === 0 && s.Volume > 0)) {
		s.Volume += math.clamp(target - s.Volume, -step, step);
	}
	if (target === 0 && s.Volume <= 0 && s.IsPlaying) s.Pause();
}

game.GetService("RunService").Heartbeat.Connect((dt) => {
	const inDungeon = player.GetAttribute(IN_DUNGEON) === true;
	if (!inDungeon && bossEnraged) {
		clearEnrageState();
	} else if (bossEnraged && enragedBoss) {
		const hum = enragedBoss.Parent ? enragedBoss.FindFirstChildOfClass("Humanoid") : undefined;
		if (!enragedBoss.IsDescendantOf(Workspace) || !hum || hum.Health <= 0) {
			clearEnrageState();
		}
	}

	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	if (root?.IsA("BasePart")) {
		const { X, Z } = root.Position;
		// Keep the current score through respawns and small steps across the border.
		const radius2 = X * X + Z * Z;
		outside = radius2 > MAP_RADIUS ** 2
			? inDungeon || player.GetAttribute("TutorialFight") === true
			: radius2 >= (outside ? WILD_INNER - 12 : WILD_INNER) ** 2;
	} else if (inDungeon) {
		outside = true;
	}

	const battle = inDungeon || outside;
	const desired = battle ? field : city;
	if (desired.IsLoaded) active = desired;
	else if (!active && os.clock() - started > 6) active = city.IsLoaded ? city : field.IsLoaded ? field : undefined;

	const clampedDt = math.min(dt, 0.1);
	const step = clampedDt / 1.8;
	const bgm = inDungeon ? getDungeonDef(player.GetAttribute(DUNGEON_ID)).atmosphere.bgm : undefined;
	const fieldTargetVol = active === field ? (bgm ? (bossEnraged ? bgm.enragedVolume : bgm.volume) : 0.18) : 0;
	const fieldTargetSpeed = bgm ? (bossEnraged ? bgm.enragedSpeed : bgm.speed) : 1.0;

	fade(city, active === city ? 0.231 : 0, step * 0.231);
	fade(field, fieldTargetVol, step * math.max(0.18, math.max(fieldTargetVol, field.Volume)));

	if (math.abs(fieldTargetSpeed - field.PlaybackSpeed) > 0.0005) {
		field.PlaybackSpeed += math.clamp(fieldTargetSpeed - field.PlaybackSpeed, -clampedDt * 0.25, clampedDt * 0.25);
	}
});
