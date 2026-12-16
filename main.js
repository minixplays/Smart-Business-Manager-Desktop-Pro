const { app, BrowserWindow, Menu, shell, ipcMain, dialog, session, screen, net } = require('electron');
const https = require('https');
const path = require('path');
const fs = require('fs');
const db = require('./services/db');
const authService = require('./services/authService');

// --- 1. Security: Port Protection & Unauthorized Access Prevention ---
// Smart Business Dashboard runs 100% locally with offline storage.
// Strictly reject any CLI flags attempting to open remote debugging, inspection, or network ports.
const blockedCliArgs = [
  '--remote-debugging-port',
  '--remote-debugging-address',
  '--remote-debugging-pipe',
  '--inspect',
  '--inspect-brk'
];

for (const arg of process.argv) {
  if (blockedCliArgs.some(blocked => arg.toLowerCase().startsWith(blocked))) {
    console.error(`[Security Lockdown] Blocked unauthorized debugging port attempt: ${arg}`);
    app.quit();
    process.exit(1);
  }
}

// Ensure unique application user model ID for Windows taskbar & notifications
app.setAppUserModelId('com.smartbusiness.dashboard');

// Single instance lock to prevent duplicate app windows
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;
let isQuitting = false;

// Window state management for smooth desktop persistence
const stateFilePath = path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState() {
  const defaultState = {
    width: 1680,
    height: 980,
    minWidth: 1080,
    minHeight: 700,
    isMaximized: false
  };

  try {
    if (fs.existsSync(stateFilePath)) {
      const data = JSON.parse(fs.readFileSync(stateFilePath, 'utf8'));
      const width = Math.max(defaultState.width, data.width || 0);
      const height = Math.max(defaultState.height, data.height || 0);
      return { ...defaultState, ...data, width, height };
    }
  } catch (err) {
    console.warn('Failed to load window state, using defaults:', err);
  }
  return defaultState;
}

function saveWindowState() {
  if (!mainWindow) return;
  try {
    const isMaximized = mainWindow.isMaximized();
    const bounds = mainWindow.getBounds();
    const state = {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      isMaximized
    };
    fs.writeFileSync(stateFilePath, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.warn('Failed to save window state:', err);
  }
}

async function createMainWindow() {
  const windowState = loadWindowState();

  // Adapt to primary display work area if default bounds exceed display
  let initialWidth = windowState.width;
  let initialHeight = windowState.height;
  try {
    const primaryDisplay = screen.getPrimaryDisplay();
    if (primaryDisplay && primaryDisplay.workAreaSize) {
      const { width: maxW, height: maxH } = primaryDisplay.workAreaSize;
      initialWidth = Math.min(initialWidth, maxW);
      initialHeight = Math.min(initialHeight, maxH);
    }
  } catch (e) {}

  // Initialize SQLite Database & Ensure Default Admin Account
  try {
    await db.initDatabase();
    authService.ensureSuperAdmin();
  } catch (err) {
    console.error('[Database Init Error]:', err);
  }

  mainWindow = new BrowserWindow({
    x: windowState.x,
    y: windowState.y,
    width: initialWidth,
    height: initialHeight,
    minWidth: windowState.minWidth,
    minHeight: windowState.minHeight,
    show: false, // Wait until ready-to-show for flicker-free load
    backgroundColor: '#0e1015',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: true
    }
  });

  if (windowState.isMaximized) {
    mainWindow.maximize();
  }

  // Load entry point: Login gateway for Identity & Access Management
  mainWindow.loadFile(path.join(__dirname, 'login.html'));

  // Forward renderer console messages to terminal for debugging
  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    console.log(`[Renderer] ${message} (${sourceId ? path.basename(sourceId) : 'inline'}:${line})`);
  });

  // Diagnostic log for load errors to prevent silent blank black screens
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    console.error(`[Load Error] Failed to load ${validatedURL}: ${errorDescription} (code: ${errorCode})`);
  });

  mainWindow.webContents.on('render-process-gone', (event, details) => {
    console.error(`[Process Crash] Renderer gone: ${details.reason} (exitCode: ${details.exitCode})`);
  });

  // Show gracefully when ready
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // Intercept external links so they open in the user's default browser (WhatsApp, docs, etc.)
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:') || url.startsWith('mailto:')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'deny' }; // Disallow arbitrary webview popups
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    // Keep local file navigation inside the app; route external URLs outside
    if (url.startsWith('http:') || url.startsWith('https:')) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  // Intercept close event to display an Exit Confirmation Alert
  mainWindow.on('close', (event) => {
    if (isQuitting) {
      saveWindowState();
      return;
    }

    event.preventDefault();

    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['Exit Application', 'Cancel'],
      defaultId: 1, // Cancel is default to prevent accidental closure
      cancelId: 1,
      title: 'Exit Smart Business Dashboard',
      message: 'Are you sure you want to close the application?',
      detail: 'Any unsaved inputs or temporary sessions will be closed.',
      icon: path.join(__dirname, 'assets', 'icon.png'),
      noLink: true
    });

    if (choice === 0) {
      isQuitting = true;
      saveWindowState();
      app.quit();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  setupAppMenu();
}

