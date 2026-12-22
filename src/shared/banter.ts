// 武將搞笑罵人台詞。規則：不罵髒話、不拿長相／身材／家人開玩笑，罵得越無厘頭越好；一句最多 22 字（泡泡兩行內）；
// 超過 12 字的句子中間要有標點，泡泡才能在標點後斷行，不會把詞切開。
// 每台用戶端用伺服器時間挑句子（lineAt），所以大家同一刻看到同一句，不必傳網路訊息。
import { RAW_CHARACTERS } from "./combat/data";

/** 標籤加在會說話的武將模型上；屬性說明是誰、什麼心情、從伺服器時間幾秒開始。 */
export const BANTER_TAG = "Banter";
/** wild 在野挑釁；hurt 在野殘血；weak 等著被捕捉；bound 被鎖鏈綁；caught 收服；escaped 掙脫；carried 被偷走一路罵；hit 押送途中挨打。 */
export type Mood = "wild" | "hurt" | "weak" | "bound" | "caught" | "escaped" | "carried" | "hit";

/** 每句間隔與顯示秒數。 */
export const BANTER_TIME: Record<Mood, { every: number; show: number }> = {
	wild: { every: 7, show: 3.6 },
	hurt: { every: 5, show: 3.2 },
	weak: { every: 5, show: 3.8 },
	bound: { every: 60, show: 60 },
	caught: { every: 60, show: 60 },
	escaped: { every: 60, show: 60 },
	carried: { every: 4.6, show: 3.7 },
	hit: { every: 60, show: 1.8 },
};
export const BANTER_MAX_CHARS = 22;

