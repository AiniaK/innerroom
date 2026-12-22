# 花開小羊

源自 Blossom Lamb V31 的靜態收藏版。沿用 innerroom 的全域 THREE（r158），先載入 room.js，再呼叫下方程式。透過 HTTP 提供檔案，lamb.bin 是 gzip 壓縮的二進位資料，由程式透過 DecompressionStream 解壓。請以 application/octet-stream 提供，保留檔案本身的 gzip 壓縮層。

```js
const lamb = await BlossomLamb.load('models/blossom-lamb/lamb.bin')
lamb.root.scale.setScalar(0.195 / lamb.height)
scene.add(lamb.root)
```

旋轉 lamb.root 即可改變角度。原點在模型中央，正面朝 +Z 時呈現斜側臉。meshes 包含實體和羊毛兩個物件，切換檢視圖層時必須一起移動。筆刷在載入時繪製一次，毛團依鏡頭方向排列。實體與筆刷都使用房間的漫反射光照與陰影，未綁定骨架。點擊與翻轉由房間的收藏櫃負責。

解壓後檔頭依序為頂點、索引、筆觸數量（各 uint32 little endian）。每頂點 3 個 int16 位置和 3 個 sRGB 色彩位元組。每索引為 uint32。每筆觸為 4 個 int16（位置與半徑）、筆刷編號、RGB、透明度（後五項各 1 byte）。位置與半徑除以 5000。此版本使用 16 位元 GPU 索引，頂點數須小於 65535。

彩色花瓣與花莖的漸層直接儲存在模型頂點上。半透明筆刷只用於羊毛和白花。
