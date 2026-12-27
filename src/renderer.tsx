import React, { useState, useRef, useMemo, useEffect } from 'react';
import WaveSurfer from 'wavesurfer.js';
import { createRoot } from 'react-dom/client';
import Timeline from 'wavesurfer.js/dist/plugins/timeline.js';
import RegionsPlugin from 'wavesurfer.js/dist/plugins/regions.js';
import './index.css';
import * as OpenCC from 'opencc-js';

interface TranscriptionSegment {
  timestamps: {
    from: string;
    to: string;
  };
  text: string;
  tokens?: { text: string; offsets: { from: number; to: number }; p: number }[];
}

const builtinFillerWords = ['呃', '嗯', '欸', '啊', '喔', '哦', '那個', '這個', '然後', '就是', '其實', '這樣', '那', '接下來', '基本上', '所以說'];

// 把使用者輸入的字當成純文字比對，避免 ( ) . * 等符號被當成正規表示式語法
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const defaultOnFillers = ['呃', '嗯', '欸', '啊', '喔', '哦', '那個', '然後'];
// 簡體轉台灣繁體；Whisper 有時會輸出簡體，轉換後才能和繁體詞庫比對
const toTraditional = OpenCC.Converter({ from: 'cn', to: 'tw' });
// 從 localStorage 讀取字串清單，讀不到或格式錯誤就回傳空陣列
const readStoredList = (key: string): string[] => {
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

const timeToSeconds = (timeString: string): number => {
  try {
    const normalized = timeString.replace(',', '.');
    const parts = normalized.split(':');
    if (parts.length === 3) {
      return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
    } else if (parts.length === 2) {
      return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
    } else if (parts.length === 1) {
      return parseFloat(parts[0]);
    }
  } catch (e) {
    return 0;
  }
  return 0;
};

const formatSeconds = (seconds: number): string => {
  const mins = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(2);
  return `${mins.toString().padStart(2, '0')}:${parseFloat(secs) < 10 ? '0' : ''}${secs}`;
};

const App = () => {
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');  //狀態訊息
  const [segments, setSegments] = useState<TranscriptionSegment[]>([]);  //Whisper的逐字稿
  
  // 影片 Metadata 狀態
  const [videoResolution, setVideoResolution] = useState<string>('解析度計算中...');
  const [videoFps, setVideoFps] = useState<string>('未提供');

  const videoRef = useRef<HTMLVideoElement>(null);
  const waveformRef = useRef<HTMLDivElement>(null);
  const wavesurferRef = useRef<WaveSurfer | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  
  const wsRegionsRef = useRef<any>(null);

  const [selectedFillers, setSelectedFillers] = useState<Record<string, boolean>>({}); //哪些贅詞被勾選
  const [editMode, setEditMode] = useState<'cut' | 'mute'>('cut');  //切除或靜音
  const [bufferTime, setBufferTime] = useState<number>(0.15);  //緩衝時間，預設 0.15
  const [videoDuration, setVideoDuration] = useState<number>(0); //影片總長度
  const [currentTime, setCurrentTime] = useState<number>(0); //目前播放位置

  const [editableRemovals, setEditableRemovals] = useState<{ start: number; end: number; word: string }[]>([]);  //使用者可編輯的待刪除區段

  const [customFillers, setCustomFillers] = useState<string[]>(() => readStoredList('customFillers'));  //自訂詞
  const [removedBuiltin, setRemovedBuiltin] = useState<string[]>(() => readStoredList('removedBuiltinFillers'));  //被移除的內建詞
  const [newFiller, setNewFiller] = useState('');

  useEffect(() => {  //自訂詞、被移除的詞一有變動，就存進 localStorage，所以下次開啟還在
    try {
      localStorage.setItem('customFillers', JSON.stringify(customFillers));
      localStorage.setItem('removedBuiltinFillers', JSON.stringify(removedBuiltin));
    } catch {
      /* 儲存失敗就忽略 */
    }
  }, [customFillers, removedBuiltin]);

  // 目前生效的清單：內建（扣掉被移除的）＋自訂；長的詞排前面，避免「那個」被「那」先比對掉
  const fillerWords = useMemo(
    () =>
      [...builtinFillerWords.filter((w) => !removedBuiltin.includes(w)), ...customFillers].sort(
        (a, b) => b.length - a.length
      ),
    [customFillers, removedBuiltin]
  );

  const handleAddFiller = () => {  //新增贅詞：不能空白、不能超過 10 字，如果是被移除過的內建詞就直接還原，已經存在就提示
    const word = newFiller.trim();
    if (!word) return;
    if (word.length > 10) {
      alert('贅詞最多 10 個字。');
      return;
    }
    // 如果是被移除過的內建詞，直接還原
    if (removedBuiltin.includes(word)) {
      setRemovedBuiltin((prev) => prev.filter((w) => w !== word));
      setNewFiller('');
      return;
    }
    if (fillerWords.includes(word)) {
      alert(`「${word}」已經在清單中。`);
      return;
    }
    setCustomFillers((prev) => [...prev, word]);
    setNewFiller('');
  };

  const handleRemoveFiller = (word: string) => {  //移除詞：內建詞記入「已移除」，自訂詞直接刪掉，並清掉它的勾選
    if (builtinFillerWords.includes(word)) {
      setRemovedBuiltin((prev) => (prev.includes(word) ? prev : [...prev, word]));
    } else {
      setCustomFillers((prev) => prev.filter((w) => w !== word));
    }
    setSelectedFillers((prev) => {
      const next = { ...prev };
      delete next[word];
      return next;
    });
  };

  const handleRestoreBuiltin = () => setRemovedBuiltin([]);  //一鍵還原所有被移除的內建贅詞
  
  const calculatedIntervals = useMemo(() => {  //只在相依的資料改變時才重算，沒變就用上次結果
    if (segments.length === 0 || videoDuration === 0) return { removals: [], stats: [] };

    const activeWords = Object.entries(selectedFillers)
      .filter(([word, isSelected]) => isSelected)
      .map(([word]) => word);

    const rawRemovalIntervals: { start: number; end: number; word: string }[] = [];
    const statsMap: Record<string, { count: number, timestamps: number[] }> = {};

    const fillerPattern = fillerWords.length > 0 ? fillerWords.map(escapeRegExp).join('|') : '(?!)'; // (?!) 永遠不會匹配，避免清單全空時出錯
    const fillerRegex = new RegExp(`(${fillerPattern})`, 'g');  //把詞庫組成比對規則

    // 登記一個贅詞，並依勾選狀態加入待處理區間
    const registerMatch = (word: string, wordStart: number, wordEnd: number) => {
      if (!statsMap[word]) {
        statsMap[word] = { count: 0, timestamps: [] };
      }
      statsMap[word].count += 1;
      statsMap[word].timestamps.push(wordStart);

      if (activeWords.includes(word)) {
        const start = Math.max(0, wordStart - bufferTime);  //對勾選的詞加上前後緩衝
        const end = Math.min(videoDuration, wordEnd + bufferTime);
        if (end > start) {
          rawRemovalIntervals.push({ start, end, word });
        }
      }
    };

    segments.forEach(seg => {
      const realTokens = (seg.tokens || []).filter(t => !t.text.startsWith('[_'));

      if (realTokens.length > 0) {
        // 優先使用 Whisper 的 token 時間：把 token 串成全文，並記錄每個字屬於哪個 token
        let fullText = '';  //把每句的 token 串成全文，建立「第幾個字屬於哪個 token」的對照表
        const charToToken: number[] = [];
        realTokens.forEach((t, ti) => {
          for (let k = 0; k < t.text.length; k++) charToToken.push(ti);
          fullText += t.text;
        });

        const tokenRegex = new RegExp(fillerRegex.source, 'g'); //比對到贅詞後，回查 token，取得精準時間
        let m: RegExpExecArray | null;
        while ((m = tokenRegex.exec(fullText)) !== null) {
          const first = realTokens[charToToken[m.index]];
          const last = realTokens[charToToken[m.index + m[1].length - 1]];
          const wordStart = first.offsets.from / 1000;
          const wordEnd = Math.max(last.offsets.to / 1000, wordStart + 0.1);
          registerMatch(m[1], wordStart, wordEnd);
        }
        return;
      }

      // 沒有 token 時間時，退回原本的字元平均分配估算
      const segStart = timeToSeconds(seg.timestamps.from);
      const segEnd = timeToSeconds(seg.timestamps.to);
      const segDuration = Math.max(0.2, segEnd - segStart);
      const textLength = Math.max(1, seg.text.length);
      const timePerChar = segDuration / textLength;

      const regex = new RegExp(fillerRegex.source, 'g');
      let match: RegExpExecArray | null;
      while ((match = regex.exec(seg.text)) !== null) {
        const word = match[1];
        const index = match.index;

        let wordStart = segStart + index * timePerChar;
        let wordEnd = wordStart + word.length * timePerChar;

        if (['然後', '那個', '呃', '啊', '那'].includes(word) && index < textLength * 0.3) {
          const shift = 0.2;
          wordStart = Math.max(segStart, wordStart - shift);
          wordEnd = Math.max(wordStart + 0.2, wordEnd - shift);
        }
        registerMatch(word, wordStart, wordEnd);
      }
    });

    const fillerStats = Object.entries(statsMap)
      .map(([word, data]) => ({ word, ...data }))
      .sort((a, b) => b.count - a.count);

    if (rawRemovalIntervals.length === 0) {
      return { removals: [], stats: fillerStats };
    }

    rawRemovalIntervals.sort((a, b) => a.start - b.start);  //排序後合併重疊的區段

    const mergedRemovals: { start: number; end: number; word: string }[] = [];
    let current = { ...rawRemovalIntervals[0] };

    for (let i = 1; i < rawRemovalIntervals.length; i++) {
      const next = rawRemovalIntervals[i];
      if (next.start <= current.end) {
        current.end = Math.max(current.end, next.end);
        if (!current.word.includes(next.word)) {
          current.word += `, ${next.word}`;
        }
      } else {
        mergedRemovals.push(current);
        current = { ...next };
      }
    }
    mergedRemovals.push(current);

    return { removals: mergedRemovals, stats: fillerStats };
  }, [segments, selectedFillers, bufferTime, videoDuration, fillerWords]);

  const fillerStats = calculatedIntervals.stats;  //取出統計表，給畫面顯示
  //自動算出初稿，交給使用者修改，再依修改後的版本算出保留清單
  useEffect(() => {  //自動算好的區段，同步給可編輯的版本
    setEditableRemovals(calculatedIntervals.removals);
  }, [calculatedIntervals.removals]);

  const finalRetentions = useMemo(() => {  //反推出要保留的區段
    if (videoDuration === 0) return [];
    if (editableRemovals.length === 0) return [{ start: 0, end: videoDuration }];

    const sorted = [...editableRemovals].sort((a, b) => a.start - b.start);
    const retentions: { start: number; end: number }[] = [];
    let currentTimeVal = 0;

    sorted.forEach(rem => {
      if (rem.start > currentTimeVal + 0.02) {
        retentions.push({ start: currentTimeVal, end: rem.start });
      }
      currentTimeVal = Math.max(currentTimeVal, rem.end);
    });

    if (currentTimeVal < videoDuration - 0.02) {
      retentions.push({ start: currentTimeVal, end: videoDuration });
    }

    return retentions;
  }, [editableRemovals, videoDuration]);

  useEffect(() => {  //統計表出現新詞時，設定它的預設勾選：在預設清單裡、或是自訂詞，就預設勾選
  if (fillerStats.length === 0) return;
  setSelectedFillers((prev) => {
    const next = { ...prev };
    let changed = false;
    fillerStats.forEach((stat) => {
      if (!(stat.word in next)) {
        // 內建預設勾選的詞，以及使用者自訂的詞，一出現就預設勾選
        next[stat.word] = defaultOnFillers.includes(stat.word) || customFillers.includes(stat.word);
        changed = true;
      }
    });
    return changed ? next : prev;
  });
}, [fillerStats, customFillers]);

  const handleToggleFiller = (word: string) => {  //點一個詞，切換勾選與否
    setSelectedFillers(prev => ({
      ...prev,
      [word]: !prev[word]
    }));
  };

  const handleSelectAll = (select: boolean) => {  //全選或全不選
    const updated: Record<string, boolean> = {};
    fillerStats.forEach(stat => {
      updated[stat.word] = select;
    });
    setSelectedFillers(updated);
  };

  const handleExecuteDeletion = async () => {  //匯出與跳轉
    if (!selectedFile) return;

    const modeName = editMode === 'cut' ? '切除模式' : '靜音模式';
    setIsProcessing(true);
    setStatusMsg(`正在調用 FFmpeg 執行 ${modeName}，請稍候...`);

    try {
      const result = await window.electronAPI.cutVideo({
        videoPath: selectedFile,
        retentions: finalRetentions,
        removals: editableRemovals,
        editMode: editMode
      });

      if (result.success) {
        setStatusMsg(`影片處理成功！已匯出至：${result.outputPath}`);
        alert(`影片處理完成！\n新檔案已儲存至:\n${result.outputPath}`);
      } else {
        setStatusMsg(`影片處理失敗：${result.error}`);
      }
    } catch (error: any) {
      setStatusMsg(`發生未預期的錯誤：${error.message}`);
    }

    setIsProcessing(false);
  };

  const handleSeek = (seconds: number) => {  //把影片跳到指定秒數並播放，給播放預覽用
    if (!videoRef.current) return;
    try {
      if (isNaN(seconds)) return;
      videoRef.current.currentTime = seconds;
      videoRef.current.play().catch(e => console.log("播放提示:", e.message));
    } catch (error) {
      console.error("跳轉錯誤:", error);
    }
  };

  const handleSelectVideo = async () => {  //請主程序開檔案視窗，拿回路徑，並清空舊資料
  if (isProcessing) return;
  const filePath = await window.electronAPI.selectVideo();
  if (filePath) {
    setSelectedFile(filePath);
    setStatusMsg('');
    setSegments([]);
    setSelectedFillers({});
    setEditableRemovals([]);
    setVideoDuration(0);
    setCurrentTime(0);
    setVideoResolution('讀取中...');
    setVideoFps('未提供');
  }
};

  const handleExtractAudio = async () => {  //先呼叫 extractAudio 抽音訊，成功再呼叫 transcribeAudio 辨識，結果轉成繁體後存進 segments
    if (!selectedFile) return;
    setIsProcessing(true);
    setSegments([]);
    setStatusMsg('正在透過 FFmpeg 萃取音訊中...');
    
    const result = await window.electronAPI.extractAudio(selectedFile);
    if (result.success) {
      setStatusMsg('音訊萃取成功！正在啟動本地 Whisper AI 進行轉錄...');
      const whisperResult = await window.electronAPI.transcribeAudio(result.audioPath!);
      
      if (whisperResult.success) {
        // Whisper 有時輸出簡體，統一轉成繁體後再比對贅詞
        const transcribedSegments = (whisperResult.data?.transcription || []).map((seg) => ({
          ...seg,
          text: toTraditional(seg.text),
          tokens: seg.tokens?.map((t) => ({ ...t, text: toTraditional(t.text) })),
        }));
        setSegments(transcribedSegments);
        setStatusMsg(`AI 語音辨識完成！提取 ${transcribedSegments.length} 個句段。`);
      } else {
        setStatusMsg(`Whisper 辨識失敗：${whisperResult.error}`);
      }
    } else {
      setStatusMsg(`音訊萃取錯誤：${result.error}`);
    }
    setIsProcessing(false);
  };

    const videoSrc = selectedFile  //把路徑組成 atom:/// 網址
    ? `atom:///${selectedFile
        .replace(/\\/g, '/')
        .split('/')
        .map((seg, i) => (i === 0 && /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)))
        .join('/')}`
    : '';

  useEffect(() => {  //影片載入後，建立波形與時間軸、讀出長度與解析度、讓波形和影片同步、更新目前播放位置
    if (videoRef.current && waveformRef.current && timelineRef.current && videoSrc) {
      const wsRegions = RegionsPlugin.create();
      wsRegionsRef.current = wsRegions;

      wavesurferRef.current = WaveSurfer.create({
        container: waveformRef.current,
        waveColor: '#fda4af',
        progressColor: '#f43f5e',
        cursorColor: '#ffffff',
        cursorWidth: 2,
        barWidth: 2,
        barGap: 1,
        height: 55,
        media: videoRef.current,    
        minPxPerSec: 50,
        fillParent: false,
        dragToSeek: { debounceTime: 50 },
        plugins: [
          Timeline.create({
            container: timelineRef.current,
            height: 24,               
            timeInterval: 1,
            primaryLabelInterval: 5,
            formatTimeCallback: (seconds) => {
              const mins = Math.floor(seconds / 60);
              const secs = Math.floor(seconds % 60);
              return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
            },
            style: { fontSize: '11px', color: '#9ca3af' },
          }),
          wsRegions,
        ],
      });

      videoRef.current.removeAttribute('crossorigin');
      wavesurferRef.current.on('decode', () => rebuildRegions());
      let wasPlaying = false;
      wavesurferRef.current.on('dragstart', () => {
        wasPlaying = !!videoRef.current && !videoRef.current.paused;
        videoRef.current?.pause();
      });
      wavesurferRef.current.on('dragend', () => {
        if (wasPlaying) videoRef.current?.play().catch(() => undefined);
      });
      wavesurferRef.current.load(videoSrc);

      wsRegions.on('region-updated', (region) => {
        const index = parseInt(region.id.replace('region-', ''));  //使用者拖曳紅色區塊時，更新 editableRemovals
        if (!isNaN(index)) {
          setEditableRemovals(prev => prev.map((item, i) => {
            if (i === index) {
              return { ...item, start: region.start, end: region.end };
            }
            return item;
          }));
        }
      });

      const handleLoadedMetadata = () => {
        if (videoRef.current) {
          setVideoDuration(videoRef.current.duration);
          setVideoResolution(`${videoRef.current.videoWidth} x ${videoRef.current.videoHeight}`);
        }
      };
      videoRef.current.addEventListener('loadedmetadata', handleLoadedMetadata);
      // 事件可能在綁定前就已觸發，補抓一次
        if (videoRef.current.readyState >= 1) handleLoadedMetadata();

      const handleTimeUpdate = () => {
        if (videoRef.current) {
          setCurrentTime(videoRef.current.currentTime);
          if (wavesurferRef.current && Math.abs(wavesurferRef.current.getCurrentTime() - videoRef.current.currentTime) > 0.1) {
            wavesurferRef.current.setTime(videoRef.current.currentTime);
          }
        }
      };
      videoRef.current.addEventListener('timeupdate', handleTimeUpdate);

      return () => {
        if (videoRef.current) {
          videoRef.current.removeEventListener('timeupdate', handleTimeUpdate);
          videoRef.current.removeEventListener('loadedmetadata', handleLoadedMetadata);
        }
        if (wavesurferRef.current) wavesurferRef.current.destroy();
      };
    }
  }, [videoSrc]);

      const removalsRef = useRef(calculatedIntervals.removals);
      removalsRef.current = calculatedIntervals.removals;

      const rebuildRegions = () => {  //把待刪除區段畫成紅色區塊，可拖曳、縮放
        const regions = wsRegionsRef.current;
        if (!regions) return;
        regions.clearRegions();
        removalsRef.current.forEach((rem, idx) => {
          regions.addRegion({
            id: `region-${idx}`,
            start: rem.start,
            end: rem.end,
            color: 'rgba(239, 68, 68, 0.5)',
            drag: true,
            resize: true,
          });
        });
      };

      useEffect(() => {
        rebuildRegions();
      }, [calculatedIntervals.removals, videoSrc]);

  return (
    <div style={{ backgroundColor: '#121212', color: '#e5e7eb', fontFamily: 'Microsoft JhengHei, sans-serif', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      
      {/* 頂部狀態列 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#18181b', padding: '8px 16px', borderBottom: '1px solid #27272a', fontSize: '0.85em' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontWeight: 'bold', color: '#f43f5e' }}>智慧教學影片剪輯系統</span>
          {statusMsg && <span style={{ color: '#a1a1aa' }}>| {statusMsg}</span>}
        </div>
        {selectedFile && (
          <button
            onClick={handleExecuteDeletion}
            disabled={isProcessing || segments.length === 0}
            style={{ padding: '5px 14px', fontSize: '0.9em', backgroundColor: isProcessing || segments.length === 0 ? '#3f3f46' : '#f43f5e', color: 'white', border: 'none', borderRadius: '4px', cursor: isProcessing || segments.length === 0 ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}
          >
            {isProcessing ? '處理中...' : `匯出結果 (${editMode === 'cut' ? '切除' : '靜音'})`}
          </button>
        )}
      </div>

      {/* 上半部：1. 素材區 (寬度 320px) | 3. 播放器 | 4. 調整區 (寬度 380px) */}
      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr 380px', height: '56vh', borderBottom: '1px solid #27272a', backgroundColor: '#09090b' }}>
        
        {/* 1. 素材區 (左上) ＋ 影片 Metadata 資訊 */}
        <div style={{ borderRight: '1px solid #27272a', display: 'flex', flexDirection: 'column', backgroundColor: '#18181b' }}>
          <div style={{ padding: '10px 14px', borderBottom: '1px solid #27272a', fontWeight: 'bold', fontSize: '0.9em', color: '#a1a1aa' }}>
            📁 素材區
          </div>
          <div style={{ flex: 1, padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <button 
              onClick={handleSelectVideo}
              style={{ width: '100%', padding: '10px', backgroundColor: '#27272a', color: '#fff', border: '1px solid #3f3f46', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.9em' }}
            >
              + 匯入影片檔案
            </button>
            {selectedFile && segments.length === 0 && (
              <button
                onClick={handleExtractAudio}
                disabled={isProcessing}
                style={{ width: '100%', padding: '10px', backgroundColor: '#10b981', color: '#fff', border: 'none', borderRadius: '6px', cursor: isProcessing ? 'not-allowed' : 'pointer', fontWeight: 'bold', fontSize: '0.9em' }}
              >
                {isProcessing ? 'AI 分析中...' : '開始 AI 語音辨識'}
              </button>
            )}

            {/* 影片詳細屬性 (Metadata) */}
            {selectedFile && (
              <div style={{ backgroundColor: '#27272a', padding: '10px', borderRadius: '6px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.8em', color: '#d4d4d8', marginTop: '4px' }}>
                <span style={{ fontWeight: 'bold', color: '#f43f5e', borderBottom: '1px solid #3f3f46', paddingBottom: '4px' }}>影片屬性資訊</span>
                <div><strong>解析度:</strong> {videoResolution}</div>
                <div><strong>總時長:</strong> {videoDuration > 0 ? formatSeconds(videoDuration) : '計算中...'}</div>
                <div><strong>影格率:</strong> {videoFps}</div>
                <div style={{ wordBreak: 'break-all', color: '#a1a1aa', marginTop: '2px' }}><strong>路徑:</strong> {selectedFile}</div>
              </div>
            )}
          </div>
        </div>

        {/* 3. 播放器 (中上) */}
        <div style={{ display: 'flex', flexDirection: 'column', backgroundColor: '#000', justifyContent: 'center', alignItems: 'center', position: 'relative', overflow: 'hidden', height: '100%' }}>
          {selectedFile ? (
            <video 
              ref={videoRef}
              src={videoSrc}
              controls 
              style={{ width: '100%', height: '100%', maxHeight: '100%', objectFit: 'contain' }}
            />
          ) : (
            <div style={{ color: '#52525b', fontSize: '0.95em' }}>請先於左側素材區匯入影片</div>
          )}
        </div>

        {/* 4. 調整與檢視區 (右上，已加寬至 380px 且逐字稿設為 flex: 1 彈性延展) */}
        <div style={{ borderLeft: '1px solid #27272a', display: 'flex', flexDirection: 'column', backgroundColor: '#18181b', overflow: 'hidden' }}>
          <div style={{ padding: '10px 14px', borderBottom: '1px solid #27272a', fontWeight: 'bold', fontSize: '0.9em', color: '#a1a1aa' }}>
            調整與檢視區
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            
            {/* 模式與緩衝設定 */}
            <div style={{ backgroundColor: '#27272a', padding: '10px', borderRadius: '6px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.85em', fontWeight: 'bold', color: '#f43f5e' }}>處理模式：</span>
                <div style={{ display: 'flex', gap: '10px', fontSize: '0.85em' }}>
                  <label style={{ cursor: 'pointer' }}><input type="radio" name="editMode" value="cut" checked={editMode === 'cut'} onChange={() => setEditMode('cut')} style={{ accentColor: '#f43f5e' }} /> 切除</label>
                  <label style={{ cursor: 'pointer' }}><input type="radio" name="editMode" value="mute" checked={editMode === 'mute'} onChange={() => setEditMode('mute')} style={{ accentColor: '#f43f5e' }} /> 靜音</label>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85em' }}>
                <span style={{ color: '#d4d4d8' }}>緩衝時間: {bufferTime.toFixed(2)}s</span>
                <input 
                  type="range" min="0.05" max="0.4" step="0.05" value={bufferTime} 
                  onChange={(e) => setBufferTime(parseFloat(e.target.value))}
                  style={{ width: '110px', accentColor: '#f43f5e', cursor: 'pointer' }}
                />
              </div>
            </div>

            {/* 贅詞快速勾選 */}
            {fillerStats.length > 0 && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <span style={{ fontSize: '0.8em', fontWeight: 'bold', color: '#a1a1aa' }}>贅詞過濾開關</span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button onClick={() => handleSelectAll(true)} style={{ padding: '1px 6px', fontSize: '0.75em', backgroundColor: '#3f3f46', color: '#fff', border: 'none', borderRadius: '3px', cursor: 'pointer' }}>全選</button>
                    <button onClick={() => handleSelectAll(false)} style={{ padding: '1px 6px', fontSize: '0.75em', backgroundColor: '#3f3f46', color: '#fff', border: 'none', borderRadius: '3px', cursor: 'pointer' }}>全留</button>
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', maxHeight: '70px', overflowY: 'auto' }}>
                  {fillerStats.map((stat, i) => {
                    const isChecked = selectedFillers[stat.word] === true;
                    return (
                      <button
                        key={i}
                        onClick={() => handleToggleFiller(stat.word)}
                        style={{
                          padding: '2px 6px',
                          fontSize: '0.75em',
                          borderRadius: '3px',
                          border: `1px solid ${isChecked ? '#f43f5e' : '#3f3f46'}`,
                          backgroundColor: isChecked ? 'rgba(244, 63, 94, 0.15)' : '#27272a',
                          color: isChecked ? '#f43f5e' : '#a1a1aa',
                          cursor: 'pointer',
                          fontWeight: 'bold'
                        }}
                      >
                        {stat.word} ({stat.count})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 新增／管理贅詞 */}
            <div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  value={newFiller}
                  onChange={(e) => setNewFiller(e.target.value)}
                  onKeyDown={(e) => {
                    // 輸入法選字時按 Enter 不要觸發新增
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleAddFiller();
                  }}
                  placeholder="輸入要新增的贅詞"
                  style={{ flex: 1, padding: '3px 8px', fontSize: '0.8em', backgroundColor: '#18181b', color: '#fff', border: '1px solid #3f3f46', borderRadius: '4px' }}
                />
                <button
                  onClick={handleAddFiller}
                  style={{ padding: '3px 10px', fontSize: '0.8em', backgroundColor: '#3f3f46', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                >
                  新增
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px', alignItems: 'center' }}>
                <span style={{ fontSize: '0.75em', color: '#a1a1aa' }}>偵測清單：</span>
                {fillerWords.map((w) => (
                  <span
                    key={w}
                    style={{ fontSize: '0.75em', padding: '1px 6px', backgroundColor: '#27272a', color: '#e4e4e7', border: '1px solid #3f3f46', borderRadius: '10px' }}
                  >
                    {w}{' '}
                    <span onClick={() => handleRemoveFiller(w)} style={{ cursor: 'pointer', color: '#f43f5e' }} title="從清單移除">×</span>
                  </span>
                ))}
                {removedBuiltin.length > 0 && (
                  <button
                    onClick={handleRestoreBuiltin}
                    style={{ padding: '1px 8px', fontSize: '0.75em', backgroundColor: 'transparent', color: '#a1a1aa', border: '1px dashed #52525b', borderRadius: '10px', cursor: 'pointer' }}
                  >
                    還原內建詞 ({removedBuiltin.length})
                  </button>
                )}
              </div>
            </div>

            {/* 待處理時間段清單 */}
            <div>
              <span style={{ fontSize: '0.8em', fontWeight: 'bold', color: '#f43f5e', display: 'block', marginBottom: '4px' }}>
                待處理時間段 ({editableRemovals.length})
              </span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', maxHeight: '90px', overflowY: 'auto' }}>
                {editableRemovals.map((rem, idx) => (
                  <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#27272a', padding: '3px 6px', borderRadius: '4px', fontSize: '0.75em' }}>
                    <span style={{ fontWeight: 'bold', color: '#f43f5e' }}>#{idx+1} [{rem.word}]</span>
                    <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                      <span style={{ color: '#a1a1aa', fontFamily: 'monospace' }}>{rem.start.toFixed(1)}s-{rem.end.toFixed(1)}s</span>
                      <button onClick={() => handleSeek(rem.start)} style={{ padding: '1px 4px', fontSize: '0.7em', backgroundColor: '#3f3f46', color: '#fff', border: 'none', borderRadius: '3px', cursor: 'pointer' }}>預覽</button>
                    </div>
                  </div>
                ))}
                {editableRemovals.length === 0 && <span style={{ color: '#52525b', fontSize: '0.75em', fontStyle: 'italic' }}>無待處理區間</span>}
              </div>
            </div>

            {/* 逐字稿導航 (設為 flex: 1 彈性延展) */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: '180px' }}>
              <span style={{ fontSize: '0.8em', fontWeight: 'bold', color: '#a1a1aa', display: 'block', marginBottom: '4px' }}>
                逐字稿與即時跳轉
              </span>
              <div style={{ flex: 1, overflowY: 'auto', border: '1px solid #27272a', borderRadius: '4px', padding: '6px', backgroundColor: '#121212', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {segments.map((seg, index) => {
                  const segStart = timeToSeconds(seg.timestamps.from);
                  const segEnd = timeToSeconds(seg.timestamps.to);
                  const isCurrent = currentTime >= segStart && currentTime <= segEnd;

                  return (
                    <div 
                      key={index} 
                      onClick={() => handleSeek(segStart)}
                      style={{ 
                        padding: '4px 6px', 
                        borderRadius: '4px', 
                        cursor: 'pointer', 
                        backgroundColor: isCurrent ? 'rgba(244, 63, 94, 0.2)' : '#18181b',
                        border: `1px solid ${isCurrent ? '#f43f5e' : '#27272a'}`,
                        transition: 'background 0.2s'
                      }}
                    >
                      <span style={{ fontSize: '0.65em', fontFamily: 'monospace', color: '#a1a1aa', fontWeight: 'bold', display: 'block', marginBottom: '1px' }}>
                        {seg.timestamps.from.replace(/[,.].*$/, '')}
                      </span>
                      <span style={{ fontSize: '0.8em', color: '#e5e7eb', lineHeight: '1.3' }}>
                        {seg.text}
                      </span>
                    </div>
                  );
                })}
                {segments.length === 0 && <span style={{ color: '#52525b', fontSize: '0.75em', fontStyle: 'italic', textAlign: 'center', marginTop: '15px' }}>尚未進行 AI 語音分析</span>}
              </div>
            </div>

          </div>
        </div>

      </div>

      {/* 下半部：2. 剪輯區 (時間軸與音波) */}
      <div style={{ flex: 1, backgroundColor: '#18181b', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '6px 14px', borderBottom: '1px solid #27272a', fontWeight: 'bold', fontSize: '0.85em', color: '#a1a1aa', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>剪輯區 (音軌與時間軸 — 可直接拖曳紅色區塊調整範圍)</span>
          {segments.length > 0 && <span style={{ fontSize: '0.8em', color: '#f43f5e' }}>點擊下方波形可任意跳轉播放時間</span>}
        </div>
        <div className="editor-timeline-container" style={{ flex: 1, padding: '10px 16px', overflowX: 'auto', backgroundColor: '#09090b', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div ref={timelineRef} style={{ width: '100%', cursor: 'pointer' }} />
          <div ref={waveformRef} className="wave-container" style={{ width: '100%', cursor: 'pointer', marginTop: '4px' }} />
        </div>
      </div>

    </div>
  );
};

const container = document.getElementById('root'); //找到網頁裡 id 是 root 的位置，把 App 畫面放進去，這就是畫面端的入口
if (container) {
  const root = createRoot(container);
  root.render(<App />);
}