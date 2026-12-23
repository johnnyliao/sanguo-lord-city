// Who a lord can aim at: the rules of the client's aim (fieldAim.ts).

const Workspace = game.GetService("Workspace");
const sight = new RaycastParams();
sight.RespectCanCollide = true;
sight.FilterType = Enum.RaycastFilterType.Exclude;

/** Tutorial and raid enemies belong to one lord only. */
export function ownerAllows(model: Model, userId: number): boolean {
	const owner = model.GetAttribute("TutorialOwner") ?? model.GetAttribute("RaidOwner");
	return owner === undefined || owner === userId;
}

/** No wall between the lord's root and `model` at `pos`. */
export function clearSight(root: BasePart, model: Model, pos: Vector3): boolean {
	sight.CollisionGroup = root.CollisionGroup;
	sight.FilterDescendantsInstances = [root.Parent as Model];
	const wall = Workspace.Raycast(root.Position, pos.sub(root.Position), sight);
	return !wall || wall.Instance.IsDescendantOf(model);
}
