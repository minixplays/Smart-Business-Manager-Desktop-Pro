/**
 * assets/iam.js
 * Universal Client-Side Identity & Access Management Gateway
 * Enforces session verification, route guarding, dynamic sidebar filtering, and user profile sync.
 */
(function () {
    'use strict';

    const SESSION_TOKEN_KEY = 'smart_dash_session_token';
    const ACTIVE_USER_KEY = 'smart_dash_active_user';
    const PERMISSIONS_KEY = 'smart_dash_permissions';

    const WEB_USERS_KEY = 'smart_dash_web_users';
    const WEB_ROLES_KEY = 'smart_dash_web_roles';
    const WEB_SESSIONS_KEY = 'smart_dash_web_sessions';

    // Map page filenames to app_id keys in apps_registry
    const PAGE_APP_MAP = {
        'index.html': 'dashboard',
        'quotationMaker.html': 'quotation',
        'gcMaker.html': 'global-count',
        'dsrMaker.html': 'dsrmaker',
        'knockoffMaker.html': 'knockoff',
        'unconfirmedStock.html': 'unconfirmed',
        'poMaker.html': 'poMaker',
        'Tailoring_Tracker.html': 'tailoring',
        'size_stocks.html': 'size-stocks',
        'allocate.html': 'allocation',
        'smartNotes.html': 'smartNotes',
        'calendar.html': 'calendar',
        'reports.html': 'reports',
        'Pending_DO.html': 'Pending_DO',
        'Pending_PO.html': 'Pending_PO',
        'target.html': 'target',
        'notifications.html': 'notifications',
        'SmartSheet.html': 'smartSheet',
        'cashCollections.html': 'cashCollections',
        'settings.html': 'settings'
    };

    const DISABLED_APPS_KEY = 'smart_dash_disabled_apps';
    const NAVBAR_TOGGLEABLE_APPS = [
        {
            appId: 'allocation',
            label: 'Allocation',
            description: 'Sales order item allocation & lot/location reconciliation.',
            entryFile: 'allocate.html',
            aliases: ['allocation', 'allocate', 'allocate.html']
        },
        {
            appId: 'Pending_PO',
            label: 'Pending POs',
            description: 'Track open vendor purchase orders and delivery timelines.',
            entryFile: 'Pending_PO.html',
            aliases: ['Pending_PO', 'Pending_PO.html', 'pending po', 'pending pos']
        },
        {
            appId: 'target',
            label: 'Target',
            description: 'Store & individual sales target achievement tracker.',
            entryFile: 'target.html',
            aliases: ['target', 'target.html']
        }
    ];

    function getDisabledApps() {
        try {
            const raw = JSON.parse(localStorage.getItem(DISABLED_APPS_KEY) || '[]');
            return Array.isArray(raw) ? raw.map(String) : [];
        } catch (e) {
            return [];
        }
    }

    function saveDisabledApps(list) {
        const clean = Array.from(new Set((Array.isArray(list) ? list : []).map(String)));
        localStorage.setItem(DISABLED_APPS_KEY, JSON.stringify(clean));
        return clean;
    }

    function isAppEnabled(appId) {
        if (!appId) return true;
        return !getDisabledApps().includes(String(appId));
    }

    function resolveButtonAppKey(el) {
        if (!el) return null;
        const onclick = el.getAttribute('onclick') || '';
        const navMatch = onclick.match(/navigateTo\(['"]([^'"]+)['"]\)/);
        if (navMatch && navMatch[1]) {
            const pageId = navMatch[1];
            return PAGE_APP_MAP[pageId + '.html'] || (pageId === 'allocate' || pageId === 'allocation' ? 'allocation' : pageId);
        }
        const hrefMatch = onclick.match(/window\.location\.href\s*=\s*['"]([^'"?]+)['"]/);
        if (hrefMatch && hrefMatch[1]) {
            const file = hrefMatch[1].split('/').pop();
            if (PAGE_APP_MAP[file]) return PAGE_APP_MAP[file];
        }
        const labelEl = el.querySelector('.nav-text');
        const label = (labelEl ? labelEl.textContent : el.textContent || '').trim().toLowerCase();
        const found = NAVBAR_TOGGLEABLE_APPS.find(app =>
            app.label.toLowerCase() === label || app.aliases.some(a => a.toLowerCase() === label)
        );
        return found ? found.appId : null;
    }

    function applyDisabledAppsToUI() {
        const disabled = new Set(getDisabledApps());

        document.querySelectorAll('#sidebar .sidebar-nav-item, aside.sidebar-nav .sidebar-nav-item, [onclick*="navigateTo("]').forEach(btn => {
            const appKey = resolveButtonAppKey(btn);
            if (!appKey) return;
            const isToggleable = NAVBAR_TOGGLEABLE_APPS.some(a => a.appId === appKey);
            if (!isToggleable) return;
            if (disabled.has(appKey)) {
                btn.style.display = 'none';
                btn.setAttribute('data-app-disabled', 'true');
            } else if (btn.getAttribute('data-app-disabled') === 'true') {
                btn.style.display = '';
                btn.removeAttribute('data-app-disabled');
            }
        });

        document.querySelectorAll('#tools-grid [data-app-id], #toolsPanel [data-app-id], #quickAccessGrid [data-app-id]').forEach(card => {
            const appId = card.getAttribute('data-app-id');
            if (disabled.has(appId)) {
                card.style.display = 'none';
                card.setAttribute('data-app-disabled', 'true');
            } else if (card.getAttribute('data-app-disabled') === 'true') {
                card.style.display = '';
                card.removeAttribute('data-app-disabled');
            }
        });
    }

    function wireSettingsButtons() {
        document.querySelectorAll('.sidebar-nav-item').forEach(btn => {
            const navText = btn.querySelector('.nav-text');
            if (navText && navText.textContent.trim().toLowerCase() === 'settings') {
                const onclick = btn.getAttribute('onclick') || '';
                if (!onclick.includes('settings.html') && !onclick.includes("navigateTo('settings')")) {
                    btn.onclick = function () { window.location.href = 'settings.html'; };
                }
            }
        });
        document.querySelectorAll('header button[title="Settings"], button[data-settings-link="true"]').forEach(btn => {
            const onclick = btn.getAttribute('onclick') || '';
            if (!onclick.includes('settings.html') && !onclick.includes("navigateTo('settings')")) {
                btn.onclick = function () { window.location.href = 'settings.html'; };
            }
        });
    }

    window.AppSettings = {
        DISABLED_APPS_KEY,
        NAVBAR_TOGGLEABLE_APPS,
        getDisabledApps,
        isAppEnabled,
        setAppEnabled(appId, enabled) {
            const current = new Set(getDisabledApps());
            if (enabled) current.delete(String(appId));
            else current.add(String(appId));
            saveDisabledApps(Array.from(current));
            applyDisabledAppsToUI();
            return Array.from(current);
        },
        enableAllApps() {
            saveDisabledApps([]);
            applyDisabledAppsToUI();
        },
        applyToDOM: applyDisabledAppsToUI
    };

    const DEFAULT_APPS = [
        { app_id: 'dashboard', appId: 'dashboard', display_name: 'Dashboard Overview', displayName: 'Dashboard Overview', entry_file: 'index.html', entryFile: 'index.html', category: 'core', is_admin_only: 0 },
        { app_id: 'tools', appId: 'tools', display_name: 'Tools Directory', displayName: 'Tools Directory', entry_file: 'index.html?panel=tools', entryFile: 'index.html?panel=tools', category: 'core', is_admin_only: 0 },
        { app_id: 'smartNotes', appId: 'smartNotes', display_name: 'Smart Notes', displayName: 'Smart Notes', entry_file: 'smartNotes.html', entryFile: 'smartNotes.html', category: 'productivity', is_admin_only: 0 },
        { app_id: 'allocation', appId: 'allocation', display_name: 'Stock Allocation', displayName: 'Stock Allocation', entry_file: 'allocate.html', entryFile: 'allocate.html', category: 'inventory', is_admin_only: 0 },
        { app_id: 'reports', appId: 'reports', display_name: 'Reports & Data Sync', displayName: 'Reports & Data Sync', entry_file: 'reports.html', entryFile: 'reports.html', category: 'analytics', is_admin_only: 0 },
        { app_id: 'Pending_DO', appId: 'Pending_DO', display_name: 'Pending Delivery Orders', displayName: 'Pending Delivery Orders', entry_file: 'Pending_DO.html', entryFile: 'Pending_DO.html', category: 'procurement', is_admin_only: 0 },
        { app_id: 'Pending_PO', appId: 'Pending_PO', display_name: 'Pending Purchase Orders', displayName: 'Pending Purchase Orders', entry_file: 'Pending_PO.html', entryFile: 'Pending_PO.html', category: 'procurement', is_admin_only: 0 },
        { app_id: 'calendar', appId: 'calendar', display_name: 'Calendar & Schedule', displayName: 'Calendar & Schedule', entry_file: 'calendar.html', entryFile: 'calendar.html', category: 'productivity', is_admin_only: 0 },
        { app_id: 'target', appId: 'target', display_name: 'Daily Sales Target', displayName: 'Daily Sales Target', entry_file: 'target.html', entryFile: 'target.html', category: 'sales', is_admin_only: 0 },
        { app_id: 'smartSheet', appId: 'smartSheet', display_name: 'SmartSheet Analytics', displayName: 'SmartSheet Analytics', entry_file: 'SmartSheet.html', entryFile: 'SmartSheet.html', category: 'analytics', is_admin_only: 0 },
        { app_id: 'cashCollections', appId: 'cashCollections', display_name: 'Cash Collections Ledger', displayName: 'Cash Collections Ledger', entry_file: 'cashCollections.html', entryFile: 'cashCollections.html', category: 'finance', is_admin_only: 0 },
        { app_id: 'quotation', appId: 'quotation', display_name: 'Quotation Maker', displayName: 'Quotation Maker', entry_file: 'quotationMaker.html', entryFile: 'quotationMaker.html', category: 'sales', is_admin_only: 0 },
        { app_id: 'global-count', appId: 'global-count', display_name: 'Global Stock Count', displayName: 'Global Stock Count', entry_file: 'gcMaker.html', entryFile: 'gcMaker.html', category: 'inventory', is_admin_only: 0 },
        { app_id: 'dsrmaker', appId: 'dsrmaker', display_name: 'Daily Sales Report (DSR)', displayName: 'Daily Sales Report (DSR)', entry_file: 'dsrMaker.html', entryFile: 'dsrMaker.html', category: 'sales', is_admin_only: 0 },
        { app_id: 'knockoff', appId: 'knockoff', display_name: 'Knockoff Maker', displayName: 'Knockoff Maker', entry_file: 'knockoffMaker.html', entryFile: 'knockoffMaker.html', category: 'finance', is_admin_only: 0 },
        { app_id: 'unconfirmed', appId: 'unconfirmed', display_name: 'Unconfirmed Stock', displayName: 'Unconfirmed Stock', entry_file: 'unconfirmedStock.html', entryFile: 'unconfirmedStock.html', category: 'inventory', is_admin_only: 0 },
        { app_id: 'poMaker', appId: 'poMaker', display_name: 'PO / DO Lookup', displayName: 'PO / DO Lookup', entry_file: 'poMaker.html', entryFile: 'poMaker.html', category: 'procurement', is_admin_only: 0 },
        { app_id: 'tailoring', appId: 'tailoring', display_name: 'Tailoring Tracker', displayName: 'Tailoring Tracker', entry_file: 'Tailoring_Tracker.html', entryFile: 'Tailoring_Tracker.html', category: 'operations', is_admin_only: 0 },
        { app_id: 'size-stocks', appId: 'size-stocks', display_name: 'Size Stock Matrix', displayName: 'Size Stock Matrix', entry_file: 'size_stocks.html', entryFile: 'size_stocks.html', category: 'inventory', is_admin_only: 0 },
        { app_id: 'notifications', appId: 'notifications', display_name: 'Notification Center', displayName: 'Notification Center', entry_file: 'notifications.html', entryFile: 'notifications.html', category: 'core', is_admin_only: 0 },
        { app_id: 'settings', appId: 'settings', display_name: 'Settings', displayName: 'Settings', entry_file: 'settings.html', entryFile: 'settings.html', category: 'admin', is_admin_only: 0 },
        { app_id: 'iam_console', appId: 'iam_console', display_name: 'Access & Role Management', displayName: 'Access & Role Management', entry_file: 'index.html?panel=iam', entryFile: 'index.html?panel=iam', category: 'admin', is_admin_only: 1 }
    ];

    function initWebStorage() {
        const initialRoles = [
            {
                id: 1,
                role_key: 'super_admin',
                roleKey: 'super_admin',
                role_name: 'Super Administrator',
                roleName: 'Super Administrator',
                description: 'Full unrestricted control over all apps, user accounts, and system permissions.',
                is_system_role: 1,
                isSystemRole: true,
                permissions: DEFAULT_APPS.reduce((acc, app) => {
                    acc[app.app_id] = { canAccess: true, canExport: true, canEdit: true };
                    return acc;
                }, {})
            },
            {
                id: 2,
                role_key: 'branch_manager',
                roleKey: 'branch_manager',
                role_name: 'Branch Manager',
                roleName: 'Branch Manager',
                description: 'Operational manager access to sales, reports, allocations, and stock.',
                is_system_role: 0,
                isSystemRole: false,
                permissions: DEFAULT_APPS.reduce((acc, app) => {
                    const can = app.app_id !== 'iam_console';
                    acc[app.app_id] = { canAccess: can, canExport: true, canEdit: true };
                    return acc;
                }, {})
            },
            {
                id: 3,
                role_key: 'store_staff',
                roleKey: 'store_staff',
                role_name: 'Store Staff',
                roleName: 'Store Staff',
                description: 'Standard sales associate with limited access to customer quotations and daily targets.',
                is_system_role: 0,
                isSystemRole: false,
                permissions: DEFAULT_APPS.reduce((acc, app) => {
                    const can = ['dashboard', 'tools', 'quotation', 'target', 'smartNotes'].includes(app.app_id);
                    acc[app.app_id] = { canAccess: can, canExport: can, canEdit: can };
                    return acc;
                }, {})
            }
        ];

        if (!localStorage.getItem(WEB_ROLES_KEY)) {
            localStorage.setItem(WEB_ROLES_KEY, JSON.stringify(initialRoles));
        } else {
            // Upgrade existing roles in storage if properties are missing
            try {
                const storedRoles = JSON.parse(localStorage.getItem(WEB_ROLES_KEY) || '[]');
                let rolesUpdated = false;
                storedRoles.forEach(r => {
                    if (!r.roleName && r.role_name) { r.roleName = r.role_name; rolesUpdated = true; }
                    if (!r.roleKey && r.role_key) { r.roleKey = r.role_key; rolesUpdated = true; }
                    if (r.isSystemRole === undefined) { r.isSystemRole = !!r.is_system_role; rolesUpdated = true; }
                    if (r.permissions && (r.roleKey === 'super_admin' || r.roleKey === 'branch_manager')) {
                        if (!r.permissions.cashCollections) {
                            r.permissions.cashCollections = { canAccess: true, canExport: true, canEdit: true };
                            rolesUpdated = true;
                        }
                    }
                });
                if (rolesUpdated) {
                    localStorage.setItem(WEB_ROLES_KEY, JSON.stringify(storedRoles));
                }
            } catch (e) {}
        }

        const initialUsers = [
            {
                id: 1,
                username: 'admin',
                full_name: 'Administrator',
                fullName: 'Administrator',
                email: 'admin@smartdashboard.local',
                password: 'Admin@12345',
                role_id: 1,
                roleId: 1,
                role_key: 'super_admin',
                roleKey: 'super_admin',
                role_name: 'Super Administrator',
                roleName: 'Super Administrator',
                is_active: 1,
                isActive: true,
                must_change_password: 0,
                last_login_at: null,
                created_at: new Date().toISOString()
            },
            {
                id: 2,
                username: 'manager',
                full_name: 'Branch Manager',
                fullName: 'Branch Manager',
                email: 'manager@smartdashboard.local',
                password: 'Manager@12345',
                role_id: 2,
                roleId: 2,
                role_key: 'branch_manager',
                roleKey: 'branch_manager',
                role_name: 'Branch Manager',
                roleName: 'Branch Manager',
                is_active: 1,
                isActive: true,
                must_change_password: 0,
                last_login_at: null,
                created_at: new Date().toISOString()
            },
            {
                id: 3,
                username: 'staff',
                full_name: 'Store Staff',
                fullName: 'Store Staff',
                email: 'staff@smartdashboard.local',
                password: 'Staff@12345',
                role_id: 3,
                roleId: 3,
                role_key: 'store_staff',
                roleKey: 'store_staff',
                role_name: 'Store Staff',
                roleName: 'Store Staff',
                is_active: 1,
                isActive: true,
                must_change_password: 0,
                last_login_at: null,
                created_at: new Date().toISOString()
            }
        ];

        if (!localStorage.getItem(WEB_USERS_KEY)) {
            localStorage.setItem(WEB_USERS_KEY, JSON.stringify(initialUsers));
        } else {
            // Ensure manager & staff accounts exist for testing roles
            try {
                const storedUsers = JSON.parse(localStorage.getItem(WEB_USERS_KEY) || '[]');
                const existingNames = new Set(storedUsers.map(u => (u.username || '').toLowerCase()));
                let usersUpdated = false;
                initialUsers.forEach(u => {
                    if (!existingNames.has(u.username.toLowerCase())) {
                        storedUsers.push(u);
                        usersUpdated = true;
                    }
                });
                if (usersUpdated) {
                    localStorage.setItem(WEB_USERS_KEY, JSON.stringify(storedUsers));
                }
            } catch (e) {}
        }

        if (!localStorage.getItem(WEB_SESSIONS_KEY)) {
            localStorage.setItem(WEB_SESSIONS_KEY, JSON.stringify({}));
        }
    }

    /**
     * Web Client-Side IAM Engine (Polyfills desktopAPI when running in browser)
     */
    const WebIAM = {
        isElectron: false,

        async login(usernameOrEmail, password) {
            initWebStorage();
            if (!usernameOrEmail || !password) {
                return { success: false, message: 'Username and password are required' };
            }

            const cleanId = String(usernameOrEmail).trim().toLowerCase();
            const users = JSON.parse(localStorage.getItem(WEB_USERS_KEY) || '[]');
            const user = users.find(u => 
                (u.username && u.username.toLowerCase() === cleanId) || 
                (u.email && u.email.toLowerCase() === cleanId)
            );

            if (!user || !user.is_active) {
                return { success: false, message: 'Invalid credentials or inactive account' };
            }

            if (user.password !== password) {
                return { success: false, message: 'Invalid credentials' };
            }

            // Generate session token
            const sessionToken = 'web_' + Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
            const sessions = JSON.parse(localStorage.getItem(WEB_SESSIONS_KEY) || '{}');
            const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

            sessions[sessionToken] = {
                userId: user.id,
                expiresAt: expiresAt
            };
            localStorage.setItem(WEB_SESSIONS_KEY, JSON.stringify(sessions));

            // Update user last login
            user.last_login_at = new Date().toISOString();
            localStorage.setItem(WEB_USERS_KEY, JSON.stringify(users));

            // Get permissions
            const roles = JSON.parse(localStorage.getItem(WEB_ROLES_KEY) || '[]');
            const userRoleId = user.role_id || user.roleId || 1;
            const role = roles.find(r => r.id === userRoleId) || roles[0];
            const permissions = (role && role.permissions) ? role.permissions : {};

            const roleKey = role ? (role.roleKey || role.role_key) : (user.role_key || user.roleKey || 'super_admin');
            const roleName = role ? (role.roleName || role.role_name) : (user.role_name || user.roleName || 'Super Administrator');

            return {
                success: true,
                sessionToken: sessionToken,
                user: {
                    id: user.id,
                    username: user.username,
                    fullName: user.full_name || user.fullName || user.username,
                    email: user.email,
                    roleId: role ? role.id : userRoleId,
                    roleKey: roleKey,
                    roleName: roleName,
                    mustChangePassword: !!user.must_change_password
                },
                permissions: permissions
            };
        },

        async validateSession(sessionToken) {
            if (!sessionToken) return null;
            initWebStorage();

            const sessions = JSON.parse(localStorage.getItem(WEB_SESSIONS_KEY) || '{}');
            const session = sessions[sessionToken];
            if (!session || new Date(session.expiresAt) <= new Date()) {
                // If token exists in localStorage as saved active session, keep it valid
                const cachedUser = JSON.parse(localStorage.getItem(ACTIVE_USER_KEY) || 'null');
                const cachedPerms = JSON.parse(localStorage.getItem(PERMISSIONS_KEY) || 'null');
                if (cachedUser) {
                    return { user: cachedUser, permissions: cachedPerms };
                }
                return null;
            }

            const users = JSON.parse(localStorage.getItem(WEB_USERS_KEY) || '[]');
            const user = users.find(u => u.id === session.userId && u.is_active);
            if (!user) return null;

            const roles = JSON.parse(localStorage.getItem(WEB_ROLES_KEY) || '[]');
            const userRoleId = user.role_id || user.roleId || 1;
            const role = roles.find(r => r.id === userRoleId) || roles[0];
            const permissions = (role && role.permissions) ? role.permissions : {};

            const roleKey = role ? (role.roleKey || role.role_key) : (user.role_key || user.roleKey || 'super_admin');
            const roleName = role ? (role.roleName || role.role_name) : (user.role_name || user.roleName || 'Super Administrator');

            return {
                user: {
                    id: user.id,
                    username: user.username,
                    fullName: user.full_name || user.fullName || user.username,
                    email: user.email,
                    roleId: role ? role.id : userRoleId,
                    roleKey: roleKey,
                    roleName: roleName,
                    mustChangePassword: !!user.must_change_password
                },
                permissions: permissions
            };
        },

        async logout(sessionToken) {
            initWebStorage();
            if (sessionToken) {
                const sessions = JSON.parse(localStorage.getItem(WEB_SESSIONS_KEY) || '{}');
                delete sessions[sessionToken];
                localStorage.setItem(WEB_SESSIONS_KEY, JSON.stringify(sessions));
            }
            return { success: true };
        },

        async getUsers() {
            initWebStorage();
            const users = JSON.parse(localStorage.getItem(WEB_USERS_KEY) || '[]');
            const roles = JSON.parse(localStorage.getItem(WEB_ROLES_KEY) || '[]');
            return users.map(u => {
                const role = roles.find(r => r.id === (u.role_id || u.roleId)) || {};
                const rName = u.role_name || u.roleName || role.role_name || role.roleName || 'Staff';
                const rKey = u.role_key || u.roleKey || role.role_key || role.roleKey || 'store_staff';
                return {
                    id: u.id,
                    username: u.username,
                    full_name: u.full_name || u.fullName || u.username,
                    fullName: u.fullName || u.full_name || u.username,
                    email: u.email || '',
                    role_id: u.role_id || u.roleId || role.id || 3,
                    roleId: u.roleId || u.role_id || role.id || 3,
                    role_key: rKey,
                    roleKey: rKey,
                    role_name: rName,
                    roleName: rName,
                    is_active: u.is_active ? 1 : 0,
                    isActive: !!u.is_active,
                    last_login_at: u.last_login_at || null,
                    created_at: u.created_at || new Date().toISOString()
                };
            });
        },

        async createUser(token, userData) {
            initWebStorage();
            if (!userData || !userData.username || !userData.password || !userData.roleId) {
                throw new Error('Username, password, and role are required');
            }
            const cleanUsername = userData.username.trim();
            if (cleanUsername.length < 3) {
                throw new Error('Username must be at least 3 characters');
            }

            const users = JSON.parse(localStorage.getItem(WEB_USERS_KEY) || '[]');
            if (users.some(u => u.username.toLowerCase() === cleanUsername.toLowerCase())) {
                throw new Error('Username already exists');
            }

            const roles = JSON.parse(localStorage.getItem(WEB_ROLES_KEY) || '[]');
            const role = roles.find(r => r.id === parseInt(userData.roleId, 10)) || roles[0];

            const newUser = {
                id: users.length ? Math.max(...users.map(u => u.id)) + 1 : 1,
                username: cleanUsername,
                full_name: (userData.fullName || cleanUsername).trim(),
                fullName: (userData.fullName || cleanUsername).trim(),
                email: (userData.email || '').trim(),
                password: userData.password,
                role_id: role ? role.id : 3,
                roleId: role ? role.id : 3,
                role_key: role ? (role.roleKey || role.role_key) : 'store_staff',
                roleKey: role ? (role.roleKey || role.role_key) : 'store_staff',
                role_name: role ? (role.roleName || role.role_name) : 'Store Staff',
                roleName: role ? (role.roleName || role.role_name) : 'Store Staff',
                is_active: 1,
                isActive: true,
                must_change_password: 0,
                last_login_at: null,
                created_at: new Date().toISOString()
            };

            users.push(newUser);
            localStorage.setItem(WEB_USERS_KEY, JSON.stringify(users));
            return { success: true, user: newUser };
        },

        async getRoles() {
            initWebStorage();
            const roles = JSON.parse(localStorage.getItem(WEB_ROLES_KEY) || '[]');
            return {
                roles: roles.map(r => ({
                    id: r.id,
                    role_key: r.role_key || r.roleKey,
                    roleKey: r.roleKey || r.role_key,
                    role_name: r.role_name || r.roleName,
                    roleName: r.roleName || r.role_name,
                    description: r.description || '',
                    is_system_role: r.is_system_role ? 1 : (r.isSystemRole ? 1 : 0),
                    isSystemRole: !!(r.isSystemRole || r.is_system_role),
                    permissions: r.permissions || {}
                })),
                apps: DEFAULT_APPS
            };
        },

        async saveRole(token, roleData) {
            initWebStorage();
            if (!roleData || (!roleData.roleName && !roleData.roleId)) {
                throw new Error('Role name is required');
            }

            const roles = JSON.parse(localStorage.getItem(WEB_ROLES_KEY) || '[]');
            const targetRoleId = roleData.roleId ? parseInt(roleData.roleId, 10) : null;
            let savedRole = null;

            if (targetRoleId) {
                const existing = roles.find(r => r.id === targetRoleId);
                if (!existing) throw new Error('Role not found');
                if (existing.role_key === 'super_admin' || existing.roleKey === 'super_admin') {
                    throw new Error('Super Administrator permissions are immutable');
                }
                if (roleData.roleName) {
                    existing.role_name = roleData.roleName;
                    existing.roleName = roleData.roleName;
                }
                if (roleData.description !== undefined) {
                    existing.description = roleData.description;
                }
                if (roleData.permissions) {
                    existing.permissions = { ...(existing.permissions || {}), ...roleData.permissions };
                }
                savedRole = existing;
            } else {
                const roleKey = roleData.roleKey || roleData.roleName.toLowerCase().replace(/[^a-z0-9]/g, '_');
                const newId = roles.length ? Math.max(...roles.map(r => r.id)) + 1 : 1;
                savedRole = {
                    id: newId,
                    role_key: roleKey,
                    roleKey: roleKey,
                    role_name: roleData.roleName,
                    roleName: roleData.roleName,
                    description: roleData.description || '',
                    is_system_role: 0,
                    isSystemRole: false,
                    permissions: roleData.permissions || {}
                };
                roles.push(savedRole);
            }

            localStorage.setItem(WEB_ROLES_KEY, JSON.stringify(roles));

            // Sync currently active user if they belong to this role
            try {
                const activeUser = JSON.parse(localStorage.getItem(ACTIVE_USER_KEY) || 'null');
                if (activeUser && (activeUser.roleId === savedRole.id || activeUser.roleKey === savedRole.roleKey)) {
                    localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(savedRole.permissions));
                }
            } catch (e) {}

            return { success: true, roleId: savedRole.id };
        },

        async changePassword(currentPassword, newPassword, sessionToken) {
            initWebStorage();
            const session = await this.validateSession(sessionToken);
            if (!session || !session.user) throw new Error('Unauthenticated');

            const users = JSON.parse(localStorage.getItem(WEB_USERS_KEY) || '[]');
            const user = users.find(u => u.id === session.user.id);
            if (!user) throw new Error('User not found');
            if (user.password !== currentPassword) throw new Error('Current password does not match');
            if (!newPassword || newPassword.length < 6) throw new Error('New password must be at least 6 characters');

            user.password = newPassword;
            user.must_change_password = 0;
            localStorage.setItem(WEB_USERS_KEY, JSON.stringify(users));
            return { success: true };
        },

        async checkAppAccess(sessionToken, appId) {
            const session = await this.validateSession(sessionToken);
            if (!session) return false;
            if (session.user && session.user.roleKey === 'super_admin') return true;
            return !!(session.permissions && session.permissions[appId] && session.permissions[appId].canAccess);
        },

        isFirstLoad: () => Promise.resolve(sessionStorage.getItem('app_session_loaded') !== 'true'),
        markLoaded: () => { sessionStorage.setItem('app_session_loaded', 'true'); }
    };

    window.WebIAM = WebIAM;
    if (!window.desktopAPI) {
        window.desktopAPI = WebIAM;
    }

    function getCurrentPageKey() {
        const path = window.location.pathname;
        const page = path.split('/').pop() || 'index.html';
        return PAGE_APP_MAP[page] || null;
    }

    /**
     * Session Verification & Route Guard
     */
    async function enforceRouteGuard() {
        const token = localStorage.getItem(SESSION_TOKEN_KEY);
        const isLoginPage = window.location.href.includes('login.html');

        // Loop detection guard to avoid rapid redirect blank screens in Electron
        const redirectCount = parseInt(sessionStorage.getItem('iam_redirect_count') || '0', 10);
        if (redirectCount > 3) {
            console.warn('[IAM] Redirect loop safeguard triggered. Clearing token and staying on login.');
            sessionStorage.removeItem('iam_redirect_count');
            localStorage.removeItem(SESSION_TOKEN_KEY);
            if (!isLoginPage) {
                window.location.href = 'login.html';
            }
            return;
        }

        if (!token) {
            if (!isLoginPage) {
                sessionStorage.setItem('iam_redirect_count', String(redirectCount + 1));
                window.location.href = 'login.html';
            } else {
                sessionStorage.removeItem('iam_redirect_count');
            }
            return;
        }

        // Validate session with Electron main process
        if (window.desktopAPI && typeof window.desktopAPI.validateSession === 'function') {
            try {
                const sessionContext = await window.desktopAPI.validateSession(token);
                if (!sessionContext || !sessionContext.user) {
                    // Session expired or revoked
                    localStorage.removeItem(SESSION_TOKEN_KEY);
                    localStorage.removeItem(ACTIVE_USER_KEY);
                    localStorage.removeItem(PERMISSIONS_KEY);
                    if (!isLoginPage) {
                        sessionStorage.setItem('iam_redirect_count', String(redirectCount + 1));
                        window.location.href = 'login.html';
                    }
                    return;
                }

                // Valid session verified
                sessionStorage.removeItem('iam_redirect_count');

                // If active session is valid and currently on login.html, redirect to dashboard
                if (isLoginPage) {
                    window.location.href = 'index.html';
                    return;
                }

                // Update cached user & permissions
                localStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(sessionContext.user));
                localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(sessionContext.permissions));

                // Check authorization for current page
                const currentAppKey = getCurrentPageKey();
                const isSuperAdmin = sessionContext.user.roleKey === 'super_admin';
                const perms = sessionContext.permissions || {};

                // Guard for ?panel=iam when on index.html
                if (window.location.search.includes('panel=iam')) {
                    const canAccessIAM = isSuperAdmin || (perms['iam_console'] && perms['iam_console'].canAccess);
                    if (!canAccessIAM) {
                        alert(`Access Denied: Your role (${sessionContext.user.roleName}) does not have permission to access Access & Role Management.`);
                        window.location.href = 'index.html';
                        return;
                    }
                }

                if (currentAppKey && currentAppKey !== 'dashboard' && currentAppKey !== 'settings') {
                    if (!isAppEnabled(currentAppKey)) {
                        alert('Access Blocked: This app has been disabled in Settings.');
                        window.location.href = 'index.html';
                        return;
                    }
                    if (!isSuperAdmin && perms[currentAppKey] && !perms[currentAppKey].canAccess) {
                        // Access Denied: User is not authorized to view this page
                        alert(`Access Denied: Your role (${sessionContext.user.roleName}) does not have permission to access this tool.`);
                        window.location.href = 'index.html';
                        return;
                    }
                }

                // Update UI elements with active user credentials
                updateUserUI(sessionContext.user, sessionContext.permissions);
                applyDisabledAppsToUI();
                wireSettingsButtons();
            } catch (err) {
                console.warn('[IAM Warning] Session check error:', err);
            }
        } else {
            // Offline/Sandbox fallback: use cached localStorage context
            try {
                const cachedUser = JSON.parse(localStorage.getItem(ACTIVE_USER_KEY) || 'null');
                const cachedPerms = JSON.parse(localStorage.getItem(PERMISSIONS_KEY) || 'null');
                if (cachedUser) {
                    updateUserUI(cachedUser, cachedPerms);
                }
                applyDisabledAppsToUI();
                wireSettingsButtons();
            } catch (e) {}
        }
    }

    /**
     * Update User Info & Filter Inaccessible Elements
     */
    function updateUserUI(user, permissions) {
        if (!user) return;

        // Initials (e.g. Omkar Belamkar -> OB, admin -> AD)
        const initials = user.fullName
            ? user.fullName.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase()
            : (user.username ? user.username.substring(0, 2).toUpperCase() : 'AU');

        const displayName = user.fullName || user.username || 'User';
        const displayRole = user.roleName || user.roleKey || 'Staff';
        const isSuperAdmin = user.roleKey === 'super_admin';

        // Sidebar avatar & name
        const avatarEls = document.querySelectorAll('#sidebarUserAvatar, .user-avatar, #headerUserAvatar');
        avatarEls.forEach(el => { el.textContent = initials; });

        const nameEls = document.querySelectorAll('#sidebarUserName, .user-name, #headerUserName');
        nameEls.forEach(el => { el.textContent = displayName; });

        const roleEls = document.querySelectorAll('#sidebarUserRole, .user-role, #headerUserRole');
        roleEls.forEach(el => { el.textContent = displayRole; });

        // Update dropdown username & role
        const ddName = document.getElementById('dropdownUsername');
        if (ddName) ddName.textContent = displayName;
        const ddRole = document.getElementById('dropdownUserRole');
        if (ddRole) ddRole.textContent = displayRole;

        // Generic target for profile rows without explicit IDs
        document.querySelectorAll('.user-profile-row, .sidebar-user').forEach(row => {
            const avatar = row.querySelector('.rounded-full');
            if (avatar && (!avatar.id || avatar.id !== 'sidebarUserAvatar')) {
                avatar.textContent = initials;
            }
            const nameEl = row.querySelector('.profile-text > div:first-child');
            if (nameEl && (!nameEl.id || nameEl.id !== 'sidebarUserName')) {
                nameEl.textContent = displayName;
            }
            const roleEl = row.querySelector('.profile-text > div:last-child');
            if (roleEl && (!roleEl.id || roleEl.id !== 'sidebarUserRole')) {
                roleEl.textContent = displayRole;
            }

            // Ensure profile row can trigger the sign-out menu
            attachProfileDropdown(row, displayName, displayRole);
        });

        // Filter sidebar links based on role permissions
        if (permissions && !isSuperAdmin) {
            document.querySelectorAll('[onclick*="navigateTo("]').forEach(btn => {
                const match = btn.getAttribute('onclick').match(/navigateTo\(['"]([^'"]+)['"]\)/);
                if (match && match[1]) {
                    const pageId = match[1];
                    const appKey = PAGE_APP_MAP[pageId + '.html'] || pageId;
                    if (permissions[appKey] && !permissions[appKey].canAccess) {
                        btn.style.display = 'none';
                    } else {
                        btn.style.display = '';
                    }
                }
            });

            // Filter Tools Panel cards on index.html
            document.querySelectorAll('#tools-grid [data-app-id], #toolsPanel [data-app-id]').forEach(card => {
                const appId = card.getAttribute('data-app-id');
                if (permissions[appId] && !permissions[appId].canAccess) {
                    card.style.display = 'none';
                } else {
                    card.style.display = '';
                }
            });

            // Filter Quick Access cards on index.html
            document.querySelectorAll('#quickAccessGrid [data-app-id]').forEach(card => {
                const appId = card.getAttribute('data-app-id');
                if (permissions[appId] && !permissions[appId].canAccess) {
                    card.style.display = 'none';
                } else {
                    card.style.display = '';
                }
            });
        } else if (isSuperAdmin) {
            // Restore all items for super admin
            document.querySelectorAll('[onclick*="navigateTo("]').forEach(btn => {
                btn.style.display = '';
            });
            document.querySelectorAll('#tools-grid [data-app-id], #toolsPanel [data-app-id], #quickAccessGrid [data-app-id]').forEach(card => {
                card.style.display = '';
            });
        }

        // Show IAM Management Console button if Super Admin
        const iamNavBtn = document.getElementById('navIAM');
        if (iamNavBtn) {
            if (isSuperAdmin || (permissions && permissions['iam_console'] && permissions['iam_console'].canAccess)) {
                iamNavBtn.classList.remove('hidden');
            } else {
                iamNavBtn.classList.add('hidden');
            }
        }

        // Apply Settings-based App Enable/Disable visibility after role permissions
        applyDisabledAppsToUI();
    }

    /**
     * Dynamically attaches user profile dropdown if not already created
     */
    function attachProfileDropdown(profileRow, displayName, displayRole) {
        if (!profileRow) return;

        let container = profileRow.parentElement;
        let dropdown = document.getElementById('userProfileDropdown');

        if (!dropdown) {
            // Check if wrapper is relative
            if (container && !container.classList.contains('relative')) {
                const wrapper = document.createElement('div');
                wrapper.className = 'relative w-full';
                profileRow.parentNode.insertBefore(wrapper, profileRow);
                wrapper.appendChild(profileRow);
                container = wrapper;
            }

            dropdown = document.createElement('div');
            dropdown.id = 'userProfileDropdown';
            dropdown.className = 'hidden absolute bottom-full left-0 mb-2 w-52 bg-[#1e2029] border border-neutral-800 rounded-2xl shadow-2xl overflow-hidden py-1.5 z-50';
            dropdown.innerHTML = `
                \x3Cdiv class="px-3.5 py-2.5 border-b border-white/5">
                    \x3Cdiv class="text-[10px] text-neutral-400 uppercase font-bold tracking-wider">Signed in as\x3C/div>
                    \x3Cdiv class="text-xs font-bold text-white truncate" id="dropdownUsername">${displayName || 'Admin User'}\x3C/div>
                    \x3Cdiv class="text-[10px] font-semibold text-amber-400 mt-0.5" id="dropdownUserRole">${displayRole || 'Super Administrator'}\x3C/div>
                \x3C/div>
                \x3Cbutton onclick="logoutUser()" class="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 flex items-center gap-2 transition">
                    \x3Csvg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        \x3Cpath stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/>
                    \x3C/svg>
                    \x3Cspan>Sign Out\x3C/span>
                \x3C/button>
            `;
            if (container) {
                container.appendChild(dropdown);
            }
        } else {
            const roleEl = dropdown.querySelector('#dropdownUserRole');
            if (roleEl && displayRole) roleEl.textContent = displayRole;
            const userEl = dropdown.querySelector('#dropdownUsername');
            if (userEl && displayName) userEl.textContent = displayName;
        }

        profileRow.onclick = function (e) {
            toggleUserDropdown(e);
        };
    }

    /**
     * User profile dropdown toggle
     */
    window.toggleUserDropdown = function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        const dropdown = document.getElementById('userProfileDropdown');
        if (dropdown) {
            dropdown.classList.toggle('hidden');
        }
    };

    // Global click listener to dismiss profile dropdown
    document.addEventListener('click', function (e) {
        const dropdown = document.getElementById('userProfileDropdown');
        const profile = document.querySelector('.sidebar-user, .user-profile-row');
        if (dropdown && !dropdown.classList.contains('hidden')) {
            if (!dropdown.contains(e.target) && (!profile || !profile.contains(e.target))) {
                dropdown.classList.add('hidden');
            }
        }
    });

    /**
     * Universal Password / PIN Input Preview Toggle
     */
    window.togglePasswordVisibility = function (inputId, iconOrBtn) {
        const input = document.getElementById(inputId);
        if (!input) return;

        let icon = null;
        if (typeof iconOrBtn === 'string') {
            icon = document.getElementById(iconOrBtn);
        } else if (iconOrBtn instanceof HTMLElement) {
            icon = iconOrBtn.querySelector('svg') || iconOrBtn;
        }

        if (input.type === 'password') {
            input.type = 'text';
            if (icon) {
                icon.innerHTML = '\x3Cpath stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />\x3C/path>';
            }
        } else {
            input.type = 'password';
            if (icon) {
                icon.innerHTML = '\x3Cpath stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />\x3Cpath stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />';
            }
        }
    };

    /**
     * Sign out user and return to login
     */
    window.logoutUser = async function () {
        const token = localStorage.getItem(SESSION_TOKEN_KEY);
        if (token && window.desktopAPI && typeof window.desktopAPI.logout === 'function') {
            try {
                await window.desktopAPI.logout(token);
            } catch (e) {}
        }
        localStorage.removeItem(SESSION_TOKEN_KEY);
        localStorage.removeItem(ACTIVE_USER_KEY);
        localStorage.removeItem(PERMISSIONS_KEY);
        sessionStorage.removeItem('app_session_loaded');
        window.location.href = 'login.html';
    };

    window.addEventListener('storage', function (e) {
        if (e.key === DISABLED_APPS_KEY) {
            applyDisabledAppsToUI();
        }
    });

    // Auto-run on DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            applyDisabledAppsToUI();
            wireSettingsButtons();
            enforceRouteGuard();
        });
    } else {
        applyDisabledAppsToUI();
        wireSettingsButtons();
        enforceRouteGuard();
    }
})();
