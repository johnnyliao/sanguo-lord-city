import { play as cue } from "./sfx";
// Client: teleport pads (傳送陣). E on a pad opens its destination panel. The server answers with the entries and their live
// status lines; the panel asks again every POLL_SECONDS while it is open. It closes on 關閉, after a choice, when the player
// walks off the pad (past radius + PAD_MENU_SLACK), or when the server answers with no entries. Refusals and cancelled
// channels arrive as a toast line. Client-side animation of the pad decoration (the server only builds the parts): the rune
// segments (CollectionService tag TeleportPadSpin) turn slowly around the pad, and the pad lights (tag TeleportPadLight) pulse
// between brightness 2 and 4 over PULSE_SECONDS.
import { WILD_ZONES } from "shared/mapLayout";
import { getTeleportRemotes, PAD_MENU_SLACK, type TeleportEntry } from "shared/teleportNet";
import { button, frame, text } from "./ui";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const CollectionService = game.GetService("CollectionService");

const player = Players.LocalPlayer;
const remotes = getTeleportRemotes();

const SPIN_RATE = 0.35;
const PULSE_SECONDS = 2;
const POLL_SECONDS = 1;
const WATCH_SECONDS = 0.2;
const TOAST_SECONDS = 2.2;
const PROMPT_TAG = "TeleportPrompt";
const SPIN_TAG = "TeleportPadSpin";
const LIGHT_TAG = "TeleportPadLight";
const PANEL_WIDTH = 340;
const ROW_HEIGHT = 58;
const TITLE_HEIGHT = 44;
const CLOSE_HEIGHT = 52;

const PANEL_COLOR = Color3.fromRGB(26, 24, 32);
const ROW_COLOR = Color3.fromRGB(52, 48, 60);
const GOLD_TEXT = Color3.fromRGB(255, 214, 120);
const STATUS_TEXT = Color3.fromRGB(190, 230, 255);
const CLOSE_COLOR = Color3.fromRGB(110, 60, 60);

const gui = new Instance("ScreenGui");
gui.Name = "TeleportUi";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 27;
gui.Parent = player.WaitForChild("PlayerGui");

const toastGui = new Instance("ScreenGui");
toastGui.Name = "TeleportToast";
toastGui.ResetOnSpawn = false;
toastGui.DisplayOrder = 29;
toastGui.Parent = player.WaitForChild("PlayerGui");

function inTutorial(): boolean {
	return player.GetAttribute("InTutorial") === true;
}

// ---------- decoration animation (client side) ----------

RunService.RenderStepped.Connect(() => {
	const now = os.clock();
	for (const inst of CollectionService.GetTagged(SPIN_TAG)) {
		const part = inst as BasePart;
		const center = part.GetAttribute("SpinCenter") as Vector3 | undefined;
		const radius = part.GetAttribute("SpinRadius") as number | undefined;
		const start = part.GetAttribute("SpinAngle") as number | undefined;
		if (center === undefined || radius === undefined || start === undefined) continue;
		const a = start + now * SPIN_RATE;
		part.CFrame = new CFrame(center.X + math.cos(a) * radius, center.Y, center.Z + math.sin(a) * radius).mul(CFrame.Angles(0, -a, 0));
	}
	const brightness = 3 + math.sin((now * math.pi * 2) / PULSE_SECONDS);
	for (const inst of CollectionService.GetTagged(LIGHT_TAG)) {
		const light = inst as PointLight;
		light.Brightness = brightness;
	}
});

// ---------- toast ----------

let toast: TextLabel | undefined;

function showToast(line: string): void {
	toast?.Destroy();
	const label = text(toastGui, line, UDim2.fromOffset(340, 40), UDim2.fromScale(0.5, 0.2), new Vector2(0.5, 0.5));
	label.BackgroundColor3 = PANEL_COLOR;
	label.BackgroundTransparency = 0.2;
	toast = label;
	task.delay(TOAST_SECONDS, () => {
		if (toast === label) toast = undefined;
		label.Destroy();
	});
}

remotes.Toast.OnClientEvent.Connect((line: string) => { cue("knock"); showToast(line); });

// ---------- panel ----------

let generation = 0;
let openPadId: string | undefined;
let openRadius = 0;
let panel: Frame | undefined;
let rowIds: string[] = [];
let rowStatus: TextLabel[] = [];

function closePanel(): void {
	generation++;
	openPadId = undefined;
	panel?.Destroy();
	panel = undefined;
	rowIds = [];
	rowStatus = [];
}

function titleOf(padId: string): string {
	if (padId === "market") return "傳送陣 · 中央市集";
	const zone = WILD_ZONES.find((z) => z.id === padId);
	return zone !== undefined ? `傳送陣 · ${zone.name}` : "傳送陣";
}

