# HOOPERALLY. 球聚

籃球球局媒合 Web App：找附近球局、發起球局、詢問發起人、加好友與邀請。

## 開始

```bash
npm install
npm run dev      # 開發模式，http://localhost:5173
npm run build    # 產生 dist/ 靜態檔
```

登入只用 LINE 或 Google，首次登入後填一次球員資料（身高、體重、位置、強度）。
資料存在 Postgres（Neon），所有使用者共用。

## 設定資料庫

1. Vercel 專案 → Storage → Create Database → Neon（Region 選 Singapore）→ Connect 到專案，會自動設定 `DATABASE_URL`。
2. 把連線設定拉到本機（寫到 `.env.development.local`，不會覆蓋 `.env.local`）：
   ```bash
   npx vercel env pull .env.development.local
   ```
3. 建立資料表與球場資料（可重複執行）：
   ```bash
   npm run db:migrate
   ```

資料表定義在 `db/schema.sql`。注意：本機開發和正式站目前連的是同一個資料庫。

## 設定 LINE / Google 登入

複製 `.env.example` 為 `.env.local`，填入：

| 變數 | 取得方式 |
| --- | --- |
| `VITE_GOOGLE_CLIENT_ID` | [Google Cloud Console](https://console.cloud.google.com/apis/credentials) → 建立 OAuth 用戶端 ID（網頁應用程式）。「已授權的 JavaScript 來源」加入 `http://localhost:5173` 和正式網址。 |
| `AUTH_SECRET` | 隨機字串（至少 32 字元），用來簽 session cookie：`openssl rand -base64 32`。本機可不填，Vercel 上必填。 |
| `DATABASE_URL` | Neon 連線字串，由 Vercel 的 Neon 整合自動設定（見上方「設定資料庫」）。 |
| `VITE_LIFF_ID` | [LINE Developers](https://developers.line.biz/console/) → 建立 **LINE Login** channel → LIFF 分頁新增 LIFF app。Endpoint URL 填正式網址（必須 https），Scope 勾 `openid`、`profile`。 |

注意：
- LIFF 的 Endpoint 必須是 https，所以 LINE 登入要在部署後（例如 Vercel）或用 https 通道（ngrok 等）測試；Google 在 localhost 就能測。
- 在 LINE App 內開啟網址時會自動登入。
- Google 登入會把 ID token 送到 `POST /api/auth/google`（Vercel Function，`api/auth/google.ts`）驗證簽章、issuer、audience 後，發一個 HttpOnly session cookie。`npm run dev` 時由 `vite.config.ts` 裡的小型 middleware 執行同一批 `api/` 檔案，不需要 `vercel dev`。
- LINE 登入會把 LIFF 的 ID token 與 access token 送到 `POST /api/auth/line`，由 LINE 的 verify API 驗證（ID token 約 1 小時過期，過期時改用 access token 驗證並讀取個人資料），通過後同樣發 session cookie。Channel ID 由 LIFF ID 前半段推得，也可以另外設定 `LINE_CHANNEL_ID`。
- 同一個人用 LINE 和 Google 分別登入會是兩個帳號（尚未做帳號連結）。

## 跨裝置版面

| 裝置 | 寬度 | 版面 |
| --- | --- | --- |
| 手機 | < 768px | 底部分頁列、單欄（主要使用情境） |
| 平板 | 768–1199px | 左側圖示導覽列、球局卡片兩欄 |
| 電腦 | ≥ 1200px | 左側完整側邊欄；主頁左右分欄、球局頁右側固定費用與加入按鈕、訊息頁左右分割 |

斷點與各版面的樣式都在 `src/index.css`（搜尋 `frames`）。

## 功能

| 頁面 | 路徑 | 內容 |
| --- | --- | --- |
| 登入 | `#/login` | LINE / Google 登入，首次登入自動建立帳號 |
| 球員資料 | `#/welcome` | 首次登入後填寫：名稱、身高、體重、擅長位置、運動強度、性別 |
| 主頁面 | `#/` | 戰績、即將到來的球局、依距離排序的附近球局（強度／免費／尚有名額篩選） |
| 球局頁 | `#/game/:id` | 發起人、時間、地點、強度、人數與位置分布、費用、說明；加入／詢問細節／退出 |
| 發起／編輯球局 | `#/create`、`#/game/:id/edit` | |
| 個人檔案 | `#/me` | 統計、基本資料、隱藏基本資料、登出 |
| 好友 | `#/me/friends` | 好友邀請、搜尋、私訊 |
| 球局紀錄 | `#/me/records` | 自主回報勝敗 |
| 他人檔案 | `#/user/:id` | 加入好友、邀請加入招募中的球局 |
| 訊息 | `#/chats`、`#/chat/:id` | |

依據期末報告的使用者回饋：開場動畫縮短到 1 秒內且可點擊略過；所有成對按鈕「取消」在左、「確認」在右；取消球局、退出、放棄編輯、登出都有二次確認。

## 架構

- Vite + React + TypeScript，`react-router-dom`（HashRouter，可直接部署到任何靜態主機）
- `src/lib/auth.ts`：LINE（LIFF SDK）與 Google（Google Identity Services）登入
- `src/lib/store.tsx`：前端資料層，從 `/api/state` 讀取、透過 `/api/action` 寫入，每 5 秒自動更新
- `api/`：Vercel Functions（登入、資料讀寫）；`api/_lib/` 為共用程式，不會部署成端點
- `db/schema.sql`：資料表與球場資料；`scripts/db-migrate.mjs` 套用到資料庫
- `src/pages/`：各頁面；`src/components/ui.tsx`：共用元件、確認對話框、提示訊息

## API

| 端點 | 說明 |
| --- | --- |
| `POST /api/auth/google` | body `{ credential }`（Google ID token）→ 驗證後建立／找到帳號並設定 session cookie |
| `POST /api/auth/line` | body `{ idToken?, accessToken? }`（LIFF 的 token）→ 向 LINE 驗證後建立／找到帳號並設定 session cookie |
| `GET /api/auth/me` | 從 session cookie 取得目前使用者 id，未登入回 401 |
| `GET /api/state` | 目前使用者能看到的所有資料（球員、球場、球局、好友、訊息、戰績），格式同前端的 `DB` 型別 |
| `POST /api/action` | 所有寫入操作，body `{ type, ...參數 }`，回傳 `{ ok, value?, state }`。type：`completeProfile`、`updateMe`、`createGame`、`updateGame`、`cancelGame`、`joinGame`、`leaveGame`、`setResult`、`sendFriendRequest`、`acceptFriend`、`removeFriend`、`sendMessage` |

| `POST /api/auth/logout` | 清除 session cookie |

伺服器負責權限與隱私：只有發起人能編輯／取消球局、名額滿了不能加入、只能回報自己參加的球局；其他人的 email 不會傳出，關閉「顯示基本資料」的球員，身高體重性別不會送到其他人的瀏覽器。

## 尚未完成

- 聊天靠每 5 秒更新一次，不是即時推播。
- `/api/state` 每次回傳全部球員與球局，使用者變多時要改成分頁或依地區查詢。
- 球場照片上傳、LINE / Google 帳號連結。
