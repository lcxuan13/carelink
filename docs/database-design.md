# 資料庫與 API 設計

MySQL 8，共 20 張表。定義在 `backend/prisma/schema.prisma`，CHECK 與函式索引在 `backend/prisma/migrations/`。

## 1. 關聯圖

```mermaid
erDiagram
  users ||--o{ sessions : "登入"
  users ||--o{ family_members : "加入"
  families ||--o{ family_members : ""
  families ||--o{ family_invitations : ""
  families ||--o{ elders : "照顧"
  family_members ||--o{ elder_access : "居服員授權"
  elders ||--o{ elder_access : ""
  elders ||--o{ health_records : ""
  elders ||--o{ health_alert_rules : "需立即處理的標準"
  elders ||--o{ medications : ""
  medications ||--o{ medication_schedules : "時段"
  medications ||--o{ medication_logs : "服藥紀錄"
  elders ||--o{ care_logs : ""
  elders ||--o{ care_tasks : ""
  elders ||--o{ appointments : ""
  elders ||--o{ care_supplies : ""
  care_supplies ||--o{ care_tasks : "採買"
  medications ||--o{ record_revisions : "修改紀錄"
  health_records ||--o{ record_revisions : "更正紀錄"
  resource_sources ||--o{ care_resources : "同步"
  care_resources ||--o{ resource_favorites : ""
  care_resources ||--o{ appointments : "喘息機構"
  users ||--o{ resource_favorites : "收藏"
```

## 2. 關鍵設計

**用複合外鍵隔離家庭。** 照護資料都帶 `family_id`，並以 `(family_id, elder_id)` 參照長輩、以 `(family_id, created_by_id)` 參照成員。即使 API 程式有錯，資料庫也會拒絕把紀錄掛到別的家庭。讀取則由 API 限制，每個查詢都帶上從登入狀態查出的成員身分。

**沒有權限與不存在都回 `404`。** 這樣無法用 ID 猜測別人的資料是否存在。看得到資料但角色不足時回 `403`。

**同一劑藥只能登記一次。** `(medication_id, scheduled_for)` 唯一。兩位家人同時登記時，第二個請求收到 `409`。

**每個家庭最多一位有效的主要照顧者。** 以 MySQL 函式索引實作，因為 MySQL 沒有部分索引。

**耗材以單一 SQL 更新增減。** 不先讀再寫，同時操作時數量不會算錯，也不會變成負數。

**成員與長輩不直接刪除。** 移除成員時改狀態，舊紀錄才能保留填寫者；移除長輩時改為封存。

**喘息是有結束時間的行程。** 可能跨好幾天，所以行事曆與「今天」查詢的是「期間有重疊」的行程，不只是當天開始的。

**用藥判斷只有一份。** 只存已登記的劑次，查詢時再和排程對照。`backend/src/lib/doses.ts` 決定每一劑的狀態，「今天」、服藥紀錄、回診摘要與交接單都用同一份結果，前端不另外計算。從 `first_dose_at` 那一劑開始記錄；超過排定時間 60 分鐘仍未登記，才列為「沒有登記」。

**每一劑分開記三個時間。** `scheduled_for` 是排定時間，`taken_at` 是實際服用時間，`recorded_at` 是按下登記的時間。加入此欄位前的舊紀錄 `taken_at` 為空，畫面會照實標示。

**需要再確認的操作由後端把關。** 藥名和過敏欄位相符、提早超過 60 分鐘登記、或喘息和其他安排重疊時，API 回 `409` 與 `CONFIRM_ALLERGY`、`CONFIRM_EARLY`、`CONFIRM_OVERLAP`；帶上確認旗標才會寫入。

**修改不會改到過去。** 修改藥品或數值時，原內容存進 `record_revisions`，並記下生效時間。計算某一劑時，用當時適用的名稱、用量與時段，所以改了劑量，之前的服藥紀錄仍顯示舊劑量。停用後恢復也記一筆，停用期間不會列為「沒有登記」。

**「上次到現在的變化」是查詢時算出來的。** `backend/src/lib/changes.ts` 用 `record_revisions` 找出當時的內容，和現在比較；改了又改回來、或新增後又停用的不列出。長輩的過敏、注意事項、病史與緊急聯絡修改時也存進同一張表，`medication_id` 與 `health_record_id` 都留空。這項功能加入之前的長輩資料修改沒有紀錄，無法列出。停用只記到日期，所以算起點當天停用的藥也會列出。

**喘息期間的用藥不算待辦，也不算沒有登記。** 由機構照顧的劑次標示為 `RESPITE`；家屬仍可登記。

**採買任務完成時才加存量。** 任務可連結一項耗材，加了多少記在 `restocked`，改回未完成時扣回同樣的數量。狀態真的改變才會動到存量，兩人同時按只計算一次。

**沒有做的任務和未完成分開。** 狀態為 `SKIPPED`，原因寫在 `note`，不會再列入「之前未完成」；`completed_at` 只有完成時才有值。

