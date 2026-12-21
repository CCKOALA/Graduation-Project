import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  // 1. 選擇影片
  selectVideo: () => ipcRenderer.invoke('dialog:openVideo'),
  
  // 2. 萃取音訊
  extractAudio: (videoPath: string) => ipcRenderer.invoke('ffmpeg:extractAudio', videoPath),
  
  // 3. Whisper 語音轉錄
  transcribeAudio: (audioPath: string) => ipcRenderer.invoke('whisper:transcribe', audioPath),
  
  // 4. 呼叫 FFmpeg 進行無損影片裁剪與拼接的 API 橋樑
    cutVideo: (data: {
    videoPath: string;
    retentions: Array<{ start: number; end: number }>;
    removals: Array<{ start: number; end: number; word?: string }>;
    editMode: 'cut' | 'mute';
  }) => ipcRenderer.invoke('ffmpeg:cutVideo', data),
});