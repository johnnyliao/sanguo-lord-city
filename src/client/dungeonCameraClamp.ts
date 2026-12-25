// 客戶端：副本內的鏡頭不得穿出圍牆、越過牆頂或沉到地板下。
// 副本浮在 y=200 的空中，牆外是虛空；預設鏡頭拉遠又往下看時會升到牆頂之上，鎖定鏡頭的補間也可能從牆外開始，
// 這時畫面會一瞬間看到副本外面。這裡用場地的八角形柱體（解析幾何，不靠射線）把鏡頭沿「角色 → 鏡頭」線段拉回牆內。
import { ARENA_COUNT, ARENA_RADIUS, ARENA_WALL_HEIGHT, arenaCentre } from "shared/dungeonConfig";
import { IN_DUNGEON } from "shared/dungeonNet";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const Workspace = game.GetService("Workspace");

const player = Players.LocalPlayer;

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

function arenaOf(pos: Vector3): Vector3 | undefined {
	for (let i = 0; i < ARENA_COUNT; i++) {
		const c = arenaCentre(i);
		const dx = pos.X - c.X;
		const dz = pos.Z - c.Z;
		if (dx * dx + dz * dz <= (ARENA_RADIUS + ARENA_SLACK) ** 2 && math.abs(pos.Y - c.Y) < ARENA_WALL_HEIGHT + 20) return c;
	}
	return undefined;
}

/** 點是否在（內縮 margin 後的）場地柱體內。 */
function inside(p: Vector3, c: Vector3, margin: number): boolean {
	if (p.Y > c.Y + ARENA_WALL_HEIGHT - TOP_MARGIN || p.Y < c.Y + FLOOR_MARGIN) return false;
	const limit = ARENA_RADIUS - margin;
	for (const n of NORMALS) {
		if ((p.X - c.X) * n.X + (p.Z - c.Z) * n.Z > limit) return false;
	}
	return true;
}

/**
 * 從 anchor（角色）往鏡頭位置走，回傳線段離開內縮柱體前的最後位置。
 * anchor 本身若不在內縮範圍內（角色貼牆），改用較小的內縮，至少保證在牆內。
 */
export function clampToArena(anchor: Vector3, camPos: Vector3, c: Vector3): Vector3 {
	let margin = WALL_MARGIN;
	if (!inside(anchor, c, margin)) margin = 0.3;
	if (inside(camPos, c, margin)) return camPos;
	const d = camPos.sub(anchor);
	let tMax = 1;
	const limit = ARENA_RADIUS - margin;
	for (const n of NORMALS) {
		const s = (anchor.X - c.X) * n.X + (anchor.Z - c.Z) * n.Z;
		const dd = d.X * n.X + d.Z * n.Z;
		if (dd > 1e-4) tMax = math.min(tMax, (limit - s) / dd);
	}
	const top = c.Y + ARENA_WALL_HEIGHT - TOP_MARGIN;
	const bottom = c.Y + FLOOR_MARGIN;
	if (d.Y > 1e-4) tMax = math.min(tMax, (top - anchor.Y) / d.Y);
	if (d.Y < -1e-4) tMax = math.min(tMax, (bottom - anchor.Y) / d.Y);
	tMax = math.clamp(tMax, 0, 1);
	const p = anchor.add(d.mul(tMax));
	// 角色本身已超出某個面（例如被拉出場外）時，直接停在角色位置。
	return inside(p, c, margin) || tMax > 0 ? p : anchor;
}

/** 副本中把鏡頭 CFrame 拉回場內；不在副本或沒移動時原樣回傳。保留鏡頭朝向。 */
export function clampDungeonCamera(cameraCFrame: CFrame, anchor: Vector3): CFrame {
	if (player.GetAttribute(IN_DUNGEON) !== true) return cameraCFrame;
	const c = arenaOf(anchor);
	if (!c) return cameraCFrame;
	const pos = cameraCFrame.Position;
	const fixed = clampToArena(anchor, pos, c);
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
