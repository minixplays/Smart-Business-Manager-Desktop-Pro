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

            if (!ordersMap[orderNo]) {
                ordersMap[orderNo] = {
                    orderNo: orderNo,
                    customerName: customerName,
                    ccaName: ccaName,
                    status: woStatus,
                    bookedDate: idx.bookedDate > -1 ? clean(row[idx.bookedDate]) : '',
                    trailDate: idx.trailDate > -1 ? clean(row[idx.trailDate]) : '',
                    deliveryDate: idx.deliveryDate > -1 ? clean(row[idx.deliveryDate]) : '',
                    items: []
                };
            } else if (!ordersMap[orderNo].ccaName && ccaName) {
                ordersMap[orderNo].ccaName = ccaName;
            }

            ordersMap[orderNo].items.push({
                product: idx.product > -1 ? clean(row[idx.product]) : '',
                qty: (idx.qty > -1 ? clean(row[idx.qty]) : '') || '1',
                woNo: idx.woNo > -1 ? clean(row[idx.woNo]) : '',
                woStatus: woStatus || 'RELEASED',
                woOrderStatus: idx.woOrderStatus > -1 ? clean(row[idx.woOrderStatus]) : '',
                orderKind: idx.orderKind > -1 ? clean(row[idx.orderKind]) : ''
            });
        }

        return Object.values(ordersMap);
    }

    global.TailoringCSVParser = {
        getCustomerLookupFromPO,
        parseTailoringCSV,
        parseDate
    };
})(window);
