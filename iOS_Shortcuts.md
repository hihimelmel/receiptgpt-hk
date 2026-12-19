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

---

# 4. 截圖記帳捷徑（AI 識別 → 彈出揀分類／錢包 → 確認入帳）

> iOS 暫時冇「影咗螢幕截圖就自動觸發」嘅自動化。最接近嘅做法：**截圖後，背面輕點（或動作按鈕／分享表單）一下**，捷徑會自動攞最新截圖，AI 識別後彈出分類選單畀你確認。

## 動作清單（捷徑名稱：「截圖記帳」）
1. **文字**（Web App URL）→ **設定變數** `URL`；**文字**（SECRET_TOKEN）→ **設定變數** `TOKEN`
2. **如果**「捷徑輸入」**有值** → 用捷徑輸入作 `PIC`（分享表單用）
   **否則** → **尋找照片**：篩選「相簿 是 螢幕截圖」，排序「建立日期 — 最新優先」，限制 1 張 → 設定變數 `PIC`
   **結束如果**
3. **調整影像大小**（`PIC`，寬度 1280）
4. **轉換影像**（JPEG，品質 中）
5. **Base64 編碼**（編碼；換行：無）→ **設定變數** `IMG`
6. **取得 URL 內容**：URL=`URL`；方法 **POST**；標頭 `Content-Type`=`text/plain;charset=utf-8`；要求本文 **JSON**：
   `token`=TOKEN、`mode`=`image`、`dryRun`=**布林：是**、`mimeType`=`image/jpeg`、`imageBase64`=IMG
7. **取得字典值**（鍵 `parsed`）→ 再用 **取得字典值** 分別取 `amount`→`AMT`、`merchant`→`MER`、`category`→`CAT`、`date`→`DAT`、`note`→`NOTE`
8. **從清單中選擇**（提示：「分類（AI 建議：CAT）」；選項：`餐飲`、`交通`、`購物`、`娛樂`、`生活`、`醫療`、`住屋`、`薪金`、`其他`）→ **設定變數** `CAT2`
9. **從清單中選擇**（提示：「付款錢包」；選項：`現金`、`實體八達通`、`銀行戶口`、`電子支付`）→ **設定變數** `WAL`
10. **要求輸入**（數字，提示：「確認金額 — MER」，預設答案：AMT）→ **設定變數** `AMT2`
11. **取得 URL 內容**：同上設定，JSON：
    `token`=TOKEN、`mode`=`manual`、`type`=`expense`、`amount`(數字)=AMT2、`merchant`=MER、`category`=CAT2、`wallet`=WAL、`date`=DAT、`note`=NOTE、`source`=`screenshot`、`mimeType`=`image/jpeg`、`imageBase64`=IMG
    （圖片會存入 Google Drive `ReceiptGPT_HK_Receipts`）
12. **取得字典值**（`message`）→ **顯示通知**

## 觸發方式
- **背面輕點**：設定 → 輔助使用 → 觸控 → 背面輕點 → 連按兩下／三下 → 揀「截圖記帳」。流程：截圖 → 背面輕點。
- **動作按鈕**（iPhone 15 Pro 或以上）：設定 → 動作按鈕 → 捷徑 → 揀「截圖記帳」。
- **分享表單**：捷徑詳細資料 → 開「在分享表單中顯示」，接受類型只揀「影像」。截圖後點縮圖 → 分享 → 「截圖記帳」。
- **Siri**：「Hey Siri，截圖記帳」。
