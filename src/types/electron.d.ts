export interface ElectronWindowAPI {
  isElectron: boolean;
  minimize: () => void;
  toggleMaximize: () => void;
  close: () => void;
  toggleAlwaysOnTop: () => Promise<boolean>;
  getWindowState: () => Promise<{
    isMaximized: boolean;
    isAlwaysOnTop: boolean;
    platform: string;
  }>;
  onMaximizedChange: (callback: (isMaximized: boolean) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronWindowAPI;
  }
}
