# 北極狼模型｜完整動畫應用與銜接交接說明

本文件提供給負責將北極狼 GLB 模型整合進網頁、Three.js、React Three Fiber 或其他即時 3D 場景的 agent／工程師。

模型共有 **12 個可選動作**與 **7 個內部過場動畫**。完整動畫銜接不能只靠 `fadeToAction()`：網頁端需要保留狀態層級、途中反向操作、步態相位、腳掌接地修正與 Morph Target，才能重現目前展示頁的自然度。

## 1. 模型版本

- 完整版：`ArcticWolf_v13.glb`
- 手機輕量版：`ArcticWolf_Lite_v13.glb`
- 兩版具有相同的骨架、動畫名稱、Morph Target 與狀態控制方式，可以使用同一套程式。
- 輕量版應在載入前直接選擇，不要先載入完整版後再於執行中刪毛或隨機減少毛量。

## 2. 動畫清單

### 2.1 對外顯示的 12 個動作

| Clip | 中文 | 狀態層級 | 建議播放 | 應用與動作細節 |
| --- | --- | ---: | --- | --- |
| `Stand` | 自然站立 | 0 | Loop | 不是靜止 pose；包含呼吸、重心微移、頭頸與耳朵的低頻細節。所有較安靜的站立動作可由此銜接。 |
| `Walk` | 走路 | 0 | Loop | 四足步行；保留腳掌由後跟／掌墊到趾端的接地與離地角度，胸口、肩胛與前腿應連動。 |
| `Trot` | 小跑 | 0 | Loop | 對角肢體協調的小跑；切換 `Walk`、`Gallop` 時需保留步態相位。 |
| `Gallop` | 快跑 | 0 | Loop | 脊椎伸縮、腰臀連動與腳掌向後翻轉；由起身接入時需提前帶入向前動量。 |
| `Drink` | 喝水 | 0 | Loop | 由站姿低頭飲水；水面、波紋屬網頁特效，不是 GLB 必要幾何。從移動切入時先經 `Stand` 減速。 |
| `Sit` | 坐下 | 1 | Loop | 已完成坐下的循環姿勢；從站姿進入必須先播放 `SitDown`。 |
| `LieDown` | 趴下 | 2 | Loop | 已完全趴下的循環姿勢；站立狀態不可直接淡入，需依序經過 `SitDown`、`LowerToRest`。 |
| `Sleep` | 睡覺 | 2 | Loop | 完全休息與自然閉眼；應先到達趴下狀態，再淡入睡眠，不要用額外平面眼皮蓋住眼球。 |
| `Dig` | 挖土 | 0 | Loop | 交替使用前腳挖土，屬可快速觸發的活動動作；離開時依目標速度交叉淡入 `Stand` 或移動步態。 |
| `Sniff` | 低頭嗅聞 | 0 | Loop | 頭頸降低、鼻端靠近地面；從走跑切入或切回走跑時，經 `Stand` 讓重心過渡。 |
| `LookUp` | 抬頭仰望 | 0 | Loop | 由站姿抬頭觀察；與走跑互切時先經 `Stand`，避免頸部姿勢與步態直接相撞。 |
| `Howl` | 狼嚎 | 1 | Loop | 視為坐姿層級；先坐下、挺胸預備，再抬頭開口。嘴角會朝吻端收合，不需要再疊加 `LookUp`。 |

### 2.2 內部過場動畫

| Clip | 用途 | 播放方式 |
| --- | --- | --- |
| `SitDown` | 從站立依肢體順序坐下 | LoopOnce、完成後停在末幀 |
| `LowerToRest` | 從坐姿開始，左右前腳交替向前踏、降低上半身，最後趴下 | LoopOnce、完成後停在末幀 |
| `RiseSit` | 從坐姿或剛開始趴下的高度起身 | LoopOnce |
| `RiseQuarter` | 從趴下約 25% 的姿勢起身 | LoopOnce |
| `RiseHalf` | 從趴下約 45% 的姿勢起身 | LoopOnce |
| `RiseThreeQuarter` | 從趴下約 65% 的姿勢起身 | LoopOnce |
| `RiseDown` | 從完全趴下的姿勢起身 | LoopOnce |

