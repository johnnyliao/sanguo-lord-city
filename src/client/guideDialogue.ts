import type { Country } from "shared/net";

export const voices = {
	shu: {
		color: Color3.fromRGB(121, 242, 188),
		gate: "出城前按「鎖門」，讓對手吃閉門羹！",
		end: "平安回來了！想換把兵器？去市集的兵器部（石師傅）。",
		chat: [
			["扇子能飛嗎？", "我試過。扇子飛了，我還在原地。"],
			["你真的會借風？", "會呀！昨天借來的風，把我的功課吹上屋頂了。"],
			["走累了嗎？", "我算過了，休息十秒剛好夠我搧九下。一起數？"],
		],
	},
	wei: {
		color: Color3.fromRGB(142, 209, 255),
		gate: "先按「鎖門」，別讓對手趁虛而入。",
		end: "下一計，去市集的兵器部（石師傅）挑兵器。",
		chat: [
			["你在想什麼？", "我在等敵人先出招。其實也在等午餐。"],
			["錦囊能借我嗎？", "當然！只剩餅乾屑的那個，你要嗎？"],
			["你怕誰呀？", "怕你突然說『軍師，今天換你寫功課』。"],
		],
	},
	wu: {
		color: Color3.fromRGB(255, 167, 135),
		gate: "按「鎖門」，別讓對手帶走我的鼓手！",
		end: "凱旋！想換把兵器就去市集的兵器部（石師傅）。",
		chat: [
			["東風來了嗎？", "來啦！剛才把我梳了半天的頭髮吹亂了。"],
			["我能加入樂隊嗎？", "當然！你負責敲鼓。先說好，別拿我的頭盔練習。"],
			["你會游泳嗎？", "會！但我的琴不會，所以我們還是走路吧。"],
		],
	},
};

export function chatLine(country: Country, turn: number) {
	const lines = voices[country].chat;
	return lines[turn % lines.size()];
}
