// 張角魔化貼圖：配色跟周瑜那套文官魔化一致（亮紫袍、紫頭巾、發光紫眼）。
// 原圖在 art-src/zhangjiao/demon。他只當 BOSS，沒有銀、金、雷霆三階，所以不放進自動產生的 armorColors／headMaps。
const ContentProvider = game.GetService("ContentProvider");
const shared = game.GetService("ReplicatedStorage").WaitForChild("TS");

/** 衣服與手腳：網格編號 → 魔化貼圖。
 * 實際顯示靠 shared/ZhangjiaoDemonArmor.model.json 的 SurfaceAppearance：純 TextureID 會被 Roblox 合併成一張，貼錯部件。 */
export const zhangjiaoDemonBody = new Map<string, string>([
	["rbxassetid://115785406337256", "rbxassetid://133748841091034"], // LeftFoot
	["rbxassetid://87217177839123", "rbxassetid://111346009051440"], // LeftHand
	["rbxassetid://73326619179234", "rbxassetid://83241973400742"], // LeftLowerArm
	["rbxassetid://130305216710247", "rbxassetid://106887572696086"], // LeftLowerLeg
	["rbxassetid://84256779714695", "rbxassetid://138568145337439"], // LeftUpperArm
	["rbxassetid://119168861085797", "rbxassetid://99030005765258"], // LeftUpperLeg
	["rbxassetid://126063715531945", "rbxassetid://133587934760042"], // LowerTorso
	["rbxassetid://96702005425826", "rbxassetid://110020143902769"], // RightFoot
	["rbxassetid://93142819516819", "rbxassetid://131994939704804"], // RightHand
	["rbxassetid://77585368110228", "rbxassetid://113549789360617"], // RightLowerArm
	["rbxassetid://99721138962248", "rbxassetid://119400517826168"], // RightLowerLeg
	["rbxassetid://82427923593163", "rbxassetid://127596488482432"], // RightUpperArm
	["rbxassetid://74749715516689", "rbxassetid://111295004020488"], // RightUpperLeg
	["rbxassetid://100888464527267", "rbxassetid://98934138858150"], // UpperTorso
]);

/** 頭與竹杖：眼睛、符文已畫在貼圖裡。 */
export const zhangjiaoDemonDetail = new Map<string, string>([
	["rbxassetid://110890941857586", "rbxassetid://100938047898230"], // Head
	["rbxassetid://134767041752262", "rbxassetid://124672044760125"], // Staff
]);

/** 張角一登場就把整套魔化外觀貼在看不見的小零件上，變身時材質已經在顯示卡裡，不會先閃白。 */
export function warmZhangjiaoDemon(model: Model): void {
	if (model.FindFirstChild("DemonWarmup")) return;
	const holder = new Instance("Folder");
	holder.Name = "DemonWarmup";
	holder.Parent = model;
	const root = model.FindFirstChild("HumanoidRootPart");
	const templates = shared.FindFirstChild("ZhangjiaoDemonArmor");
	if (!root?.IsA("BasePart") || !templates) return;
	const looks: Instance[] = [];
	for (const limb of model.GetChildren()) {
		if (!limb.IsA("MeshPart")) continue;
		const template = templates.FindFirstChild("demon_" + limb.MeshId.sub(14));
		const detail = zhangjiaoDemonDetail.get(limb.MeshId);
		if (!template && detail === undefined) continue;
		const speck = limb.Clone();
		speck.ClearAllChildren();
		speck.Name = "Warm" + limb.Name;
		speck.Size = new Vector3(0.05, 0.05, 0.05);
		speck.CanCollide = speck.CanQuery = speck.CanTouch = speck.CastShadow = false;
		speck.Massless = true;
		speck.Anchored = false;
		// 藏在胸口裡面，有真的被畫到才會載入。
		speck.CFrame = root.CFrame;
		if (template) template.Clone().Parent = speck;
		else if (detail !== undefined) speck.TextureID = detail;
		const weld = new Instance("WeldConstraint");
		weld.Part0 = root;
		weld.Part1 = speck;
		weld.Parent = speck;
		speck.Parent = holder;
		looks.push(speck);
	}
	task.spawn(() => pcall(() => ContentProvider.PreloadAsync(looks)));
}
