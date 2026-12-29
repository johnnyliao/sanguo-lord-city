# 工具：關鍵姿勢、產生、檢查、預覽

工具都在 `tools/spear-tune/`，在專案根目錄執行。產生和檢查只需要 Node；預覽圖需要 Python 和 Pillow（`python3 -m pip install pillow`）。Mac 上把 `python` 換成 `python3`。以下 `$T` 是暫存資料夾。

這套工具是**雙手握長槍**專用。劍和扇的握法、武器長度不同，可以沿用流程和檢查想法，但要另寫握持的部分，先跟使用者說。

## 關鍵姿勢表

在 `longdan.mjs` 上半部。每列第一個數字是格數（30 格 = 1 秒），中間由程式補成平滑曲線。角度用度，正的 yaw 向右、正的 pitch 向前彎；距離用 stud，順序是右、上、前。

| 表 | 每列內容 |
|---|---|
| `PELVIS` | 格, 右, 上, 前, 轉向, 前彎。`上` 是相對站直，-0.45 是待機微蹲，-1.0 是弓步 |
| `CHEST` | 格, 轉向, 前彎, 側傾。跟骨盆差太多，腰會扭斷 |
| `SHAFT` | 格, 槍的方向, 仰角, 刃的滾轉, 握點位移。仰角正的是槍尖朝上 |
| `FIST` | 格, 右, 上, 前。右手（後手）相對兩肩中點 |
| `SPAN` | 格, 兩手距離。雙手握槍約 1.6～2.1 |
| `LEFT` / `RIGHT` | 格, 右, 離地高, 前, 腳尖方向, 腳跟抬起 |
| `LEAN`（可省） | 格, 全身連槍一起前傾，做斜向迴旋用 |

轉圈時角度一路累加（-360、-720），不要寫回 0，否則會倒轉回來。

手肘、手腕、膝蓋由程式算。右手掌心朝下、左手掌心朝上，兩手拇指朝槍尖，後手略低於前手，這是使用者定案的握法。

## 做新的一套

現有的 `--charge` 就是範例：`chargeSet()` 回傳另一組表，用同一套計算。新招照樣加一個函式和參數，不要改到已定案的表。改完要重新產生龍膽三個檔並比對，確認沒有變：

```sh
node tools/spear-tune/longdan.mjs --out $T/a.ts
node tools/spear-tune/longdan.mjs --charge 1 --out $T/b.ts
node tools/spear-tune/longdan.mjs --charge 2 --out $T/c.ts
git diff --no-index --ignore-space-at-eol $T/a.ts src/client/longdanClip.ts      # 應該沒有輸出
git diff --no-index --ignore-space-at-eol $T/b.ts src/client/longdanCharge1Clip.ts
git diff --no-index --ignore-space-at-eol $T/c.ts src/client/longdanCharge2Clip.ts
```

不加 `--out` 會直接覆蓋 `src/client/` 的檔案。

## 檢查

```sh
node tools/spear-tune/longdan.mjs --out $T/a.ts      # 順便印出手腳構不構得到
sh tools/spear-tune/check.sh $T/a.ts 112             # 112 是最後一格；蓄力一階 58、二階 96
```

| 輸出 | 正常 | 不正常時 |
|---|---|---|
| `arm short` | 0 | 手構不到槍：槍拿近一點，或縮小兩手距離 |
| `leg short` | 約 0.05 以內 | 踏太遠或骨盆太高 |
| `gap` | 0 | 前手離開槍桿 |
| `through head` / `through chest` | `never` | 槍穿過身體：手往前或往旁邊移 |
| 最後一行的關節跳動 | 最大約 35 度 | 單格轉太多會閃一下，看是哪個關節、哪一格。曾因收勢太低，膝蓋跳了 47 度 |

依動作加跑（後面的數字是起訖格）：

| 想確認 | 指令 |
|---|---|
| 掌心和拇指方向 | `palm.mjs 檔案 0 7 14`（列出要看的格） |
| 兩手距離、踏多遠、槍尖伸多遠 | `span.mjs 檔案 2` |
| 轉身是否連續、有沒有倒轉 | `turn.mjs 檔案 41 61` |
| 轉身時混到跑步動畫會不會翻 | `gate.mjs 檔案`（固定看 41～61 格） |
| 上挑、下砸的高度 | `lift.mjs 檔案 61 79` |
| 手有沒有舉過頭 | `overhead.mjs 檔案 84 94` |
| 膝蓋和腳插進地面多少 | `floor.mjs 檔案 0 112` |

`floor.mjs` 在龍膽上本來就會列出很多格，低姿勢時膝蓋最深約 0.7。看有沒有比原本更深，不是看有沒有輸出。

這些數字只抓得到「壞掉」，抓不到「不好看」。

## 預覽

```sh
node tools/spear-tune/dump.mjs $T/a.ts $T/a.json
python tools/spear-tune/gif.py $T/a.json $T/longdan.gif             # 原速，左邊斜後方、右邊側面
python tools/spear-tune/gif.py $T/a.json $T/slow.gif 79 104 3       # 只看 79～104 格，慢 3 倍
python tools/spear-tune/strip.py $T/a.json $T/strip.png 79 84 90 94 # 指定格的姿勢，三個角度
```

出手只有三四格，原速看不清楚時附一張慢速的。

新招的字幕和命中標記用 `--labels labels.json` 給，不然會顯示龍膽的段名：

```json
{ "names": [[0, "1 踏步直刺"], [20, "2 連刺"]], "hits": [7, 27, 33] }
```

給使用者的 GIF 放在使用者打得開的資料夾，不要放進 git。
