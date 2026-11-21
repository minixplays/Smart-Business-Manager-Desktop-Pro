/**
 * services/authService.js
 * Identity & Access Management (IAM) Service for Smart Business Dashboard
 * Handles authentication, session lifecycle, PBKDF2 password hashing, RBAC permission checks, and audit trails
 */
const crypto = require('crypto');
const db = require('./db');

const ITERATIONS = 100000;
const KEYLEN = 64;
const DIGEST = 'sha512';
const SESSION_DURATION_HOURS = 24;

/**
 * Generate cryptographic salt
 */
function generateSalt() {
    return crypto.randomBytes(16).toString('hex');
}

/**
 * Hash password with PBKDF2 and salt
 */
function hashPassword(password, salt) {
    return crypto.pbkdf2Sync(password, salt, ITERATIONS, KEYLEN, DIGEST).toString('hex');
}

/**
 * Verify plaintext password against stored hash and salt
 */
function verifyPassword(password, storedHash, salt) {
    const hash = hashPassword(password, salt);
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(storedHash, 'hex'));
}

/**
 * Ensure default administrator exists on startup
 */
function ensureSuperAdmin() {
    const adminUser = db.getSingle(`SELECT id FROM users WHERE username = ?`, ['admin']);
    if (!adminUser) {
        const superAdminRole = db.getSingle(`SELECT id FROM roles WHERE role_key = 'super_admin'`);
        if (superAdminRole && superAdminRole.id) {
            const salt = generateSalt();
            const passwordHash = hashPassword('Admin@12345', salt);
            db.run(`
                INSERT INTO users (username, full_name, email, password_hash, salt, role_id, is_active, must_change_password)
                VALUES (?, ?, ?, ?, ?, ?, 1, 1)
            `, ['admin', 'Administrator', 'admin@smartdashboard.local', passwordHash, salt, superAdminRole.id]);
            console.log('[IAM] Initial Super Administrator account provisioned: admin');
        }
    }
}

/**
 * Authenticate user credentials and create session
 */
function login(usernameOrEmail, password) {
    if (!usernameOrEmail || !password) {
        return { success: false, message: 'Username and password are required' };
    }

    const cleanIdentifier = String(usernameOrEmail).trim();
    const user = db.getSingle(`
        SELECT u.*, r.role_key, r.role_name
        FROM users u
        JOIN roles r ON u.role_id = r.id
        WHERE (u.username = ? OR u.email = ?) AND u.is_active = 1
    `, [cleanIdentifier, cleanIdentifier]);

    if (!user) {
        logAudit(null, 'LOGIN_FAILED', 'auth', { identifier: cleanIdentifier, reason: 'User not found or inactive' });
        return { success: false, message: 'Invalid credentials or inactive account' };
    }

    const isValid = verifyPassword(password, user.password_hash, user.salt);
    if (!isValid) {
        logAudit(user.id, 'LOGIN_FAILED', 'auth', { reason: 'Incorrect password' });
        return { success: false, message: 'Invalid credentials' };
    }

    // Generate secure session token
    const sessionToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_DURATION_HOURS * 60 * 60 * 1000).toISOString();

    db.run(`
        INSERT INTO user_sessions (session_token, user_id, expires_at)
        VALUES (?, ?, ?)
    `, [sessionToken, user.id, expiresAt]);

    db.run(`
        UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?
    `, [user.id]);

    logAudit(user.id, 'LOGIN_SUCCESS', 'auth', { username: user.username });

    const permissions = getUserPermissions(user.id);

    return {
        success: true,
        sessionToken,
        user: {
            id: user.id,
            username: user.username,
            fullName: user.full_name,
            email: user.email,
            roleKey: user.role_key,
            roleName: user.role_name,
            mustChangePassword: !!user.must_change_password
        },
        permissions
    };
}

/**
 * Validate active session token and retrieve current user context
 */
