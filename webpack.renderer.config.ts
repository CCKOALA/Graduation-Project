// ============================================================
// 渲染程序（Renderer Process）的 Webpack 設定檔
// 渲染程序跑在類似瀏覽器的環境中，負責顯示 UI 畫面（本專案使用 React）。
// 這個檔案會被 forge.config.ts 中 WebpackPlugin 的 renderer.config 引用，
// 與 webpack.main.config.ts（主程序設定）互相獨立。
// ============================================================

// 匯入 Configuration 型別（僅用於型別檢查，編譯後會被移除）
// 讓下方的設定物件有完整的 TypeScript 提示與錯誤檢查
import type { Configuration } from 'webpack';

// 匯入共用的 loader 規則（定義各類檔案該用什麼 loader 處理，例如 .ts、.tsx、.node）
// 實際內容寫在 webpack.rules.ts，主程序與渲染程序共用這份規則
import { rules } from './webpack.rules';
// 匯入共用的 Webpack 外掛清單（例如 TypeScript 型別檢查外掛）
// 實際內容寫在 webpack.plugins.ts
import { plugins } from './webpack.plugins';

// 【中文說明】在共用規則陣列中「新增」一條只給渲染程序使用的 CSS 規則
// 因為 rules 是從 webpack.rules.ts 匯入的同一個陣列物件，
// push 會直接修改該陣列，所以要特別注意：
// 若 webpack.main.config.ts 也在此檔之後被載入，主程序也會拿到這條規則
// （對 Electron Forge 的預設流程通常不影響，因為主程序不會 import CSS）
rules.push({
  // test：用正規表達式比對檔名，/\.css$/ 代表所有以 .css 結尾的檔案
  test: /\.css$/,
  // use：依序套用的 loader 清單，執行順序是「由後往前」（由下往上）
  use: [
    // style-loader：把 CSS 以 <style> 標籤的形式注入到網頁的 DOM 中，讓樣式生效
    // 這一個是最後執行的 loader
    { loader: 'style-loader' },
    // css-loader：讀取 CSS 檔案，解析其中的 @import 與 url()，
    // 並把 CSS 轉成 JavaScript 模組，這一個是最先執行的 loader
    { loader: 'css-loader' }
  ],
});

// 匯出渲染程序的 Webpack 設定，forge.config.ts 會 import 這個物件
export const rendererConfig: Configuration = {
  // module：設定 Webpack 如何處理各類模組（檔案）
  module: {
    // rules：套用規則陣列，此時已包含上方新增的 CSS 規則
    rules,
  },
  // plugins：額外的 Webpack 外掛，這裡使用共用的外掛清單
  plugins,
  // resolve：設定 Webpack 如何解析 import 的路徑
  resolve: {
    // extensions：import 時可省略的副檔名清單，Webpack 會依序嘗試補上
    // 例如 import './App' 會依序找 App.js、App.ts、App.jsx、App.tsx ...
    // 與主程序設定相比，這裡少了 .json，其餘相同
    extensions: ['.js', '.ts', '.jsx', '.tsx', '.css'],
  },
};