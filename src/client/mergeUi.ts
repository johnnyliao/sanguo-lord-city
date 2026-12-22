import { play as cue } from "./sfx";
import { goldPerMin } from "shared/city";
import type { Quote } from "shared/merge";
import { mutationDef } from "shared/mutationRules";
import { buildLook } from "./mutationLooks";
import { button, frame, GOLD, text } from "./ui";

const player = game.GetService("Players").LocalPlayer;
const mint = Color3.fromHex("69f2ce");
const ink = Color3.fromHex("0d1d33");
const jade = Color3.fromHex("157c70");
const muted = Color3.fromHex("aac6db");
const off = (x: number, y: number) => UDim2.fromOffset(x, y);
let current: TextButton | undefined;

export function closeMerge() {
	current?.Destroy();
	current = undefined;
}

function avatar(view: ViewportFrame, q: Quote) {
	const gui = player.WaitForChild("PlayerGui");
	const deadline = os.clock() + 6;
	let source = gui.FindFirstChild("MergeAvatar");
	while (view.Parent && os.clock() < deadline &&
		(!source || source.GetAttribute("CharId") !== q.charId || !source.FindFirstChild("RightHand"))) {
		task.wait(0.1);
		source = gui.FindFirstChild("MergeAvatar");
	}
	if (!view.Parent || !source?.IsA("Model") || source.GetAttribute("CharId") !== q.charId) return false;
	const world = new Instance("WorldModel");
	world.Parent = view;
	const model = source.Clone();
	model.Parent = world;
	model.PivotTo(new CFrame());
	const root = model.FindFirstChild("HumanoidRootPart");
	if (!root?.IsA("BasePart")) return false;
	root.Anchored = true;
	const look = buildLook(q.to, model);
	if (!look) return false;
	look.setFull(true);
	look.step(os.clock());
	const camera = new Instance("Camera");
	camera.FieldOfView = 34;
	camera.Parent = view;
	view.CurrentCamera = camera;
	const [center, size] = model.GetBoundingBox();
	const focus = center.Position;
	const distance = math.max(size.Y, size.X * 1.1, size.Z * 1.1) * 2.13;
	let angle = -0.18;
	function pose() {
		camera.CFrame = CFrame.lookAt(focus.add(new Vector3(math.sin(angle), 0.06, -math.cos(angle)).mul(distance)), focus);
	}
	pose();
	const connection = game.GetService("RunService").RenderStepped.Connect(() => {
		angle = 0.65 * math.sin(os.clock() * 0.72);
		pose();
		look.step(os.clock());
	});
	view.Destroying.Connect(() => { connection.Disconnect(); look.destroy(); });
	return true;
}