function validateSession(sessionToken) {
    if (!sessionToken) return null;

    const session = db.getSingle(`
        SELECT s.*, u.username, u.full_name, u.email, u.must_change_password, u.is_active, r.role_key, r.role_name
        FROM user_sessions s
        JOIN users u ON s.user_id = u.id
        JOIN roles r ON u.role_id = r.id
        WHERE s.session_token = ? AND s.expires_at > CURRENT_TIMESTAMP AND u.is_active = 1
    `, [sessionToken]);

    if (!session) return null;

    const permissions = getUserPermissions(session.user_id);

    return {
        user: {
            id: session.user_id,
            username: session.username,
            fullName: session.full_name,
            email: session.email,
            roleKey: session.role_key,
            roleName: session.role_name,
            mustChangePassword: !!session.must_change_password
        },
        permissions
    };
}

/**
 * Logout active session
 */
function logout(sessionToken) {
    if (!sessionToken) return;
    const session = db.getSingle(`SELECT user_id FROM user_sessions WHERE session_token = ?`, [sessionToken]);
    if (session) {
        logAudit(session.user_id, 'LOGOUT', 'auth', {});
        db.run(`DELETE FROM user_sessions WHERE session_token = ?`, [sessionToken]);
    }
}

/**
 * Get map of permitted applications for a user
 */
function getUserPermissions(userId) {
    const rows = db.query(`
        SELECT p.app_id, p.can_access, p.can_export, p.can_edit, a.display_name, a.entry_file, a.category, a.is_admin_only
        FROM role_permissions p
        JOIN users u ON u.role_id = p.role_id
        JOIN apps_registry a ON p.app_id = a.app_id
        WHERE u.id = ?
    `, [userId]);

    const permissionsMap = {};
    for (const r of rows) {
        permissionsMap[r.app_id] = {
            canAccess: !!r.can_access,
            canExport: !!r.can_export,
            canEdit: !!r.can_edit,
            displayName: r.display_name,
            entryFile: r.entry_file,
            category: r.category,
            isAdminOnly: !!r.is_admin_only
        };
    }
    return permissionsMap;
}

/**
 * Check if user has permission to access specific app
 */
function checkAppAccess(userId, appId) {
    const perm = db.getSingle(`
        SELECT p.can_access
        FROM role_permissions p
        JOIN users u ON u.role_id = p.role_id
        WHERE u.id = ? AND p.app_id = ?
    `, [userId, appId]);

    return !!(perm && perm.can_access);
}

/**
 * Create a new user (Admin only)
 */
function createUser(adminUserId, { username, fullName, email, password, roleId }) {
    if (!checkIsAdmin(adminUserId)) {
        throw new Error('Unauthorized: only administrators can create users');
    }

    if (!username || !password || !roleId) {
        throw new Error('Missing required user fields');
    }

    const salt = generateSalt();
    const passwordHash = hashPassword(password, salt);

    db.run(`
        INSERT INTO users (username, full_name, email, password_hash, salt, role_id, is_active, must_change_password)
        VALUES (?, ?, ?, ?, ?, ?, 1, 1)
    `, [username.trim(), fullName || username, email ? email.trim() : null, passwordHash, salt, roleId]);

    logAudit(adminUserId, 'CREATE_USER', 'users', { createdUsername: username });
    return { success: true };
}

/**
 * Change password
 */
function changePassword(userId, currentPassword, newPassword) {
    const user = db.getSingle(`SELECT password_hash, salt FROM users WHERE id = ?`, [userId]);
    if (!user) throw new Error('User not found');

    if (!verifyPassword(currentPassword, user.password_hash, user.salt)) {
        throw new Error('Current password does not match');
    }

    if (!newPassword || newPassword.length < 6) {
        throw new Error('New password must be at least 6 characters');
    }

    const newSalt = generateSalt();
    const newHash = hashPassword(newPassword, newSalt);

    db.run(`
        UPDATE users
        SET password_hash = ?, salt = ?, must_change_password = 0, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `, [newHash, newSalt, userId]);

    logAudit(userId, 'PASSWORD_CHANGE', 'users', {});
    return { success: true };
}

/**
 * Helper: Check if user has Super Admin privileges
 */
function checkIsAdmin(userId) {
    if (!userId) return false;
    const user = db.getSingle(`
        SELECT r.role_key
        FROM users u
        JOIN roles r ON u.role_id = r.id
        WHERE u.id = ?
    `, [userId]);
    return !!(user && user.role_key === 'super_admin');
}

