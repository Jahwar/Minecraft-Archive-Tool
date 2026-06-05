// Global App State
let appState = {
  activeTab: 'worlds-view',
  settings: {
    minecraftWorldsPath: '',
    backupPath: ''
  },
  worlds: [],
  backups: [],
  selectedBackupForDelete: null,
  selectedBackupForRestore: null,
  currentOperation: null,
  progressSubscription: null
};

// ==========================================================================
// Initialization & Tab Routing
// ==========================================================================
document.addEventListener('DOMContentLoaded', async () => {
  setupTabRouting();
  setupEventListeners();
  
  // Load initial settings and trigger data fetch
  await loadAndApplySettings();
  await refreshWorlds();
  await refreshBackups();
  
  // Set up safe Electron IPC copying progress monitor
  appState.progressSubscription = window.api.onBackupProgress((data) => {
    handleBackupProgress(data);
  });
});

function setupTabRouting() {
  const tabs = document.querySelectorAll('.tab-btn');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetPanelId = tab.getAttribute('data-tab');
      
      // Update UI active classes
      document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(panel => panel.classList.remove('active'));
      
      tab.classList.add('active');
      document.getElementById(targetPanelId).classList.add('active');
      appState.activeTab = targetPanelId;
      
      // Refresh context-appropriate lists on navigate
      if (targetPanelId === 'worlds-view') {
        refreshWorlds();
      } else if (targetPanelId === 'backups-view') {
        refreshBackups();
      }
    });
  });
}

// ==========================================================================
// Event Handler Bindings
// ==========================================================================
function setupEventListeners() {
  // Settings view buttons
  document.getElementById('browse-worlds-btn').addEventListener('click', () => browseFolder('worlds'));
  document.getElementById('browse-backups-btn').addEventListener('click', () => browseFolder('backups'));
  document.getElementById('save-settings-btn').addEventListener('click', saveConfigForm);
  document.getElementById('reset-settings-btn').addEventListener('click', resetConfigForm);
  
  // Confirmation modal buttons
  document.getElementById('confirm-cancel-btn').addEventListener('click', closeConfirmModal);
  document.getElementById('confirm-delete-btn').addEventListener('click', executeDeleteBackup);

  // Restore modal buttons & options
  document.getElementById('restore-cancel-btn').addEventListener('click', closeRestoreModal);
  document.getElementById('restore-submit-btn').addEventListener('click', executeRestoreBackup);
  
  // Restore option card radios
  const radioOverwrite = document.getElementById('restore-type-overwrite');
  const radioNew = document.getElementById('restore-type-new');
  const cardOverwrite = document.getElementById('option-overwrite-label');
  const cardNew = document.getElementById('option-new-label');
  const newNameGroup = document.getElementById('restore-new-name-group');
  
  radioOverwrite.addEventListener('change', () => {
    if (radioOverwrite.checked) {
      cardOverwrite.classList.add('active');
      cardNew.classList.remove('active');
      newNameGroup.style.display = 'none';
      document.getElementById('restore-name-error').style.display = 'none';
    }
  });
  
  radioNew.addEventListener('change', () => {
    if (radioNew.checked) {
      cardNew.classList.add('active');
      cardOverwrite.classList.remove('active');
      newNameGroup.style.display = 'block';
      document.getElementById('restore-new-name-input').focus();
    }
  });

  // Also bind clicks to option labels to trigger changes nicely
  cardOverwrite.addEventListener('click', () => {
    radioOverwrite.checked = true;
    radioOverwrite.dispatchEvent(new Event('change'));
  });
  cardNew.addEventListener('click', () => {
    radioNew.checked = true;
    radioNew.dispatchEvent(new Event('change'));
  });

  document.getElementById('restore-new-name-input').addEventListener('input', () => {
    document.getElementById('restore-name-error').style.display = 'none';
  });

  // Open backups folder button listener
  document.getElementById('open-backups-folder-btn').addEventListener('click', async () => {
    try {
      await window.api.openBackupsFolder();
    } catch (err) {
      showToast(`Could not open backups folder: ${err.message}`, 'danger');
    }
  });
}