const LINES: Record<string, Record<Mood, string[]>> = {
	zhangfei: {
		wild: ["來單挑！輸的學狗叫！", "俺吼一聲，隔壁班都立正！", "你先打，俺怕你沒玩到！"],
		hurt: ["汪！汪汪！可以停了吧！", "大哥！單挑可以帶人嗎？"],
		weak: ["俺沒輸！地板先動手的！", "俺還能打！打呼！"],
		bound: ["誰綁的？還打蝴蝶結！"],
		caught: ["有八碗飯？那俺自己走！"],
		escaped: ["俺縮小腹了！沒綁住！"],
		carried: ["大哥！有人偷帥哥啊！", "放俺下來！俺要揍你！", "你家有雞腿嗎？", "有雞腿的話，俺可以搬家！", "跑快點！俺大哥追來就沒得吃了！"],
		hit: ["打他啦！俺是貨物！"],
	},
	guanyu: {
		wild: ["關某讓你兩隻手。", "退下，關某的鬍子剛吹好。", "關某數到三。二點五。二點七五……"],
		hurt: ["關某決定用手了。", "稍等，關某要把袖子捲高一點。"],
		weak: ["關某沒跪，鞋帶開了。", "今日之事，誰截圖誰洗馬。"],
		bound: ["鬍子放外面，謝謝。"],
		caught: ["關某跟你走，鬍子還在考慮。"],
		escaped: ["你綁到的是假鬍子。"],
		carried: ["放關某下來，關某自己被偷。", "關某過五關，你走錯三個路口？", "前面有熟人，走小巷。", "低頭！關某的鬍子卡樹上了！"],
		hit: ["打人可以，別打造型！"],
	},
	zhugeliang: {
		wild: ["我已看穿你的下一步。", "別吵，我在跟扇子開會。", "我有三十六計，你有幾條命？"],
		hurt: ["你怎麼不照劇本走？", "扇子說撤退，我同意。"],
		weak: ["這招叫……算了，編不下去。", "打開錦囊，裡面寫著快跑。"],
		bound: ["妙計！誰想的？我想學。"],
		caught: ["從今以後，我負責出主意，你負責出事。"],
		escaped: ["空城計！這次空的是繩子。"],
		carried: ["左轉！右轉！恭喜你迷路了！", "我算過了，你等等會喊救命。", "放我下來，我教你怎麼偷我。", "扇子投票了，兩票反對你。"],
		hit: ["別打！答案快想出來了！"],
	},
	machao: {
		wild: ["先截圖，等我跑起來只剩帥。", "我的馬戴墨鏡，怕被我帥到。", "你盯著我看，馬會吃醋喔！"],
		hurt: ["等一下！剛剛水裡有個帥哥！", "是誰把我的血條剪短了？"],
		weak: ["先扶我起來，這邊光線不好。", "馬呢？牠平常會接住我的啊！"],
		bound: ["等一下，蝴蝶結要朝鏡頭！"],
		caught: ["先說好，我跟馬一人一張床。"],
		escaped: ["掰！我的馬來接帥哥了！"],
		carried: ["你要合照就說，幹嘛整隻帶走？", "放我下來！我的馬在笑！", "往左一點，這邊是我的帥臉。", "等一下，我的瀏海還在原地！"],
		hit: ["完了！全服第二帥了！"],
	},
	zhaoyun: {
		wild: ["我一打十，你去找另外九個。", "我七進七出，因為一直忘記帶鑰匙。", "先讓你三招，第四招我要吃點心。"],
		hurt: ["另外九個不用找了。", "我說讓三招，你剛才那是整套耶！"],
		weak: ["我趴一下，看看有沒有密道。", "我還有一招，舉雙手那招。"],
		bound: ["請問手舉這樣對嗎？"],
		caught: ["好，我去你家。鑰匙給我七把。"],
		escaped: ["第八出！這次記得帶鑰匙了！"],
		carried: ["第一次被偷，需要配合什麼？", "我要自己喊救命，還是你幫我喊？", "我七進七出，頭一次橫著出。", "你累了嗎？換我扛你？"],
		hit: ["不好意思，我是哪一隊的？"],
	},
	xuchu: {
		wild: ["單挑可以，單點要加錢。", "你拿武器，我拿碗，開始！", "我剛吃飽，現在只吃得下兩個你。"],
		hurt: ["暫停！我餓到看到兩隻雞腿了！", "血條能加飯嗎？"],
		weak: ["我沒倒，我在等外送。", "雞腿放地上，你慢慢退後。"],
		bound: ["你綁到我的便當了！"],
		caught: ["有飯吃？早說嘛！我自己走！"],
		escaped: ["我聞到炸雞了！讓開！"],
		carried: ["你家有吃的嗎？沒有就送我回去。", "剛剛那間雞排，倒退三步！", "你跑你的，我吃我的。", "你肩膀有油喔。我的，抱歉。"],
		hit: ["便當！快人工呼吸！"],
	},
	caocao: {
		wild: ["說曹操，曹操到。運費請先付。", "這塊地我的，那朵雲也是我的。", "來人啊！把他的贏換成我的！"],
		hurt: ["哪個人喊我來的？出來！", "來人啊！把血條畫長一點！"],
		weak: ["我沒投降，我在等人喊卡。", "都別扶，我要看看誰最忠心。"],
		bound: ["誰准你把老闆打包的？"],
		caught: ["很好，明天開始你替我上班。"],
		escaped: ["下次別喊我，我會忍不住來！"],
		carried: ["偷我幹嘛？我家還有更好的！", "快喊曹操！看我能不能回去！", "這條路我買了，現在你算闖進我家。", "來人啊！怎麼又是你！"],
		hit: ["扣薪！你最好有在領！"],
	},
	zhenji: {
		wild: ["冰雨來了，珍珠還是椰果？", "再靠近一步，鞋子變溜冰鞋。", "你先擺好姿勢，我要冰起來了。"],
		hurt: ["等一下！冰敷是我的招！", "誰准你把冰打成剉冰的？"],
		weak: ["不准拍！這個角度沒有打光！", "我在擺姿勢，你倒是拍啊！"],
		bound: ["綁架可以，這個配色不行。"],
		caught: ["好吧，你負責撐傘。傘也要好看。"],
		escaped: ["謝謝，再麻煩你把地拖乾淨。"],
		carried: ["你先洗手再偷我好不好！", "走慢點！我的裙子不是拖把！", "前面有水坑，敢踩你就變冰棒。", "把我轉過去，我要看誰在追我。"],
		hit: ["住手！這件只能乾洗！"],
	},
	simayi: {
		wild: ["我忍你很久了，從三分鐘前開始。", "呵呵呵……咳咳，笑太久嗆到了。", "我讓你先打，我先記名字。"],
		hurt: ["很好，這筆我要用紅筆記。", "慢一點！我上一筆還沒寫完！"],
		weak: ["我在裝病，這次裝得特別像。", "別扶我，我想聽你們說我壞話。"],
		bound: ["綁我的也記一筆。"],
		caught: ["呵呵，你中計了。什麼計？我想想。"],
		escaped: ["裝倒這招，我練了四十年！"],
		carried: ["偷我一次，記你一頁。", "你叫什麼名字？我要寫封面。", "走慢點，我的字都在跳舞。", "很好，整本寫完了。你出第二集。"],
		hit: ["第九頁！加三個驚嘆號！"],
	},
	zhangliao: {
		wild: ["遼來了！誰還沒寫功課？", "聽到我的名字，小孩都自動刷牙！", "遼來了！欸，怎麼沒人跑？"],
		hurt: ["遼錯了！先別打！", "遼要回家了！真的！"],
		weak: ["遼……遼先坐一下。", "剛才喊太大聲，遼缺氧了。"],
		bound: ["遼變粽子了！"],
		caught: ["遼跟你走！可以小聲點嗎？"],
		escaped: ["遼來了！遼又走了！"],
		carried: ["遼來了！遼被偷了！遼沒了！", "救命啊！誰幫遼報個到！", "你偷我回家，是要嚇誰寫作業？", "放手！不然半夜每小時喊一次！"],
		hit: ["遼痛了！遼真的痛了！"],
	},
	sunquan: {
		wild: ["開會！第一題，誰去打他？", "我打過老虎！夾娃娃機那種。", "借荊州的，還有三秒可以還喔！"],
		hurt: ["同意停手的舉手！我舉兩隻！", "我宣布，中場休息十年！"],
		weak: ["會議改在地上開。", "剛才誰投繼續打的？"],
		bound: ["手綁起來怎麼表決啦！"],
		caught: ["全票通過！今天只有我出席。"],
		escaped: ["散會！最後一個走的關燈！"],
		carried: ["荊州還沒還，現在連我都借？", "搬走老闆要填單子！單子呢？", "我哥知道你這麼勇嗎？", "開會！今天討論怎麼把我放下來。"],
		hit: ["這一拳誰批准的！"],
	},
	daqiao: {
		wild: ["傳送門開好了，通往你家冰箱。", "你想去哪？我幫你選廁所。", "往前一步，直接到校長室！"],
		hurt: ["按錯了！怎麼把拳頭傳過來了！", "等我開個門，去隔壁補個血。"],
		weak: ["我把自己傳到地板上了，很準吧？", "別催，我在等下一班傳送門。"],
		bound: ["誰把門把也綁起來了？"],
		caught: ["好呀，我把妹妹的零食也傳來。"],
		escaped: ["傳送成功！鞋子晚點到！"],
		carried: ["我會開傳送門耶！你為什麼要用走的？", "偷錯了啦！我妹比較強！", "導航提醒，請把大喬放回原位。", "想走捷徑嗎？出口在我家。"],
		hit: ["門歪了！小心掉進馬桶！"],
	},
	zhouyu: {
		wild: ["你走路的節奏錯了，重來一次。", "東風請假，今天只有電風扇。", "聽我彈琴，第一排要自備耳塞。"],
		hurt: ["說好一人一下，你怎麼打鼓啊？", "停！剛才那段太快了！"],
		weak: ["我沒倒，這是歌曲的休止符。", "既生瑜，何生這顆石頭絆我！"],
		bound: ["別動！這鏈子的聲音還不錯。"],
		caught: ["好，但你洗澡不准唱歌。"],
		escaped: ["謝謝大家！沒有安可！"],
		carried: ["是不是諸葛亮派你來的？", "左腳！右腳！你有兩隻左腳嗎？", "我要寫一首歌罵你！還有副歌！", "副歌只有兩個字，放手！放手！"],
		hit: ["搶拍了！下一拍才打！"],
	},
	xiaoqiao: {
		wild: ["我數到三就生氣！一、二、二、二……", "這朵花比你會打架，信不信？", "我要把你吹到下星期一！"],
		hurt: ["暫停！我還沒數到三耶！", "你等著！我去叫我姊！"],
		weak: ["不算！剛剛花瓣飛進眼睛！", "先說好，誰哭誰就贏喔。"],
		bound: ["打蝴蝶結！我教你！"],
		caught: ["那你要買棉花糖！兩支！我都要！"],
		escaped: ["啦啦啦！抓到的是我的鞋！"],
		carried: ["我要尖叫囉！啊！好，叫完了。", "還有多久到？還有多久？到了沒？", "我姊說不能跟陌生人走。你叫什麼？", "你再不放手，我就一直問為什麼。"],
		hit: ["我要跟全班說！"],
	},
	sunce: {
		wild: ["開船囉！咦，水呢？", "上船要買票，瞪我要加價！", "來單挑！輸的當船槳！"],
		hurt: ["先別打！我不想當船槳！", "救生圈呢？陸地上也能用吧？"],
		weak: ["船沒沉，只是在練習潛水。", "我第一次在岸上暈船。"],
		bound: ["這個結不行，船會飄走。"],
		caught: ["好！從今天起你負責划船！"],
		escaped: ["開船啦！船票不退喔！"],
		carried: ["船長被偷了！船自己想辦法！", "你跑快點！後面那個超兇！", "我不暈船，我暈你！", "再不放我下來，我就唱划船歌囉！"],
		hit: ["漏水了！快拿膠帶！"],
	},
};

