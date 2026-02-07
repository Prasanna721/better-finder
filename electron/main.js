import { app, BrowserWindow, globalShortcut, ipcMain, shell } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import { SearchService } from './services/search-service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;
let searchService = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 680,
    height: 200,
    frame: false,
    transparent: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#ffffff',
    hasShadow: true,
    roundedCorners: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  // Center window on screen
  mainWindow.center();

  // Load the app
  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    // Load the built app
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // Resize window based on content
  mainWindow.webContents.on('did-finish-load', () => {
    console.log('Window content loaded');
    // mainWindow.webContents.openDevTools({ mode: 'detach' });
  });

  // Hide on blur
  mainWindow.on('blur', () => {
    hideWindow();
  });

  // Prevent window from being destroyed
  mainWindow.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      hideWindow();
    }
  });
}

function showWindow() {
  if (mainWindow) {
    mainWindow.center();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('window-shown');
  }
}

function hideWindow() {
  if (mainWindow) {
    mainWindow.hide();
    mainWindow.webContents.send('window-hidden');
  }
}

function toggleWindow() {
  if (mainWindow?.isVisible()) {
    hideWindow();
  } else {
    showWindow();
  }
}

async function initServices() {
  console.log('Initializing services...');

  searchService = new SearchService({
    onReady: (status) => {
      mainWindow?.webContents.send('index-progress', {
        stage: 'ready',
        total: status.total || 0,
        indexed: status.total || 0,
        isIndexing: false
      });
    }
  });
  await searchService.init();
}

// IPC Handlers
function setupIPC() {
  ipcMain.on('preload-ready', () => {
    console.log('[main] preload ready');
  });

  ipcMain.on('log', (event, ...args) => {
    console.log('[renderer]', ...args);
  });

  ipcMain.handle('search-files', async (event, query) => {
    if (!searchService) return [];
    try {
      console.log('[main] search-files:', query);
      return await searchService.search(query, 10);
    } catch (error) {
      console.error('Search error:', error);
      return [];
    }
  });

  ipcMain.handle('resize-window', (event, { hasResults, resultCount }) => {
    if (!mainWindow) return;
    const baseHeight = 72;
    const resultHeight = 52;
    const maxResults = 8;
    const hintsHeight = 36;

    if (hasResults) {
      const resultsHeight = Math.min(resultCount, maxResults) * resultHeight;
      mainWindow.setSize(680, baseHeight + resultsHeight + hintsHeight);
    } else {
      mainWindow.setSize(680, baseHeight);
    }
    mainWindow.center();
  });

  ipcMain.handle('open-file', async (event, filePath) => {
    try {
      await shell.showItemInFolder(filePath);
      return true;
    } catch (error) {
      console.error('Open file error:', error);
      return false;
    }
  });

  ipcMain.handle('open-file-directly', async (event, filePath) => {
    try {
      await shell.openPath(filePath);
      return true;
    } catch (error) {
      console.error('Open file directly error:', error);
      return false;
    }
  });

  ipcMain.handle('get-index-status', () => {
    if (!searchService) return { total: 0, indexed: 0, isIndexing: false, cacheSize: 0 };
    return searchService.getStatus();
  });

  ipcMain.handle('hide-window', () => {
    hideWindow();
  });
}

app.whenReady().then(async () => {
  createWindow();
  setupIPC();

  // Register global shortcut (Ctrl+Space or Cmd+Space on Mac)
  const shortcut = 'Control+Space';
  const registered = globalShortcut.register(shortcut, toggleWindow);

  if (!registered) {
    console.error('Failed to register global shortcut');
  } else {
    console.log(`Global shortcut ${shortcut} registered`);
  }

  // Initialize services after window is created (don't block UI)
  initServices().catch((err) => {
    console.error('Service init failed:', err);
  });

  // Show window after initial setup
  setTimeout(() => {
    showWindow();
  }, 500);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  searchService?.dispose();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  } else {
    showWindow();
  }
});

app.on('before-quit', () => {
  app.isQuitting = true;
});
