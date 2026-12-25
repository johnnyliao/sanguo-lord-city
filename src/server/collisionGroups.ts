// Server: collision groups for players and the gate groups (gateService.ts).
// Every player character sits in "Players". Tutorial bandits and tutorial generals stay in "Default" (they collide with players).
// The gate groups (gateService.ts) also register here: CityGate* collides with "Players", CityLord* ignores "TutorialGhost".
// Escorted generals (stealService.ts) are in "Escorted": they never collide with players (so they cannot push the thief) and
// pass through the gate walls (gateService.ts). They collide with everything else as usual.
// City props (the plot stands and gate posts, worldMap.ts) are in "CityProps": escorted generals walk through them, players
// still bump into them. Floors stay in "Default", so escorted generals still stand on the ground.
// Roblox allows 32 collision groups in total (Default included): Default + Players + TutorialGhost + Escorted + CityProps
// + 24 gate groups = 29.
const Players = game.GetService("Players");
const PhysicsService = game.GetService("PhysicsService");

export const DEFAULT_GROUP = "Default";
export const PLAYER_GROUP = "Players";
export const TUTORIAL_GHOST_GROUP = "TutorialGhost";
export const ESCORT_GROUP = "Escorted";
export const CITY_PROPS_GROUP = "CityProps";

function ensureGroup(name: string): void {
	if (!PhysicsService.IsCollisionGroupRegistered(name)) PhysicsService.RegisterCollisionGroup(name);
}

export const ENEMY_GROUP = "FieldEnemies";
ensureGroup(ENEMY_GROUP);
ensureGroup(PLAYER_GROUP);
for (const group of [PLAYER_GROUP, ENEMY_GROUP]) PhysicsService.CollisionGroupSetCollidable(ENEMY_GROUP, group, false);
ensureGroup(TUTORIAL_GHOST_GROUP);
ensureGroup(ESCORT_GROUP);
ensureGroup(CITY_PROPS_GROUP);
PhysicsService.CollisionGroupSetCollidable(PLAYER_GROUP, DEFAULT_GROUP, true);
PhysicsService.CollisionGroupSetCollidable(TUTORIAL_GHOST_GROUP, DEFAULT_GROUP, true);
PhysicsService.CollisionGroupSetCollidable(PLAYER_GROUP, TUTORIAL_GHOST_GROUP, false);
PhysicsService.CollisionGroupSetCollidable(ESCORT_GROUP, PLAYER_GROUP, false);
PhysicsService.CollisionGroupSetCollidable(ESCORT_GROUP, CITY_PROPS_GROUP, false);
PhysicsService.CollisionGroupSetCollidable(ESCORT_GROUP, ENEMY_GROUP, false);
PhysicsService.CollisionGroupSetCollidable(PLAYER_GROUP, CITY_PROPS_GROUP, true);

function groupCharacter(character: Model): void {
	for (const d of character.GetDescendants()) {
		if (d.IsA("BasePart")) d.CollisionGroup = PLAYER_GROUP;
	}
	character.DescendantAdded.Connect((d) => {
		if (d.IsA("BasePart")) d.CollisionGroup = PLAYER_GROUP;
	});
}

function watchPlayer(player: Player): void {
	player.CharacterAdded.Connect(groupCharacter);
	if (player.Character !== undefined) groupCharacter(player.Character);
}

Players.PlayerAdded.Connect(watchPlayer);
for (const p of Players.GetPlayers()) watchPlayer(p);