export function openMerge(area: Frame, uid: string, name: string) {
	closeMerge();
	const overlay = button(area, "", UDim2.fromScale(1, 1), off(0, 0), Color3.fromHex("030a16"));
	overlay.BackgroundTransparency = 0.18;
	overlay.AutoButtonColor = false;
	current = overlay;
	overlay.Name = "MergePreview";
	overlay.ZIndex = 10;
	const box = frame(overlay, off(520, 314), UDim2.fromScale(0.5, 0.5), ink, 0);
	box.AnchorPoint = new Vector2(0.5, 0.5);
	box.Active = true;
	new Instance("UICorner").Parent = box;
	const edge = new Instance("UIStroke");
	edge.Color = GOLD;
	edge.Parent = box;
	const scale = new Instance("UIScale");
	scale.Parent = box;
	function resize() {
		scale.Scale = math.min(1, overlay.AbsoluteSize.X / 532, overlay.AbsoluteSize.Y / 326);
	}
	overlay.GetPropertyChangedSignal("AbsoluteSize").Connect(resize);
	resize();
	function label(s: string, x: number, y: number, w: number, h: number, color = muted) {
		const l = text(box, s, off(w, h), off(x, y));
		l.TextColor3 = color;
		l.TextStrokeTransparency = 1;
		return l;
	}
	const title = label(name + "  ·  異變", 18, 13, 250, 26, GOLD);
	title.TextXAlignment = Enum.TextXAlignment.Left;
	const back = button(box, "返回", off(76, 40), off(432, 7), Color3.fromHex("395675"));
	back.Activated.Connect(closeMerge);
	const backLimit = new Instance("UITextSizeConstraint");
	backLimit.MaxTextSize = 18;
	backLimit.Parent = back;
	const status = label("正在確認材料…", 236, 204, 270, 20);
	const remote = game.GetService("ReplicatedStorage").WaitForChild("CityMerge", 5) as RemoteFunction | undefined;
	if (!remote || !overlay.Parent) { status.Text = "連線中斷，請重新開啟"; return; }
	const [ok, result] = pcall(() => remote.InvokeServer("preview", uid) as unknown);
	if (!overlay.Parent) return;
	if (!ok || !typeIs(result, "table")) { status.Text = ok ? tostring(result) : "預覽失敗，請重試"; return; }
	const q = result as Quote;
	const from = mutationDef(q.from);
	const to = mutationDef(q.to);
	const max = q.from === q.to;
	const badge = to.badge;
	const accent = badge ? Color3.fromRGB(...badge).Lerp(new Color3(1, 1, 1), 0.35) : GOLD;
	const view = new Instance("ViewportFrame");
	view.Name = "NextLook";
	view.Size = off(208, 224);
	view.Position = off(16, 56);
	view.BackgroundColor3 = Color3.fromHex("203750");
	view.Ambient = Color3.fromRGB(182, 185, 198);
	view.LightDirection = new Vector3(0.6, -1, 0.8);
	view.LightColor = Color3.fromRGB(255, 243, 225);
	view.Parent = box;
	new Instance("UICorner").Parent = view;
	const loading = label("載入造型中…", 22, 150, 196, 19);
	const caption = label(to.name + name, 16, 284, 208, 20, accent);
	task.spawn(() => {
		const [loaded, built] = pcall(() => avatar(view, q));
		if (loaded && built) loading.Destroy();
		else if (loading.Parent) loading.Text = "造型暫時無法顯示";
	});
	const pathLabel = label(max ? to.name : from.name + "  →  " + to.name, 236, 57, 270, 27, accent);
	const before = goldPerMin(q.from);
	const after = goldPerMin(q.to);
	const incomeLabel = label(max ? `駐城每分鐘 ${after} 金` : `駐城每分鐘 ${before} → ${after} 金  (+${after - before})`, 236, 94, 270, 22, mint);
	const rarity = { common: "普通", rare: "稀有", legendary: "傳說" }[q.rarity];
	const cost = label(max ? "不需再升級" : `${rarity}碎片  需要 ${q.cost} 片 · 有 ${q.balance} 片`, 236, 130, 270, 20, GOLD);
	const copies = label(q.materials.size() ? `消耗 ${from.name}${name} × ${q.materials.size()}` : "不消耗其他武將", 236, 164, 270, 19);
	status.Text = q.block ?? "成功率 100%";
	status.TextColor3 = q.block ? Color3.fromHex("ffb793") : mint;
	const apply = button(box, q.block ? "返回武將庫" : "進行異變", off(258, 52), off(242, 244), q.block ? Color3.fromHex("395675") : jade);
	apply.Name = "Confirm";
	const limit = new Instance("UITextSizeConstraint");
	limit.MaxTextSize = 22;
	limit.Parent = apply;
	const dismantle = button(box, q.salvageBlock ?? `分解 +${q.salvage} 片`, off(145, 40), off(277, 7), Color3.fromHex(q.salvageBlock ? "475568" : "963f36"));
	const cap = new Instance("UITextSizeConstraint");
	cap.MaxTextSize = 17;
	cap.Parent = dismantle;
	let breaking = false;
	let confirm = false;
	let finished = q.block !== undefined;
	let busy = false;
	dismantle.Activated.Connect(() => {
		if (busy || confirm || q.salvageBlock) return;
		breaking = true;
		finished = false;
		confirm = q.from === "normal" || q.from === "silver";
		dismantle.Visible = false;
		title.Text = "分解武將";
		view.Visible = false;
		loading.Visible = false;
		caption.Text = "將失去此武將";
		label(from.name + name, 16, 123, 208, 36, GOLD);
		label("#" + uid.sub(1, 8), 16, 168, 208, 25);
		pathLabel.Visible = false;
		incomeLabel.Visible = false;
		cost.Text = `獲得 ${q.salvage} 片${rarity}碎片`;
		copies.Text = `目前持有 ${q.balance} 片`;
		status.Text = "分解後無法復原";
		apply.Text = confirm ? "確認分解" : "分解高階武將";
		apply.BackgroundColor3 = Color3.fromHex("963f36");
	});
	apply.Activated.Connect(() => {
		if (busy) return;
		if (finished) { closeMerge(); return; }
		dismantle.Visible = false;
		if (breaking && !confirm) {
			confirm = true;
			apply.Text = "再次確認分解";
			return;
		}
		if (!confirm) {
			confirm = true;
			apply.Text = "確認異變";
			cost.Text = `扣除 ${q.cost} 片${rarity}碎片`;
			status.Text = "異變後無法復原";
			if (q.materials.size()) {
				copies.Text = name + "  " + q.materials.map((id) => id.sub(1, 5)).join("、");
				copies.TextWrapped = true;
				copies.Size = off(270, 46);
				copies.Position = off(236, 154);
			}
			return;
		}
		busy = true;
		apply.Text = breaking ? "分解中…" : "異變中…";
		const [sent, response] = pcall(() => remote.InvokeServer(breaking ? "salvage" : "merge", uid, q.from) as unknown);
		if (!overlay.Parent) return;
		cue(sent && response === "ok" ? "reward" : "knock");
		if (sent && response === "ok" && breaking) {
			title.Text = "分解成功";
			caption.Text = "已分解";
			copies.Text = "";
			status.Text = "碎片已入庫";
		} else if (sent && response === "ok") {
			title.Text = name + "  ·  異變成功！";
			cost.Text = `已使用 ${q.cost} 片${rarity}碎片`;
			copies.Text = "";
			status.Text = "駐城後就能賺金幣";
			caption.Text = "已獲得  " + to.name + name;
			edge.Color = accent;
			edge.Thickness = 6;
			game.GetService("TweenService").Create(edge, new TweenInfo(0.8), { Thickness: 1 }).Play();
		} else status.Text = sent ? tostring(response) : "請回武將庫確認結果";
		apply.Text = "返回武將庫";
		finished = true;
		busy = false;
	});
}
