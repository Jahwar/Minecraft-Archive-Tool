const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;

// Default paths
const defaultWorldsPath = process.env.APPDATA 
  ? path.join(process.env.APPDATA, '.minecraft', 'saves')
  : path.join(app.getPath('home'), '.minecraft', 'saves');

const defaultBackupPath = path.join(app.getPath('documents'), 'Minecraft-Backups');

const configPath = path.join(app.getPath('userData'), 'config.json');

// Ensure base directories exist on startup
function ensureDirectories(settings) {
  try {
    if (!fs.existsSync(settings.backupPath)) {
      fs.mkdirSync(settings.backupPath, { recursive: true });
    }
  } catch (e) {
    console.error("Failed to verify/create backup path directory", e);
  }
}

// Load and Save Settings helper
function loadSettings() {
  let settings = {
    minecraftWorldsPath: defaultWorldsPath,
    backupPath: defaultBackupPath
  };

  if (fs.existsSync(configPath)) {
    try {
      const data = fs.readFileSync(configPath, 'utf-8');
      const parsed = JSON.parse(data);
      settings = { ...settings, ...parsed };
    } catch (e) {
      console.error("Failed to parse config.json, resetting to defaults", e);
    }
  }

  ensureDirectories(settings);
  return settings;
}

function saveSettings(settings) {
  try {
    fs.writeFileSync(configPath, JSON.stringify(settings, null, 2), 'utf-8');
    ensureDirectories(settings);
    return true;
  } catch (e) {
    console.error("Failed to save config.json", e);
    return false;
  }
}

// Recurse directories to gather all file paths
async function getAllFiles(dir, fileList = []) {
  const files = await fs.promises.readdir(dir, { withFileTypes: true });
  for (const file of files) {
    const filePath = path.join(dir, file.name);
    if (file.isDirectory()) {
      await getAllFiles(filePath, fileList);
    } else {
      fileList.push(filePath);
    }
  }
  return fileList;
}

// Custom progress-tracked copy engine
async function copyFolderWithProgress(srcDir, destDir, webContents) {
  await fs.promises.mkdir(destDir, { recursive: true });
  const files = await getAllFiles(srcDir);
  const totalFiles = files.length;
  
  if (totalFiles === 0) {
    webContents.send('backup-progress', { status: 'completed', percent: 100 });
    return;
  }

  let copiedCount = 0;
  // Copy files in batches to keep UI fluid and fast
  for (const file of files) {
    const relativePath = path.relative(srcDir, file);
    const targetPath = path.join(destDir, relativePath);
    const targetDir = path.dirname(targetPath);
    
    await fs.promises.mkdir(targetDir, { recursive: true });
    await fs.promises.copyFile(file, targetPath);
    
    copiedCount++;
    const percent = Math.round((copiedCount / totalFiles) * 100);
    webContents.send('backup-progress', { 
      status: 'copying', 
      percent, 
      currentFile: relativePath 
    });
  }
  
  webContents.send('backup-progress', { status: 'completed', percent: 100 });
}

// Calculate directory size
async function getFolderSize(dir) {
  let totalSize = 0;
  try {
    const files = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const file of files) {
      const filePath = path.join(dir, file.name);
      if (file.isDirectory()) {
        totalSize += await getFolderSize(filePath);
      } else {
        const stats = await fs.promises.stat(filePath);
        totalSize += stats.size;
      }
    }
  } catch (e) {
    // Return 0 if folder can't be read (e.g. deleted mid-scan)
  }
  return totalSize;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    title: "Minecraft Backup Tool",
    autoHideMenuBar: true
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// App Lifecycle
app.whenReady().then(() => {
  createWindow();
  
  // Create folders on startup
  loadSettings();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// IPC Handler Registrations
ipcMain.handle('get-settings', () => {
  return loadSettings();
});

ipcMain.handle('save-settings', (event, settings) => {
  return saveSettings(settings);
});

ipcMain.handle('select-folder', async (event, type) => {
  const settings = loadSettings();
  const defaultPath = type === 'worlds' ? settings.minecraftWorldsPath : settings.backupPath;
  
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: fs.existsSync(defaultPath) ? defaultPath : undefined
  });
  
  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

ipcMain.handle('get-worlds', async () => {
  const settings = loadSettings();
  const worldsPath = settings.minecraftWorldsPath;
  
  if (!fs.existsSync(worldsPath)) {
    return [];
  }
  
  try {
    const files = await fs.promises.readdir(worldsPath, { withFileTypes: true });
    const worlds = [];
    
    for (const file of files) {
      if (file.isDirectory()) {
        const folderPath = path.join(worldsPath, file.name);
        const levelDatPath = path.join(folderPath, 'level.dat');
        
        // Verify standard Minecraft world directory structure
        if (fs.existsSync(levelDatPath)) {
          const stats = await fs.promises.stat(levelDatPath);
          
          // Attempt to extract high-fidelity world icon
          const iconPath = path.join(folderPath, 'icon.png');
          let iconBase64 = null;
          if (fs.existsSync(iconPath)) {
            try {
              const iconBuffer = await fs.promises.readFile(iconPath);
              iconBase64 = `data:image/png;base64,${iconBuffer.toString('base64')}`;
            } catch (e) {
              // Proceed without custom icon on read failure
            }
          }
          
          worlds.push({
            folderName: file.name,
            lastModified: stats.mtime.getTime(),
            icon: iconBase64
          });
        }
      }
    }
    
    return worlds.sort((a, b) => b.lastModified - a.lastModified);
  } catch (e) {
    console.error("Error scanning worlds folder:", e);
    return [];
  }
});

ipcMain.handle('get-backups', async () => {
  const settings = loadSettings();
  const backupPath = settings.backupPath;
  
  if (!fs.existsSync(backupPath)) {
    return [];
  }
  
  try {
    const files = await fs.promises.readdir(backupPath, { withFileTypes: true });
    const backups = [];
    
    for (const file of files) {
      if (file.isDirectory()) {
        const folderPath = path.join(backupPath, file.name);
        const stats = await fs.promises.stat(folderPath);
        const sizeBytes = await getFolderSize(folderPath);
        
        let worldName = file.name;
        let backupDate = stats.mtime;
        
        // Parse metadata out of the naming pattern: FolderName-Backup-YYYY-MM-DD_HH-mm-ss
        const backupPattern = /-Backup-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})$/;
        const match = file.name.match(backupPattern);
        
        if (match) {
          worldName = file.name.replace(backupPattern, '');
          const year = parseInt(match[1], 10);
          const month = parseInt(match[2], 10) - 1;
          const day = parseInt(match[3], 10);
          const hour = parseInt(match[4], 10);
          const minute = parseInt(match[5], 10);
          const second = parseInt(match[6], 10);
          
          backupDate = new Date(year, month, day, hour, minute, second);
        }
        
        backups.push({
          folderName: file.name,
          worldName: worldName,
          timestamp: backupDate.getTime(),
          size: sizeBytes
        });
      }
    }
    
    return backups.sort((a, b) => b.timestamp - a.timestamp);
  } catch (e) {
    console.error("Error scanning backups folder:", e);
    return [];
  }
});

