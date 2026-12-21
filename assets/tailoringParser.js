/**
 * Shared Smartsheet / Tailoring CSV Parser
 * Used independently by Tailoring_Tracker.html and calendar.html.
 */
(function (global) {
    'use strict';

    function parseCSVRows(csvText) {
        if (!csvText || typeof csvText !== 'string') return [];
        const rows = [];
        let row = [];
        let field = '';
        let inQuotes = false;

        for (let i = 0; i < csvText.length; i++) {
            const ch = csvText[i];
            if (inQuotes) {
                if (ch === '"') {
                    if (csvText[i + 1] === '"') {
                        field += '"';
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    field += ch;
                }
            } else if (ch === '"') {
                inQuotes = true;
            } else if (ch === ',') {
                row.push(field.trim());
                field = '';
            } else if (ch === '\r') {
                if (csvText[i + 1] === '\n') i++;
                row.push(field.trim());
                if (row.some(cell => cell !== '')) rows.push(row);
                row = [];
                field = '';
            } else if (ch === '\n') {
                row.push(field.trim());
                if (row.some(cell => cell !== '')) rows.push(row);
                row = [];
                field = '';
            } else {
                field += ch;
            }
        }
        row.push(field.trim());
        if (row.some(cell => cell !== '')) rows.push(row);
        return rows;
    }

    function parseDate(str) {
        if (!str || str === '-' || String(str).toLowerCase() === 'null' || String(str).toLowerCase() === 'n/a') {
            return null;
        }
        const s = String(str).trim();
        const months = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

        // DD-MMM-YYYY / DD-MMM-YY / DD/MMM/YYYY (with optional timestamp)
        const dmyAlpha = s.match(/^(\d{1,2})[-\/\s]([a-zA-Z]{3,})[-\/\s](\d{2,4})(?:[\sT].*)?$/);
        if (dmyAlpha) {
            const day = parseInt(dmyAlpha[1], 10);
            const month = months[dmyAlpha[2].slice(0, 3).toLowerCase()];
            let year = parseInt(dmyAlpha[3], 10);
            if (year < 100) year += 2000;
            if (month !== undefined) return new Date(year, month, day);
        }

        // MMM-DD-YYYY / MMM DD, YYYY (with optional timestamp)
        const mdyAlpha = s.match(/^([a-zA-Z]{3,})[-\/\s](\d{1,2}),?[-\/\s](\d{2,4})(?:[\sT].*)?$/);
        if (mdyAlpha) {
            const month = months[mdyAlpha[1].slice(0, 3).toLowerCase()];
            const day = parseInt(mdyAlpha[2], 10);
            let year = parseInt(mdyAlpha[3], 10);
            if (year < 100) year += 2000;
            if (month !== undefined) return new Date(year, month, day);
        }

        // DD/MM/YYYY or DD-MM-YYYY with optional timestamp (Indian DD/MM order prioritized)
        const dmyNum = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{2,4})(?:[\sT].*)?$/);
        if (dmyNum) {
            const p1 = parseInt(dmyNum[1], 10);
            const p2 = parseInt(dmyNum[2], 10);
            let year = parseInt(dmyNum[3], 10);
            if (year < 100) year += 2000;
            if (p2 >= 1 && p2 <= 12) {
                const candidate = new Date(year, p2 - 1, p1);
                if (candidate.getFullYear() === year && candidate.getMonth() === p2 - 1 && candidate.getDate() === p1) {
                    return candidate;
                }
            }
            if (p1 >= 1 && p1 <= 12) {
                const swapped = new Date(year, p1 - 1, p2);
                if (swapped.getFullYear() === year && swapped.getMonth() === p1 - 1 && swapped.getDate() === p2) {
                    return swapped;
                }
            }
            return null;
        }

        // YYYY-MM-DD or YYYY/MM/DD (parsed as local date to avoid UTC midnight shift)
        const ymd = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[\sT].*)?$/);
        if (ymd) {
            const year = parseInt(ymd[1], 10);
            const month = parseInt(ymd[2], 10) - 1;
            const day = parseInt(ymd[3], 10);
            return new Date(year, month, day);
        }

        const fallback = new Date(s);
        return isNaN(fallback.getTime()) ? null : fallback;
    }

    function getCustomerLookupFromPO() {
        const poCSV = localStorage.getItem('raw_csv_poMaker');
        if (!poCSV) return {};

        const customerMap = {};
        try {
            const rows = parseCSVRows(poCSV);
            if (rows.length < 2) return {};

            const headers = rows[0].map(h => h.replace(/"/g, '').trim());
            const headersLower = headers.map(h => h.toLowerCase());

            const soIdx = headersLower.findIndex(h => h.includes('sale order') || h.includes('order no') || h.includes('order num') || h === 'so');
            const custIdx = headersLower.findIndex(h => h.includes('customer name') || h.includes('customer') || h === 'client');

            if (soIdx === -1 || custIdx === -1) return {};

            for (let i = 1; i < rows.length; i++) {
                const row = rows[i];
                const saleOrder = (row[soIdx] || '').trim().toLowerCase();
                const customerName = (row[custIdx] || '').trim();

                if (saleOrder && customerName && !customerMap[saleOrder]) {
                    customerMap[saleOrder] = customerName;
                }
            }
        } catch (e) {
            console.error('Error building PO customer lookup:', e);
        }
        return customerMap;
    }

    function parseTailoringCSV(csvText) {
        const rows = parseCSVRows(csvText);
        if (rows.length < 2) return [];

        const customerLookup = getCustomerLookupFromPO();

        const headers = rows[0].map(h => h.replace(/"/g, '').trim());
        const headersLower = headers.map(h => h.toLowerCase());
        const findHeader = (exact, lowerFallbacks) => {
            const exactIdx = headers.indexOf(exact);
            if (exactIdx > -1) return exactIdx;
            if (!lowerFallbacks) return headersLower.indexOf(exact.toLowerCase());
            return headersLower.findIndex(h => lowerFallbacks.includes(h));
        };

        const idx = {
            orderNo: findHeader('Order No', ['order no', 'order_no', 'sale order', 'sales order', 'so no', 'so']),
            woNo: headersLower.findIndex(h => h === 'wo no' || h === 'work order no' || h === 'work order' || h === 'wo number' || h === 'wo #'),
            woOrderStatus: findHeader('Wo Order Status', ['wo order status', 'wo_order_status', 'work order status', 'wo order stage', 'work order stage']),
            status: findHeader('Wo Status', ['wo status', 'wo_status', 'status']),
            deliveryDate: findHeader('Delivery Date', ['delivery date', 'delivery_date']),
            bookedDate: findHeader('Booked Date', ['booked date', 'booked_date']),
            trailDate: findHeader('Trail Date', ['trail date', 'trial date', 'trail_date', 'trial_date']),
            product: findHeader('Product', ['product', 'item', 'item name', 'description']),
            qty: findHeader('Qty', ['qty', 'quantity']),
            customerName: headersLower.findIndex(h => h.includes('customer name') || h.includes('customer') || h.includes('client name') || h === 'client'),
            orderKind: headersLower.findIndex(h => h.includes('order kind') || h === 'order type' || h === 'kind'),
            rootCode: headersLower.findIndex(h => ['root code', 'root_code', 'route code', 'route_code', 'wo root code', 'wo_root_code', 'wo root', 'root', 'route'].includes(h)),
            ccaName: (() => {
                const exact = findHeader('Cca Name', ['cca name', 'cca_name', 'cca']);
                return exact > -1 ? exact : headersLower.findIndex(h => h.includes('cca name') || h === 'cca');
            })()
        };

        const ordersMap = {};

        for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            const clean = (val) => (val !== undefined && val !== null) ? String(val).trim() : '';

            const woStatus = idx.status > -1 ? clean(row[idx.status]) : '';
            const woStatusUpper = woStatus.toUpperCase().trim();
            // Ignore CLOSED and CANCEL entries strictly per specification
            if (['CLOSED', 'CLOSE', 'C', 'CANCEL', 'CANCELLED', 'CANCELED', 'X'].includes(woStatusUpper)) continue;

            const orderNo = (idx.orderNo > -1 ? clean(row[idx.orderNo]) : '') || 'NO-ID';
            const directCustomer = idx.customerName > -1 ? clean(row[idx.customerName]) : '';
            const customerName = directCustomer || customerLookup[orderNo.toLowerCase()] || '';
            const ccaName = idx.ccaName > -1 ? clean(row[idx.ccaName]) : '';
            const rawOrderKind = idx.orderKind > -1 ? clean(row[idx.orderKind]) : '';
            let rawRootCode = idx.rootCode > -1 ? clean(row[idx.rootCode]) : '';

            // Extract embedded root code (e.g. "FULL FINISH(RNT001)") if present in Order Kind
            let orderKind = rawOrderKind;
            const embeddedRoot = rawOrderKind.match(/\(\s*(RNT\d+[A-Z0-9_-]*)\s*\)/i);
            if (!rawRootCode && embeddedRoot) {
                rawRootCode = embeddedRoot[1].toUpperCase();
            }
            if (rawRootCode) rawRootCode = rawRootCode.toUpperCase();
            if (rawRootCode === 'RNT001' && !orderKind) {
                orderKind = 'FULL FINISH';
            }

            if (!ordersMap[orderNo]) {
                ordersMap[orderNo] = {
                    orderNo: orderNo,
                    customerName: customerName,
                    ccaName: ccaName,
                    rootCode: rawRootCode,
                    status: woStatus,
                    bookedDate: idx.bookedDate > -1 ? clean(row[idx.bookedDate]) : '',
                    trailDate: idx.trailDate > -1 ? clean(row[idx.trailDate]) : '',
                    deliveryDate: idx.deliveryDate > -1 ? clean(row[idx.deliveryDate]) : '',
                    items: []
                };
            } else {
                if (!ordersMap[orderNo].ccaName && ccaName) ordersMap[orderNo].ccaName = ccaName;
                if (!ordersMap[orderNo].rootCode && rawRootCode) ordersMap[orderNo].rootCode = rawRootCode;
            }

            ordersMap[orderNo].items.push({
                product: idx.product > -1 ? clean(row[idx.product]) : '',
                qty: (idx.qty > -1 ? clean(row[idx.qty]) : '') || '1',
                woNo: idx.woNo > -1 ? clean(row[idx.woNo]) : '',
                woStatus: woStatus || 'RELEASED',
                woOrderStatus: idx.woOrderStatus > -1 ? clean(row[idx.woOrderStatus]) : '',
                orderKind: orderKind,
                rootCode: rawRootCode
            });
        }

        return Object.values(ordersMap);
    }

    const WORKFLOW_RNT001_STAGES = [
        { code: 'PR041', label: 'FABRIC RECEIVED (PR041)', aliases: ['FABRIC RECEIVED', 'PR041'] },
        { code: 'PR001', label: 'CUTTING COMPLETED (PR001)', aliases: ['CUTTING COMPLETED', 'CUTTING COMPLETE', 'CUTTING READY', 'PR001'] },
        { code: 'PR002', label: 'CUTTING REACHED FACTORY (PR002)', aliases: ['CUTTING REACHED FACTORY', 'CUTTING SHIPPED TO FACTORY', 'PR002'] },
        { code: 'PR012', label: 'BOM ISSUING FOR FINISH (PR012)', aliases: ['BOM ISSUING FOR FINISH', 'BOM ISSUING', 'PR012'] },
        { code: 'PR013', label: 'ALLOCATED_FINSISH_TAILOR (PR013)', aliases: ['ALLOCATED_FINSISH_TAILOR', 'ALLOCATED_FINISH_TAILOR', 'ALLOCATED FINSISH TAILOR', 'ALLOCATED FINISH TAILOR', 'FINISH TAILOR ALLOCATION', 'PR013'] },
        { code: 'PR016', label: 'QC TESTING (PR016)', aliases: ['QC TESTING', 'QC', 'PR016'] },
        { code: 'PR017', label: 'FINISHED REACHED STORE (PR017)', aliases: ['FINISHED REACHED STORE', 'FINISHED GARMENT READY AT STORE', 'FINISHED SHIPPED TO STORE', 'FINISHED GARMENT REACHED STORE', 'PR017'] },
        { code: 'PR035', label: 'DELVERED TO CUSTOMER (PR035)', aliases: ['DELVERED TO CUSTOMER', 'DELIVERED TO CUSTOMER', 'DELIVERED', 'DELVERED', 'PR035'] }
    ];

    const WORKFLOW_TRIAL_STAGES = [
        { label: 'FABRIC RECEIVED', aliases: ['FABRIC RECEIVED', 'PR041'] },
        { label: 'CUTTING COMPLETED', aliases: ['CUTTING COMPLETED', 'CUTTING COMPLETE', 'CUTTING READY', 'PR001'] },
        { label: 'CUTTING SHIPPED TO FACTORY', aliases: ['CUTTING SHIPPED TO FACTORY', 'CUTTING REACHED FACTORY', 'PR002'] },
        { label: 'BOM ISSUING', aliases: ['BOM ISSUING'] },
        { label: 'TRIAL TAILOR ALLOCATION', aliases: ['TRIAL TAILOR ALLOCATION'] },
        { label: 'TRIAL GARMENT READY STORE', aliases: ['TRIAL GARMENT READY STORE', 'TRIAL READY AT STORE'] },
        { label: 'TRIAL COMPLETED AT STORE', aliases: ['TRIAL COMPLETED AT STORE', 'TRIAL COMPLETED'] },
        { label: 'RECUTTING', aliases: ['RECUTTING'] },
        { label: 'RE_CUTTING_SHIPPED TO FACTORY', aliases: ['RE_CUTTING_SHIPPED TO FACTORY', 'RE CUTTING SHIPPED TO FACTORY'] },
        { label: 'BOM ISSUING FOR FINISH', aliases: ['BOM ISSUING FOR FINISH', 'PR012'] },
        { label: 'ALLOCATED_FINSISH_TAILOR', aliases: ['ALLOCATED_FINSISH_TAILOR', 'ALLOCATED_FINISH_TAILOR', 'ALLOCATED FINISH TAILOR', 'PR013'] },
        { label: 'QC TESTING', aliases: ['QC TESTING', 'QC', 'PR016'] },
        { label: 'FINISHED GARMENT READY AT STORE', aliases: ['FINISHED GARMENT READY AT STORE', 'FINISHED REACHED STORE', 'FINISHED SHIPPED TO STORE', 'PR017'] },
        { label: 'DELVERED TO CUSTOMER', aliases: ['DELVERED TO CUSTOMER', 'DELIVERED TO CUSTOMER', 'DELIVERED', 'PR035'] }
    ];

    function normalizeStageToken(str) {
        return String(str || '')
            .toUpperCase()
            .replace(/[()]/g, ' ')
            .replace(/[_\s]+/g, ' ')
            .trim();
    }

    function resolveWorkflowStageIndex(stageDefs, rawStatus) {
        const normStatus = normalizeStageToken(rawStatus);
        if (!normStatus || normStatus === '-' || normStatus === '--' || normStatus === 'NONE' || normStatus === 'NULL' || normStatus === 'PENDING') {
            return { step: 1, matched: false };
        }
        // Strip trailing process code e.g. "CUTTING COMPLETED PR001" -> "CUTTING COMPLETED"
        const noCodeStatus = normStatus.replace(/\bPR\d+\b/g, '').replace(/\s+/g, ' ').trim();
        const codeMatch = normStatus.match(/\b(PR\d+)\b/);
        const extractedCode = codeMatch ? codeMatch[1] : '';

        // 1. Exact code match or exact alias match
        for (let i = 0; i < stageDefs.length; i++) {
            const def = stageDefs[i];
            if (extractedCode && def.code && def.code === extractedCode) {
                return { step: i + 1, matched: true };
            }
            const labelNorm = normalizeStageToken(def.label).replace(/\bPR\d+\b/g, '').trim();
            if (noCodeStatus && labelNorm === noCodeStatus) {
                return { step: i + 1, matched: true };
            }
            for (const alias of def.aliases) {
                const aliasNorm = normalizeStageToken(alias);
                if (normStatus === aliasNorm || (noCodeStatus && noCodeStatus === aliasNorm)) {
                    return { step: i + 1, matched: true };
                }
            }
        }

        // 2. Prefix/contains match fallback
        for (let i = 0; i < stageDefs.length; i++) {
            const def = stageDefs[i];
            for (const alias of def.aliases) {
                const aliasNorm = normalizeStageToken(alias);
                if (aliasNorm.length >= 4 && (normStatus.includes(aliasNorm) || aliasNorm.includes(noCodeStatus || normStatus))) {
                    return { step: i + 1, matched: true };
                }
            }
        }

        return { step: 1, matched: false };
    }

    function resolveWorkOrderWorkflow(item, order) {
        const it = item || {};
        const ord = order || {};
        const rawOrderKind = String(it.orderKind || '').trim().toUpperCase();
        let rootCode = String(it.rootCode || ord.rootCode || '').trim().toUpperCase();

        if (!rootCode) {
            const emb = rawOrderKind.match(/\(\s*(RNT\d+[A-Z0-9_-]*)\s*\)/i);
            if (emb) rootCode = emb[1].toUpperCase();
        }
        if (!rootCode && rawOrderKind === 'FULL FINISH') {
            rootCode = 'RNT001';
        }

        const isRnt001OrFullFinish =
            rootCode === 'RNT001' ||
            rawOrderKind.includes('FULL FINISH') ||
            rawOrderKind.includes('RNT001');

        const stageDefs = isRnt001OrFullFinish ? WORKFLOW_RNT001_STAGES : WORKFLOW_TRIAL_STAGES;
        const stages = stageDefs.map(d => d.label);
        const rawStatus = String(it.woOrderStatus || '').trim();
        const res = resolveWorkflowStageIndex(stageDefs, rawStatus);

        return {
            routeKey: isRnt001OrFullFinish ? 'RNT001' : 'TRIAL',
            rootCode: rootCode,
            orderKind: rawOrderKind || (isRnt001OrFullFinish ? 'FULL FINISH' : 'TRIAL'),
            stages: stages,
            stageDefs: stageDefs,
            rawStatus: rawStatus.toUpperCase(),
            currentStep: res.step,
            statusMatched: res.matched
        };
    }

    global.TailoringCSVParser = {
        getCustomerLookupFromPO,
        parseTailoringCSV,
        parseDate,
        resolveWorkOrderWorkflow,
        WORKFLOW_RNT001_STAGES,
        WORKFLOW_TRIAL_STAGES
    };
})(window);
