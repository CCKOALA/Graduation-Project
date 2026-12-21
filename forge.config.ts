// ============================================================
// Electron Forge 設定檔（forge.config.ts）
// 這個檔案告訴 Electron Forge 如何「打包」、「製作安裝檔」、
// 「使用哪些外掛」以及「啟用哪些安全性設定（Fuses）」。
// ============================================================

// 匯入 ForgeConfig 型別（僅作為型別使用，編譯後不會產生實際程式碼）
// 讓下方的 config 物件擁有完整的 TypeScript 型別檢查與自動補全
import type { ForgeConfig } from '@electron-forge/shared-types';

// Maker（製作器）：負責把打包後的應用程式製作成各平台的發佈格式
// MakerSquirrel：產生 Windows 安裝程式（.exe，使用 Squirrel.Windows 框架，支援自動更新）
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
// MakerZIP：把應用程式壓縮成 .zip 檔，常用於 macOS（也可用於其他平台）
import { MakerZIP } from '@electron-forge/maker-zip';

// 外掛：自動把含有原生模組（.node 檔案）的套件從 asar 封存檔中解壓出來
// 因為原生模組無法直接在 asar 內被載入，必須放在實體檔案系統上
import { AutoUnpackNativesPlugin } from '@electron-forge/plugin-auto-unpack-natives';
// 外掛：整合 Webpack，負責編譯 / 打包主程序（main）與渲染程序（renderer）的程式碼
import { WebpackPlugin } from '@electron-forge/plugin-webpack';
// 外掛：Fuses（保險絲）外掛，在打包階段切換 Electron 二進位檔中的功能開關
import { FusesPlugin } from '@electron-forge/plugin-fuses';
// FuseV1Options：可設定的保險絲選項列舉；FuseVersion：保險絲的版本號
import { FuseV1Options, FuseVersion } from '@electron/fuses';

// 匯入 Webpack 設定檔：
// mainConfig 用於主程序（Node.js 環境，負責視窗、系統 API 等）
import { mainConfig } from './webpack.main.config';
// rendererConfig 用於渲染程序（瀏覽器環境，負責 UI 畫面）
import { rendererConfig } from './webpack.renderer.config';

// 定義整份 Forge 設定，並指定型別為 ForgeConfig
const config: ForgeConfig = {
  // packagerConfig：傳給 @electron/packager 的選項（也就是「打包」階段的設定）
  packagerConfig: {
    // 將應用程式原始碼封裝成單一 asar 封存檔
    // 優點：減少檔案數量、載入較快、簡單隱藏原始碼（但並非真正加密）
    asar: true,
    // extraResource：額外要複製到應用程式 resources 資料夾的檔案或目錄
    // 這些檔案不會被放進 asar，而是以實體檔案存在，
    // 適合放外部可執行檔、二進位工具等需要直接被執行的檔案
    // 執行時可透過 process.resourcesPath 取得其路徑
    extraResource: [
      // 專案根目錄下的 ./bin 資料夾會被整個複製進去
      "./bin"
    ]
  },
  // rebuildConfig：傳給 @electron/rebuild 的選項
  // 用來針對 Electron 的 Node ABI 重新編譯原生模組；留空代表使用預設值
  rebuildConfig: {},
  // makers：決定「make」指令時要產生哪些發佈格式
  makers: [
    // Windows 安裝程式（Squirrel），傳入空物件代表使用預設設定
    new MakerSquirrel({}),
    // ZIP 壓縮檔；第二個參數 ['darwin'] 表示僅在 macOS 平台上啟用此 Maker
    new MakerZIP({}, ['darwin']),
  ],
  // plugins：Forge 的外掛清單，會依序套用
  plugins: [
    // 自動解壓原生模組，避免 asar 內的 .node 檔案無法載入而造成執行錯誤
    new AutoUnpackNativesPlugin({}),
    // Webpack 外掛：開發時提供熱重載（HMR）與開發伺服器，打包時負責編譯程式碼
    new WebpackPlugin({
      // 主程序的 Webpack 設定
      mainConfig,
      // 渲染程序的相關設定
      renderer: {
        // 渲染程序的 Webpack 設定
        config: rendererConfig,
        // entryPoints：渲染程序的進入點清單，每一項代表一個視窗 / 頁面
        entryPoints: [
          {
            // 此視窗要載入的 HTML 範本檔
            html: './src/index.html',
            // 此視窗的渲染程序進入點 JS / TSX 檔（這裡使用 React 的 .tsx）
            js: './src/renderer.tsx',
            // 此進入點的名稱，會用於產生 MAIN_WINDOW_WEBPACK_ENTRY 等全域常數
            // 主程序中可透過這些常數載入對應的視窗內容
            name: 'main_window',
            // preload 腳本：在渲染程序載入網頁之前執行，
            // 可使用 contextBridge 安全地向前端暴露有限的 Node / Electron API
            preload: {
              js: './src/preload.ts',
            },
          },
        ],
      },
    }),
    // Fuses 用於在「打包時」啟用或停用 Electron 的特定功能，
    // 這些設定會直接寫入 Electron 執行檔，必須在程式碼簽署（code signing）之前完成，
    // 之後無法在執行時被竄改，因此能有效提升安全性
    new FusesPlugin({
      // 使用第 1 版的保險絲格式
      version: FuseVersion.V1,
      // RunAsNode：是否允許用 ELECTRON_RUN_AS_NODE 環境變數把應用當作純 Node.js 執行
      // 設為 false 可防止攻擊者濫用應用程式執行任意 Node 腳本
      [FuseV1Options.RunAsNode]: false,
      // EnableCookieEncryption：啟用 Cookie 加密，
      // 使用作業系統層級的金鑰加密儲存在磁碟上的 Cookie
      [FuseV1Options.EnableCookieEncryption]: true,
      // EnableNodeOptionsEnvironmentVariable：是否允許 NODE_OPTIONS 環境變數影響應用程式
      // 設為 false 可避免被注入惡意的 Node 啟動參數
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      // EnableNodeCliInspectArguments：是否允許 --inspect、--inspect-brk 等除錯參數
      // 設為 false 可避免正式版被外部附加偵錯器
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      // EnableEmbeddedAsarIntegrityValidation：啟用內嵌的 asar 完整性驗證，
      // 啟動時檢查 asar 內容的雜湊值，若檔案被修改則拒絕載入（需搭配支援的平台與設定）
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      // OnlyLoadAppFromAsar：只允許從 asar 封存檔載入應用程式，
      // 防止攻擊者以資料夾形式的 app 取代原有程式碼
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

// 以預設匯出的方式提供設定，Electron Forge 啟動時會讀取此物件
export default config;