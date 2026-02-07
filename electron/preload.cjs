const { contextBridge, ipcRenderer } = require('electron');

// Signal that preload loaded (visible in terminal via main process)
ipcRenderer.send('preload-ready');

contextBridge.exposeInMainWorld('electronAPI', {
  // Search files
  searchFiles: (query) => ipcRenderer.invoke('search-files', query),

  // Open file in Finder
  openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),

  // Open file directly
  openFileDirectly: (filePath) => ipcRenderer.invoke('open-file-directly', filePath),

  // Hide window
  hideWindow: () => ipcRenderer.invoke('hide-window'),

  // Get index status
  getIndexStatus: () => ipcRenderer.invoke('get-index-status'),

  // Resize window based on results
  resizeWindow: (hasResults, resultCount) => ipcRenderer.invoke('resize-window', { hasResults, resultCount }),

  // Listen for index progress updates
  onIndexProgress: (callback) => {
    const handler = (event, status) => callback(status);
    ipcRenderer.on('index-progress', handler);
    return () => ipcRenderer.removeListener('index-progress', handler);
  },

  // Listen for model loading progress
  onModelProgress: (callback) => {
    const handler = (event, status) => callback(status);
    ipcRenderer.on('model-progress', handler);
    return () => ipcRenderer.removeListener('model-progress', handler);
  },

  // Listen for window shown event
  onWindowShown: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('window-shown', handler);
    return () => ipcRenderer.removeListener('window-shown', handler);
  },

  // Listen for window hidden event
  onWindowHidden: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('window-hidden', handler);
    return () => ipcRenderer.removeListener('window-hidden', handler);
  },

  // Log to main process (visible in terminal)
  log: (...args) => ipcRenderer.send('log', ...args)
});