function buildPanel(padId: string, entries: TeleportEntry[]): void {
	panel?.Destroy();
	rowIds = [];
	rowStatus = [];
	const contentHeight = entries.size() * ROW_HEIGHT;
	const height = TITLE_HEIGHT + contentHeight + CLOSE_HEIGHT;
	const root = frame(gui, UDim2.fromOffset(PANEL_WIDTH, height), UDim2.fromScale(0.98, 0.5), PANEL_COLOR, 0.08);
	root.Name = "TeleportPanel";
	root.AnchorPoint = new Vector2(1, 0.5);
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0.05, 0);
	corner.Parent = root;
	panel = root;

	const title = text(root, titleOf(padId), UDim2.fromOffset(PANEL_WIDTH - 24, 30), UDim2.fromOffset(12, 8));
	title.TextColor3 = GOLD_TEXT;

	// Keep the title and close control fixed. Only destinations scroll on short screens.
	const list = new Instance("ScrollingFrame");
	list.Name = "Destinations";
	list.BackgroundTransparency = 1;
	list.BorderSizePixel = 0;
	list.Position = UDim2.fromOffset(0, TITLE_HEIGHT);
	list.Size = new UDim2(1, 0, 1, -TITLE_HEIGHT - CLOSE_HEIGHT);
	list.CanvasSize = UDim2.fromOffset(0, contentHeight);
	list.ScrollingDirection = Enum.ScrollingDirection.Y;
	list.ScrollBarThickness = 6;
	list.Parent = root;
	const scale = new Instance("UIScale");
	scale.Parent = root;
	const resize = () => {
		const size = gui.AbsoluteSize;
		const factor = math.min(1, (size.X * 0.96) / PANEL_WIDTH);
		if (factor <= 0) return;
		scale.Scale = factor;
		root.Size = UDim2.fromOffset(PANEL_WIDTH, math.min(height, math.max(TITLE_HEIGHT + ROW_HEIGHT + CLOSE_HEIGHT, (size.Y - 12) / factor)));
	};
	resize();
	const changed = gui.GetPropertyChangedSignal("AbsoluteSize").Connect(resize);
	root.Destroying.Once(() => changed.Disconnect());

	for (let i = 0; i < entries.size(); i++) {
		const entry = entries[i];
		const id = entry.id;
		const y = i * ROW_HEIGHT;
		const row = button(list, "", UDim2.fromOffset(PANEL_WIDTH - 24, ROW_HEIGHT - 6), UDim2.fromOffset(12, y), ROW_COLOR);
		row.Name = id;
		const label = text(row, entry.label, UDim2.fromOffset(PANEL_WIDTH - 44, 24), UDim2.fromOffset(12, 4));
		label.TextXAlignment = Enum.TextXAlignment.Left;
		const status = text(row, entry.status, UDim2.fromOffset(PANEL_WIDTH - 44, 16), UDim2.fromOffset(12, ROW_HEIGHT - 26));
		status.Font = Enum.Font.Gotham;
		status.TextColor3 = STATUS_TEXT;
		status.TextXAlignment = Enum.TextXAlignment.Left;
		rowIds.push(id);
		rowStatus.push(status);
		row.Activated.Connect(() => {
			cue("click");
			remotes.Go.FireServer(padId, id);
			closePanel();
		});
	}

	const close = button(root, "關閉", UDim2.fromOffset(120, 44), new UDim2(0.5, -60, 1, -CLOSE_HEIGHT), CLOSE_COLOR);
	close.Name = "CloseButton";
	close.Activated.Connect(() => closePanel());
}

function showEntries(padId: string, entries: TeleportEntry[]): void {
	let same = panel !== undefined && entries.size() === rowIds.size();
	if (same) {
		for (let i = 0; i < entries.size(); i++) {
			if (entries[i].id !== rowIds[i]) same = false;
		}
	}
	if (same) {
		for (let i = 0; i < entries.size(); i++) rowStatus[i].Text = entries[i].status;
		return;
	}
	buildPanel(padId, entries);
}

function flatDistance(a: Vector3, b: Vector3): number {
	return new Vector3(a.X - b.X, 0, a.Z - b.Z).Magnitude;
}

/** Opens the panel of the pad whose glow disc is `base`, then keeps asking for its menu while the player stays on it. */
function openPad(base: BasePart, padId: string, radius: number): void {
	closePanel();
	openPadId = padId;
	openRadius = radius;
	generation++;
	const mine = generation;
	task.spawn(() => {
		let lastPoll = -100;
		while (generation === mine) {
			const root = player.Character?.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
			if (root === undefined || flatDistance(root.Position, base.Position) > openRadius + PAD_MENU_SLACK) {
				closePanel();
				return;
			}
			const now = os.clock();
			if (now - lastPoll >= POLL_SECONDS) {
				lastPoll = now;
				remotes.RequestMenu.FireServer(padId);
			}
			task.wait(WATCH_SECONDS);
		}
	});
}

remotes.Menu.OnClientEvent.Connect((padId: string, entries: TeleportEntry[]) => {
	if (padId !== openPadId) return;
	if (entries.size() === 0) {
		closePanel();
		return;
	}
	showEntries(padId, entries);
});

// ---------- prompts ----------

function syncPrompts(): void {
	const on = !inTutorial();
	for (const inst of CollectionService.GetTagged(PROMPT_TAG)) {
		const prompt = inst as ProximityPrompt;
		prompt.Enabled = on;
	}
}

function hookPrompt(prompt: ProximityPrompt): void {
	prompt.Enabled = !inTutorial();
	prompt.Triggered.Connect(() => {
		const base = prompt.Parent as BasePart | undefined;
		if (base === undefined || inTutorial()) return;
		const padId = base.GetAttribute("PadId") as string | undefined;
		const radius = base.GetAttribute("PadRadius") as number | undefined;
		if (padId === undefined || radius === undefined) return;
		openPad(base, padId, radius);
	});
}

CollectionService.GetInstanceAddedSignal(PROMPT_TAG).Connect((inst) => hookPrompt(inst as ProximityPrompt));
for (const inst of CollectionService.GetTagged(PROMPT_TAG)) hookPrompt(inst as ProximityPrompt);
player.GetAttributeChangedSignal("InTutorial").Connect(() => {
	syncPrompts();
	if (inTutorial()) closePanel();
});
