/**
 * services/db.js
 * Embedded SQLite Database Manager for Smart Business Dashboard
 * Powered by sql.js (WebAssembly SQLite) with ACID disk persistence
 *
 * sql.js is vendored into /vendor/ so it is always bundled inside app.asar
 * regardless of whether node_modules is present in the packaged build.
 */
const fs = require('fs');
const path = require('path');

let dbInstance = null;
let dbFilePath = null;
let isInitialized = false;

/**
 * Resolve the vendored sql-wasm.js path.
 * vendor/ lives at project root, one level above services/
 * Inside the packaged ASAR it resolves to: app.asar/vendor/sql-wasm.js
 */
function getVendorDir() {
    // __dirname = .../app.asar/services  or  .../services  (dev)
    return path.join(__dirname, '..', 'vendor');
}

/**
 * Load initSqlJs from the vendored copy (always bundled in ASAR).
 * Falls back to node_modules path for local dev runs without vendor copy.
 */
function loadSqlJs() {
    const vendorDir = getVendorDir();
    const candidates = [
        path.join(vendorDir, 'sql-wasm.js'),                                              // packaged (ASAR)
        path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.js'),     // dev fallback
    ];

    for (const loc of candidates) {
        try {
            if (fs.existsSync(loc)) return require(loc);
        } catch (e) {}
    }

    // Last resort: naked require (may work in some envs)
    try { return require('sql.js'); } catch (e) {}

    throw new Error(
        '[DB] Cannot find sql.js WASM loader.\n' +
        'Looked in:\n' + candidates.join('\n')
    );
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

    const vendorDir = getVendorDir();
    const initSqlJs = loadSqlJs();

    const SQL = await initSqlJs({
        // locateFile ensures sql-wasm.wasm is found next to sql-wasm.js in vendor/
        locateFile: (filename) => path.join(vendorDir, filename)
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

        -- 9. Persistent Key-Value Store (durable local SQL storage for Kanban board & Smart Notes snapshots)
        CREATE TABLE IF NOT EXISTS persistent_kv_store (
            store_key TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- 10. Structured Kanban Tasks Table (persists weekly tailoring/fitting cards until explicitly deleted)
        CREATE TABLE IF NOT EXISTS kanban_tasks (
            id TEXT PRIMARY KEY,
            board_name TEXT DEFAULT 'Main Workshop',
            week_key TEXT NOT NULL,
            day_id TEXT NOT NULL,
            slot_id TEXT NOT NULL,
            cell_key TEXT NOT NULL,
            title TEXT NOT NULL,
            task_type TEXT,
            time_str TEXT,
            order_no TEXT,
            customer_name TEXT,
            source TEXT,
            completed INTEGER DEFAULT 0,
            sort_order INTEGER DEFAULT 0,
            payload_json TEXT NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- 11. Structured Smart Notes Table (persists notes & cash adjustments until explicitly deleted)
        CREATE TABLE IF NOT EXISTS smart_notes (
            id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            title TEXT NOT NULL,
            status TEXT DEFAULT 'Pending',
            priority TEXT DEFAULT 'Normal',
            customer_name TEXT,
            order_no TEXT,
            content TEXT,
            payload_json TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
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
        ['Pending_DO', 'Pending Delivery Orders', 'Pending_DO.html', 'procurement', 0],
        ['calendar', 'Calendar & Schedule', 'calendar.html', 'productivity', 0],
        ['target', 'Daily Sales Target', 'target.html', 'sales', 0],
        ['smartSheet', 'SmartSheet Analytics', 'SmartSheet.html', 'analytics', 0],
        ['cashCollections', 'Cash Collections Ledger', 'cashCollections.html', 'finance', 0],
        ['quotation', 'Quotation Maker', 'quotationMaker.html', 'sales', 0],
        ['global-count', 'Global Stock Count', 'gcMaker.html', 'inventory', 0],
        ['dsrmaker', 'Daily Sales Report (DSR)', 'dsrMaker.html', 'sales', 0],
        ['knockoff', 'Knockoff Maker', 'knockoffMaker.html', 'finance', 0],
        ['unconfirmed', 'Unconfirmed Stock', 'unconfirmedStock.html', 'inventory', 0],
        ['poMaker', 'PO / DO Lookup', 'poMaker.html', 'procurement', 0],
        ['tailoring', 'Tailoring Tracker', 'Tailoring_Tracker.html', 'operations', 0],
        ['size-stocks', 'Size Stock Matrix', 'size_stocks.html', 'inventory', 0],
        ['notifications', 'Notification Center', 'notifications.html', 'core', 0],
        ['settings', 'Settings', 'settings.html', 'admin', 0],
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
        const managerApps = ['dashboard', 'tools', 'smartNotes', 'allocation', 'reports', 'Pending_PO', 'Pending_DO', 'calendar', 'target', 'quotation', 'global-count', 'dsrmaker', 'knockoff', 'poMaker', 'tailoring', 'size-stocks', 'smartSheet', 'cashCollections', 'notifications', 'settings'];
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
        const staffApps = ['dashboard', 'tools', 'quotation', 'dsrmaker', 'target', 'calendar', 'smartNotes', 'smartSheet', 'notifications'];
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

/**
 * Persist full Kanban board state and structured task rows into local SQLite
 */
function saveKanbanState(kanbanState) {
    if (!dbInstance || !kanbanState || typeof kanbanState !== 'object') {
        return { success: false };
    }
    const serialized = JSON.stringify(kanbanState);
    const boardName = String(kanbanState.activeBoard || 'Main Workshop');
    const weeks = (kanbanState.weeks && typeof kanbanState.weeks === 'object') ? kanbanState.weeks : {};

    dbInstance.run('BEGIN TRANSACTION;');
    try {
        dbInstance.run(
            `INSERT INTO persistent_kv_store (store_key, payload_json, updated_at)
             VALUES (?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(store_key) DO UPDATE SET
                payload_json = excluded.payload_json,
                updated_at = CURRENT_TIMESTAMP;`,
            ['pnr_tailoring_kanban_v1', serialized]
        );

        dbInstance.run('DELETE FROM kanban_tasks;');
        let totalTasks = 0;

        for (const [weekKey, cells] of Object.entries(weeks)) {
            if (!cells || typeof cells !== 'object') continue;
            for (const [cellKey, list] of Object.entries(cells)) {
                if (!Array.isArray(list)) continue;
                const parts = String(cellKey).split('_');
                const dayId = parts[0] || '';
                const slotId = parts.slice(1).join('_') || '';

                list.forEach((task, idx) => {
                    if (!task || typeof task !== 'object') return;
                    const taskId = String(task.id || `${weekKey}_${cellKey}_${idx}`);
                    dbInstance.run(
                        `INSERT OR REPLACE INTO kanban_tasks
                            (id, board_name, week_key, day_id, slot_id, cell_key, title, task_type, time_str, order_no, customer_name, source, completed, sort_order, payload_json, updated_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP);`,
                        [
                            taskId,
                            boardName,
                            String(weekKey),
                            dayId,
                            slotId,
                            String(cellKey),
                            String(task.title || task.orderNo || 'Untitled Task'),
                            String(task.type || task.taskType || ''),
                            String(task.time || ''),
                            String(task.orderNo || ''),
                            String(task.customerName || ''),
                            String(task.source || ''),
                            task.completed ? 1 : 0,
                            idx,
                            JSON.stringify(task)
                        ]
                    );
                    totalTasks++;
                });
            }
        }

        dbInstance.run('COMMIT;');
        saveToDisk();
        return { success: true, totalTasks };
    } catch (err) {
        try { dbInstance.run('ROLLBACK;'); } catch (e) {}
        console.error('[Database Error] Failed saving Kanban state:', err);
        throw err;
    }
}

/**
 * Load Kanban board state from local SQLite
 */
function loadKanbanState() {
    if (!dbInstance) return null;
    const row = getSingle('SELECT payload_json FROM persistent_kv_store WHERE store_key = ?', ['pnr_tailoring_kanban_v1']);
    if (row && row.payload_json) {
        try {
            return JSON.parse(row.payload_json);
        } catch (e) {
            console.warn('[Database Warning] Corrupt Kanban snapshot JSON, reconstructing from kanban_tasks:', e.message);
        }
    }

    const taskRows = query('SELECT * FROM kanban_tasks ORDER BY week_key ASC, sort_order ASC');
    if (!taskRows || taskRows.length === 0) return null;

    const weeks = {};
    let activeBoard = 'Main Workshop';
    for (const r of taskRows) {
        if (r.board_name) activeBoard = r.board_name;
        if (!weeks[r.week_key]) weeks[r.week_key] = {};
        if (!weeks[r.week_key][r.cell_key]) weeks[r.week_key][r.cell_key] = [];
        try {
            weeks[r.week_key][r.cell_key].push(JSON.parse(r.payload_json));
        } catch (e) {}
    }

    return {
        version: 1,
        activeBoard,
        collapsedSlots: { MORNING: false, AFTERNOON: false, EVENING: false },
        customTypes: [],
        weeks
    };
}

/**
 * Persist Smart Notes array and structured note rows into local SQLite
 */
function saveSmartNotes(notesArray) {
    if (!dbInstance || !Array.isArray(notesArray)) {
        return { success: false };
    }
    const serialized = JSON.stringify(notesArray);

    dbInstance.run('BEGIN TRANSACTION;');
    try {
        dbInstance.run(
            `INSERT INTO persistent_kv_store (store_key, payload_json, updated_at)
             VALUES (?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(store_key) DO UPDATE SET
                payload_json = excluded.payload_json,
                updated_at = CURRENT_TIMESTAMP;`,
            ['smart_notes_data', serialized]
        );

        dbInstance.run('DELETE FROM smart_notes;');
        notesArray.forEach((note, idx) => {
            if (!note || typeof note !== 'object') return;
            const noteId = String(note.id || `note_${idx}_${Date.now()}`);
            dbInstance.run(
                `INSERT OR REPLACE INTO smart_notes
                    (id, category, title, status, priority, customer_name, order_no, content, payload_json, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP);`,
                [
                    noteId,
                    String(note.category || 'readymade'),
                    String(note.title || 'Untitled Note'),
                    String(note.status || 'Pending'),
                    String(note.priority || 'Normal'),
                    String(note.customerName || note.customer || ''),
                    String(note.orderNo || ''),
                    String(note.content || note.description || ''),
                    JSON.stringify(note)
                ]
            );
        });

        dbInstance.run('COMMIT;');
        saveToDisk();
        return { success: true, totalNotes: notesArray.length };
    } catch (err) {
        try { dbInstance.run('ROLLBACK;'); } catch (e) {}
        console.error('[Database Error] Failed saving Smart Notes:', err);
        throw err;
    }
}

/**
 * Load Smart Notes array from local SQLite
 */
function loadSmartNotes() {
    if (!dbInstance) return null;
    const row = getSingle('SELECT payload_json FROM persistent_kv_store WHERE store_key = ?', ['smart_notes_data']);
    if (row && row.payload_json) {
        try {
            const parsed = JSON.parse(row.payload_json);
            if (Array.isArray(parsed)) return parsed;
        } catch (e) {
            console.warn('[Database Warning] Corrupt Smart Notes JSON, reconstructing from smart_notes:', e.message);
        }
    }

    const noteRows = query('SELECT payload_json FROM smart_notes ORDER BY rowid ASC');
    if (!noteRows || noteRows.length === 0) return null;

    const result = [];
    for (const r of noteRows) {
        try {
            result.push(JSON.parse(r.payload_json));
        } catch (e) {}
    }
    return result;
}

module.exports = {
    initDatabase,
    query,
    getSingle,
    run,
    saveToDisk,
    getDatabasePath,
    saveKanbanState,
    loadKanbanState,
    saveSmartNotes,
    loadSmartNotes
};