function setupAppMenu() {
  const isMac = process.platform === 'darwin';

  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Dashboard Home',
          accelerator: 'CmdOrCtrl+H',
          click: () => {
            if (mainWindow) {
              mainWindow.loadFile(path.join(__dirname, 'index.html'));
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Print Page',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            if (mainWindow) mainWindow.webContents.print();
          }
        },
        { type: 'separator' },
        {
          label: 'Exit Application',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            if (mainWindow) mainWindow.close(); // Triggers exit confirmation
          }
        }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload', accelerator: 'CmdOrCtrl+R' },
        { role: 'forceReload', accelerator: 'CmdOrCtrl+Shift+R' },
        {
          label: 'Developer Tools',
          accelerator: 'F12',
          click: () => {
            if (mainWindow) mainWindow.webContents.toggleDevTools();
          }
        },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        {
          label: 'Toggle Dark / Light Theme',
          accelerator: 'CmdOrCtrl+T',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.executeJavaScript('if (typeof toggleTheme === "function") toggleTheme();');
            }
          }
        },
        { role: 'togglefullscreen', accelerator: 'F11' }
      ]
    },
    {
      label: 'Navigation',
      submenu: [
        {
          label: 'Back',
          accelerator: 'Alt+Left',
          click: () => {
            if (mainWindow && mainWindow.webContents.canGoBack()) {
              mainWindow.webContents.goBack();
            }
          }
        },
        {
          label: 'Forward',
          accelerator: 'Alt+Right',
          click: () => {
            if (mainWindow && mainWindow.webContents.canGoForward()) {
              mainWindow.webContents.goForward();
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Quick Tools: Global Count (gcMaker)',
          click: () => {
            if (mainWindow) mainWindow.loadFile(path.join(__dirname, 'gcMaker.html'));
          }
        },
        {
          label: 'Quick Tools: PO Maker',
          click: () => {
            if (mainWindow) mainWindow.loadFile(path.join(__dirname, 'poMaker.html'));
          }
        },
        {
          label: 'Quick Tools: Reports',
          click: () => {
            if (mainWindow) mainWindow.loadFile(path.join(__dirname, 'reports.html'));
          }
        },
        {
          label: 'Quick Tools: Smart Notes',
          click: () => {
            if (mainWindow) mainWindow.loadFile(path.join(__dirname, 'smartNotes.html'));
          }
        }
      ]
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Open Web Version / GitHub',
          click: async () => {
            await shell.openExternal('https://github.com/minixplays/Smart-Business-Manager-Desktop-Pro');
          }
        },
        { type: 'separator' },
        {
          label: 'About Smart Business Dashboard',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'About Smart Business Dashboard',
              message: 'Smart Business Dashboard Desktop Application',
              detail: `Version: ${app.getVersion()}\nElectron: ${process.versions.electron}\nChrome: ${process.versions.chrome}\nNode: ${process.versions.node}\nOS: ${process.platform} ${process.arch}\nSecurity: Protected Local Sandbox (Zero Open Ports)`,
              buttons: ['OK']
            });
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// --- IPC Handlers for desktop interactions ---
let appInitialLoaded = false;
ipcMain.handle('app:is-first-load', () => !appInitialLoaded);
ipcMain.on('app:mark-loaded', () => {
  appInitialLoaded = true;
});

ipcMain.handle('app:get-version', () => app.getVersion());
ipcMain.handle('app:get-platform', () => process.platform);

ipcMain.handle('network:check-status', () => {
  return new Promise((resolve) => {
    const adapterOnline = net.isOnline();
    if (!adapterOnline) {
      resolve({ online: false, adapterOnline: false, latencyMs: null, source: 'net.isOnline' });
      return;
    }

    const start = Date.now();
    let settled = false;
    const done = (online, source) => {
      if (settled) return;
      settled = true;
      resolve({
        online,
        adapterOnline: true,
        latencyMs: online ? Date.now() - start : null,
        source
      });
    };

    const req = https.request(
      {
        hostname: 'clients3.google.com',
        path: '/generate_204',
        method: 'HEAD',
        timeout: 2500
      },
      (res) => {
        res.resume();
        done(res.statusCode >= 200 && res.statusCode < 400, 'https-probe');
      }
    );

    req.on('timeout', () => {
      req.destroy();
      done(false, 'timeout');
    });

    req.on('error', () => {
      done(false, 'error');
    });

    req.end();
  });
});

ipcMain.handle('app:open-external', async (event, targetUrl) => {
  if (targetUrl && (targetUrl.startsWith('http://') || targetUrl.startsWith('https://') || targetUrl.startsWith('mailto:'))) {
    await shell.openExternal(targetUrl);
    return true;
  }
  return false;
});

ipcMain.on('window:minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.on('window:maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

// window:close triggers confirmation check
ipcMain.on('window:close', () => {
  if (mainWindow) mainWindow.close();
});

// Direct quit bypassing double-prompt when user confirmed from in-app exit modal
ipcMain.on('app:quit-app', () => {
  isQuitting = true;
  saveWindowState();
  app.quit();
});

ipcMain.handle('window:is-maximized', () => {
  return mainWindow ? mainWindow.isMaximized() : false;
});

ipcMain.on('window:go-home', () => {
  if (mainWindow) mainWindow.loadFile(path.join(__dirname, 'index.html'));
});

ipcMain.handle('dialog:show-save-dialog', async (event, options) => {
  if (!mainWindow) return null;
  return await dialog.showSaveDialog(mainWindow, options || {});
});

ipcMain.handle('dialog:show-open-dialog', async (event, options) => {
  if (!mainWindow) return null;
  return await dialog.showOpenDialog(mainWindow, options || {});
});

ipcMain.handle('dialog:show-message-box', async (event, options) => {
  if (!mainWindow) return null;
  return await dialog.showMessageBox(mainWindow, options || {});
});

// --- Identity & Access Management (IAM) IPC Handlers ---
ipcMain.handle('auth:login', async (event, { username, password }) => {
  return authService.login(username, password);
});

ipcMain.handle('auth:logout', async (event, { sessionToken }) => {
  authService.logout(sessionToken);
  if (mainWindow) {
    mainWindow.loadFile(path.join(__dirname, 'login.html'));
  }
  return { success: true };
});

ipcMain.handle('auth:validate-session', async (event, { sessionToken }) => {
  return authService.validateSession(sessionToken);
});

ipcMain.handle('auth:change-password', async (event, { currentPassword, newPassword, sessionToken }) => {
  const session = authService.validateSession(sessionToken);
  if (!session) throw new Error('Unauthenticated');
  return authService.changePassword(session.user.id, currentPassword, newPassword);
});

ipcMain.handle('iam:get-users', async (event, { sessionToken }) => {
  const session = authService.validateSession(sessionToken);
  if (!session) throw new Error('Unauthenticated');
  return authService.getAllUsers(session.user.id);
});

ipcMain.handle('iam:create-user', async (event, { sessionToken, userData }) => {
  const session = authService.validateSession(sessionToken);
  if (!session) throw new Error('Unauthenticated');
  return authService.createUser(session.user.id, userData);
});

ipcMain.handle('iam:get-roles', async (event, { sessionToken }) => {
  const session = authService.validateSession(sessionToken);
  if (!session) throw new Error('Unauthenticated');
  return authService.getAllRoles(session.user.id);
});

ipcMain.handle('iam:save-role', async (event, { sessionToken, roleData }) => {
  const session = authService.validateSession(sessionToken);
  if (!session) throw new Error('Unauthenticated');
  return authService.saveRole(session.user.id, roleData);
});

ipcMain.handle('iam:check-app-access', async (event, { sessionToken, appId }) => {
  const session = authService.validateSession(sessionToken);
  if (!session) return false;
  return authService.checkAppAccess(session.user.id, appId);
});

// --- Persistent Local SQL Storage IPC Handlers (Kanban Tasks & Smart Notes) ---
ipcMain.handle('storage:load-kanban', async () => {
  await db.initDatabase();
  return db.loadKanbanState();
});

ipcMain.handle('storage:save-kanban', async (event, state) => {
  await db.initDatabase();
  return db.saveKanbanState(state);
});

ipcMain.handle('storage:load-smart-notes', async () => {
  await db.initDatabase();
  return db.loadSmartNotes();
});

ipcMain.handle('storage:save-smart-notes', async (event, notes) => {
  await db.initDatabase();
  return db.saveSmartNotes(notes);
});

// Second instance handling
app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

// App Lifecycle
app.whenReady().then(() => {
  // Session Security Lockdown: Deny unauthorized device and hardware permissions
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowedPermissions = ['clipboard-read', 'clipboard-sanitized-write'];
    if (allowedPermissions.includes(permission)) {
      return callback(true);
    }
    console.warn(`[Security Alert] Blocked unauthorized permission request: ${permission}`);
    callback(false);
  });
  session.defaultSession.setPermissionCheckHandler(() => false);

  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