所有 `SitDown`、`LowerToRest`、`Rise...` 應設定：

```js
action.setLoop(THREE.LoopOnce, 1);
action.clampWhenFinished = true;
```

## 3. 三層狀態結構

不要只記錄目前按鈕名稱，請同時記錄姿勢層級：

| 層級 | 姿勢 | 動作 |
| ---: | --- | --- |
| 0 | 站立／活動 | `Stand`、`Walk`、`Trot`、`Gallop`、`Drink`、`Dig`、`Sniff`、`LookUp` |
| 1 | 坐姿 | `Sit`、`Howl` |
| 2 | 地面休息 | `LieDown`、`Sleep` |

基礎流程：

```text
Level 0
  ↓ SitDown
Level 1
  ↓ LowerToRest
Level 2

Level 2／LowerToRest 任意進度
  ↓ 專用 Rise 動畫
Level 0
```

### 3.1 常用目標的正確路徑

| 目前狀態 | 目標 | 正確路徑 |
| --- | --- | --- |
| 站立／走跑 | `Sit` | 先減速或淡出目前動作 → `SitDown` → `Sit` |
| 站立／走跑 | `Howl` | `SitDown` → `Howl`，保留狼嚎前挺胸預備 |
| 站立 | `LieDown` | `SitDown` → `Sit` 短暫承接 → `LowerToRest` → `LieDown` |
| 站立 | `Sleep` | `SitDown` → `LowerToRest` → `LieDown` → `Sleep` |
| `Sit`／`Howl` | 站立或移動 | `RiseSit` → 目標動作 |
| `LieDown`／`Sleep` | 站立或移動 | `RiseDown` → 目標動作 |
| `LieDown`／`Sleep` | `Sit`／`Howl` | 回到坐姿層級，再淡入目標坐姿動作 |
| `LowerToRest` 途中 | 站立或移動 | 依當前進度混合兩支相鄰 `Rise...` → 目標動作 |
| `SitDown` 途中 | 站立或移動 | 由目前 `SitDown` 時間快速反向退出，再淡入目標 |

## 4. 一般動作銜接優化

### 4.1 Walk／Trot／Gallop 互切要保留步態相位

三個移動循環互切時，不要把目標動畫重設為第 0 秒。請把來源的標準化相位映射到目標 Clip：

```js
const phase = from.time / from.getClip().duration;
to.time = phase * to.getClip().duration;
```

這能降低腳掌突然換腳、左右肢體錯相，以及切換速度時的瞬間滑步。

### 4.2 移動與低頭／仰頭動作

參考控制器在以下互切中插入約 `0.38` 秒的 `Stand`：

- `Walk`／`Trot`／`Gallop` ↔ `Drink`
- `Walk`／`Trot`／`Gallop` ↔ `Sniff`
- `Walk`／`Trot`／`Gallop` ↔ `LookUp`

這個短暫站姿代表減速、重新分配重心，不是讓角色僵住。`Stand` 本身仍有呼吸與微動。

### 4.3 Dig 的反應速度

`Dig` 可直接由站姿快速淡入。若角色正在高速移動，遊戲場景可先做很短的減速再進入 `Dig`；不要讓根節點瞬間停止而造成腳下滑行。

### 4.4 Sit 與 Howl

- `Sit` 與 `Howl` 同屬坐姿層級，可直接柔和互切。
- 從站姿選 `Howl` 時，先完整經過 `SitDown`。
- `Howl` 已包含挺胸預備、頭頸上抬與嘴部變化，不要額外疊加 `LookUp`，否則頸部與下顎會過度旋轉。
- 若狼嚎音效要同步，應在胸腔準備完成、嘴開始張開時觸發，而不是按鈕一點下就立刻播放。

### 4.5 LieDown 與 Sleep

