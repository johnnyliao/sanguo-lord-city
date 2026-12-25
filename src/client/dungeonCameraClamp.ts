// 客戶端：副本內的鏡頭不得穿出圍牆、越過牆頂或沉到地板下。
// 依玩家當前 DungeonId 讀取對應副本的場地原點、間距、半徑與牆高，用八角柱體解析幾何把鏡頭拉回牆內。
import { DEFAULT_DUNGEON_ID, dungeonArenaCentre, getDungeonDef, type DungeonDef } from "shared/dungeons";
import { DUNGEON_ID, IN_DUNGEON } from "shared/dungeonNet";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const player = Players.LocalPlayer;
const DEFAULT_DEF = getDungeonDef(DEFAULT_DUNGEON_ID);

/** 鏡頭離牆內面、牆頂與地板至少保留的距離，避免近裁面切進牆裡。 */
const WALL_MARGIN = 1.5;
const TOP_MARGIN = 2;
const FLOOR_MARGIN = 1;
/** 角色離場地中心超過這個水平距離，視為不在任何副本場地內，不處理。 */
const ARENA_SLACK = 12;

/** 八面牆的外法線（水平），與 dungeon.server.ts buildArena 的 face 旋轉一致。 */
const NORMALS: Vector3[] = [];
for (let i = 0; i < 8; i++) {
	const a = (i * math.pi) / 4;
	NORMALS.push(new Vector3(-math.sin(a), 0, -math.cos(a)));
}

function arenaOf(pos: Vector3, def: DungeonDef): Vector3 | undefined {
	const maxR = def.arena.radius + ARENA_SLACK;
	const maxH = def.arena.wallHeight + 20;
	for (let i = 0; i < def.arena.maxConcurrentRuns; i++) {
		const c = dungeonArenaCentre(def, i);
		const dx = pos.X - c.X;
		const dz = pos.Z - c.Z;
		if (dx * dx + dz * dz <= maxR * maxR && math.abs(pos.Y - c.Y) < maxH) return c;
	}
	return undefined;
}

/** 點是否在（內縮 margin 後的）場地柱體內。 */
function inside(p: Vector3, c: Vector3, margin: number, radius: number, wallHeight: number): boolean {
	if (p.Y > c.Y + wallHeight - TOP_MARGIN || p.Y < c.Y + FLOOR_MARGIN) return false;
	const limit = radius - margin;
	for (const n of NORMALS) {
		if ((p.X - c.X) * n.X + (p.Z - c.Z) * n.Z > limit) return false;
	}
	return true;
}

/**
 * 從 anchor（角色）往鏡頭位置走，回傳線段離開內縮柱體前的最後位置。
 * anchor 本身若不在內縮範圍內（角色貼牆），改用較小的內縮，至少保證在牆內。
 */
export function clampToArena(
	anchor: Vector3,
	camPos: Vector3,
	c: Vector3,
	radius = DEFAULT_DEF.arena.radius,
	wallHeight = DEFAULT_DEF.arena.wallHeight,
): Vector3 {
	let margin = WALL_MARGIN;
	if (!inside(anchor, c, margin, radius, wallHeight)) margin = 0.3;
	if (inside(camPos, c, margin, radius, wallHeight)) return camPos;
	const d = camPos.sub(anchor);
	let tMax = 1;
	const limit = radius - margin;
	for (const n of NORMALS) {
		const s = (anchor.X - c.X) * n.X + (anchor.Z - c.Z) * n.Z;
		const dd = d.X * n.X + d.Z * n.Z;
		if (dd > 1e-4) tMax = math.min(tMax, (limit - s) / dd);
	}
	const top = c.Y + wallHeight - TOP_MARGIN;
	const bottom = c.Y + FLOOR_MARGIN;
	if (d.Y > 1e-4) tMax = math.min(tMax, (top - anchor.Y) / d.Y);
	if (d.Y < -1e-4) tMax = math.min(tMax, (bottom - anchor.Y) / d.Y);
	tMax = math.clamp(tMax, 0, 1);
	const p = anchor.add(d.mul(tMax));
	return inside(p, c, margin, radius, wallHeight) || tMax > 0 ? p : anchor;
}

/** 副本中把鏡頭 CFrame 拉回場內；不在副本或沒移動時原樣回傳。保留鏡頭朝向。 */
export function clampDungeonCamera(cameraCFrame: CFrame, anchor: Vector3): CFrame {
	if (player.GetAttribute(IN_DUNGEON) !== true) return cameraCFrame;
	const def = getDungeonDef(player.GetAttribute(DUNGEON_ID));
	const c = arenaOf(anchor, def);
	if (!c) return cameraCFrame;
	const pos = cameraCFrame.Position;
	const fixed = clampToArena(anchor, pos, c, def.arena.radius, def.arena.wallHeight);
	if (fixed === pos) return cameraCFrame;
	return cameraCFrame.add(fixed.sub(pos));
}

function anchorOf(): Vector3 | undefined {
	const ch = player.Character;
	const head = ch?.FindFirstChild("Head");
	if (head?.IsA("BasePart")) return head.Position;
	const root = ch?.FindFirstChild("HumanoidRootPart");
	return root?.IsA("BasePart") ? root.Position : undefined;
}

// 在所有鏡頭效果（受擊震動、光束、長槍震動、鎖定鏡頭、交還鏡頭）之後最後夾一次。
RunService.BindToRenderStep("DungeonCameraClamp", Enum.RenderPriority.Camera.Value + 4, () => {
	if (player.GetAttribute(IN_DUNGEON) !== true) return;
	if (player.GetAttribute("Capturing") === true || Workspace.GetAttribute("LookPreviewActive") === true) return;
	const camera = Workspace.CurrentCamera;
	const anchor = anchorOf();
	if (!camera || !anchor) return;
	camera.CFrame = clampDungeonCamera(camera.CFrame, anchor);
});
