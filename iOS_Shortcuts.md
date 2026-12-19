# iOS 捷徑設定：「一鍵記帳」選單

動作名稱以繁體中文 iOS 為準（不同版本字眼可能略有出入）。

## 0. 前置
- 部署 Apps Script 後取得 Web App URL（`https://script.google.com/macros/s/xxxx/exec`）。
- Apps Script 讀唔到自訂 Header，所以 **Token 放喺 JSON 內嘅 `token` 欄位**。
- 建議先建一個捷徑「ReceiptGPT 設定」或喺每個捷徑頂部用「文字」動作存放 URL／Token，再「設定變數」為 `URL`、`TOKEN`。

## 1. 主捷徑「記帳選單」

1. **文字** → 貼上 Web App URL → **設定變數** `URL`
2. **文字** → 貼上 SECRET_TOKEN → **設定變數** `TOKEN`
3. **從選單中選擇**（提示：「記乜嘢？」），選項：
   `文字記帳` / `語音記帳` / `影單記帳` / `現金早餐 $35` / `八達通巴士 $6.5` / `八達通港鐵 $12` / `對數八達通`

### A. 文字記帳
1. **要求輸入**（類型：文字，提示：「例：茶記 54 現金」）
2. **設定變數** `TXT` ＝ 提供的輸入
3. 跳到「共用送出」，Body 見下方 mode=text

### B. 語音記帳
1. **聽寫文字**（語言：粵語（香港），停止聆聽：停頓後）
2. **設定變數** `TXT` ＝ 已聽寫文字
3. 同 A 一樣送出

### C. 影單記帳
1. **拍照**（或「選取照片」）
2. **調整影像大小**（寬度 1280，高度自動）
3. **轉換影像**（格式 JPEG，品質 中）
4. **Base64 編碼**（編碼；換行：**無**）→ **設定變數** `IMG`
5. 送出 mode=image（Gemini 識別後直接入帳）

### D. 常用一鍵（無需輸入）
每個選項下放一個送出動作，例如「八達通巴士 $6.5」→ mode=manual。

### E. 對數八達通
1. **要求輸入**（類型：數字，提示：「八達通實際餘額」）→ 變數 `BAL`
2. 送出 mode=reconcile

## 2. 送出動作（每個分支都一樣，只係 Body 唔同）

動作：**取得 URL 內容**
- URL：`URL` 變數
- 方法：**POST**
- 標頭（Headers）：`Content-Type` = `text/plain;charset=utf-8`（亦可用 `application/json`；兩者 Apps Script 都收到）
- 要求本文：**JSON**，加入欄位（全部「文字」類型，數字用「數字」）：

| 分支 | JSON 欄位 |
|---|---|
| 文字／語音 | `token`=TOKEN、`mode`=`text`、`text`=TXT |
| 影單 | `token`、`mode`=`image`、`mimeType`=`image/jpeg`、`imageBase64`=IMG |
| 現金早餐 | `token`、`mode`=`manual`、`type`=`expense`、`amount`(數字)=`35`、`category`=`餐飲`、`wallet`=`cash`、`merchant`=`茶記`、`source`=`shortcut` |
| 八達通巴士 | 同上，`amount`=`6.5`、`category`=`交通`、`wallet`=`octopus`、`merchant`=`巴士` |
| 對數 | `token`、`mode`=`reconcile`、`wallet`=`octopus`、`actualBalance`(數字)=BAL |
| 轉帳（選用） | `token`、`mode`=`transfer`、`from`=`cash`、`to`=`octopus`、`amount`、`note`=`現金增值八達通` |

之後：
1. **取得字典值**（從「URL 內容」取得 `message`）→ 
2. **顯示通知**（內容：字典值），例如「已記帳：實體八達通 -$6.5（巴士），餘額 $83.5」
   （失敗時 `ok` 為 false，`message` 會顯示錯誤原因。）

## 3. 加入主畫面／Siri
- 捷徑設定 → 加入主畫面，或用 Siri：「Hey Siri，記帳選單」。
- 可設定「個人自動化」：每日 21:00 提醒「對數八達通」。
- 錢包 `wallet` 值可用 id（`cash`、`octopus`、`bank`、`ewallet`）或錢包名稱。
