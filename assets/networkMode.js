/**
 * assets/networkMode.js
 * Automatic Online / Offline Mode Detector & Manager
 * Automatically switches between Online Mode and Offline Mode based on real internet availability.
 */
(function () {
    'use strict';

    const MODE_STORAGE_KEY = 'smart_dash_network_mode';
    const PREF_STORAGE_KEY = 'smart_dash_network_pref'; // 'auto' (default)
    const LAST_CHECK_KEY = 'smart_dash_network_last_check';

    let currentMode = navigator.onLine ? 'online' : 'offline';
    let lastStatus = {
        mode: currentMode,
        online: navigator.onLine,
        auto: true,
        latencyMs: null,
        checkedAt: null,
        reason: 'initial'
    };
    let checkInFlight = null;
    let pollTimer = null;

    function applyState(online, meta = {}) {
        const pref = localStorage.getItem(PREF_STORAGE_KEY) || 'auto';
        const effectiveMode = pref === 'auto' ? (online ? 'online' : 'offline') : pref;
        const changed = currentMode !== effectiveMode || lastStatus.checkedAt === null;

        currentMode = effectiveMode;
        lastStatus = {
            mode: effectiveMode,
            online: !!online,
            auto: pref === 'auto',
            latencyMs: meta.latencyMs ?? null,
            checkedAt: new Date().toISOString(),
            reason: meta.reason || 'auto-detect'
        };

        try {
            localStorage.setItem(MODE_STORAGE_KEY, effectiveMode);
            localStorage.setItem(LAST_CHECK_KEY, JSON.stringify(lastStatus));
        } catch (e) {}

        if (document.documentElement) {
            document.documentElement.dataset.networkMode = effectiveMode;
            document.documentElement.classList.toggle('mode-online', effectiveMode === 'online');
            document.documentElement.classList.toggle('mode-offline', effectiveMode === 'offline');
        }

        if (changed) {
            window.dispatchEvent(new CustomEvent('networkmodechanged', { detail: { ...lastStatus } }));
        } else {
            window.dispatchEvent(new CustomEvent('networkstatusupdated', { detail: { ...lastStatus } }));
        }

        return lastStatus;
    }

    async function probeConnectivity() {
        if (!navigator.onLine) {
            return { online: false, latencyMs: null, reason: 'navigator.offline' };
        }

        // Primary: Electron Main Process lightweight HTTPS probe
        if (window.desktopAPI && typeof window.desktopAPI.checkConnectivity === 'function') {
            try {
                const res = await window.desktopAPI.checkConnectivity();
                if (res && typeof res.online === 'boolean') {
                    return {
                        online: res.online,
                        latencyMs: res.latencyMs ?? null,
                        reason: res.source || 'electron-ipc'
                    };
                }
            } catch (e) {}
        }

        // Fallback for standalone browser / sandbox
        const start = Date.now();
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;
        try {
            await fetch('https://clients3.google.com/generate_204', {
                method: 'HEAD',
                mode: 'no-cors',
                cache: 'no-store',
                signal: controller ? controller.signal : undefined
            });
            if (timer) clearTimeout(timer);
            return { online: true, latencyMs: Date.now() - start, reason: 'browser-probe' };
        } catch (err) {
            if (timer) clearTimeout(timer);
            return { online: false, latencyMs: null, reason: 'probe-failed' };
        }
    }

    async function checkNow() {
        if (checkInFlight) return checkInFlight;
        checkInFlight = (async () => {
            try {
                const result = await probeConnectivity();
                return applyState(result.online, result);
            } finally {
                checkInFlight = null;
            }
        })();
        return checkInFlight;
    }

    function startMonitoring(intervalMs) {
        if (pollTimer) clearInterval(pollTimer);
        const period = intervalMs || (window.location.href.includes('login.html') ? 6000 : 20000);
        pollTimer = setInterval(() => {
            checkNow();
        }, period);
    }

    window.NetworkMode = {
        getMode: () => currentMode,
        getStatus: () => ({ ...lastStatus }),
        isOnline: () => currentMode === 'online',
        checkNow,
        setAutoMode() {
            localStorage.setItem(PREF_STORAGE_KEY, 'auto');
            return checkNow();
        }
    };

    window.addEventListener('online', () => {
        checkNow();
    });

    window.addEventListener('offline', () => {
        applyState(false, { reason: 'offline-event' });
    });

    // Ensure Auto mode is default on startup
    if (!localStorage.getItem(PREF_STORAGE_KEY)) {
        localStorage.setItem(PREF_STORAGE_KEY, 'auto');
    }

    // Immediate optimistic state + active real connectivity probe
    applyState(navigator.onLine, { reason: 'boot' });
    checkNow();
    startMonitoring();
})();
