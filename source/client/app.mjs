import { createStore, localDate, loanStatus } from './store.mjs';

const byId = id => document.getElementById(id);
const itemForm = byId('item-form');
const loanForm = byId('loan-form');
const itemPicker = byId('loan-item');
const loanFilter = byId('loan-filter');
const dialog = byId('delete-dialog');
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const views = { dashboard: 'Dashboard', inventory: 'Inventory', loans: 'Loans & History' };
const labels = { active: 'Active', overdue: 'Overdue', returned: 'Returned' };

let store;
let data;
let editingItem = null;
let editingLoan = null;
let pendingDelete = null;
let renderedDate;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function time(value) {
  const node = el('time', dateFormat.format(new Date(`${value}T00:00:00Z`)));
  node.dateTime = value;
  return node;
}

function action(label, name, onClick, className) {
  const button = el('button', label, className);
  button.type = 'button';
  button.setAttribute('aria-label', `${label}: ${name}`);
  button.addEventListener('click', onClick);
  return button;
}

function itemName(itemId) {
  return data.items.find(item => item.id === itemId).name;
}

function openItemIds() {
  return new Set(data.loans.filter(loan => !loan.returnDate).map(loan => loan.itemId));
}

function renderDashboard(today, lent) {
  byId('total-items').textContent = data.items.length;
  byId('lent-items').textContent = lent.size;
  byId('overdue-loans').textContent = data.loans.filter(loan => loanStatus(loan, today) === 'overdue').length;
  const events = data.loans.flatMap(loan => {
    const name = itemName(loan.itemId);
    const activity = [{ date: loan.lendDate, text: `${name} lent to ${loan.borrowerName}` }];
    if (loan.returnDate) activity.push({ date: loan.returnDate, text: `${name} returned by ${loan.borrowerName}` });
    return activity;
  }).reverse().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  byId('activity-empty').hidden = events.length > 0;
  byId('activity-list').replaceChildren(...events.map(event => {
    const row = el('li');
    row.append(el('span', event.text), time(event.date));
    return row;
  }));
}

function recordHeader(name, status, tone) {
  const header = el('div', null, 'record-header');
  header.append(el('h3', name), el('span', status, `badge ${tone}`));
  return header;
}

function renderInventory(lent) {
  byId('item-empty').hidden = data.items.length > 0;
  byId('item-list').replaceChildren(...[...data.items].reverse().map(item => {
    const row = el('li', null, 'record');
    const isLent = lent.has(item.id);
    row.append(recordHeader(item.name, isLent ? 'Lent' : 'Available', isLent ? 'active' : 'available'));
    row.append(el('p', [item.category, item.condition].filter(Boolean).join(' · '), 'record-meta'));
    if (item.description) row.append(el('p', item.description, 'record-notes'));
    const actions = el('div', null, 'record-actions');
    actions.append(
      action('Edit', item.name, () => editItem(item)),
      action('Delete', item.name, () => {
        clearMessages();
        if (data.loans.some(loan => loan.itemId === item.id)) {
          const error = byId('action-error');
          error.textContent = 'This item has a loan record. Delete the linked records in Loans & History before deleting the item.';
          error.focus();
          return;
        }
        askDelete(`Delete ${item.name}?`, 'This permanently removes the item from your inventory.',
          () => {
            runSave(() => store.deleteItem(item.id), 'Item deleted.', {
              after() {
                if (editingItem === item.id) resetItem();
              },
              focus: 'item-list-title',
            });
          });
      }, 'danger')
    );
    row.append(actions);
    return row;
  }));
}

function renderLoans(today) {
  const filter = loanFilter.value;
  const records = [...data.loans].reverse().filter(loan => {
    if (filter === 'all') return true;
    if (filter === 'active') return !loan.returnDate;
    return loanStatus(loan, today) === filter;
  });
  const empty = byId('loan-empty');
  empty.hidden = records.length > 0;
  empty.textContent = data.loans.length ? 'No loans match this filter.' : 'No loans yet. Use the form to lend an item.';
  byId('loan-list').replaceChildren(...records.map(loan => {
    const name = itemName(loan.itemId);
    const context = `${name}, lent to ${loan.borrowerName}`;
    const status = loanStatus(loan, today);
    const row = el('li', null, 'record');
    row.append(recordHeader(name, labels[status], status), el('p', `Borrower: ${loan.borrowerName}`, 'record-meta'));
    const dates = el('p', null, 'record-meta dates');
    dates.append('Lent ', time(loan.lendDate), ' · Due ', time(loan.dueDate));
    if (loan.returnDate) dates.append(' · Returned ', time(loan.returnDate));
    row.append(dates);
    if (loan.notes) row.append(el('p', loan.notes, 'record-notes'));
    const actions = el('div', null, 'record-actions');
    function clearEdit() {
      if (editingLoan === loan.id) resetLoan();
    }
    if (!loan.returnDate) {
      actions.append(
        action('Mark returned', context, () => runSave(() => store.returnLoan(loan.id),
          'Loan returned. The item is available again.', { after: clearEdit, focus: 'loan-list-title' }), 'return-button'),
        action('Edit', context, () => editLoan(loan))
      );
    }
    actions.append(action('Delete', context, () => askDelete(`Delete loan for ${name}?`,
      loan.returnDate ? 'This permanently removes the record from your loan history.'
        : 'This removes the record and makes the item available again.',
      () => runSave(() => store.deleteLoan(loan.id), 'Loan deleted.', { after: clearEdit, focus: 'loan-list-title' })), 'danger'));
    row.append(actions);
    return row;
  }));
}

