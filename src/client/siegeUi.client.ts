// Client: the siege line under the target bar (守將剩幾名、剩餘時間) and the stars over beaten generals. The server sets
// SiegeKind / SiegeUntil / SiegeLeft on the invader, the same with Defend on the lord of the city (garrisonService.ts), and tags beaten generals GarrisonDown.
import { outlined, toy, TOY } from "./hudArt";
import { onHudMoved, reportBottom, SIEGE_HEIGHT, siegePlace } from "./hudLayout";
import { clearDizzy, showDizzy } from "./stealHitFx";

const Workspace = game.GetService("Workspace");
const tags = game.GetService("CollectionService");
const player = game.GetService("Players").LocalPlayer;

const gui = new Instance("ScreenGui");
gui.Name = "SiegeUi";
gui.ResetOnSpawn = false;
gui.DisplayOrder = 26;
gui.Parent = player.WaitForChild("PlayerGui");

const pill = new Instance("Frame");
pill.Name = "Siege";
pill.Visible = false;
pill.Parent = gui;
toy(pill, TOY.red, new UDim(0, 14));
const line = outlined(pill, "", 17, new UDim2(1, -16, 1, -6), UDim2.fromOffset(8, 1));

function place(): void {
	const { x, y, w } = siegePlace(gui.AbsoluteSize);
	pill.Position = UDim2.fromOffset(x, y);
	pill.Size = UDim2.fromOffset(w, SIEGE_HEIGHT);
	reportBottom("siege", pill.Visible ? y + SIEGE_HEIGHT : 0);
}
gui.GetPropertyChangedSignal("AbsoluteSize").Connect(place);
onHudMoved(place);

let running = false;
function refresh(): void {
	if (running) return;
	running = true;
	task.spawn(() => {
		while (true) {
			// Attacking and defending at once: the line shows the own attack, the alarm told about the other.
			const defending = player.GetAttribute("SiegeKind") === undefined;
			const role = defending ? "Defend" : "Siege";
			const kind = player.GetAttribute(`${role}Kind`);
			const ends = player.GetAttribute(`${role}Until`);
			if (kind === undefined || !typeIs(ends, "number")) break;
			const left = math.max(0, math.ceil(ends - Workspace.GetServerTimeNow()));
			line.Text = kind === "fight" ? `${defending ? "守城！" : ""}守將剩 ${player.GetAttribute(`${role}Left`) ?? 0} 名・${left} 秒`
				: `${defending ? "攔住入侵者" : "綁走一位武將"}・${left} 秒`;
			if (!pill.Visible) {
				pill.Visible = true;
				place();
			}
			task.wait(0.2);
		}
		running = false;
		pill.Visible = false;
		place();
	});
}
player.GetAttributeChangedSignal("SiegeKind").Connect(refresh);
player.GetAttributeChangedSignal("DefendKind").Connect(refresh);
refresh();

function down(model: Instance): void {
	const head = model.FindFirstChild("Head");
	// Lying down: the stars sit right over the head.
	if (head?.IsA("BasePart")) showDizzy(model, head, undefined, 1.3);
}
tags.GetInstanceAddedSignal("GarrisonDown").Connect(down);
tags.GetInstanceRemovedSignal("GarrisonDown").Connect(clearDizzy);
for (const model of tags.GetTagged("GarrisonDown")) down(model);