ipcMain.handle('create-backup', async (event, worldFolderName) => {
  const settings = loadSettings();
  const srcDir = path.join(settings.minecraftWorldsPath, worldFolderName);
  
  if (!fs.existsSync(srcDir)) {
    throw new Error("Target world folder does not exist");
  }
  
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  
  const destDirName = `${worldFolderName}-Backup-${timestamp}`;
  const destDir = path.join(settings.backupPath, destDirName);
  
  try {
    await copyFolderWithProgress(srcDir, destDir, event.sender);
    return { success: true, folderName: destDirName };
  } catch (e) {
    console.error("Backup routine failed:", e);
    event.sender.send('backup-progress', { status: 'failed', error: e.message });
    throw e;
  }
});

ipcMain.handle('duplicate-backup', async (event, backupFolderName) => {
  const settings = loadSettings();
  const srcDir = path.join(settings.backupPath, backupFolderName);
  
  if (!fs.existsSync(srcDir)) {
    throw new Error("Target backup folder does not exist");
  }
  
  let worldName = backupFolderName;
  const backupPattern = /-Backup-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})$/;
  if (backupFolderName.match(backupPattern)) {
    worldName = backupFolderName.replace(backupPattern, '');
  }
  
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  
  const destDirName = `${worldName}-Backup-${timestamp}`;
  const destDir = path.join(settings.backupPath, destDirName);
  
  try {
    await copyFolderWithProgress(srcDir, destDir, event.sender);
    return { success: true, folderName: destDirName };
  } catch (e) {
    console.error("Backup duplication failed:", e);
    event.sender.send('backup-progress', { status: 'failed', error: e.message });
    throw e;
  }
});

ipcMain.handle('delete-backup', async (event, backupFolderName) => {
  const settings = loadSettings();
  const folderPath = path.join(settings.backupPath, backupFolderName);
  
  if (!fs.existsSync(folderPath)) {
    throw new Error("Target backup folder does not exist");
  }
  
  try {
    fs.rmSync(folderPath, { recursive: true, force: true });
    return { success: true };
  } catch (e) {
    console.error("Backup deletion failed:", e);
    throw e;
  }
});

ipcMain.handle('restore-backup', async (event, { backupFolderName, targetWorldFolderName, overwrite }) => {
  const settings = loadSettings();
  const srcDir = path.join(settings.backupPath, backupFolderName);
  const destDir = path.join(settings.minecraftWorldsPath, targetWorldFolderName);

  // Security bounds checks
  const srcRelative = path.relative(settings.backupPath, srcDir);
  if (srcRelative.startsWith('..') || path.isAbsolute(srcRelative)) {
    throw new Error("Invalid backup folder path");
  }

  const destRelative = path.relative(settings.minecraftWorldsPath, destDir);
  if (destRelative.startsWith('..') || path.isAbsolute(destRelative)) {
    throw new Error("Invalid target world path");
  }

  if (!fs.existsSync(srcDir)) {
    throw new Error("Source backup folder does not exist");
  }

  try {
    if (overwrite) {
      if (fs.existsSync(destDir)) {
        // Safe removal of existing world folder to prevent leftovers
        fs.rmSync(destDir, { recursive: true, force: true });
      }
    } else {
      if (fs.existsSync(destDir)) {
        throw new Error("A world folder with that name already exists");
      }
    }

    await copyFolderWithProgress(srcDir, destDir, event.sender);
    return { success: true };
  } catch (e) {
    console.error("Backup restoration failed:", e);
    event.sender.send('backup-progress', { status: 'failed', error: e.message });
    throw e;
  }
});

ipcMain.handle('open-backups-folder', async () => {
  const settings = loadSettings();
  try {
    if (!fs.existsSync(settings.backupPath)) {
      fs.mkdirSync(settings.backupPath, { recursive: true });
    }
    await shell.openPath(settings.backupPath);
    return { success: true };
  } catch (e) {
    console.error("Failed to open backups folder:", e);
    throw e;
  }
});

