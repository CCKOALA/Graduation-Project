// ============================================================
// Webpack 共用外掛（Plugins）設定檔
// 這裡定義的 plugins 陣列會被 webpack.main.config.ts 與
// webpack.renderer.config.ts 共同引用，
// 讓主程序與渲染程序的打包流程都套用相同的外掛。
// ============================================================

// 匯入 ForkTsCheckerWebpackPlugin 的「型別」（import type 只用於型別檢查，編譯後會被移除）
// 這個外掛會在獨立的程序中執行 TypeScript 型別檢查
// 這裡取名為 IForkTsCheckerWebpackPlugin，是為了與下方實際的變數名稱區分開來
import type IForkTsCheckerWebpackPlugin from 'fork-ts-checker-webpack-plugin';

// 【中文說明】下面這行是 ESLint 的指令註解：
// 停用「@typescript-eslint/no-var-requires」規則（該規則禁止在 TypeScript 中使用 require）
// 只對「下一行」生效。因為下一行刻意使用 require 載入模組，所以需要關閉此規則以避免警告
// eslint-disable-next-line @typescript-eslint/no-var-requires
// 【中文說明】使用 require 載入外掛的實際程式碼，並用 typeof 指定其型別為上方匯入的型別
// 這樣既能在執行時拿到真正的外掛類別，又能獲得完整的 TypeScript 型別提示
// 採用 require 的原因通常是為了避免 ES Module 與 CommonJS 之間的匯入相容性問題
const ForkTsCheckerWebpackPlugin: typeof IForkTsCheckerWebpackPlugin = require('fork-ts-checker-webpack-plugin');

// 匯出 plugins 陣列，供其他 Webpack 設定檔引用
export const plugins = [
  // 建立 ForkTsCheckerWebpackPlugin 的實例
  // 作用：把 TypeScript 的型別檢查「分叉（fork）」到另一個程序中執行，
  // 不會拖慢 Webpack 本身的編譯速度，檢查結果（型別錯誤）會顯示在終端機
  // 注意：搭配 ts-loader 的 transpileOnly: true 使用時，編譯本身不會做型別檢查，
  // 所以型別錯誤全靠這個外掛來發現
  new ForkTsCheckerWebpackPlugin({
    // logger：設定型別檢查結果要用哪種方式輸出
    // 'webpack-infrastructure' 表示使用 Webpack 內建的基礎架構日誌系統輸出，
    // 訊息會整合進 Webpack 的輸出格式中，而不是另外用 console 印出
    logger: 'webpack-infrastructure',
  }),
];