function updateItemPicker(lent = openItemIds()) {
  const selected = itemPicker.value;
  const currentLoan = data.loans.find(loan => loan.id === editingLoan);
  const available = data.items.filter(item => !lent.has(item.id));
  if (currentLoan) {
    itemPicker.replaceChildren(new Option(itemName(currentLoan.itemId), currentLoan.itemId));
  } else {
    itemPicker.replaceChildren(new Option('Choose an available item', ''),
      ...available.map(item => new Option(item.name, item.id)));
    if (available.some(item => item.id === selected)) itemPicker.value = selected;
  }
  itemPicker.disabled = Boolean(currentLoan) || !available.length;
  byId('loan-save').disabled = !currentLoan && !available.length;
  byId('loan-hint').hidden = Boolean(currentLoan) || available.length > 0;
}

function render() {
  const today = localDate();
  renderedDate = today;
  const lent = openItemIds();
  renderDashboard(today, lent);
  renderInventory(lent);
  renderLoans(today);
  updateItemPicker(lent);
}

function clearMessages() {
  byId('success-message').textContent = '';
  byId('action-error').textContent = '';
}

function runSave(operation, message, { after, errorId = 'action-error', focus } = {}) {
  clearMessages();
  const error = byId(errorId);
  error.textContent = '';
  try {
    data = operation();
  } catch (problem) {
    error.textContent = problem.message;
    error.focus();
    return;
  }
  after?.();
  render();
  byId('success-message').textContent = message;
  if (focus) byId(focus).focus();
}

function resetItem() {
  editingItem = null;
  itemForm.reset();
  byId('item-form-title').textContent = 'Add an item';
  byId('item-save').textContent = 'Add item';
  byId('item-cancel').hidden = true;
  byId('item-error').textContent = '';
}

function editItem(item) {
  clearMessages();
  editingItem = item.id;
  for (const field of ['name', 'category', 'condition', 'description']) {
    itemForm.elements.namedItem(field).value = item[field];
  }
  byId('item-form-title').textContent = `Edit item: ${item.name}`;
  byId('item-save').textContent = 'Save item';
  byId('item-cancel').hidden = false;
  byId('item-error').textContent = '';
  byId('item-name').focus();
}

function resetLoan() {
  editingLoan = null;
  loanForm.reset();
  byId('loan-lend-date').value = localDate();
  byId('loan-form-title').textContent = 'Lend an item';
  byId('loan-save').textContent = 'Create loan';
  byId('loan-cancel').hidden = true;
  byId('loan-error').textContent = '';
}

function editLoan(loan) {
  clearMessages();
  editingLoan = loan.id;
  for (const field of ['borrowerName', 'lendDate', 'dueDate', 'notes']) {
    loanForm.elements.namedItem(field).value = loan[field];
  }
  byId('loan-form-title').textContent = `Edit loan: ${itemName(loan.itemId)}`;
  byId('loan-save').textContent = 'Save loan';
  byId('loan-cancel').hidden = false;
  byId('loan-error').textContent = '';
  updateItemPicker();
  byId('loan-borrower').focus();
}

function askDelete(title, description, onDelete) {
  clearMessages();
  byId('delete-title').textContent = title;
  byId('delete-description').textContent = description;
  pendingDelete = onDelete;
  dialog.returnValue = 'cancel';
  dialog.showModal();
}

function showView(focus = false) {
  const hash = location.hash.slice(1);
  if (focus && hash === 'main') return;
  const name = Object.hasOwn(views, hash) ? hash : 'dashboard';
  clearMessages();
  for (const view of Object.keys(views)) {
    byId(`view-${view}`).hidden = view !== name;
    const link = document.querySelector(`[data-view="${view}"]`);
    if (view === name) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = `${views[name]} · BorrowEasy`;
  if (focus) byId(`${name}-title`).focus();
}

function start() {
  try {
    store = createStore(window.localStorage);
    data = store.read();
  } catch (error) {
    const notice = byId('startup-error');
    notice.hidden = false;
    notice.textContent = error.message || 'BorrowEasy could not access browser storage.';
    return;
  }

  itemForm.addEventListener('submit', event => {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(itemForm));
    const id = editingItem;
    runSave(() => id ? store.updateItem(id, input) : store.addItem(input),
      id ? 'Item updated.' : 'Item added.', { after: resetItem, errorId: 'item-error', focus: 'item-name' });
  });

  loanForm.addEventListener('submit', event => {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(loanForm));
    const id = editingLoan;
    runSave(() => id ? store.updateLoan(id, input) : store.addLoan(input),
      id ? 'Loan updated.' : 'Loan created.', {
        after() {
          resetLoan();
          if (!id) loanFilter.value = 'all';
        },
        errorId: 'loan-error',
        focus: 'loan-list-title',
      });
  });

  byId('item-cancel').addEventListener('click', () => {
    resetItem();
    byId('item-name').focus();
  });
  byId('loan-cancel').addEventListener('click', () => {
    resetLoan();
    updateItemPicker();
    byId(itemPicker.disabled ? 'loan-form-title' : 'loan-item').focus();
  });
  loanFilter.addEventListener('change', () => renderLoans(localDate()));
  dialog.addEventListener('close', () => {
    const onDelete = pendingDelete;
    pendingDelete = null;
    if (dialog.returnValue === 'delete') onDelete?.();
  });
  window.addEventListener('hashchange', () => {
    if (location.hash !== '#main') render();
    showView(true);
  });
  window.addEventListener('focus', () => {
    if (renderedDate !== localDate()) render();
  });

  resetItem();
  resetLoan();
  render();
  showView();
}

start();
