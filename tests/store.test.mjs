import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore, localDate, loanStatus } from '../source/client/store.mjs';

const now = () => new Date(2026, 11, 18, 12);
const makeItem = (overrides = {}) => ({ name: 'Test item', category: 'Tools', condition: 'Good', ...overrides });
const makeLoan = (itemId, overrides = {}) => ({
  itemId,
  borrowerName: 'Demo borrower',
  lendDate: '2026-12-17',
  dueDate: '2026-12-18',
  ...overrides,
});

function setup(values = new Map()) {
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  return { store: createStore(storage, now), storage, values };
}

test('seed examples are useful and are not recreated after intentional deletion', () => {
  const { store, storage } = setup();
  const seeded = store.read();
  assert.equal(seeded.items.length, 3);
  assert.deepEqual(seeded.loans.map(loan => loanStatus(loan, localDate(now()))), ['active', 'overdue', 'returned']);
  for (const loan of seeded.loans) store.deleteLoan(loan.id);
  for (const item of seeded.items) store.deleteItem(item.id);
  assert.deepEqual(createStore(storage, now).read(), { items: [], loans: [] });
});

test('item CRUD validates and retains changes across store instances', () => {
  const { store, storage } = setup();
  assert.throws(() => store.addItem(makeItem({ name: ' ' })), /item name is required/i);
  assert.throws(() => store.addItem(makeItem({ condition: 'Other' })), /select a valid condition/i);
  const item = store.addItem(makeItem({ name: '  Test item  ' })).items.at(-1);
  assert.equal(item.name, 'Test item');
  store.updateItem(item.id, makeItem({ name: 'Renamed item' }));
  assert.equal(createStore(storage, now).read().items.at(-1).name, 'Renamed item');
  store.deleteItem(item.id);
  assert.ok(!createStore(storage, now).read().items.some(entry => entry.id === item.id));
});

test('loan rejects bad input, date order and a second active loan', () => {
  const { store } = setup();
  const itemId = store.addItem(makeItem()).items.at(-1).id;
  assert.throws(() => store.addLoan(makeLoan(itemId, { borrowerName: ' ' })), /borrower name is required/i);
  assert.throws(() => store.addLoan(makeLoan(itemId, { dueDate: '2026-11-31' })), /valid lending date/i);
  assert.throws(() => store.addLoan(makeLoan(itemId, { dueDate: '2026-12-16' })), /due date cannot be before/i);
  assert.throws(() => store.addLoan(makeLoan(itemId, { lendDate: '2026-12-19' })), /cannot be in the future/i);
  store.addLoan(makeLoan(itemId));
  assert.throws(() => store.addLoan(makeLoan(itemId)), /item is already lent/i);
  assert.equal(store.read().loans.filter(loan => loan.itemId === itemId).length, 1);
});

test('return preserves history, unlocks lending and protects linked items', () => {
  const { store, storage } = setup();
  const itemId = store.addItem(makeItem()).items.at(-1).id;
  const first = store.addLoan(makeLoan(itemId)).loans.at(-1);
  store.updateLoan(first.id, makeLoan('ignored-item-id', { notes: 'Edited loan' }));
  assert.throws(() => store.deleteItem(itemId), /linked records/i);
  store.returnLoan(first.id);
  assert.deepEqual(createStore(storage, now).read().loans.at(-1), {
    ...first,
    notes: 'Edited loan',
    returnDate: '2026-12-18',
  });
  assert.throws(() => store.updateLoan(first.id, makeLoan(itemId)), /cannot be edited/i);
  assert.throws(() => store.returnLoan(first.id), /already returned/i);
  assert.throws(() => store.deleteItem(itemId), /linked records/i);
  const second = store.addLoan(makeLoan(itemId)).loans.at(-1);
  store.deleteLoan(second.id);
  const third = store.addLoan(makeLoan(itemId)).loans.at(-1);
  store.deleteLoan(third.id);
  store.deleteLoan(first.id);
  store.deleteItem(itemId);
  const saved = createStore(storage, now).read();
  assert.ok(!saved.items.some(item => item.id === itemId));
  assert.ok(!saved.loans.some(loan => loan.itemId === itemId));
});

test('status changes after the due date and returned overrides overdue', () => {
  const loan = { dueDate: '2026-12-18', returnDate: null };
  assert.equal(loanStatus(loan, '2026-12-18'), 'active');
  assert.equal(loanStatus(loan, '2026-12-19'), 'overdue');
  assert.equal(loanStatus({ ...loan, returnDate: '2026-12-19' }, '2026-12-19'), 'returned');
});

test('invalid saved data and failed writes do not replace persistent data', () => {
  const { store, storage, values } = setup();
  const original = store.read();
  const key = [...values.keys()][0];
  const raw = values.get(key);
  const readOnly = createStore({ ...storage, setItem() { throw new Error('Storage quota'); } }, now);
  assert.throws(() => readOnly.addItem(makeItem()), /could not be saved/i);
  assert.equal(values.get(key), raw);
  assert.deepEqual(store.read(), original);

  values.set(key, '{"items":[],"loans":[null]}');
  assert.throws(() => store.read(), /invalid/i);
  assert.equal(values.get(key), '{"items":[],"loans":[null]}');
  values.set(key, 'invalid JSON');
  assert.throws(() => store.read(), /could not be read/i);
  assert.equal(values.get(key), 'invalid JSON');
});
