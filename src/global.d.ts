declare module '*.css';

interface Window {
  electronAPI: {
    selectVideo: () => Promise<string | null>;
    extractAudio: (videoPath: string) => Promise<{ success: boolean; audioPath?: string; error?: string }>;
    transcribeAudio: (audioPath: string) => Promise<{
      success: boolean;
      data?: {
        transcription?: Array<{
          timestamps: { from: string; to: string };
          text: string;
          tokens?: Array<{ text: string; offsets: { from: number; to: number }; p: number }>;
        }>;
      };
      error?: string;
    }>;
    cutVideo: (data: {
      videoPath: string;
      retentions: Array<{ start: number; end: number }>;
      removals: Array<{ start: number; end: number; word?: string }>;
      editMode: 'cut' | 'mute';
    }) => Promise<{ success: boolean; outputPath?: string; error?: string }>;
  };
}