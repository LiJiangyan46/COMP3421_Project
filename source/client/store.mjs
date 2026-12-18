const STORAGE_KEY = 'borroweasy:v1';
export const CONDITIONS = ['New', 'Good', 'Fair', 'Worn'];

export function localDate(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function text(value, label, max, required = false) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (required && !result) throw new Error(`${label} is required.`);
  if (result.length > max) throw new Error(`${label} must be ${max} characters or fewer.`);
  return result;
}

export function loanStatus(loan, today = localDate()) {
  if (loan.returnDate) return 'returned';
  return loan.dueDate < today ? 'overdue' : 'active';
}

function demoData(now) {
  function offset(days) {
    const date = new Date(now);
    date.setDate(date.getDate() + days);
    return localDate(date);
  }

  const items = [
    { id: 'item-camera', name: 'Film camera', category: 'Electronics', condition: 'Good', description: 'Includes the carry pouch.' },
    { id: 'item-book', name: 'Design handbook', category: 'Books', condition: 'Fair', description: '' },
    { id: 'item-tripod', name: 'Mini tripod', category: 'Accessories', condition: 'New', description: '' },
  ].map(item => ({ ...item, createdAt: offset(-14) }));

  const loans = [
    { id: 'loan-camera', itemId: 'item-camera', borrowerName: 'Alex (demo)', lendDate: offset(-3), dueDate: offset(4), returnDate: null, notes: '' },
    { id: 'loan-book', itemId: 'item-book', borrowerName: 'Jordan (demo)', lendDate: offset(-7), dueDate: offset(-2), returnDate: null, notes: '' },
    { id: 'loan-tripod', itemId: 'item-tripod', borrowerName: 'Taylor (demo)', lendDate: offset(-10), dueDate: offset(-5), returnDate: offset(-6), notes: '' },
  ];

  return { items, loans };
}

function validSnapshot(data) {
  if (!Array.isArray(data?.items) || !Array.isArray(data.loans)) return false;
  const itemIds = new Set();
  for (const item of data.items) {
    if (!item || typeof item.id !== 'string' || !item.id || itemIds.has(item.id)
      || typeof item.name !== 'string' || !item.name.trim() || typeof item.category !== 'string'
      || typeof item.description !== 'string' || !CONDITIONS.includes(item.condition)
      || !isDate(item.createdAt)) return false;
    itemIds.add(item.id);
  }

  const loanIds = new Set();
  const activeItems = new Set();
  for (const loan of data.loans) {
    if (!loan || typeof loan.id !== 'string' || !loan.id || loanIds.has(loan.id)
      || !itemIds.has(loan.itemId) || typeof loan.borrowerName !== 'string' || !loan.borrowerName.trim()
      || typeof loan.notes !== 'string' || !isDate(loan.lendDate) || !isDate(loan.dueDate)
      || loan.dueDate < loan.lendDate) return false;
    loanIds.add(loan.id);
    if (loan.returnDate === null) {
      if (activeItems.has(loan.itemId)) return false;
      activeItems.add(loan.itemId);
    } else if (!isDate(loan.returnDate) || loan.returnDate < loan.lendDate) {
      return false;
    }
  }
  return true;
}

export function createStore(storage, now = () => new Date()) {
  function save(data) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      throw new Error('Changes could not be saved. Check that browser storage is enabled and has space.');
    }
  }

  function read() {
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch {
      throw new Error('Browser storage is unavailable. Enable storage for this site and reload.');
    }
    if (raw === null) {
      const data = demoData(now());
      save(data);
      return data;
    }

    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error('Saved BorrowEasy data could not be read. It has not been overwritten.');
    }
    if (!validSnapshot(data)) {
      throw new Error('Saved BorrowEasy data is invalid. It has not been overwritten.');
    }
    return data;
  }

  function change(update) {
    const data = read();
    update(data);
    save(data);
    return data;
  }

  function findItem(data, id) {
    const item = data.items.find(entry => entry.id === id);
    if (!item) throw new Error('This item no longer exists. Reload to see the latest inventory.');
    return item;
  }

  function findLoan(data, id) {
    const loan = data.loans.find(entry => entry.id === id);
    if (!loan) throw new Error('This loan no longer exists. Reload to see the latest history.');
    return loan;
  }

  function itemFields(input) {
    const name = text(input.name, 'Item name', 80, true);
    if (!CONDITIONS.includes(input.condition)) throw new Error('Select a valid condition.');
    return {
      name,
      category: text(input.category, 'Category', 40),
      condition: input.condition,
      description: text(input.description, 'Description', 240),
    };
  }

  function loanFields(input) {
    const borrowerName = text(input.borrowerName, 'Borrower name', 80, true);
    if (!isDate(input.lendDate) || !isDate(input.dueDate)) throw new Error('Enter a valid lending date and due date.');
    if (input.lendDate > localDate(now())) throw new Error('The lending date cannot be in the future.');
    if (input.dueDate < input.lendDate) throw new Error('The due date cannot be before the lending date.');
    return {
      borrowerName,
      lendDate: input.lendDate,
      dueDate: input.dueDate,
      notes: text(input.notes, 'Notes', 240),
    };
  }

  return {
    read,
    addItem(input) {
      return change(data => {
        data.items.push({ id: crypto.randomUUID(), ...itemFields(input), createdAt: localDate(now()) });
      });
    },
    updateItem(id, input) {
      return change(data => Object.assign(findItem(data, id), itemFields(input)));
    },
    deleteItem(id) {
      return change(data => {
        findItem(data, id);
        if (data.loans.some(loan => loan.itemId === id)) {
          throw new Error('This item has a loan record. Delete the linked records in Loans & History before deleting the item.');
        }
        data.items = data.items.filter(item => item.id !== id);
      });
    },
    addLoan(input) {
      return change(data => {
        findItem(data, input.itemId);
        if (data.loans.some(loan => loan.itemId === input.itemId && !loan.returnDate)) {
          throw new Error('This item is already lent. Return the active loan before lending it again.');
        }
        data.loans.push({
          id: crypto.randomUUID(),
          itemId: input.itemId,
          ...loanFields(input),
          returnDate: null,
        });
      });
    },
    updateLoan(id, input) {
      return change(data => {
        const loan = findLoan(data, id);
        if (loan.returnDate) throw new Error('Returned loans cannot be edited.');
        Object.assign(loan, loanFields(input));
      });
    },
    returnLoan(id) {
      return change(data => {
        const loan = findLoan(data, id);
        if (loan.returnDate) throw new Error('This loan is already returned.');
        const today = localDate(now());
        if (today < loan.lendDate) throw new Error('The return date cannot be before the lending date.');
        loan.returnDate = today;
      });
    },
    deleteLoan(id) {
      return change(data => {
        findLoan(data, id);
        data.loans = data.loans.filter(loan => loan.id !== id);
      });
    },
  };
}