- `LieDown` 是清醒趴姿；`Sleep` 是休息循環，兩者可柔和互切。
- 從其他層級進入 `Sleep` 時，先完成趴下，短暫承接 `LieDown`，再以較長淡入進入 `Sleep`。
- 參考控制器對睡眠淡入使用約 `0.86` 秒，讓眼皮、頭頸與呼吸自然收斂。
- 從 `Sleep` 直接起身時可以有約 `0.20` 秒甦醒反應，但不能強迫使用者等待整個睡眠循環。

### 4.6 重複點選與途中改選

- 重複點選一般動作可從頭重播。
- `LieDown` 在已趴下時再次觸發，可視介面設計回到坐姿；不要誤當作一般重播。
- 起身途中改選 `Stand`、`Walk`、`Trot` 或 `Gallop` 時，保留目前的起身動畫與播放進度，只替換最後接續的目標動作。
- 不要因改選速度而重新開始 `Rise...`，否則會出現身體回彈或腳掌重複踏步。

## 5. 坐下與趴下

### 5.1 坐下

坐下必須由後肢屈曲、骨盆下降、前肢維持支撐的順序完成。不可只把整個身體垂直滑低。

若 `SitDown` 途中切回站立／移動，可用目前已播放時間的約 `45%` 作為快速反向退出時間，再接目標動作。這能快速回應，又不會突然跳回站姿。

### 5.2 趴下

`LowerToRest` 的設計原則：

1. 後腳位置保持穩定。
2. 先由坐姿開始。
3. 前腳左右交替向前踏地，不是兩腳一起滑出去。
4. 每次前腳踏步都同步降低胸口與上半身。
5. 趴到底時，前腳掌與腕關節保持原位，不應在最後一幀向後滑。

站立狀態不可直接淡入 `LieDown`，否則會跳過肢體順序並產生身體滑動。

## 6. 趴下途中立刻起身

### 6.1 核心規則

1. 不要把完整的 `LowerToRest` 倒放當作趴姿到站姿的起身。
2. 使用者在趴下途中選擇站立、走路、小跑或快跑時，不必等待趴下完成。
3. 讀取 `LowerToRest` 當前進度，選擇或混合相鄰的 `Rise...`。
4. 起身動作由後腿蹬地推起身體，前腳交替收回；動作已包含在專用 `Rise...` Clip。
5. 起身末段提前交叉淡入目標動作。

> 備註：由地面休息狀態回到「坐姿層級」時，可以使用對應的回坐流程；但由地面直接回到站立／走跑時，一律使用專用 `Rise...`，不要用 `LowerToRest` 整段倒播代替。

### 6.2 取得趴下進度

```js
const phase =
  lowerAction.time / lowerAction.getClip().duration;
```

進度節點：

```js
const recoveryPoints = [
  { phase: 0.000, clip: "RiseSit" },
  { phase: 0.250, clip: "RiseQuarter" },
  { phase: 0.452, clip: "RiseHalf" },
  { phase: 0.655, clip: "RiseThreeQuarter" },
  { phase: 1.000, clip: "RiseDown" }
];
```

### 6.3 混合相鄰起身動畫

如果 `phase` 位於兩個節點之間，同時播放相鄰的兩支起身動畫：

```js
const weight =
  (phase - lower.phase) /
  (upper.phase - lower.phase);

lowerRiseAction.weight = 1 - weight;
upperRiseAction.weight = weight;
```

兩支起身動畫必須：

- 從同一標準化時間開始。
- 使用相同的實際播放長度／`timeScale`。
- 權重總和維持為 `1`。
- 使用 smoothstep 或等效 easing 淡入，不要線性硬切。

這樣才能從任意趴下深度立即起身，而不發生姿勢跳動。

## 7. 起身接續站立與移動

### 7.1 完全趴下後起身

- 一般起身：`RiseDown` 約 `0.88` 秒。
- 接 `Trot`：可縮短至約 `0.75` 秒。
- 接 `Gallop`：可縮短至約 `0.69` 秒。
- 在結束前約 `0.15` 秒交叉淡入移動動作。

### 7.2 接 Stand

- 起身動畫完整播放約 `0.88` 秒。
- 最後約 `0.05–0.10` 秒淡入 `Stand`。

### 7.3 接 Walk／Trot