// ==========================================================================
// Toast Notification Utility
// ==========================================================================
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  
  let iconSvg = '';
  if (type === 'success') {
    iconSvg = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`;
  } else if (type === 'danger') {
    iconSvg = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
  } else {
    iconSvg = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
  }

  toast.innerHTML = `
    <div class="toast-icon">${iconSvg}</div>
    <div class="toast-message">${message}</div>
    <button class="toast-close" aria-label="Close notification">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
    </button>
  `;
  
  container.appendChild(toast);
  
  // Set automatic self-removal timeout
  const autoRemoveTimeout = setTimeout(() => {
    if (toast.parentNode) {
      toast.classList.add('fade-out');
      toast.addEventListener('transitionend', () => toast.remove());
    }
  }, 3500);

  // Manual dismiss click event
  toast.querySelector('.toast-close').addEventListener('click', () => {
    clearTimeout(autoRemoveTimeout);
    if (toast.parentNode) {
      toast.classList.add('fade-out');
      toast.addEventListener('transitionend', () => toast.remove());
    }
  });
}

// ==========================================================================
// Settings Logic
// ==========================================================================
async function loadAndApplySettings() {
  try {
    const settings = await window.api.getSettings();
    appState.settings = settings;
    
    // Update settings inputs
    document.getElementById('worlds-path-input').value = settings.minecraftWorldsPath || '';
    document.getElementById('backups-path-input').value = settings.backupPath || '';
  } catch (err) {
    showToast('Failed to load system paths', 'danger');
  }
}

async function browseFolder(type) {
  try {
    const path = await window.api.selectFolder(type);
    if (path) {
      if (type === 'worlds') {
        document.getElementById('worlds-path-input').value = path;
      } else {
        document.getElementById('backups-path-input').value = path;
      }
    }
  } catch (err) {
    showToast('Folder dialog cancelled or failed', 'danger');
  }
}

async function saveConfigForm() {
  const worldsPath = document.getElementById('worlds-path-input').value.trim();
  const backupPath = document.getElementById('backups-path-input').value.trim();
  
  if (!worldsPath || !backupPath) {
    showToast('Paths cannot be empty', 'danger');
    return;
  }
  
  try {
    const updatedSettings = { minecraftWorldsPath: worldsPath, backupPath };
    const success = await window.api.saveSettings(updatedSettings);
    
    if (success) {
      appState.settings = updatedSettings;
      showToast('Settings saved successfully', 'success');
      
      // Instantly refresh views with new directories
      refreshWorlds();
      refreshBackups();
    } else {
      showToast('Could not save settings', 'danger');
    }
  } catch (err) {
    showToast('Error saving settings', 'danger');
  }
}

async function resetConfigForm() {
  try {
    // Reset inputs visually to let user see change and click save, or auto-save defaults
    // Since defaults are detected in main.js on startup, we can let main handle reset by sending an empty object
    const success = await window.api.saveSettings({});
    if (success) {
      await loadAndApplySettings();
      showToast('Reset to default system paths', 'success');
      refreshWorlds();
      refreshBackups();
    }
  } catch (err) {
    showToast('Failed to reset config defaults', 'danger');
  }
}

// ==========================================================================
// Worlds Scanning and Render Card Grid
// ==========================================================================
async function refreshWorlds() {
  const grid = document.getElementById('worlds-grid');
  
  try {
    const worlds = await window.api.getWorlds();
    appState.worlds = worlds;
    grid.innerHTML = '';
    
    if (worlds.length === 0) {
      grid.innerHTML = `
        <div class="loading-placeholder">
          <div style="font-style: normal; margin-top: 10px;">No Minecraft worlds detected.</div>
          <div class="helper-text">Verify your main saves folder directory under Settings.</div>
        </div>
      `;
      return;
    }
    
    worlds.forEach(world => {
      const card = document.createElement('div');
      card.className = 'world-card';
      
      // High-quality icon display or custom placeholder SVG
      const iconHtml = world.icon 
        ? `<img src="${world.icon}" alt="${world.folderName}" class="world-icon">`
        : `<svg class="world-icon-fallback" viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8">
             <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
             <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
             <line x1="12" y1="22.08" x2="12" y2="12"></line>
           </svg>`;
           
      card.innerHTML = `
        <div class="world-card-top">
          <div class="world-icon-container">
            ${iconHtml}
          </div>
          <div class="world-details">
            <div class="world-name" title="${world.folderName}">${world.folderName}</div>
            <div class="world-date">Played: ${formatDate(world.lastModified)}</div>
          </div>
        </div>
        <div class="world-card-actions">
          <button class="primary-btn backup-btn" data-folder="${world.folderName}">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>
            Backup
          </button>
        </div>
      `;
      
      // Bind click handler specifically to backup button
      card.querySelector('.backup-btn').addEventListener('click', (e) => {
        const folder = e.currentTarget.getAttribute('data-folder');
        triggerBackupWorld(folder);
      });
      
      grid.appendChild(card);
    });
  } catch (err) {
    grid.innerHTML = `
      <div class="loading-placeholder" style="color: var(--color-danger);">
        Error scanning world saves directory. Please update paths in settings.
      </div>
    `;
  }
}

// ==========================================================================
// Backups Table Render & Data Mapping
// ==========================================================================
async function refreshBackups() {
  const tbody = document.getElementById('backups-table-body');
  
  try {
    const backups = await window.api.getBackups();
    appState.backups = backups;
    tbody.innerHTML = '';
    
    if (backups.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" class="empty-table">No saved backups found inside the backups folder.</td>
        </tr>
      `;
      return;
    }
    
    backups.forEach(backup => {
      const tr = document.createElement('tr');
      
      tr.innerHTML = `
        <td><strong>${backup.worldName}</strong></td>
        <td>${formatDate(backup.timestamp)}</td>
        <td>${formatBytes(backup.size)}</td>
        <td class="actions-col">
          <div class="table-actions">
            <button class="primary-btn restore-btn" data-folder="${backup.folderName}" title="Restore Backup">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8m0 0V3m0 5h5"/></svg>
              Restore
            </button>
            <button class="secondary-btn duplicate-btn" data-folder="${backup.folderName}" title="Duplicate Backup">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
              Duplicate
            </button>
            <button class="danger-btn delete-btn" data-folder="${backup.folderName}" title="Delete Backup">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
              Delete
            </button>
          </div>
        </td>
      `;
      
      // Restore button listener
      tr.querySelector('.restore-btn').addEventListener('click', (e) => {
        const folder = e.currentTarget.getAttribute('data-folder');
        openRestoreModal(folder);
      });

      // Duplicate button listener
      tr.querySelector('.duplicate-btn').addEventListener('click', (e) => {
        const folder = e.currentTarget.getAttribute('data-folder');
        triggerDuplicateBackup(folder);
      });
      
      // Delete button listener
      tr.querySelector('.delete-btn').addEventListener('click', (e) => {
        const folder = e.currentTarget.getAttribute('data-folder');
        openConfirmModal(folder);
      });
      
      tbody.appendChild(tr);
    });
  } catch (err) {
    tbody.innerHTML = `
      <tr>
        <td colspan="4" class="empty-table" style="color: var(--color-danger);">Error displaying backups. Verify settings folder path.</td>
      </tr>
    `;
  }
}

