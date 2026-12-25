import { MAP_RADIUS, WILD_INNER } from "shared/mapLayout";

const player = game.GetService("Players").LocalPlayer;
const service = game.GetService("SoundService");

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
let active: Sound | undefined;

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
	const root = player.Character?.FindFirstChild("HumanoidRootPart");
	if (root?.IsA("BasePart")) {
		const { X, Z } = root.Position;
		// Keep the current score through respawns and small steps across the border.
		const radius2 = X * X + Z * Z;
		outside = radius2 > MAP_RADIUS ** 2
			? player.GetAttribute("TutorialFight") === true
			: radius2 >= (outside ? WILD_INNER - 12 : WILD_INNER) ** 2;
	}
	const desired = outside ? field : city;
	if (desired.IsLoaded) active = desired;
	else if (!active && os.clock() - started > 6) active = city.IsLoaded ? city : field.IsLoaded ? field : undefined;
	const step = math.min(dt, 0.1) / 1.8;
	fade(city, active === city ? 0.073 : 0, step * 0.073);
	fade(field, active === field ? 0.057 : 0, step * 0.057);
});
