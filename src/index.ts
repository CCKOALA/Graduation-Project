import { app, BrowserWindow, ipcMain, dialog, protocol } from 'electron';
import * as path from 'path';
import { execFile, spawn } from 'child_process';
import * as fs from 'fs';

// 宣告 Electron Forge Webpack 環境變數
declare const MAIN_WINDOW_WEBPACK_ENTRY: string;
declare const MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

//  atom 協議影片串流 (Stream) 的權限
protocol.registerSchemesAsPrivileged([
  { scheme: 'atom', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true } }
]);

if (require('electron-squirrel-startup')) {
  app.quit();
}

const resourceRoot = app.isPackaged ? process.resourcesPath : process.cwd();  //找 bin 資料夾、檢查有沒有音軌
const binPath = (...p: string[]) => path.join(resourceRoot, 'bin', ...p);

const hasAudioStream = (ffmpegExec: string, videoPath: string): Promise<boolean> =>
  new Promise((resolve) => {
    execFile(
      ffmpegExec,
      ['-hide_banner', '-i', videoPath],
      { maxBuffer: 1024 * 1024 * 5, windowsHide: true },
      (_error, _stdout, stderr) => {
        resolve(/Stream #\d+:\d+.*Audio:/.test(String(stderr || '')));
      }
    );
  });

const createWindow = (): void => {  //建立程式視窗
  const mainWindow = new BrowserWindow({
    height: 900,
    width: 1400,
    webPreferences: {
      preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
    },
  });

  mainWindow.loadURL(MAIN_WINDOW_WEBPACK_ENTRY);
};

// 1. 選擇影片 IPC (開檔案視窗選影片)
ipcMain.handle('dialog:openVideo', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'mkv', 'avi'] }],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

// 2. 萃取音訊 IPC (用 FFmpeg 抽音訊)(使用 execFile 避免中文路徑亂碼)
ipcMain.handle('ffmpeg:extractAudio', async (event, videoPath: string) => {
  return new Promise((resolve) => {
    const outputAudioPath = path.join(app.getPath('temp'), `temp_audio_${Date.now()}.wav`);

    const binFfmpeg = binPath('win', 'ffmpeg', 'ffmpeg.exe');
    const ffmpegExec = fs.existsSync(binFfmpeg) ? binFfmpeg : 'ffmpeg';

    const args = [
      '-hide_banner', '-loglevel', 'error', '-nostats',
      '-y',
      '-i', videoPath,
      '-ar', '16000',
      '-ac', '1',
      '-c:a', 'pcm_s16le',
      outputAudioPath
    ];

    execFile(ffmpegExec, args, { maxBuffer: 1024 * 1024 * 20, windowsHide: true }, (error) => {
      if (error) {
        console.error('FFmpeg 錯誤:', error);
        resolve({ success: false, error: error.message });
      } else {
        resolve({ success: true, audioPath: outputAudioPath });
      }
    });
  });
});

// 3. 語音轉錄 IPC (用 Whisper 辨識)(使用 whisper-cli.exe 與智慧檔案搜尋)
ipcMain.handle('whisper:transcribe', async (event, audioPath: string) => {
  return new Promise((resolve) => {
    const whisperDir = binPath('win', 'whisper');
    const whisperExe = path.join(whisperDir, 'whisper-cli.exe');

    if (!fs.existsSync(whisperExe)) {
      return resolve({ success: false, error: `找不到 Whisper 執行檔：${whisperExe}。請確認您的 bin 資料夾內有 whisper-cli.exe` });
    }

    // 自動搜尋 .bin 模型檔 (抓 ggml-small.bin)
    let modelPath = path.join(whisperDir, 'ggml-small.bin');
    if (!fs.existsSync(modelPath) && fs.existsSync(whisperDir)) {
      const binFiles = fs.readdirSync(whisperDir).filter(f => f.endsWith('.bin'));
      if (binFiles.length > 0) {
        modelPath = path.join(whisperDir, binFiles[0]); 
      }
    }

    if (!fs.existsSync(modelPath)) {
      return resolve({ success: false, error: `找不到 Whisper 模型檔於：${whisperDir}` });
    }

    const outBase = audioPath.replace(/\.wav$/i, '');
    const args = [
    '-m', modelPath,
    '-f', audioPath,
    '-l', 'zh',
    '--prompt', '以下是繁體中文的教學內容。',
    '-ojf',
    '-of', outBase,
    ];

    console.log('開始執行 Whisper，指令:', whisperExe, args.join(' '));

    const whisperProcess = spawn(whisperExe, args, { cwd: whisperDir });

    let stdoutData = '';
    let stderrData = '';

    whisperProcess.stdout.on('data', (data) => {
      stdoutData += data.toString();
      console.log(data.toString()); 
    });

    whisperProcess.stderr.on('data', (data) => {
      stderrData += data.toString();
    });

    whisperProcess.on('close', (code) => {
      if (code !== 0) {
        console.error(`Whisper 異常結束，代碼 ${code}`);
        console.error(`詳細報錯: ${stderrData}`);
        resolve({ success: false, error: `Whisper 崩潰 (Code ${code}):\n${stderrData}` });
      } else {
        try {
          const jsonPath = `${outBase}.json`;
          if (!fs.existsSync(jsonPath)) {
            return resolve({ success: false, error: `找不到輸出檔：${jsonPath}` });
          }
          const jsonData = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
          resolve({ success: true, data: jsonData });
        } catch (e) {
          console.error('JSON 解析失敗:', e);
          resolve({ success: false, error: 'Whisper 辨識完成，但 JSON 讀取或解析失敗。' });
        }
      }
    });
  });
});