// ==========================================================================
// Operations: Create and Duplicate Backups
// ==========================================================================
async function triggerBackupWorld(folderName) {
  appState.currentOperation = 'backup';
  openProgressModal('Creating Backup', 'Gathering world details...');
  
  try {
    const result = await window.api.createBackup(folderName);
    if (result && result.success) {
      // Completed will be handled by IPC event handler, which hides modal and shows toast
    }
  } catch (err) {
    hideProgressModal();
    showToast(`Backup failed: ${err.message}`, 'danger');
  }
}

async function triggerDuplicateBackup(backupFolderName) {
  appState.currentOperation = 'duplicate';
  openProgressModal('Duplicating Backup', 'Preparing files for replication...');
  
  try {
    const result = await window.api.duplicateBackup(backupFolderName);
    if (result && result.success) {
      // Completed will be handled by IPC progress events
    }
  } catch (err) {
    hideProgressModal();
    showToast(`Duplication failed: ${err.message}`, 'danger');
  }
}

// ==========================================================================
// Backup Copy Progress Handler (IPC Bridge subscription listener)
// ==========================================================================
function handleBackupProgress(data) {
  const percentText = document.getElementById('progress-percent');
  const barFill = document.getElementById('progress-bar-fill');
  const fileText = document.getElementById('progress-file');
  const descText = document.getElementById('progress-description');
  
  if (data.status === 'copying') {
    const pct = data.percent || 0;
    percentText.textContent = `${pct}%`;
    barFill.style.width = `${pct}%`;
    descText.textContent = `Copying files...`;
    
    // Format truncated file paths to look neat
    if (data.currentFile) {
      fileText.textContent = data.currentFile;
    }
  } else if (data.status === 'completed') {
    percentText.textContent = `100%`;
    barFill.style.width = `100%`;
    
    let successMsg = 'Backup compiled successfully';
    if (appState.currentOperation === 'restore') {
      descText.textContent = 'World restored successfully.';
      fileText.textContent = 'Refreshing worlds...';
      successMsg = 'World restored successfully';
    } else if (appState.currentOperation === 'duplicate') {
      descText.textContent = 'Backup duplicated successfully.';
      fileText.textContent = 'Refreshing backups...';
      successMsg = 'Backup duplicated successfully';
    } else {
      descText.textContent = 'Backup completed successfully.';
      fileText.textContent = 'Writing index details...';
    }
    
    // Add tiny delay before hiding so the user sees 100% completion glow
    setTimeout(() => {
      hideProgressModal();
      showToast(successMsg, 'success');
      
      // Auto-reload data
      refreshBackups();
      refreshWorlds();
    }, 850);
  } else if (data.status === 'failed') {
    hideProgressModal();
    showToast(`Process failed: ${data.error || 'Unknown error'}`, 'danger');
  }
}

