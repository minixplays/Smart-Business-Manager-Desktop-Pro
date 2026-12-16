const { contextBridge, ipcRenderer } = require('electron');

/**
 * Preload Script
 * Safely exposes desktop capabilities to renderer scripts without granting full Node.js access.
 */
contextBridge.exposeInMainWorld('desktopAPI', {
  isElectron: true,
  platform: process.platform,

  // App Metadata & Session
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  getPlatform: () => ipcRenderer.invoke('app:get-platform'),
  checkConnectivity: () => ipcRenderer.invoke('network:check-status'),
  isFirstLoad: () => ipcRenderer.invoke('app:is-first-load'),
  markLoaded: () => ipcRenderer.send('app:mark-loaded'),

  // External Navigation
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),

  // Window Controls & Exit Confirmation
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  quitApp: () => ipcRenderer.send('app:quit-app'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  goHome: () => ipcRenderer.send('window:go-home'),

  // Native Dialogs
  showSaveDialog: (options) => ipcRenderer.invoke('dialog:show-save-dialog', options),
  showOpenDialog: (options) => ipcRenderer.invoke('dialog:show-open-dialog', options),
  showMessageBox: (options) => ipcRenderer.invoke('dialog:show-message-box', options),

  // Identity & Access Management (IAM)
  login: (username, password) => ipcRenderer.invoke('auth:login', { username, password }),
  logout: (sessionToken) => ipcRenderer.invoke('auth:logout', { sessionToken }),
  validateSession: (sessionToken) => ipcRenderer.invoke('auth:validate-session', { sessionToken }),
  changePassword: (currentPassword, newPassword, sessionToken) => ipcRenderer.invoke('auth:change-password', { currentPassword, newPassword, sessionToken }),
  getUsers: (sessionToken) => ipcRenderer.invoke('iam:get-users', { sessionToken }),
  createUser: (sessionToken, userData) => ipcRenderer.invoke('iam:create-user', { sessionToken, userData }),
  getRoles: (sessionToken) => ipcRenderer.invoke('iam:get-roles', { sessionToken }),
  saveRole: (sessionToken, roleData) => ipcRenderer.invoke('iam:save-role', { sessionToken, roleData }),
  checkAppAccess: (sessionToken, appId) => ipcRenderer.invoke('iam:check-app-access', { sessionToken, appId }),

  // Persistent Local SQLite Storage (Kanban & Smart Notes)
  loadKanbanSQL: () => ipcRenderer.invoke('storage:load-kanban'),
  saveKanbanSQL: (state) => ipcRenderer.invoke('storage:save-kanban', state),
  loadSmartNotesSQL: () => ipcRenderer.invoke('storage:load-smart-notes'),
  saveSmartNotesSQL: (notes) => ipcRenderer.invoke('storage:save-smart-notes', notes)
});
