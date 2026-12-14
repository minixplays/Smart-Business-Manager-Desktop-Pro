/**
 * Shared Excel (.xlsx / .xls) & CSV Upload Helper
 * Converts uploaded Excel workbooks into CSV text while preserving raw unrounded numeric
 * values (e.g. 0.018 instead of display-rounded 0.02), formatted dates, and percentages.
 */
(function (global) {
    'use strict';

    function isExcelFile(fileOrName) {
        const name = typeof fileOrName === 'string' ? fileOrName : (fileOrName && fileOrName.name) || '';
        return /\.(xlsx|xls)$/i.test(name.trim());
    }

    function isTabularFile(fileOrName) {
        const name = typeof fileOrName === 'string' ? fileOrName : (fileOrName && fileOrName.name) || '';
        return /\.(csv|txt|xlsx|xls)$/i.test(name.trim());
    }

    function isExcelDateFormat(numFmt) {
        if (!numFmt || typeof numFmt !== 'string') return false;
        if (typeof global.XLSX !== 'undefined' && global.XLSX.SSF && typeof global.XLSX.SSF.is_date === 'function') {
            if (global.XLSX.SSF.is_date(numFmt)) return true;
        }
        const stripped = numFmt
            .replace(/"[^"]*"/g, '')
            .replace(/\[[^\]]*\]/g, '')
            .replace(/\\./g, '');
        return /(yyyy|yy|mm|dd|mmm|ddd|h:|s|am\/pm)/i.test(stripped);
    }

    function extractWorksheetAOA(ws) {
        const XLSXLib = global.XLSX;
        if (!ws || !ws['!ref'] || typeof XLSXLib === 'undefined') {
            return typeof XLSXLib !== 'undefined'
                ? XLSXLib.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' })
                : [];
        }
        const range = XLSXLib.utils.decode_range(ws['!ref']);
        const aoa = [];
        for (let r = range.s.r; r <= range.e.r; r++) {
            const row = [];
            for (let c = range.s.c; c <= range.e.c; c++) {
                const addr = XLSXLib.utils.encode_cell({ r, c });
                const cell = ws[addr];
                if (!cell || cell.t === 'z') {
                    row.push('');
                    continue;
                }
                if (cell.t === 'n') {
                    const fmt = cell.z ? String(cell.z) : '';
                    if (isExcelDateFormat(fmt)) {
                        let formattedDate = null;
                        if (typeof cell.v === 'number' && cell.v >= 1 && XLSXLib.SSF && typeof XLSXLib.SSF.parse_date_code === 'function') {
                            const dc = XLSXLib.SSF.parse_date_code(cell.v);
                            if (dc && dc.y && dc.m && dc.d) {
                                const dd = String(dc.d).padStart(2, '0');
                                const mm = String(dc.m).padStart(2, '0');
                                const yyyy = String(dc.y);
                                if (/(h:|hh:mm|am\/pm)/i.test(fmt) && (dc.H || dc.M || dc.S)) {
                                    const hh = String(dc.H || 0).padStart(2, '0');
                                    const mi = String(dc.M || 0).padStart(2, '0');
                                    const ss = String(dc.S || 0).padStart(2, '0');
                                    formattedDate = `${dd}/${mm}/${yyyy} ${hh}:${mi}:${ss}`;
                                } else {
                                    formattedDate = `${dd}/${mm}/${yyyy}`;
                                }
                            }
                        }
                        if (!formattedDate) {
                            formattedDate = cell.w !== undefined
                                ? String(cell.w)
                                : (XLSXLib.SSF && typeof XLSXLib.SSF.format === 'function'
                                    ? XLSXLib.SSF.format(fmt, cell.v)
                                    : String(cell.v));
                        }
                        row.push(formattedDate);
                    } else if (fmt.includes('%')) {
                        row.push(cell.w !== undefined ? String(cell.w) : String(cell.v));
                    } else if (typeof cell.v === 'number' && Number.isFinite(cell.v) && Math.abs(cell.v) < 1e15) {
                        row.push(String(cell.v));
                    } else {
                        row.push(cell.w !== undefined ? String(cell.w) : String(cell.v ?? ''));
                    }
                } else if (cell.t === 'd') {
                    row.push(cell.w !== undefined
                        ? String(cell.w)
                        : (cell.v instanceof Date ? cell.v.toISOString().slice(0, 10) : String(cell.v ?? '')));
                } else {
                    row.push(cell.w !== undefined ? String(cell.w) : String(cell.v ?? ''));
                }
            }
            if (row.some(cell => String(cell ?? '').trim() !== '')) {
                aoa.push(row);
            }
        }
        return aoa;
    }

    function aoaToCSV(aoa) {
        if (!Array.isArray(aoa) || !aoa.length) return '';
        return aoa.map(row => row.map(val => {
            const s = String(val ?? '');
            return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        }).join(',')).join('\n');
    }

    function readFileAsCSV(file, onSuccess, onError) {
        if (!file) {
            if (onError) onError(new Error('No file provided.'));
            return;
        }
        const excel = isExcelFile(file);
        const reader = new FileReader();

        reader.onload = function (ev) {
            try {
                if (excel) {
                    const XLSXLib = global.XLSX;
                    if (typeof XLSXLib === 'undefined') {
                        throw new Error('Excel parser library is not available.');
                    }
                    const wb = XLSXLib.read(new Uint8Array(ev.target.result), {
                        type: 'array',
                        cellDates: false,
                        cellNF: true
                    });
                    const firstSheetName = wb.SheetNames && wb.SheetNames[0];
                    if (!firstSheetName) {
                        throw new Error('Excel workbook contains no worksheets.');
                    }
                    const ws = wb.Sheets[firstSheetName];
                    const aoa = extractWorksheetAOA(ws);
                    if (!aoa.length) {
                        throw new Error('Excel sheet appears empty.');
                    }
                    const csvText = aoaToCSV(aoa);
                    if (onSuccess) onSuccess(csvText, { isExcel: true, sheetName: firstSheetName, aoa });
                } else {
                    if (onSuccess) onSuccess(ev.target.result, { isExcel: false });
                }
            } catch (err) {
                console.error('Excel/CSV read error:', err);
                if (onError) onError(err);
            }
        };

        reader.onerror = function () {
            if (onError) onError(new Error('Error reading the selected file.'));
        };

        if (excel) {
            reader.readAsArrayBuffer(file);
        } else {
            reader.readAsText(file);
        }
    }

    function parseWithPapa(file, papaConfig) {
        if (!isExcelFile(file)) {
            global.Papa.parse(file, papaConfig);
            return;
        }
        readFileAsCSV(file, function (csvText) {
            global.Papa.parse(csvText, papaConfig);
        }, function (err) {
            if (papaConfig && typeof papaConfig.error === 'function') {
                papaConfig.error(err);
            }
        });
    }

    function parseQtyNumber(val) {
        if (val === null || val === undefined) return { hasExplicitQty: false, rawQty: 1 };
        const str = String(val).trim();
        if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'n/a') {
            return { hasExplicitQty: false, rawQty: 1 };
        }
        const parsed = parseFloat(str.replace(/[₹$,\s]/g, ''));
        if (isNaN(parsed)) return { hasExplicitQty: false, rawQty: 1 };
        return { hasExplicitQty: true, rawQty: parsed };
    }

    function detectQtyScaleFactor(samples, modePref) {
        if (modePref === '1' || modePref === '100' || modePref === '1000') {
            return Number(modePref);
        }
        if (!Array.isArray(samples) || !samples.length) return 1;

        const normalized = samples.map(s => {
            if (typeof s === 'number') return { rawQty: s, hasExplicitQty: true, isPiece: false };
            return s;
        }).filter(s => s && s.hasExplicitQty && s.rawQty > 0);

        if (!normalized.length) return 1;

        const pieceRows = normalized.filter(s => s.isPiece);
        if (pieceRows.length > 0) {
            const sub001 = pieceRows.filter(s => {
                const scaled = s.rawQty * 1000;
                return s.rawQty < 0.01 && Math.round(scaled) >= 1 && Math.abs(scaled - Math.round(scaled)) < 0.05;
            }).length;
            if (sub001 / pieceRows.length >= 0.8) return 1000;

            const sub025 = pieceRows.filter(s => {
                const scaled = s.rawQty * 100;
                return s.rawQty < 0.25 && Math.round(scaled) >= 1 && Math.abs(scaled - Math.round(scaled)) < 0.05;
            }).length;
            if (sub025 / pieceRows.length >= 0.8) return 100;

            return 1;
        }

        const sub001Gen = normalized.filter(s => {
            const scaled = s.rawQty * 1000;
            return s.rawQty < 0.01 && scaled >= 0.25 && Math.abs(scaled * 100 - Math.round(scaled * 100)) < 0.1;
        }).length;
        if (sub001Gen / normalized.length >= 0.8) return 1000;

        const sub025Gen = normalized.filter(s => {
            const scaled = s.rawQty * 100;
            return s.rawQty < 0.25 && scaled >= 0.25 && Math.abs(scaled * 100 - Math.round(scaled * 100)) < 0.1;
        }).length;
        if (sub025Gen / normalized.length >= 0.8) return 100;

        return 1;
    }

    function applyQtyScale(rawQty, scaleFactor) {
        return Number(((Number(rawQty) || 0) * (Number(scaleFactor) || 1)).toFixed(4));
    }

    function formatQty(num) {
        const val = Number(num) || 0;
        return val.toFixed(2);
    }

    function updateQtyScaleBadge(badgeEl, scaleFactor, modePref, hasRows) {
        if (!badgeEl) return;
        const mode = modePref || 'auto';
        if (hasRows && (scaleFactor > 1 || mode !== 'auto')) {
            badgeEl.textContent = mode === 'auto' ? `Auto x${scaleFactor}` : `Manual x${scaleFactor}`;
            badgeEl.classList.remove('hidden');
        } else {
            badgeEl.classList.add('hidden');
        }
    }

    global.ExcelUploadHelper = {
        isExcelFile,
        isTabularFile,
        isExcelDateFormat,
        extractWorksheetAOA,
        aoaToCSV,
        readFileAsCSV,
        parseWithPapa
    };

    global.QtyScaleHelper = {
        parseQtyNumber,
        detectScaleFactor: detectQtyScaleFactor,
        applyScale: applyQtyScale,
        formatQty,
        updateBadge: updateQtyScaleBadge
    };
})(window);
