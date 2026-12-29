# 第三方素材授權

## 00GameDevs Energy Blade Flying Slash

https://00gamedevs.com/zh-TW/effects/energy-blade-flying-slash/ 的飛行曲線、角度與五向濺射參數用於 shared 和 client 的 flyingSlash.ts 及 client 的 flyingBurst.ts。適用下方 00GameDevs MIT 授權。

## 00GameDevs Fierce Slash

https://00gamedevs.com/zh-TW/effects/fierce-slash/ 的三連參數與配色用於 shared 和 client 的 fierceSlash.ts。適用下方 00GameDevs MIT 授權。

## 00GameDevs VFX Library

來源：https://github.com/00vchannel/00GameDevs-VFX-Library
用途：fx-upload/lord.burst.sword.png（billowing-airburst）、lord.burst.spear.png（energy-burst）、lord.burst.fan.png（energy-vortex），錄成格子圖並改色。

```
MIT License

Copyright (c) 2026 00GameDevs (@00vchannel)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

## energy-blade-flying-slash（蒼刃連爆）

src/client/swordBarrageFx.ts 與 tools/make-barrage-textures.mjs（及其產出的 art-src/barrage/*.png）移植自 energy-blade-flying-slash，MIT 授權（授權條款同上方 MIT 全文）。

## Thousand Slashes（一瞬千斬）

來源：https://00gamedevs.com/zh-TW/effects/thousand-slashes/（Copyright (c) 2026 00GameDevs (@00vchannel)）
用途：src/client/thousandSlashesFx.ts 與 tools/make-storm-textures.mjs（及其產出的 art-src/storm/*.png）移植自此特效，MIT 授權（授權條款同上方 00GameDevs 的 MIT 全文）。原始碼副本：art-src/thousand-slashes.src.js。

## 00GameDevs Charged Light Cannon

來源：https://00gamedevs.com/zh-TW/effects/charged-beam/（MIT，Copyright (c) 2026 00GameDevs (@00vchannel)；授權全文同上）。
用途：扇必殺「蓄力光炮」（src/client/chargedBeamFx.ts）與貼圖 art-src/beam/*.png（tools/make-beam-textures.mjs）。

## 00GameDevs Ultimate Thunder Lance Array（究極雷槍連鎖陣）

來源：https://00gamedevs.com/zh-TW/effects/five-thunder-lances/（MIT，Copyright (c) 2026 00GameDevs (@00vchannel)；授權全文同上）。
用途：槍必殺（src/client/thunderLancesFx.ts、src/shared/thunderLances.ts）與貼圖 art-src/lance/*.png（tools/make-lance-textures.mjs）。原始碼副本：art-src/five-thunder-lances.src.js。原特效相依 Three.js（MIT，Copyright © 2010-2026 three.js authors），本專案未引入 Three.js。

## 00GameDevs 流光刃影、蒼刃迴斬

來源：https://00gamedevs.com/zh-TW/effects/weapon-smear/ 、https://00gamedevs.com/zh-TW/effects/azure-sweep/（MIT，Copyright (c) 2026 00GameDevs (@00vchannel)；授權全文同上）。
用途：隨行武將普攻的刀光（src/client/companionSwing*）；主公劍普攻的刀光（src/client/swordSmear.ts、tools/make-smear-texture.mjs、art-src/sword-smear.png）移植自流光刃影。原始碼節錄：art-src/weapon-smear.src.js、art-src/azure-sweep.src.js。

## 00GameDevs Energy Tornado

依使用者提供的 Energy Tornado V6（MIT，Copyright (c) 2026 00GameDevs (@00vchannel)，授權全文同上）移植風暴半徑曲線，重製東風電風扇的橫向綠白風暴。見 src/client/eastWindTornado.ts。未引入 Three.js。

## 00GameDevs Energy Sword Wave

劍氣縱橫（src/client/swordFan.ts、swordFanTexture.ts）沿用蒼刃連爆的材質，移植 [Energy Sword Wave](https://00gamedevs.com/zh-TW/effects/energy-sword-wave/) 的扇形角度、刃面曲線及尾流長度公式。來源為 00GameDevs-VFX-Library 2063c05 的 runtime/energySwordWave.js。MIT 授權全文見上方。