/** 尚未寫專屬台詞時的備用句。 */
const HURT = [
	"等等！我還沒存檔！",
	"暫停！我要換一雙比較會贏的鞋！",
	"你是不是有偷吃菠菜？",
	"剛剛那下不算，我在眨眼睛！",
	"我的血條一定是印錯了！",
	"好痛！我要跟客服反應！",
];
const BOUND = ["喂！這鏈子有洗過嗎！", "不要搔癢！犯規犯規！", "太緊了！我午餐要跑出來了！", "我是武將，不是粽子！"];

function pool(charId: string, mood: Mood): string[] {
	// 之後新增、還沒寫台詞的武將先講共用句。
	const own = LINES[charId] as Record<Mood, string[]> | undefined;
	if (own !== undefined) return own[mood];
	return mood === "bound" ? BOUND : HURT;
}

/** 開始後 age 秒該講的句子；停頓時是 undefined。同一輪全部講完才會重複，第一句由 seed 決定。 */
export function lineAt(charId: string, mood: Mood, age: number, seed: number): string | undefined {
	const { every, show } = BANTER_TIME[mood];
	if (age < 0 || age % every >= show) return undefined;
	const lines = pool(charId, mood);
	return lines[(math.floor(age / every) + math.floor(seed)) % lines.size()];
}

