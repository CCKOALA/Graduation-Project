// ============================================================
// Webpack 共用的 loader 規則（Rules）設定檔
// 這裡定義的 rules 陣列會被 webpack.main.config.ts 與
// webpack.renderer.config.ts 共同引用，
// 決定「各種類型的檔案要交給哪個 loader 處理」。
// ============================================================

// 匯入 ModuleOptions 型別（僅用於型別檢查，編譯後會被移除）
// ModuleOptions 是 Webpack 中 module 設定項目的型別，rules 就定義在其中
import type { ModuleOptions } from 'webpack';

// 【中文說明】Required<ModuleOptions>['rules'] 的意思：
//   - Required<...>：把 ModuleOptions 中所有「選填」屬性都變成「必填」
//   - ['rules']：取出其中 rules 屬性的型別
// 這樣 rules 的型別就是「確定存在的規則陣列」，不會是 undefined，
// 讓其他檔案（例如 webpack.renderer.config.ts）可以放心呼叫 rules.push()
export const rules: Required<ModuleOptions>['rules'] = [
  // Add support for native node modules
  // 【中文說明】第 1 條規則：支援原生 Node 模組（.node 檔案，由 C/C++ 編譯而成）
  {
    // We're specifying native_modules in the test because the asset relocator loader generates a
    // "fake" .node file which is really a cjs file.
    // 【中文說明】test：用正規表達式比對檔案路徑。
    // 這裡只比對路徑中含有 native_modules 資料夾的 .node 檔案，
    // 因為下一條規則的 asset relocator loader 會在 native_modules 資料夾產生
    // 一個「假的」.node 檔案（實際上是 CommonJS 的 JS 檔），再交給這條規則處理。
    // [/\\] 同時匹配 / 與 \，讓 macOS/Linux 與 Windows 的路徑分隔符號都能通用
    test: /native_modules[/\\].+\.node$/,
    // use：使用 node-loader，它會讓 Webpack 能在 Node 環境中載入 .node 原生模組
    use: 'node-loader',
  },
  // 【中文說明】第 2 條規則：處理 node_modules 內的 JS 與原生模組檔案
  {
    // 比對 node_modules 資料夾中，副檔名為 .js、.mjs 或 .node 的檔案
    // (m?js 代表 js 或 mjs，| 代表「或」)
    test: /[/\\]node_modules[/\\].+\.(m?js|node)$/,
    // parser：設定 Webpack 解析這些模組的方式
    // amd: false 代表停用 AMD 模組格式的解析，
    // 避免某些套件同時支援多種模組格式而被錯誤解析
    parser: { amd: false },
    // use：使用 @vercel/webpack-asset-relocator-loader
    use: {
      // 這個 loader 會偵測程式碼中引用的資源（例如 .node 原生模組、
      // 被 require 的檔案），並把它們搬移到輸出資料夾，同時改寫路徑，
      // 讓打包後的程式仍能找到這些檔案
      loader: '@vercel/webpack-asset-relocator-loader',
      options: {
        // outputAssetBase：搬移後的資源放在輸出目錄下的哪個資料夾
        // 這裡是 native_modules，與上一條規則的 test 路徑互相對應
        outputAssetBase: 'native_modules',
      },
    },
  },
  // 【中文說明】第 3 條規則：處理 TypeScript 檔案（.ts 與 .tsx）
  {
    // 正規表達式 /\.tsx?$/：比對以 .ts 或 .tsx 結尾的檔案（x? 代表 x 可有可無）
    test: /\.tsx?$/,
    // exclude：排除不需要處理的路徑
    // node_modules 是第三方套件（已是編譯過的 JS），.webpack 是 Forge 的暫存輸出資料夾
    exclude: /(node_modules|\.webpack)/,
    use: {
      // ts-loader：把 TypeScript 編譯成 JavaScript
      loader: 'ts-loader',
      options: {
        // transpileOnly: true 代表「只轉譯、不做型別檢查」，編譯速度會快很多
        // 型別檢查改由 webpack.plugins.ts 中的 ForkTsCheckerWebpackPlugin 負責，
        // 所以型別錯誤會顯示在終端機，但不會中斷打包
        transpileOnly: true,
      },
    },
  },
];