- 起身可略微加速。
- 在身體接近站直、前腳完成最後一次收步時提前淡入目標步態。
- 若場景會移動角色，位移速度要由零平滑增加，不要在淡入第一幀直接套用完整速度。

### 7.4 接 Gallop

- 使用約 `0.69` 秒的快速起身。
- 身體尚未完全站直前約 `0.15` 秒開始淡入 `Gallop`。
- 保留後腿推起與向前動量，避免先完全站定再突然奔跑。

## 8. 動畫混合器實作要點

### 8.1 權重與 easing

- 一般跨動作淡入可先使用約 `0.48` 秒。
- 同姿勢或同一動作重入可縮短至約 `0.18` 秒。
- 起身動畫的前段淡入約 `0.09–0.20` 秒。
- 任一時刻所有主要動作的混合權重總和應維持為 `1`。
- 建議使用 smoothstep：`x * x * (3 - 2 * x)`。

### 8.2 Root Transform

- 模型動作以原地播放為基礎。
- 不要在切換 Clip 時重設模型根節點位置或旋轉。
- 若引擎自動啟用 Root Motion，請確認沒有把過場 Clip 的根位移重複套用。
- 展示器目前以地板反向捲動表現走跑；放入真實世界場景時，可改由遊戲控制器移動角色，但位移速度必須跟動畫速度一致。

### 8.3 播放速度

- UI 的全域速度控制應同時影響主要 Clip 與過場 Clip。
- 內部為了接 `Trot`、`Gallop` 而調整 `Rise...` 長度時，請以該 Clip 的 `timeScale` 達成，不要破壞關鍵幀時間。

## 9. Morph Target 與肌肉體積

模型包含 `FoldedThigh` Morph Target，用來修正坐下、趴下、睡覺、狼嚎與起身時的後腿肌肉體積。

請保留 GLB 動畫中的 Morph Target 權重，不要只載入骨架旋轉。若忽略它，後腿膝尖會變銳利、肌肉看起來過薄，或在坐下瞬間穿出表面。

預期行為：

- `SitDown`：隨坐下進度逐漸增加。
- `Sit`、`LieDown`、`Sleep`、`Howl`、`LowerToRest`：維持折疊後腿修正。
- `Rise...`：隨起身進度逐漸釋放。

## 10. 腳掌接地與關節修正

動畫混合會改變腳跟與趾墊的高度，不能只檢查腳掌骨原點。每幀在 `mixer.update()` 後，建議：

1. 分別計算四腳的腳跟與末端趾墊最低點。
2. 若任一點穿過地面，以兩節肢體解算調整上臂／大腿、膝／肘、腕／踝。
3. 保留原本腳掌 pitch，讓腳掌離地時仍能自然向後翻轉。
4. 下一幀動畫更新前先恢復暫存的原始骨骼旋轉，再重新計算接地，避免修正累積。

這層修正用來處理動畫交叉淡入造成的小幅穿地，不應拿來重做步態本身。

## 11. 網頁展示效果與模型動畫的分工

以下是參考展示器的網頁效果，不需要焊進 GLB：

| 效果 | 實作位置 |
| --- | --- |
| 喝水水窪與三圈波紋 | WebGL 場景，依 `Drink` 權重與時間顯示 |
| 身體與四腳柔和接觸陰影 | WebGL 場景，跟隨骨骼世界座標 |
| 走跑時地板捲動 | 網頁展示器；實際遊戲可改為角色世界位移 |
| 不同動作的自動取景 | 相機控制器；喝水、趴下、睡眠時降低鏡頭，仰望與狼嚎時提高鏡頭 |
| 臉部近看 | 相機追蹤 `Skull`／眼部中心，不改模型動畫 |
| 骨架顯示 | 除錯 UI，不屬模型材質 |

## 12. 完整版／輕量版策略

- 兩版共用 19 個 Clip 與完全相同的狀態機。
- 建議在粗指標觸控裝置、窄螢幕、`deviceMemory <= 4` 或 `hardwareConcurrency <= 4` 時預設載入輕量版。
- 輕量版可將目標幀率限制在約 30 FPS，裝置持續過慢時逐級降低 pixel ratio。
- 不要在執行中隨機刪除、重排或抽稀毛髮；這會讓毛流密度忽高忽低、輪廓破碎。
- 若品質要切換，請重新載入對應 GLB，並保留目前動作名稱與標準化播放進度。

