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
        'Pending_PO.html': 'Pending_PO',
        'target.html': 'target',
        'notifications.html': 'notifications'
    };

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
        const isLoginPage = window.location.pathname.endsWith('login.html');

        if (!token) {
            if (!isLoginPage) {
                window.location.href = 'login.html';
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
                        window.location.href = 'login.html';
                    }
                    return;
                }

                // Update cached user & permissions
                localStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(sessionContext.user));
                localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(sessionContext.permissions));

                // Check authorization for current page
                const currentAppKey = getCurrentPageKey();
                if (currentAppKey && currentAppKey !== 'dashboard') {
                    const perms = sessionContext.permissions;
                    const isSuperAdmin = sessionContext.user.roleKey === 'super_admin';

                    if (!isSuperAdmin && perms && perms[currentAppKey] && !perms[currentAppKey].canAccess) {
                        // Access Denied: User is not authorized to view this page
                        alert(`Access Denied: Your role (${sessionContext.user.roleName}) does not have permission to access this tool.`);
                        window.location.href = 'index.html';
                        return;
                    }
                }

                // Update UI elements with active user credentials
                updateUserUI(sessionContext.user, sessionContext.permissions);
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

        // Sidebar avatar & name
        const avatarEls = document.querySelectorAll('#sidebarUserAvatar, .user-avatar, #headerUserAvatar');
        avatarEls.forEach(el => { el.textContent = initials; });

        const nameEls = document.querySelectorAll('#sidebarUserName, .user-name, #headerUserName');
        nameEls.forEach(el => { el.textContent = displayName; });

        const roleEls = document.querySelectorAll('#sidebarUserRole, .user-role, #headerUserRole');
        roleEls.forEach(el => { el.textContent = displayRole; });

        // Update dropdown username
        const ddName = document.getElementById('dropdownUsername');
        if (ddName) ddName.textContent = displayName;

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
            attachProfileDropdown(row, displayName);
        });

        // Filter sidebar links based on role permissions
        if (permissions && user.roleKey !== 'super_admin') {
            document.querySelectorAll('[onclick*="navigateTo("]').forEach(btn => {
                const match = btn.getAttribute('onclick').match(/navigateTo\(['"]([^'"]+)['"]\)/);
                if (match && match[1]) {
                    const pageId = match[1];
                    const appKey = PAGE_APP_MAP[pageId + '.html'] || pageId;
                    if (permissions[appKey] && !permissions[appKey].canAccess) {
                        btn.style.display = 'none';
                    }
                }
            });

            // Filter Tools Panel cards on index.html
            document.querySelectorAll('#tools-grid [data-app-id]').forEach(card => {
                const appId = card.getAttribute('data-app-id');
                if (permissions[appId] && !permissions[appId].canAccess) {
                    card.style.display = 'none';
                }
            });
        }

        // Show IAM Management Console button if Super Admin
        const iamNavBtn = document.getElementById('navIAM');
        if (iamNavBtn) {
            if (user.roleKey === 'super_admin' || (permissions && permissions['iam_console'] && permissions['iam_console'].canAccess)) {
                iamNavBtn.classList.remove('hidden');
            } else {
                iamNavBtn.classList.add('hidden');
            }
        }
    }

    /**
     * Dynamically attaches user profile dropdown if not already created
     */
    function attachProfileDropdown(profileRow, displayName) {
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
                \x3Cdiv class="px-3.5 py-2 border-b border-white/5">
                    \x3Cdiv class="text-[10px] text-neutral-400 uppercase font-bold tracking-wider">Signed in as\x3C/div>
                    \x3Cdiv class="text-xs font-bold text-white truncate" id="dropdownUsername">${displayName || 'Admin User'}\x3C/div>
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

    // Auto-run on DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', enforceRouteGuard);
    } else {
        enforceRouteGuard();
    }
})();
