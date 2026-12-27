import { generalModel } from "./generalModel";

export function placeShopkeeper(shop: Model, facing: CFrame, id: "machao" | "xiaoqiao", cloth: Color3) {
	const keeper = generalModel(id, cloth);
	keeper.Name = id === "machao" ? "軍械官" : "道具商";
	const root = keeper.FindFirstChild("HumanoidRootPart") as BasePart;
	const hum = keeper.FindFirstChildOfClass("Humanoid")!;
	hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
	root.Anchored = true;
	for (const part of keeper.GetDescendants()) {
		if (part.IsA("BasePart")) part.CanCollide = part.CanTouch = false;
		if (part.IsA("BaseScript")) part.Disabled = true;
	}
	keeper.PivotTo(facing.mul(new CFrame(0, 0, -0.4)));
	const [center, size] = keeper.GetBoundingBox();
	keeper.PivotTo(keeper.GetPivot().add(new Vector3(0, facing.Y + 0.24 + size.Y / 2 - center.Y, 0)));
	keeper.Parent = shop;
	return root;
}