## 13. 建議控制器資料結構

```js
const LEVEL = {
  Stand: 0, Walk: 0, Trot: 0, Gallop: 0,
  Drink: 0, Dig: 0, Sniff: 0, LookUp: 0,
  Sit: 1, Howl: 1,
  LieDown: 2, Sleep: 2
};

const TRANSITIONS = {
  sit: "SitDown",
  lower: "LowerToRest",
  rise: [
    "RiseSit",
    "RiseQuarter",
    "RiseHalf",
    "RiseThreeQuarter",
    "RiseDown"
  ]
};
```

控制器至少需要保存：

- `requestedAction`：使用者最新選擇。
- `dominantAction`：當前權重最高的 Clip。
- `currentLevel` 與 `targetLevel`。
- 正在播放的過場 Clip、方向、時間與權重。
- `LowerToRest` 標準化進度。
- 起身混合使用的兩支 `Rise...` 與插值權重。
- 起身結束後要接續的最終動作。

## 14. 完整驗收清單

### 動作路徑

- `Stand` 有呼吸與微動，不是靜態模型。
- 12 個公開動作皆可由任意狀態觸發。
- 站立到坐下不會整體滑動。
- 趴下時四次前腳踏步清楚，後腳位置穩定。
- 完全趴下前，前腳腕關節不會在末段向後移。
- `Sleep` 先經過趴下，不會直接從站姿溶解成睡姿。
- `Howl` 先坐下並挺胸預備，音效時間點正確。

### 途中改選

- `SitDown` 途中選站立／移動可快速退出。
- `LowerToRest` 在 25%、45%、65% 選站立，姿勢不跳動。
- 趴下途中選快跑，不必先完成趴下。
- 起身途中由 `Walk` 改成 `Gallop` 不會重新開始起身。
- 起身接快跑不會先停在完整站姿。

### 身體與接地

- `Walk`、`Trot`、`Gallop` 互切時腳步相位連續。
- 胸口、肩胛、前腿與毛皮不會在混合時分離。
- 腰臀在快跑時沒有突然凹陷。
- 腳掌沒有明顯穿地、馬蹄狀翻折或貼地滑動。
- 後腿 `FoldedThigh` Morph Target 正常播放，膝尖圓滑、不穿模。

### 效能

- 完整版與輕量版動作名稱、順序與狀態結果一致。
- 手機預設載入輕量版，切換動作仍保持流暢。
- 效能不足時只調低幀率／pixel ratio，不在執行中減少毛量。

## 15. 可直接交給其他 agent 的指令

> 請整合 `ArcticWolf_v13.glb` 與 `ArcticWolf_Lite_v13.glb`，保留 12 個公開動作與 7 個內部過場 Clip。請用三層狀態機控制：Level 0 為站立／活動、Level 1 為 `Sit`／`Howl`、Level 2 為 `LieDown`／`Sleep`。站立到趴下必須依序播放 `SitDown`、`LowerToRest`；睡眠前先承接 `LieDown`。`Walk`、`Trot`、`Gallop` 互切時保留標準化步態相位。移動與 `Drink`／`Sniff`／`LookUp` 互切時短暫經過有微動的 `Stand`。使用者在 `LowerToRest` 途中選擇站立或移動時，讀取當前進度，在 `RiseSit`、`RiseQuarter`、`RiseHalf`、`RiseThreeQuarter`、`RiseDown` 之間選擇或混合，並立刻起身；起身途中若改選速度，只替換最終目標，不要重啟起身。接 `Gallop` 時把起身縮短至約 0.69 秒並提前約 0.15 秒淡入。請保留 `FoldedThigh` Morph Target，不要重設 Root Transform；在每幀動畫更新後執行腳跟與趾墊接地修正。手機直接載入 Lite GLB，效能不足時降低 pixel ratio，不要動態刪減毛髮。
