// [TEST ONLY test/spear-3way-compare] Phone-friendly button that cycles the spear basic attack set:
// 槍：飛龍Main (origin/main) -> 槍：PR#42 (50f58ea) -> 槍：V6 (382f3ba). Shown everywhere, Studio or not.
// Place: top centre, right under the top-centre HUD stack (target bar, siege line, notice line), which hudLayout reports.
import { getFieldRemotes } from "shared/fieldNet";
import { nextSpearTestMode, SPEAR_TEST_LABELS } from "shared/spearTestMode";
import { localSpearTestMode, onSpearTestModeChanged, setLocalSpearTestMode } from "./spearTestClient";
import { noticePlace, onHudMoved, targetPlace, SIEGE_HEIGHT } from "./hudLayout";

const Players = game.GetService("Players");
const UserInputService = game.GetService("UserInputService");
const player = Players.LocalPlayer;
const remotes = getFieldRemotes();

const ACCENT = {
	main: Color3.fromRGB(255, 214, 92),
	pr42: Color3.fromRGB(110, 226, 255),
	v6: Color3.fromRGB(255, 128, 196),
};

const gui = new Instance("ScreenGui");
gui.Name = "SpearTestModeToggle";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 45; // above the HUD (5..30), below panels and dialogs (60+)
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;

const button = new Instance("TextButton");
button.Name = "Cycle";
button.AnchorPoint = new Vector2(0.5, 0);
button.Size = UDim2.fromOffset(146, 40);
button.BackgroundColor3 = Color3.fromRGB(18, 22, 34);
button.BackgroundTransparency = 0.25;
button.AutoButtonColor = true;
button.Font = Enum.Font.GothamBold;
button.TextSize = 20;
button.TextStrokeTransparency = 0.4;
button.Parent = gui;
new Instance("UICorner", button).CornerRadius = new UDim(0, 10);
const stroke = new Instance("UIStroke", button);
stroke.Thickness = 2;
stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;

const paint = () => {
	const mode = localSpearTestMode();
	button.Text = SPEAR_TEST_LABELS[mode];
	button.TextColor3 = ACCENT[mode];
	stroke.Color = ACCENT[mode];
};

const place = () => {
	const size = gui.AbsoluteSize;
	if (size.X <= 0 || size.Y <= 0) return;
	// Bottom of the top-centre stack: the notice line, or the target bar / siege line when the notice is elsewhere.
	const notice = noticePlace(size, UserInputService.TouchEnabled, false);
	const spot = targetPlace(size);
	let bottom = notice.y + notice.h;
	if (notice.low) bottom = math.max(bottom, spot.y + 60 + 4 + SIEGE_HEIGHT);
	const y = math.min(bottom + 8, math.max(8, size.Y - 48));
	// Stay inside the free strip between the left lord column and the right wallet.
	const half = 73;
	const x = math.clamp(size.X / 2, spot.x + half, math.max(spot.x + half, spot.x + spot.w - half));
	button.Position = UDim2.fromOffset(x, y);
};

button.Activated.Connect(() => {
	const mode = nextSpearTestMode(localSpearTestMode());
	setLocalSpearTestMode(mode);
	remotes.SetSpearTestMode.FireServer(mode);
});

onSpearTestModeChanged(paint);
onHudMoved(place);
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(place);
paint();
gui.Parent = player.WaitForChild("PlayerGui");
place();
