const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getWorlds: () => ipcRenderer.invoke('get-worlds'),
  getBackups: () => ipcRenderer.invoke('get-backups'),
  createBackup: (worldFolderName) => ipcRenderer.invoke('create-backup', worldFolderName),
  deleteBackup: (backupFolderName) => ipcRenderer.invoke('delete-backup', backupFolderName),
  duplicateBackup: (backupFolderName) => ipcRenderer.invoke('duplicate-backup', backupFolderName),
  restoreBackup: (backupFolderName, targetWorldFolderName, overwrite) => ipcRenderer.invoke('restore-backup', { backupFolderName, targetWorldFolderName, overwrite }),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
  selectFolder: (type) => ipcRenderer.invoke('select-folder', type),
  openBackupsFolder: () => ipcRenderer.invoke('open-backups-folder'),
  onBackupProgress: (callback) => {
    const subscription = (event, data) => callback(data);
    ipcRenderer.on('backup-progress', subscription);
    return () => {
      ipcRenderer.removeListener('backup-progress', subscription);
    };
  }
});