// 4. 影片精準裁剪與靜音處理 IPC (剪輯影片)(改用單次 filter_complex (FFmpeg)濾鏡，徹底解決重複與跳針)
type CutPayload = {
  videoPath: string;
  retentions: { start: number; end: number }[];
  removals: { start: number; end: number; word?: string }[];
  editMode: 'cut' | 'mute';
};

ipcMain.handle('ffmpeg:cutVideo', async (event, payload: CutPayload) => {
  const { videoPath, retentions, removals, editMode } = payload;
  return new Promise(async (resolve) => {
    try {
      const timestamp = Date.now();

      const binFfmpeg = binPath('win', 'ffmpeg', 'ffmpeg.exe');
      const ffmpegExec = fs.existsSync(binFfmpeg) ? binFfmpeg : 'ffmpeg';

      // 設定最終儲存路徑
      const saveResult = await dialog.showSaveDialog({
        title: '儲存剪輯後的教學影片',
        defaultPath: path.join(app.getPath('videos'), `processed_teaching_video_${timestamp}.mp4`),
        filters: [{ name: 'Videos', extensions: ['mp4'] }]
      });

      if (saveResult.canceled || !saveResult.filePath) {
        return resolve({ success: false, error: '使用者取消儲存檔案。' });
      }

      const outputVideoPath = saveResult.filePath;

      if (editMode === 'mute') {
        // 靜音模式：使用 FFmpeg volume 濾鏡精準將贅詞區段音量轉為 0
        console.log(`執行靜音模式，共有 ${removals.length} 個贅詞區段需靜音`);

        if (removals.length === 0) {
          return resolve({ success: false, error: '沒有需要靜音的贅詞區段。' });
        }

        if (!(await hasAudioStream(ffmpegExec, videoPath))) {
          return resolve({ success: false, error: '這支影片沒有音軌，無法執行靜音模式。' });
        }

        const betweenExpr = removals.map((r: { start: number; end: number }) => `gte(t,${r.start.toFixed(3)})*lt(t,${r.end.toFixed(3)})`).join('+');
        const afParam = `volume=enable='(${betweenExpr})':volume=0`;

        const args = [
          '-hide_banner', '-loglevel', 'error', '-nostats',
          '-y',
          '-i', videoPath,
          '-af', afParam,
          '-c:v', 'copy',       // 畫面直接複製保持極速與無損
          '-c:a', 'aac',        // 重新編碼音訊以套用靜音濾鏡
          outputVideoPath
        ];

        execFile(ffmpegExec, args, { maxBuffer: 1024 * 1024 * 20, windowsHide: true }, (err) => {
          if (err) {
            console.error('靜音模式執行失敗:', err);
            resolve({ success: false, error: err.message });
          } else {
            console.log('影片靜音處理成功！輸出路徑:', outputVideoPath);
            resolve({ success: true, outputPath: outputVideoPath });
          }
        });

      } else {
        // 切除模式：使用單次 filter_complex 的 select / aselect 濾鏡直接挖掉贅詞區段
        console.log(`開始執行高精度切除模式，共有 ${retentions.length} 個保留區段`);

        if (retentions.length === 0) {
          return resolve({ success: false, error: '沒有保留的影片區段。' });
        }

        // 組合保留區段表達式
        const retentionExpr = retentions.map((r: { start: number; end: number }) => `gte(t,${r.start.toFixed(3)})*lt(t,${r.end.toFixed(3)})`).join('+');
        const audioExists = await hasAudioStream(ffmpegExec, videoPath);

        const videoChain = `[0:v]select='${retentionExpr}',setpts=N/FRAME_RATE/TB[v]`;
        const audioChain = `[0:a]aselect='${retentionExpr}',asetpts=N/SR/TB[a]`;
        const filterComplex = audioExists ? `${videoChain};${audioChain}` : videoChain;

        const args = [
          '-hide_banner', '-loglevel', 'error', '-nostats',
          '-y',
          '-i', videoPath,
          '-filter_complex', filterComplex,
          '-map', '[v]',
          ...(audioExists ? ['-map', '[a]'] : []),
          '-c:v', 'libx264',
          '-crf', '18',
          ...(audioExists ? ['-c:a', 'aac', '-b:a', '192k'] : []),
          outputVideoPath
        ];

        execFile(ffmpegExec, args, { maxBuffer: 1024 * 1024 * 20, windowsHide: true }, (err) => {
          if (err) {
            console.error('切除模式執行失敗:', err);
            resolve({ success: false, error: err.message });
          } else {
            console.log('影片切除與拼接成功！輸出路徑:', outputVideoPath);
            resolve({ success: true, outputPath: outputVideoPath });
          }
        });
      }

    } catch (error: any) {
      console.error('FFmpeg 處理發生錯誤:', error);
      resolve({ success: false, error: error.message });
    }
  });
});

app.whenReady().then(() => {  //atom 路徑解析、開視窗、關閉
  protocol.registerFileProtocol('atom', (request, callback) => {
    let urlPath = request.url.substring(7);
    try {
      let decodedUrl = decodeURIComponent(urlPath);
      
      if (process.platform === 'win32') {
        if (decodedUrl.startsWith('/')) {
          decodedUrl = decodedUrl.substring(1);
        }
        if (decodedUrl.match(/^[a-zA-Z]\//)) {
          decodedUrl = decodedUrl.charAt(0) + ':' + decodedUrl.substring(1);
        }
      }
      
      const finalPath = path.normalize(decodedUrl);
      console.log('[atom 協議正確解析路徑]:', finalPath);
      callback({ path: finalPath });
    } catch (error) {
      console.error('[atom 協議路徑解析失敗]:', error);
      callback({ error: -2 });
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});