/**
 * Fetch all users with their roles (excluding passwords)
 */
function getAllUsers(adminUserId) {
    if (!checkIsAdmin(adminUserId)) throw new Error('Unauthorized');

    return db.query(`
        SELECT u.id, u.username, u.full_name, u.email, u.is_active, u.last_login_at, u.created_at,
               r.id as role_id, r.role_name, r.role_key
        FROM users u
        JOIN roles r ON u.role_id = r.id
        ORDER BY u.created_at DESC
    `);
}

/**
 * Fetch all roles and their configured application permissions
 */
function getAllRoles(adminUserId) {
    if (!checkIsAdmin(adminUserId)) throw new Error('Unauthorized');

    const roles = db.query(`SELECT * FROM roles ORDER BY id ASC`);
    const allApps = db.query(`SELECT * FROM apps_registry ORDER BY category ASC, display_name ASC`);

    const result = [];
    for (const r of roles) {
        const perms = db.query(`
            SELECT app_id, can_access, can_export, can_edit
            FROM role_permissions
            WHERE role_id = ?
        `, [r.id]);

        const permObj = {};
        for (const p of perms) {
            permObj[p.app_id] = {
                canAccess: !!p.can_access,
                canExport: !!p.can_export,
                canEdit: !!p.can_edit
            };
        }

        result.push({
            id: r.id,
            roleKey: r.role_key,
            roleName: r.role_name,
            description: r.description,
            isSystemRole: !!r.is_system_role,
            permissions: permObj
        });
    }

    return { roles: result, apps: allApps };
}

/**
 * Create or update a custom role and its permissions
 */
function saveRole(adminUserId, { roleId, roleName, description, permissions }) {
    if (!checkIsAdmin(adminUserId)) throw new Error('Unauthorized');

    let targetRoleId = roleId;

    if (!targetRoleId) {
        // Create new role
        const roleKey = roleName.toLowerCase().replace(/[^a-z0-9]/g, '_');
        db.run(`
            INSERT INTO roles (role_key, role_name, description, is_system_role)
            VALUES (?, ?, ?, 0)
        `, [roleKey, roleName, description || '']);
        const created = db.getSingle(`SELECT id FROM roles WHERE role_key = ?`, [roleKey]);
        targetRoleId = created.id;
        logAudit(adminUserId, 'CREATE_ROLE', 'roles', { roleName, roleKey });
    } else {
        // Update existing role
        db.run(`
            UPDATE roles SET role_name = ?, description = ? WHERE id = ?
        `, [roleName, description || '', targetRoleId]);
        logAudit(adminUserId, 'UPDATE_ROLE', 'roles', { roleId: targetRoleId, roleName });
    }

    // Update permissions matrix
    if (permissions && typeof permissions === 'object') {
        for (const [appId, perms] of Object.entries(permissions)) {
            const canAccess = perms.canAccess ? 1 : 0;
            const canExport = perms.canExport ? 1 : 0;
            const canEdit = perms.canEdit ? 1 : 0;

            db.run(`
                INSERT INTO role_permissions (role_id, app_id, can_access, can_export, can_edit)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(role_id, app_id) DO UPDATE SET
                    can_access = excluded.can_access,
                    can_export = excluded.can_export,
                    can_edit = excluded.can_edit,
                    updated_at = CURRENT_TIMESTAMP
            `, [targetRoleId, appId, canAccess, canExport, canEdit]);
        }
    }

    return { success: true, roleId: targetRoleId };
}

/**
 * Log audit events
 */
function logAudit(userId, action, targetResource, details) {
    try {
        db.run(`
            INSERT INTO audit_logs (user_id, action, target_resource, details_json)
            VALUES (?, ?, ?, ?)
        `, [userId || null, action, targetResource, JSON.stringify(details || {})]);
    } catch (e) {}
}

module.exports = {
    ensureSuperAdmin,
    login,
    validateSession,
    logout,
    getUserPermissions,
    checkAppAccess,
    createUser,
    changePassword,
    getAllUsers,
    getAllRoles,
    saveRole,
    logAudit
};
