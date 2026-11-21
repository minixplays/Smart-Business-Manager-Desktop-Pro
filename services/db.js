/**
 * services/db.js
 * Embedded SQLite Database Manager for Smart Business Dashboard
 * Powered by sql.js (WebAssembly SQLite) with ACID disk persistence
 */
const fs = require('fs');
const path = require('path');

let dbInstance = null;
let dbFilePath = null;
let isInitialized = false;

/**
 * Resolve the sql.js WASM file path that works both in dev and packaged builds
 */
function getSqlJsConfig() {
    // Try to load sql.js from multiple locations (dev, asar, extraResources)
    const candidates = [
        // Dev environment (node_modules)
        path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.js'),
        // Packaged inside asar
        path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.js'),
    ];

    // Determine WASM location
    let wasmDir;
    try {
        // In a packaged Electron app, process.resourcesPath is reliable
        const resourcesPath = process.resourcesPath;
        if (resourcesPath && fs.existsSync(path.join(resourcesPath, 'app', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'))) {
            wasmDir = path.join(resourcesPath, 'app', 'node_modules', 'sql.js', 'dist');
        }
    } catch (e) {}

    if (!wasmDir) {
        // Fallback: same directory as sql-wasm.js (dev)
        wasmDir = path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist');
    }

    return { wasmDir };
}

/**
 * Load initSqlJs from wherever it is available
 */
function loadSqlJs() {
    const locations = [
        path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.js'),
        'sql.js'
    ];

    for (const loc of locations) {
        try {
            return require(loc);
        } catch (e) {}
    }
    throw new Error('Cannot find sql.js in any known location. Run: npm install');
}

/**
 * Determine database storage directory
 */
function getDatabasePath() {
    if (dbFilePath) return dbFilePath;

    let baseDir;
    try {
        const { app } = require('electron');
        if (app && typeof app.getPath === 'function') {
            baseDir = app.getPath('userData');
        }
    } catch (e) {}

    if (!baseDir) {
        baseDir = path.join(process.cwd(), 'data');
    }

    if (!fs.existsSync(baseDir)) {
        try {
            fs.mkdirSync(baseDir, { recursive: true });
        } catch (e) {}
    }

    dbFilePath = path.join(baseDir, 'smart_dashboard.sqlite');
    return dbFilePath;
}

/**
 * Persist database state to disk
 */
function saveToDisk() {
    if (!dbInstance || !dbFilePath) return;
    try {
        const data = dbInstance.export();
        const buffer = Buffer.from(data);
        fs.writeFileSync(dbFilePath, buffer);
    } catch (err) {
        console.error('[Database Error] Failed to persist SQLite database to disk:', err);
    }
}

/**
 * Initialize SQLite Database & Execute Migrations
 */
async function initDatabase() {
    if (isInitialized && dbInstance) return dbInstance;

    const { wasmDir } = getSqlJsConfig();
    const initSqlJs = loadSqlJs();

    const SQL = await initSqlJs({
        // locateFile ensures the WASM binary is found regardless of CWD
        locateFile: (filename) => path.join(wasmDir, filename)
    });
    const filePath = getDatabasePath();

    if (fs.existsSync(filePath)) {
        try {
            const fileBuffer = fs.readFileSync(filePath);
            dbInstance = new SQL.Database(fileBuffer);
        } catch (e) {
            console.warn('[Database Warning] Could not read existing DB file, creating a fresh instance:', e.message);
            dbInstance = new SQL.Database();
        }
    } else {
        dbInstance = new SQL.Database();
    }

    applyMigrations();
    saveToDisk();
    isInitialized = true;
    console.log('[Database] SQLite initialized at:', filePath);
    return dbInstance;
}

/**
 * Database Schema Migrations & Initial Seeding
 */
function applyMigrations() {
    if (!dbInstance) return;

    dbInstance.exec(`
        -- 1. Roles Registry
        CREATE TABLE IF NOT EXISTS roles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            role_key TEXT UNIQUE NOT NULL,
            role_name TEXT NOT NULL,
            description TEXT,
            is_system_role INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- 2. Applications Registry
        CREATE TABLE IF NOT EXISTS apps_registry (
            app_id TEXT PRIMARY KEY,
            display_name TEXT NOT NULL,
            entry_file TEXT NOT NULL,
            category TEXT DEFAULT 'operations',
            is_admin_only INTEGER DEFAULT 0
        );

        -- 3. Users Table
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL COLLATE NOCASE,
            full_name TEXT NOT NULL,
            email TEXT UNIQUE COLLATE NOCASE,
            password_hash TEXT NOT NULL,
            salt TEXT NOT NULL,
            role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
            is_active INTEGER DEFAULT 1,
            must_change_password INTEGER DEFAULT 0,
            last_login_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- 4. Granular Role App Permissions
        CREATE TABLE IF NOT EXISTS role_permissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
            app_id TEXT NOT NULL REFERENCES apps_registry(app_id) ON DELETE CASCADE,
            can_access INTEGER DEFAULT 0,
            can_export INTEGER DEFAULT 0,
            can_edit INTEGER DEFAULT 0,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(role_id, app_id)
        );

        -- 5. User Sessions
        CREATE TABLE IF NOT EXISTS user_sessions (
            session_token TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at DATETIME NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- 6. Audit Trail
        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            action TEXT NOT NULL,
            target_resource TEXT,
            details_json TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- 7. User Notes (scoping notes per user/tenant)
        CREATE TABLE IF NOT EXISTS user_notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            note_type TEXT NOT NULL,
            content TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- 8. User Remarks (scoping table remarks)
        CREATE TABLE IF NOT EXISTS user_remarks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            entity_type TEXT NOT NULL,
            entity_key TEXT NOT NULL,
            remark_text TEXT,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(user_id, entity_type, entity_key)
        );
    `);

    // Populate Apps Registry
    const apps = [
        ['dashboard', 'Dashboard Overview', 'index.html', 'core', 0],
        ['tools', 'Tools Directory', 'index.html?panel=tools', 'core', 0],
        ['smartNotes', 'Smart Notes', 'smartNotes.html', 'productivity', 0],
        ['allocation', 'Stock Allocation', 'allocate.html', 'inventory', 0],
        ['reports', 'Reports & Data Sync', 'reports.html', 'analytics', 0],
        ['Pending_PO', 'Pending Purchase Orders', 'Pending_PO.html', 'procurement', 0],
        ['calendar', 'Calendar & Schedule', 'calendar.html', 'productivity', 0],
        ['target', 'Daily Sales Target', 'target.html', 'sales', 0],
        ['quotation', 'Quotation Maker', 'quotationMaker.html', 'sales', 0],
        ['global-count', 'Global Stock Count', 'gcMaker.html', 'inventory', 0],
        ['dsrmaker', 'Daily Sales Report (DSR)', 'dsrMaker.html', 'sales', 0],
        ['knockoff', 'Knockoff Maker', 'knockoffMaker.html', 'finance', 0],
        ['unconfirmed', 'Unconfirmed Stock', 'unconfirmedStock.html', 'inventory', 0],
        ['poMaker', 'PO / DO Lookup', 'poMaker.html', 'procurement', 0],
        ['tailoring', 'Tailoring Tracker', 'Tailoring_Tracker.html', 'operations', 0],
        ['size-stocks', 'Size Stock Matrix', 'size_stocks.html', 'inventory', 0],
        ['notifications', 'Notification Center', 'notifications.html', 'core', 0],
        ['iam_console', 'Access & Role Management', 'index.html?panel=iam', 'admin', 1]
    ];

    for (const app of apps) {
        dbInstance.run(
            `INSERT OR IGNORE INTO apps_registry (app_id, display_name, entry_file, category, is_admin_only) VALUES (?, ?, ?, ?, ?);`,
            app
        );
    }

    // Populate Default System Roles
    const roles = [
        ['super_admin', 'Super Administrator', 'Full unrestricted control over all apps, user accounts, and system permissions.', 1],
        ['branch_manager', 'Branch Manager', 'Operational manager access to sales, reports, allocations, and stock.', 0],
        ['store_staff', 'Store Staff', 'Standard sales associate with limited access to customer quotations and daily targets.', 0]
    ];

    for (const r of roles) {
        dbInstance.run(
            `INSERT OR IGNORE INTO roles (role_key, role_name, description, is_system_role) VALUES (?, ?, ?, ?);`,
            r
        );
    }

    // Give Super Admin full access to every app
    const adminRole = getSingle('SELECT id FROM roles WHERE role_key = ?', ['super_admin']);
    if (adminRole && adminRole.id) {
        for (const app of apps) {
            dbInstance.run(
                `INSERT OR IGNORE INTO role_permissions (role_id, app_id, can_access, can_export, can_edit) VALUES (?, ?, 1, 1, 1);`,
                [adminRole.id, app[0]]
            );
        }
    }

    // Default permissions for Branch Manager
    const managerRole = getSingle('SELECT id FROM roles WHERE role_key = ?', ['branch_manager']);
    if (managerRole && managerRole.id) {
        const managerApps = ['dashboard', 'tools', 'smartNotes', 'allocation', 'reports', 'Pending_PO', 'calendar', 'target', 'quotation', 'global-count', 'dsrmaker', 'knockoff', 'poMaker', 'tailoring', 'size-stocks', 'notifications'];
        for (const appId of managerApps) {
            dbInstance.run(
                `INSERT OR IGNORE INTO role_permissions (role_id, app_id, can_access, can_export, can_edit) VALUES (?, ?, 1, 1, 1);`,
                [managerRole.id, appId]
            );
        }
    }

    // Default permissions for Store Staff
    const staffRole = getSingle('SELECT id FROM roles WHERE role_key = ?', ['store_staff']);
    if (staffRole && staffRole.id) {
        const staffApps = ['dashboard', 'tools', 'quotation', 'dsrmaker', 'target', 'calendar', 'smartNotes', 'notifications'];
        for (const appId of staffApps) {
            dbInstance.run(
                `INSERT OR IGNORE INTO role_permissions (role_id, app_id, can_access, can_export, can_edit) VALUES (?, ?, 1, 0, 1);`,
                [staffRole.id, appId]
            );
        }
    }
}

/**
 * Execute a parameterized query returning all matching rows as an array of objects
 */
function query(sql, params = []) {
    if (!dbInstance) throw new Error('Database not initialized');
    const cleanParams = (Array.isArray(params) ? params : [params]).map(p => (p === undefined ? null : p));
    const stmt = dbInstance.prepare(sql);
    stmt.bind(cleanParams);
    const rows = [];
    while (stmt.step()) {
        rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
}

/**
 * Execute a parameterized query returning a single row as an object, or null
 */
function getSingle(sql, params = []) {
    const rows = query(sql, params);
    return rows.length > 0 ? rows[0] : null;
}

/**
 * Execute an INSERT, UPDATE, or DELETE query and persist to disk
 */
function run(sql, params = []) {
    if (!dbInstance) throw new Error('Database not initialized');
    const cleanParams = (Array.isArray(params) ? params : [params]).map(p => (p === undefined ? null : p));
    dbInstance.run(sql, cleanParams);
    saveToDisk();
    return {
        changes: dbInstance.getRowsModified()
    };
}

module.exports = {
    initDatabase,
    query,
    getSingle,
    run,
    saveToDisk,
    getDatabasePath
};