// ==========================================================================
// Modal Management Interfaces
// ==========================================================================
function openProgressModal(title, initialDescription) {
  document.getElementById('progress-title').textContent = title;
  document.getElementById('progress-description').textContent = initialDescription;
  document.getElementById('progress-percent').textContent = '0%';
  document.getElementById('progress-bar-fill').style.width = '0%';
  document.getElementById('progress-file').textContent = 'Preparing...';
  
  document.getElementById('progress-modal').classList.add('active');
}

function hideProgressModal() {
  document.getElementById('progress-modal').classList.remove('active');
}

// ==========================================================================
// Backup Deletion Operations
// ==========================================================================
function openConfirmModal(folderName) {
  appState.selectedBackupForDelete = folderName;
  document.getElementById('confirm-modal').classList.add('active');
}

function closeConfirmModal() {
  document.getElementById('confirm-modal').classList.remove('active');
  appState.selectedBackupForDelete = null;
}

async function executeDeleteBackup() {
  const folder = appState.selectedBackupForDelete;
  if (!folder) return;
  
  try {
    const result = await window.api.deleteBackup(folder);
    if (result && result.success) {
      showToast('Backup deleted successfully', 'success');
      closeConfirmModal();
      refreshBackups();
    }
  } catch (err) {
    closeConfirmModal();
    showToast(`Deletion failed: ${err.message}`, 'danger');
  }
}

// ==========================================================================
// Backup Restoration Operations
// ==========================================================================
function openRestoreModal(folderName) {
  appState.selectedBackupForRestore = folderName;
  const backup = appState.backups.find(b => b.folderName === folderName);
  const worldName = backup ? backup.worldName : folderName;
  const dateStr = backup ? formatDate(backup.timestamp) : 'Unknown Date';
  
  document.getElementById('restore-backup-details').innerHTML = `Restore backup for world <strong>${worldName}</strong> saved on ${dateStr}`;
  
  // Set default suggested name
  const suggestedName = `${worldName}-Restored`;
  document.getElementById('restore-new-name-input').value = suggestedName;
  
  // Reset elements
  document.getElementById('restore-type-overwrite').checked = true;
  document.getElementById('option-overwrite-label').classList.add('active');
  document.getElementById('option-new-label').classList.remove('active');
  document.getElementById('restore-new-name-group').style.display = 'none';
  document.getElementById('restore-name-error').style.display = 'none';
  
  document.getElementById('restore-modal').classList.add('active');
}

function closeRestoreModal() {
  document.getElementById('restore-modal').classList.remove('active');
  appState.selectedBackupForRestore = null;
}

async function executeRestoreBackup() {
  const folder = appState.selectedBackupForRestore;
  if (!folder) return;
  
  const backup = appState.backups.find(b => b.folderName === folder);
  const worldName = backup ? backup.worldName : folder;

  const type = document.querySelector('input[name="restore-type"]:checked').value;
  const overwrite = type === 'overwrite';
  
  let targetWorldFolderName = worldName;
  
  if (!overwrite) {
    const newName = document.getElementById('restore-new-name-input').value.trim();
    if (!newName) {
      showRestoreError('World name cannot be empty');
      return;
    }
    
    // Windows folder name validation pattern
    const illegalChars = /[\\/:*?"<>|]/;
    if (illegalChars.test(newName)) {
      showRestoreError('Name contains illegal characters (\\ / : * ? " < > |)');
      return;
    }
    
    // Check if folder name already exists in appState.worlds
    const exists = appState.worlds.some(w => w.folderName.toLowerCase() === newName.toLowerCase());
    if (exists) {
      showRestoreError('A world folder with this name already exists');
      return;
    }
    
    targetWorldFolderName = newName;
  }
  
  closeRestoreModal();
  
  appState.currentOperation = 'restore';
  openProgressModal('Restoring Backup', 'Preparing files for restoration...');
  
  try {
    const result = await window.api.restoreBackup(folder, targetWorldFolderName, overwrite);
    if (result && result.success) {
      // Handled by handleBackupProgress callbacks
    }
  } catch (err) {
    hideProgressModal();
    showToast(`Restoration failed: ${err.message}`, 'danger');
  }
}

function showRestoreError(msg) {
  const errEl = document.getElementById('restore-name-error');
  errEl.textContent = msg;
  errEl.style.display = 'block';
}

// ==========================================================================
// Helper Format Conversion Functions
// ==========================================================================
function formatDate(timestamp) {
  if (!timestamp) return 'Unknown';
  const d = new Date(timestamp);
  
  // Clean date representation: May 30, 2026, 10:41:15 PM
  const options = { 
    year: 'numeric', 
    month: 'short', 
    day: 'numeric',
    hour: '2-digit', 
    minute: '2-digit', 
    second: '2-digit',
    hour12: true 
  };
  return d.toLocaleDateString(undefined, options);
}

function formatBytes(bytes) {
  if (bytes === 0 || !bytes) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}
