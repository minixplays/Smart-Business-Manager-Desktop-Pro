/**
 * Shared Smartsheet / Tailoring CSV Parser
 * Used independently by Tailoring_Tracker.html and calendar.html.
 */
(function (global) {
    'use strict';

    function getCustomerLookupFromPO() {
        const poCSV = localStorage.getItem('raw_csv_poMaker');
        if (!poCSV) return {};

        const customerMap = {};
        try {
            const lines = poCSV.split(/\r?\n/);
            if (lines.length < 2) return {};

            const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
            const headersLower = headers.map(h => h.toLowerCase());

            const soIdx = headersLower.findIndex(h => h.includes('sale order') || h.includes('order no') || h.includes('order num') || h === 'so');
            const custIdx = headersLower.findIndex(h => h.includes('customer name') || h.includes('customer') || h === 'client');

            if (soIdx === -1 || custIdx === -1) return {};

            for (let i = 1; i < lines.length; i++) {
                if (!lines[i].trim()) continue;
                const row = lines[i].split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/);
                const clean = (val) => val ? val.trim().replace(/"/g, '') : '';
                const saleOrder = clean(row[soIdx]).toLowerCase();
                const customerName = clean(row[custIdx]);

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
        if (!csvText || typeof csvText !== 'string') return [];

        const lines = csvText.split(/\r?\n/);
        if (lines.length < 2) return [];

        const customerLookup = getCustomerLookupFromPO();

        const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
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
            orderKind: headersLower.findIndex(h => h.includes('order kind') || h === 'order type' || h === 'kind')
        };

        const ordersMap = {};

        for (let i = 1; i < lines.length; i++) {
            if (!lines[i].trim()) continue;
            const row = lines[i].split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/);
            const clean = (val) => val ? val.trim().replace(/"/g, '') : '';

            const woStatus = idx.status > -1 ? clean(row[idx.status]) : '';
            const woStatusUpper = woStatus.toUpperCase().trim();
            // Ignore CLOSED and CANCEL entries strictly per specification
            if (['CLOSED', 'C', 'CANCEL', 'CANCELLED', 'CANCELED'].includes(woStatusUpper)) continue;

            const orderNo = (idx.orderNo > -1 ? clean(row[idx.orderNo]) : '') || 'NO-ID';
            const directCustomer = idx.customerName > -1 ? clean(row[idx.customerName]) : '';
            const customerName = directCustomer || customerLookup[orderNo.toLowerCase()] || '';

            if (!ordersMap[orderNo]) {
                ordersMap[orderNo] = {
                    orderNo: orderNo,
                    customerName: customerName,
                    status: woStatus,
                    bookedDate: idx.bookedDate > -1 ? clean(row[idx.bookedDate]) : '',
                    trailDate: idx.trailDate > -1 ? clean(row[idx.trailDate]) : '',
                    deliveryDate: idx.deliveryDate > -1 ? clean(row[idx.deliveryDate]) : '',
                    items: []
                };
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
        parseTailoringCSV
    };
})(window);