/** 每位武將都有台詞、每句長度合格、輪播不連續重複。回傳錯誤清單。 */
export function selfTestBanter(): string[] {
	const fails: string[] = [];
	const moods: Mood[] = ["wild", "hurt", "weak", "bound", "caught", "escaped", "carried", "hit"];
	for (const def of RAW_CHARACTERS) {
		if ((LINES[def.id] as unknown) === undefined) {
			fails.push(`${def.id} 沒有台詞`);
			continue;
		}
		for (const mood of moods) {
			for (const line of pool(def.id, mood)) {
				const [size] = utf8.len(line);
				if (!typeIs(size, "number") || size === 0 || size > BANTER_MAX_CHARS) fails.push(`${def.id}/${mood} 長度 ${line}`);
			}
		}
		const every = BANTER_TIME.carried.every;
		for (let i = 0; i < 6; i++) {
			if (lineAt(def.id, "carried", i * every + 0.1, 7) === lineAt(def.id, "carried", (i + 1) * every + 0.1, 7)) fails.push(`${def.id} 連續重複`);
		}
	}
	if (lineAt("zhangfei", "carried", BANTER_TIME.carried.show + 0.1, 0) !== undefined) fails.push("停頓時不該說話");
	return fails;
}

/** 讓模型開始用某種心情說話。伺服器和用戶端都能用；重複呼叫會換心情並重新計時。 */
export function setBanter(model: Model, charId: string, mood: Mood): void {
	model.SetAttribute("BanterChar", charId);
	model.SetAttribute("BanterMood", mood);
	model.SetAttribute("BanterAt", game.GetService("Workspace").GetServerTimeNow());
	model.AddTag(BANTER_TAG);
}
