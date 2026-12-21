// ============================================================
// 主程序（Main Process）的 Webpack 設定檔
// Electron 分為「主程序」與「渲染程序」兩部分：
//   - 主程序：跑在 Node.js 環境，負責建立視窗、系統選單、檔案存取等
//   - 渲染程序：跑在瀏覽器環境，負責顯示 UI 畫面
// 這個檔案只負責「主程序」的編譯與打包，
// 會被 forge.config.ts 中的 WebpackPlugin 以 mainConfig 的名稱引用。
// ============================================================

// 匯入 Configuration 型別（僅用於型別檢查，編譯後不會產生程式碼）
// 讓下方的設定物件有完整的 TypeScript 提示與錯誤檢查
import type { Configuration } from 'webpack';

// 匯入共用的 loader 規則（定義各種檔案要用什麼 loader 處理，例如 .ts、.node 檔案）
// 實際內容寫在 webpack.rules.ts
import { rules } from './webpack.rules';
// 匯入共用的 Webpack 外掛清單（例如型別檢查外掛 ForkTsCheckerWebpackPlugin）
// 實際內容寫在 webpack.plugins.ts
import { plugins } from './webpack.plugins';

// 匯出主程序的 Webpack 設定，forge.config.ts 會 import 這個物件
export const mainConfig: Configuration = {
  /**
   * This is the main entry point for your application, it's the first file
   * that runs in the main process.
   */
  // 【中文說明】entry：Webpack 的「進入點」，也就是打包的起點。
  // 這裡指定 ./src/index.ts，它是主程序最先執行的檔案，
  // 通常會在裡面建立 BrowserWindow、處理 app 的生命週期事件。
  // Webpack 會從這個檔案開始，順著 import 找出所有相依檔案並打包成一個 bundle。
  entry: './src/index.ts',
  // Put your normal webpack config below here
  // 【中文說明】module：設定 Webpack 如何處理不同類型的模組（檔案）
  module: {
    // rules：規則陣列，每條規則用 test 比對檔名，再交給對應的 loader 轉換
    // 例如 .ts 檔交給 ts-loader 編譯成 JavaScript
    // 這裡直接使用上方匯入的共用規則
    rules,
  },
  // plugins：額外的 Webpack 外掛，用來擴充打包流程
  // 例如在背景進行 TypeScript 型別檢查，這裡使用上方匯入的共用外掛清單
  plugins,
  // resolve：設定 Webpack 如何「解析」import 的路徑
  resolve: {
    // extensions：import 時可以省略的副檔名清單，Webpack 會依序嘗試補上
    // 例如寫 import './utils' 時，會依序找 utils.js、utils.ts、utils.jsx ...
    // 順序越前面優先權越高，所以同名檔案會先匹配 .js
    extensions: ['.js', '.ts', '.jsx', '.tsx', '.css', '.json'],
  },
};