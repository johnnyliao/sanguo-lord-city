// 伺服器：閃避。收到 Dodge 後檢查冷卻、存活、搬運中，通過就給 0.32 秒無敵幀（看不見的 ForceField 擋下 TakeDamage），
// 並把閃避方向廣播給其他玩家播殘影。位移由玩家自己的客戶端用 LinearVelocity 做（角色的網路擁有者是玩家本人）。
import { isHolding } from "./profile";
import { DODGE_FIELD_NAME, DODGE_IFRAMES, DODGE_INVULN_ATTR, dodgeCooldownFor, getDodgeRemotes } from "shared/dodgeNet";

const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");

const remotes = getDodgeRemotes();
const lastDodge = new Map<Player, number>();
const tokens = new Map<Model, number>();
/** 網路延遲讓兩次請求的間隔看起來比實際短，留一點容許。 */
const SLACK = 0.15;

function endInvuln(character: Model, token: number) {
	if (tokens.get(character) !== token) return;
	tokens.delete(character);
	character.FindFirstChild(DODGE_FIELD_NAME)?.Destroy();
	character.SetAttribute(DODGE_INVULN_ATTR, undefined);
}

remotes.Dodge.OnServerEvent.Connect((player, dirArg) => {
	const character = player.Character;
	const hum = character?.FindFirstChildOfClass("Humanoid");
	const root = hum?.RootPart;
	if (!character || !hum || !root || hum.Health <= 0) return;
	if (isHolding(player.UserId) || player.GetAttribute("Capturing") === true) return;
	const now = os.clock();
	const last = lastDodge.get(player);
	if (last !== undefined && now - last < dodgeCooldownFor(player) - SLACK) return;
	lastDodge.set(player, now);

	const token = (tokens.get(character) ?? 0) + 1;
	tokens.set(character, token);
	character.FindFirstChild(DODGE_FIELD_NAME)?.Destroy();
	const field = new Instance("ForceField");
	field.Name = DODGE_FIELD_NAME;
	field.Visible = false;
	field.Parent = character;
	character.SetAttribute(DODGE_INVULN_ATTR, Workspace.GetServerTimeNow() + DODGE_IFRAMES);
	task.delay(DODGE_IFRAMES, () => endInvuln(character, token));

	let dir = root.CFrame.LookVector;
	if (typeIs(dirArg, "Vector3") && dirArg.X === dirArg.X && dirArg.Z === dirArg.Z) {
		const flat = new Vector3(dirArg.X, 0, dirArg.Z);
		if (flat.Magnitude > 0.01 && flat.Magnitude < 2) dir = flat;
	}
	for (const other of Players.GetPlayers()) {
		if (other !== player) remotes.DodgeFx.FireClient(other, player.UserId, dir);
	}
});

Players.PlayerRemoving.Connect((player) => lastDodge.delete(player));