**表單不覆蓋別人剛改的存量。** 編輯耗材時附上原本看到的數量，不一致就回 `409`。

**「需立即處理」沒有預設標準。** 標準由主要照顧者依醫師交代填寫，存在 `health_alert_rules`。是否達到標準在新增數值當時判斷並存下，之後修改標準不會改變過去的紀錄。

**居服員看到的內容由後端刪減。** `services/caregiver.ts` 只挑出照顧必要的欄位，不是把完整資料送到前端再隱藏。長照資源與助理不屬於任何家庭，所以在每個家庭都只是居服員的人不能使用，同時也是家屬的人可以。

**異常回報是一則日誌。** 類型為 `INCIDENT`，家屬處理後填入 `handled_at`、`handled_by_id` 與 `handled_note`（怎麼處理的，選填），居服員在到班重點看得到。確認前不能改成其他類型，確認後居服員不能再修改。

**展示版的訪客各有一個家庭。** 暫時帳號帶有 `demo_expires_at`，到期後連同家庭一起刪除。

**時間以 UTC 儲存，以 Asia/Taipei 解讀。** 用藥時段 `time_of_day` 是例外，它是台北當地的時刻。

## 3. 由資料庫執行的其他規則

- 血壓必須同時有收縮壓與舒張壓
- 耗材存量不能是負數
- 任務的完成狀態與完成時間必須一致
- 邀請不能授予主要照顧者角色
- 只有喘息有結束時間，而且必須晚於開始
- 只有「已服用」能有實際服用時間

## 4. 政府開放資料同步

後端啟動時與每小時檢查一次，只下載超過一天沒有更新的來源。

- **格式**：29 份 CSV 的欄位名稱與編碼（UTF-8、Big5）不同，統一轉換後寫入 `care_resources`
- **重複**：以來源、名稱、地址的雜湊辨識同一筆，重複同步不會產生重複資料
- **下架**：來源移除的機構標示為停用，不刪除，使用者的收藏會保留
- **異常**：下載失敗或筆數少於原本一半時保留舊資料，錯誤記在 `resource_sources.last_error`
- **個資**：不匯入聯絡人姓名、負責人與 Email

## 5. 資料保護

| 項目 | 做法 |
|---|---|
| 密碼 | bcrypt 雜湊 |
| 登入憑證 | HttpOnly、SameSite=Lax Cookie，正式模式加上 Secure；資料庫只存 SHA-256 雜湊 |
| 邀請碼 | 放在網址 `#` 之後，不會送到伺服器紀錄；資料庫只存雜湊 |
| 登入嘗試 | 限制次數；錯誤訊息不透露帳號是否存在 |

沒有欄位層級加密與存取稽核。若要收真實的健康資料，須先補上這兩項，以及個資法所需的告知同意。

## 6. API

所有路徑以 `/api` 開頭。`{f}` 代表 `/families/:familyId`。

| 資源 | 端點 |
|---|---|
| 登入 | `POST /auth/register`、`/auth/login`、`/auth/logout`、`/auth/password`；`GET`、`PATCH /auth/me`；`GET /auth/config`；`POST /auth/demo`（僅展示版） |
| 家庭 | `POST /families`；`POST /invitations/accept` |
| 成員 | `GET {f}/members`；`PATCH`、`DELETE {f}/members/:id`；`POST {f}/invitations` |
| 長輩 | `GET`、`POST {f}/elders`；`GET`、`PUT`、`DELETE {f}/elders/:id`；`GET {f}/elders/:id/doses?days=`；`PUT`、`DELETE {f}/elders/:id/alert-rules/:type` |
| 健康數值 | `POST {f}/health-records`；`DELETE {f}/health-records/:id`；`POST {f}/health-records/:id/handled` |
| 用藥 | `POST {f}/medications`；`POST {f}/medications/:id/stop`、`/doses`、`/doses/undo`；`PUT {f}/medications/:id/doses` |
| 日誌 | `GET`、`POST {f}/care-logs`；`PUT`、`DELETE {f}/care-logs/:id`；`POST {f}/care-logs/:id/handled` |
| 今天、行事曆 | `GET {f}/today?date=`；`GET {f}/calendar?from=&to=` |
| 任務 | `GET`、`POST {f}/tasks`；`PUT`、`DELETE {f}/tasks/:id`；`PUT {f}/tasks/:id/status` |
| 行程 | `POST {f}/appointments`；`PUT`、`DELETE {f}/appointments/:id`；`GET {f}/respites` |
| 耗材 | `GET`、`POST {f}/supplies`；`PUT`、`DELETE {f}/supplies/:id`；`POST {f}/supplies/:id/adjust`、`/report-low` |
| 長照資源 | `GET /resources`、`/resources/areas`；`PUT`、`DELETE /resources/:id/favorite` |
| 助理 | `POST /assistant` |

錯誤格式：`{ "error": { "code": "...", "message": "...", "fields": {} } }`
