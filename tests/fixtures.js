'use strict';
/**
 * Helper nghiep vu dung chung cho test: tao yeu cau -> bao gia -> don.
 */

const { tx } = require('../src/db');
const sales = require('../src/domain/sales');
const quoteDomain = require('../src/domain/quote');
const orderDomain = require('../src/domain/order');
const { nowIso, addDays } = require('../src/lib/time');

const TRANSPORT_PAYLOAD = {
  pickup_address: 'Kho A, Q7',
  delivery_address: 'Kho B, Thu Duc',
  cargo_desc: 'Hang tieu dung',
  weight_kg: 1200,
  pickup_at: null,
  volume_note: null,
  storage_note: null,
};

const RENTAL_PAYLOAD = {
  vehicle_type: 'Xe tai trung',
  capacity_kg: 2000,
  start_at: null,
  end_at: null,
  purpose: 'Chuyen hang noi bo',
};

const WAREHOUSE_PAYLOAD = {
  cargo_desc: 'Hang luu kho',
  items: [{ item_name: 'Kien hang', unit: 'kien', qty: 100 }],
  expected_in_at: null,
  expected_out_at: null,
  weight_kg: null,
};

/** Tao yeu cau da gan khach hang, tra ve id. */
function makeRequest(db, base, { serviceType, customerId, payload, actor }) {
  const p = { ...payload };
  if (serviceType === 'TRANSPORT') {
    p.pickup_at = p.pickup_at || addDays(nowIso(), 2);
  } else if (serviceType === 'RENTAL') {
    p.start_at = p.start_at || addDays(nowIso(), 3);
    p.end_at = p.end_at || addDays(nowIso(), 5);
  } else {
    p.expected_in_at = p.expected_in_at || addDays(nowIso(), 2);
  }

  return tx(db, () => {
    const id = sales.createRequest(db, {
      service_type: serviceType,
      source: 'INTERNAL',
      customer_name: 'Khach A',
      contact_name: 'Nguoi lien he',
      phone: '0901111111',
      email: null,
      note: null,
      payload: p,
    }, actor);
    sales.linkCustomer(db, id, customerId, actor);
    return id;
  });
}

/** Tao bao gia DRAFT. */
function makeQuote(db, requestId, { lines, validDays = 7, actor }) {
  return tx(db, () => quoteDomain.createDraft(db, {
    requestId,
    validUntilDate: addDays(nowIso(), validDays).slice(0, 10),
    terms: 'Dieu kien chuan',
    lines: lines || [{ description: 'Cuoc van chuyen', qty_milli: 1000, unit_price: 2000000 }],
  }, actor));
}

/** Tao don tu bao gia (da SENT). */
function makeOrder(db, { requestId, quoteId, dueDays = 15, actor }) {
  return tx(db, () => {
    quoteDomain.sendQuote(db, quoteId, actor);
    return orderDomain.acceptQuoteAndCreateOrder(db, {
      quoteId,
      evidence: 'Email xac nhan cua khach',
      dueDate: addDays(nowIso(), dueDays).slice(0, 10),
    }, actor);
  });
}

/** Tao nhanh: yeu cau -> bao gia -> don. */
function makeOrderFlow(db, base, { serviceType, customerId, payload, lines, actor }) {
  const requestId = makeRequest(db, base, { serviceType, customerId, payload, actor });
  const quoteId = makeQuote(db, requestId, { lines, actor });
  const result = makeOrder(db, { requestId, quoteId, actor });
  return { requestId, quoteId, orderId: result.order.id, order: result.order };
}

module.exports = {
  TRANSPORT_PAYLOAD, RENTAL_PAYLOAD, WAREHOUSE_PAYLOAD,
  makeRequest, makeQuote, makeOrder, makeOrderFlow,
};
