# BorrowEasy

BorrowEasy is a single-user web app for tracking items you lend to other people. It is the solo COMP3421 implementation, built with HTML, CSS and JavaScript.

## Run locally

You need Python 3 and a current browser with JavaScript and local storage enabled. No packages, environment variables, database setup or accounts are needed.

From the folder containing this README, run on Windows:

```powershell
py -3 -m http.server 8000 --bind 127.0.0.1 --directory source/client
```

On macOS or Linux, use `python3` instead of `py -3`. Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/). Use this exact address each time: changing the hostname or port gives the app a different storage area. Press Ctrl+C to stop the server. Open the app through that URL, rather than opening `index.html` directly.

The app starts with three fictional items and example active, overdue and returned loans. The examples are added only when the app has no saved data for that browser and address. The Python server serves static files only; there is no app API. Edits are saved in the browser and do not require the server to stay running.

## Try the main flows

1. **Inventory:** Add an item, edit its details, and check its availability. An item without loan records can be deleted.
2. **Loans & History:** Select the available item, enter a fictional borrower and valid dates, and create the loan. Edit it while it is active, then choose **Mark returned**. The item becomes available and the record stays in history. **Active** shows all outstanding loans, including overdue ones. **Overdue** narrows the list to outstanding loans past their due date.
3. **Dashboard:** Check that the summary and activity reflect the new loan and return. Reload or reopen the same URL to check persistence.

Deleting a loan is permanent. An item with a linked record cannot be deleted while that record exists, so returning an item alone does not remove its history.

## Implementation and limits

- `source/client/index.html` and `styles.css`: three views and their responsive layout.
- `source/client/app.mjs`: navigation, form handling, status filters and UI updates.
- `source/client/store.mjs`: validation, seeded sample data and persistent changes to items and lending records. Status is derived from the local calendar date and return date.
- This is a local, single-browser app. There is no public deployment, cross-device sync, borrowing-from-others workflow, or backup/export. Use one tab for edits. Clearing the browser’s site data removes saved records.

Optional developer checks (Node.js 22, no dependencies):

```sh
node --test tests/store.test.mjs
```

## Completed on 20 Dec, 2026
